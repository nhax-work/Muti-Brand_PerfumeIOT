/**
 * Unit test cho module MCH — Quản lý Machine, Slot, Location.
 * Phục vụ nghiệp vụ CRUD và Soft Delete (FR-MCH-01..17).
 */

import 'reflect-metadata';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '../../apps/api/src/modules/auth/principal.loader.js';
import type {
  MachineOperatingMode,
  SlotStatus,
} from '../../apps/api/src/shared/db/types.generated.js';
import type { AuditEntry } from '../../apps/api/src/shared/audit/index.js';
import {
  REQUIRED_PERMISSIONS,
  REQUIRES_REAUTH,
} from '../../apps/api/src/modules/auth/decorators.js';
import {
  AvailableSlotsController,
  LocationsController,
  MachinesController,
  SlotsController,
} from '../../apps/api/src/modules/mch/mch.http.js';
import {
  MchQueries,
  type AvailableSlotFilter,
  type LocationFilter,
  type LocationRecord,
  type MachineFilter,
  type MachineRecord,
  type MachineSlotRecord,
} from '../../apps/api/src/modules/mch/mch.queries.js';
import { MchService } from '../../apps/api/src/modules/mch/mch.service.js';
import { AppError } from '../../apps/api/src/shared/errors/index.js';

class FakeMchQueries {
  locations = new Map<string, LocationRecord>();
  machines = new Map<string, MachineRecord>();
  slots = new Map<string, MachineSlotRecord>();

  private locSeq = 0;
  private mchSeq = 0;
  private slotSeq = 0;

  // Locations
  async listLocations(filter: LocationFilter) {
    let items = [...this.locations.values()];
    if (filter.status) items = items.filter((l) => l.status === filter.status);
    return { items, total: items.length };
  }

  async findLocationById(id: string) {
    return this.locations.get(id) ?? null;
  }

  async findLocationByCode(code: string) {
    return [...this.locations.values()].find((l) => l.code === code) ?? null;
  }

  async createLocation(data: {
    code: string;
    name: string;
    address?: string | null;
    timezone?: string;
  }) {
    const id = `loc-${++this.locSeq}`;
    const record: LocationRecord = {
      id,
      code: data.code,
      name: data.name,
      address: data.address ?? null,
      timezone: data.timezone ?? 'Asia/Ho_Chi_Minh',
      latitude: null,
      longitude: null,
      status: 'ACTIVE',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.locations.set(id, record);
    return record;
  }

  async updateLocation(
    id: string,
    data: { name?: string; address?: string | null; timezone?: string; status?: string },
  ) {
    const loc = this.locations.get(id);
    if (!loc) return null;
    const updated: LocationRecord = {
      ...loc,
      name: data.name ?? loc.name,
      address: data.address !== undefined ? data.address : loc.address,
      timezone: data.timezone ?? loc.timezone,
      status: data.status ?? loc.status,
      updatedAt: new Date(),
    };
    this.locations.set(id, updated);
    return updated;
  }

  // Machines
  async listMachines(filter: MachineFilter) {
    let items = [...this.machines.values()];
    if (filter.locationId) items = items.filter((m) => m.locationId === filter.locationId);
    if (filter.status) items = items.filter((m) => m.status === filter.status);
    if (filter.operatingMode) items = items.filter((m) => m.operatingMode === filter.operatingMode);
    return { items, total: items.length };
  }

  async findMachineById(id: string) {
    return this.machines.get(id) ?? null;
  }

  async findMachineBySerialNumber(serialNumber: string) {
    return [...this.machines.values()].find((m) => m.serialNumber === serialNumber) ?? null;
  }

  async createMachineWithSlots(data: {
    locationId: string;
    serialNumber: string;
    displayName: string;
    slotCount: number;
  }) {
    const id = `mch-${++this.mchSeq}`;
    const machine: MachineRecord = {
      id,
      locationId: data.locationId,
      serialNumber: data.serialNumber,
      displayName: data.displayName,
      status: 'OFFLINE',
      operatingMode: 'NORMAL',
      lastSeenAt: null,
      firmwareVersion: '1.0.0',
      configurationVersion: 1,
      simulatorEnabled: false,
      cameraLabel: null,
      decommissionedAt: null,
      decommissionReason: null,
      operationsStaffId: null,
      inventoryStaffId: null,
      periodicMaintenanceIntervalDays: 30,
      nextPeriodicMaintenanceAt: new Date(),
      lastPeriodicMaintenanceAt: null,
      slotCount: data.slotCount,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.machines.set(id, machine);

    for (let i = 1; i <= data.slotCount; i++) {
      const slotId = `slot-${++this.slotSeq}`;
      const slot: MachineSlotRecord = {
        id: slotId,
        machineId: id,
        slotNumber: i,
        activeBottleId: null,
        calibratedDosageMl: null,
        actuatorRunMs: 100,
        lowStockThresholdMl: null,
        estimatedRemainingMl: 0,
        estimatedRemainingSprays: 0,
        status: 'AVAILABLE',
        version: 1,
        monthlyRentPrice: '1000000.0000',
        graceFeePerDay: '0.0000',
        currentRentalId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      this.slots.set(slotId, slot);
    }

    return machine;
  }

  async updateMachine(id: string, data: { displayName?: string; locationId?: string }) {
    const mch = this.machines.get(id);
    if (!mch) return null;
    const updated: MachineRecord = {
      ...mch,
      displayName: data.displayName ?? mch.displayName,
      locationId: data.locationId ?? mch.locationId,
      updatedAt: new Date(),
    };
    this.machines.set(id, updated);
    return updated;
  }

  /** Đổi chế độ thẳng trong bộ nhớ — luồng đổi chế độ thật kiểm ở test_mch_machine_mode (CSDL thật). */
  setMode(id: string, mode: MachineOperatingMode) {
    this.machines.set(id, {
      ...this.machines.get(id)!,
      operatingMode: mode,
      updatedAt: new Date(),
    });
  }

  pendingOrdersByMachine = new Map<string, number>();

  async countPendingOrdersAndCommands(machineId: string) {
    return this.pendingOrdersByMachine.get(machineId) ?? 0;
  }

  // Slots
  async listSlotsByMachineId(machineId: string) {
    return [...this.slots.values()].filter((s) => s.machineId === machineId);
  }

  async findSlotById(id: string) {
    return this.slots.get(id) ?? null;
  }

  async currentAgreementVersion() {
    return null;
  }

  async listAvailableSlots(filter: AvailableSlotFilter) {
    const items = [...this.slots.values()]
      // Khớp MchQueries.listAvailableSlots (FR-SLT-19): có giá niêm yết, chưa xóa, không bị thuê.
      .filter(
        (s) =>
          s.adminEnabled !== false &&
          s.status !== 'DISABLED' &&
          s.status !== 'MAINTENANCE' &&
          s.monthlyRentPrice !== null &&
          s.currentRentalId === null,
      )
      .map((s) => ({ slot: s, machine: this.machines.get(s.machineId)! }))
      .filter(({ machine }) => machine.operatingMode !== 'DISABLED')
      .filter(({ machine }) => this.locations.get(machine.locationId)?.status === 'ACTIVE')
      .filter(({ machine }) => !filter.machineId || machine.id === filter.machineId)
      .filter(({ machine }) => !filter.locationId || machine.locationId === filter.locationId)
      .map(({ slot, machine }) => ({
        slotId: slot.id,
        slotNumber: slot.slotNumber,
        machineId: machine.id,
        machineDisplayName: machine.displayName,
        machineSlotCount: [...this.slots.values()].filter(
          (s) => s.machineId === machine.id && s.status !== 'DISABLED',
        ).length,
        locationId: machine.locationId,
        locationName: this.locations.get(machine.locationId)!.name,
        latitude: null,
        longitude: null,
        monthlyRentPrice: slot.monthlyRentPrice as string,
      }));
    return { items, total: items.length };
  }

  async updateSlotConfig(
    id: string,
    data: { calibratedDosageMl?: number | null; lowStockThresholdMl?: number | null },
  ) {
    const slot = this.slots.get(id);
    if (!slot) return null;
    const updated: MachineSlotRecord = {
      ...slot,
      calibratedDosageMl:
        data.calibratedDosageMl !== undefined ? data.calibratedDosageMl : slot.calibratedDosageMl,
      lowStockThresholdMl:
        data.lowStockThresholdMl !== undefined
          ? data.lowStockThresholdMl
          : slot.lowStockThresholdMl,
      updatedAt: new Date(),
    };
    this.slots.set(id, updated);
    return updated;
  }

  async updateSlotStatus(
    id: string,
    status: SlotStatus,
    expectedVersion: number,
    adminEnabled?: boolean,
  ) {
    const slot = this.slots.get(id);
    if (!slot || slot.version !== expectedVersion) return null;
    const updated: MachineSlotRecord = {
      ...slot,
      status,
      ...(adminEnabled === undefined ? {} : { adminEnabled }),
      version: slot.version + 1,
      updatedAt: new Date(),
    };
    this.slots.set(id, updated);
    return updated;
  }
}

class FakeAudit {
  entries: AuditEntry[] = [];
  async log(entry: AuditEntry) {
    this.entries.push(entry);
  }
}

async function rejectsWith(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ code });
}

const SUPER_ADMIN: AuthenticatedUser = {
  userId: '33333333-3333-4333-8333-000000000001',
  brandId: null,
  email: 'admin@scentstation.local',
  fullName: 'Super Admin',
  roles: ['PLATFORM_SUPER_ADMIN'],
  permissions: new Set(['machine.manage', 'machine.operate']),
  permissionVersion: 1,
  sessionId: 'ses-1',
  mustChangePassword: false,
  emailVerificationPending: false,
  scope: { type: 'PLATFORM' },
};

describe('MchService (Machine, Slot, Location)', () => {
  let queries: FakeMchQueries;
  let audit: FakeAudit;
  let service: MchService;

  beforeEach(() => {
    queries = new FakeMchQueries();
    audit = new FakeAudit();
    service = new MchService(queries as unknown as MchQueries, audit, {
      constraint: () => 3 as never,
    });
  });

  describe('Location CRUD & Soft Delete', () => {
    it('tạo địa điểm mới thành công', async () => {
      const loc = await service.createLocation({
        code: 'HCM_VINCOM',
        name: 'Vincom Đồng Khởi',
        address: '72 Lê Thánh Tôn, Q1',
        timezone: 'Asia/Ho_Chi_Minh',
      });

      expect(loc.id).toBeDefined();
      expect(loc.code).toBe('HCM_VINCOM');
      expect(loc.status).toBe('ACTIVE');
    });

    it('chặn tạo địa điểm trùng mã code', async () => {
      await service.createLocation({
        code: 'HCM_VINCOM',
        name: 'Vincom Đồng Khởi',
      });

      await expect(
        service.createLocation({
          code: 'HCM_VINCOM',
          name: 'Vincom Chi Nhánh Khác',
        }),
      ).rejects.toThrowError(AppError);
    });

    it('lấy chi tiết địa điểm hoặc ném 404', async () => {
      const loc = await service.createLocation({ code: 'LOC_1', name: 'Địa Điểm 1' });
      const found = await service.getLocation(loc.id);
      expect(found.id).toBe(loc.id);

      await expect(service.getLocation('non-existent')).rejects.toThrowError(AppError);
    });

    it('xóa mềm địa điểm: chuyển trạng thái sang INACTIVE', async () => {
      const loc = await service.createLocation({ code: 'LOC_DEL', name: 'Xóa Mềm' });
      const deleted = await service.softDeleteLocation(loc.id);

      expect(deleted.status).toBe('INACTIVE');
      const reloaded = await service.getLocation(loc.id);
      expect(reloaded.status).toBe('INACTIVE');
    });
  });

  describe('Machine CRUD, Slot Generation & Soft Delete', () => {
    let activeLocationId: string;

    beforeEach(async () => {
      const loc = await service.createLocation({ code: 'LOC_MCH', name: 'Vị trí đặt máy' });
      activeLocationId = loc.id;
    });

    it('tạo máy mới và tự động sinh đủ 4 slots', async () => {
      const machine = await service.createMachine(SUPER_ADMIN, {
        locationId: activeLocationId,
        serialNumber: 'M001',
        displayName: 'Máy Thử Nghiệm #1',
        slotCount: 4,
      });

      expect(machine.id).toBeDefined();
      expect(machine.serialNumber).toBe('M001');
      expect(machine.slotCount).toBe(4);
      expect(machine.status).toBe('OFFLINE');
      expect(machine.operatingMode).toBe('NORMAL');

      // Kiểm tra slots tự động sinh
      const slots = await service.listSlotsByMachine(machine.id);
      expect(slots).toHaveLength(4);
      expect(slots.map((s) => s.slotNumber)).toEqual([1, 2, 3, 4]);
      expect(slots.every((s) => s.status === 'AVAILABLE')).toBe(true);
    });

    it('chặn đăng ký máy khi địa điểm không tồn tại hoặc bị INACTIVE', async () => {
      const inactiveLoc = await service.createLocation({ code: 'LOC_INACTIVE', name: 'Đã Đóng' });
      await service.softDeleteLocation(inactiveLoc.id);

      await expect(
        service.createMachine(SUPER_ADMIN, {
          locationId: inactiveLoc.id,
          serialNumber: 'M002',
          displayName: 'Máy Thử Nghiệm #2',
          slotCount: 4,
        }),
      ).rejects.toMatchObject({ messageKey: 'mch.locationInactive' });
    });

    it('chặn đăng ký máy khi trùng serialNumber', async () => {
      await service.createMachine(SUPER_ADMIN, {
        locationId: activeLocationId,
        serialNumber: 'M001',
        displayName: 'Máy 1',
        slotCount: 4,
      });

      await expect(
        service.createMachine(SUPER_ADMIN, {
          locationId: activeLocationId,
          serialNumber: 'M001',
          displayName: 'Máy 2',
          slotCount: 4,
        }),
      ).rejects.toMatchObject({ messageKey: 'mch.serialTaken' });
    });
  });

  describe('Machine Slot Management & Config', () => {
    let machineId: string;
    let slotId: string;

    beforeEach(async () => {
      const loc = await service.createLocation({ code: 'LOC_SLOT', name: 'Địa điểm' });
      const machine = await service.createMachine(SUPER_ADMIN, {
        locationId: loc.id,
        serialNumber: 'M_SLOT_01',
        displayName: 'Máy Slot',
        slotCount: 4,
      });
      machineId = machine.id;
      const slots = await service.listSlotsByMachine(machineId);
      slotId = slots[0]!.id;
    });

    it('hiệu chuẩn liều lượng và ngưỡng báo cạn slot', async () => {
      const configured = await service.updateSlotConfig(SUPER_ADMIN, slotId, {
        calibratedDosageMl: 0.12,
        lowStockThresholdMl: 5.0,
      });

      expect(configured.calibratedDosageMl).toBe(0.12);
      expect(configured.lowStockThresholdMl).toBe(5.0);
    });

    it('chặn cấu hình liều lượng âm hoặc bằng 0', async () => {
      await expect(
        service.updateSlotConfig(SUPER_ADMIN, slotId, {
          calibratedDosageMl: -1,
        }),
      ).rejects.toMatchObject({ messageKey: 'mch.dosagePositive' });
    });

    it('bật và tắt slot từ xa', async () => {
      // Tắt slot -> UNAVAILABLE
      const disabled = await service.setSlotEnabled(SUPER_ADMIN, slotId, false, 'Tạm ngưng slot');
      expect(disabled.status).toBe('UNAVAILABLE');

      // Bật lại -> AVAILABLE
      const enabled = await service.setSlotEnabled(SUPER_ADMIN, slotId, true);
      expect(enabled.status).toBe('AVAILABLE');
    });

    it('xóa mềm slot: chuyển trạng thái sang DISABLED', async () => {
      const softDeleted = await service.softDeleteSlot(SUPER_ADMIN, slotId);
      expect(softDeleted.status).toBe('DISABLED');

      const reloaded = await service.getSlot(slotId);
      expect(reloaded.status).toBe('DISABLED');
    });

    it('hiệu chuẩn slot ghi audit với giá trị trước/sau', async () => {
      await service.updateSlotConfig(SUPER_ADMIN, slotId, { calibratedDosageMl: 0.12 });
      expect(audit.entries.at(-1)).toMatchObject({
        action: 'mch.slot.config_updated',
        targetId: slotId,
        before: { calibratedDosageMl: null },
        after: { calibratedDosageMl: 0.12 },
      });
    });

    it('tắt slot ghi audit kèm lý do', async () => {
      await service.setSlotEnabled(SUPER_ADMIN, slotId, false, 'Rò rỉ vòi xịt');
      expect(audit.entries.at(-1)).toMatchObject({
        action: 'mch.slot.disabled',
        severity: 'INFO',
        before: { status: 'AVAILABLE' },
        after: { status: 'UNAVAILABLE' },
        metadata: { reason: 'Rò rỉ vòi xịt' },
      });
    });

    it('tắt slot đang có hợp đồng vẫn cho phép nhưng ghi WARNING', async () => {
      queries.slots.set(slotId, { ...queries.slots.get(slotId)!, currentRentalId: 'rental-1' });
      const disabled = await service.setSlotEnabled(SUPER_ADMIN, slotId, false);
      expect(disabled.status).toBe('UNAVAILABLE');
      expect(audit.entries.at(-1)).toMatchObject({
        severity: 'WARNING',
        metadata: { currentRentalId: 'rental-1' },
      });
    });

    it('bật/tắt lặp lại cùng trạng thái thì trả về như cũ, không ghi audit', async () => {
      const same = await service.setSlotEnabled(SUPER_ADMIN, slotId, true);
      expect(same.status).toBe('AVAILABLE');
      expect(audit.entries).toHaveLength(0);
    });

    it('không bật trực tiếp slot đã xóa mềm (DISABLED)', async () => {
      queries.slots.set(slotId, { ...queries.slots.get(slotId)!, status: 'DISABLED' });
      await rejectsWith(service.setSlotEnabled(SUPER_ADMIN, slotId, true), 'VALIDATION_ERROR');
      expect(queries.slots.get(slotId)!.status).toBe('DISABLED');
    });

    it('test_FR_MCH_18_ops_reenables_auto_maintenance_slot — slot tự tắt vì lỗi liên tiếp được bật lại', async () => {
      queries.slots.set(slotId, { ...queries.slots.get(slotId)!, status: 'MAINTENANCE' });
      await service.setSlotEnabled(SUPER_ADMIN, slotId, true, 'Đã kiểm tra bơm');
      expect(queries.slots.get(slotId)!.status).toBe('AVAILABLE');
    });

    it('không bật slot khi máy chứa nó đã DISABLED', async () => {
      await service.setSlotEnabled(SUPER_ADMIN, slotId, false);
      queries.setMode(machineId, 'DISABLED');
      await rejectsWith(service.setSlotEnabled(SUPER_ADMIN, slotId, true), 'VALIDATION_ERROR');
    });

    it('từ chối ghi khi slot đã bị thao tác khác đổi (khóa lạc quan theo version)', async () => {
      const original = queries.findSlotById.bind(queries);
      // Giả lập: đọc được version cũ, nhưng trong DB slot đã bị ghi đè sang version mới.
      queries.findSlotById = async (id: string) => {
        const slot = await original(id);
        return slot ? { ...slot, version: slot.version - 1 } : null;
      };
      await rejectsWith(service.setSlotEnabled(SUPER_ADMIN, slotId, false), 'VALIDATION_ERROR');
      expect(queries.slots.get(slotId)!.status).toBe('AVAILABLE');
    });

    it('không xóa mềm slot đang có hợp đồng thuê', async () => {
      queries.slots.set(slotId, { ...queries.slots.get(slotId)!, currentRentalId: 'rental-1' });
      await rejectsWith(service.softDeleteSlot(SUPER_ADMIN, slotId), 'SLOT_OCCUPIED');
      expect(queries.slots.get(slotId)!.status).toBe('AVAILABLE');
    });
  });

  describe('FR-SLT-19 — slot trống cho Brand Admin', () => {
    const page = { page: 1, pageSize: 20 };
    let machineA: string;
    let machineB: string;
    let locA: string;

    beforeEach(async () => {
      locA = (await service.createLocation({ code: 'LOC_A', name: 'Địa điểm A' })).id;
      const locB = (await service.createLocation({ code: 'LOC_B', name: 'Địa điểm B' })).id;
      machineA = (
        await service.createMachine(SUPER_ADMIN, {
          locationId: locA,
          serialNumber: 'MA',
          displayName: 'Máy A',
          slotCount: 2,
        })
      ).id;
      machineB = (
        await service.createMachine(SUPER_ADMIN, {
          locationId: locB,
          serialNumber: 'MB',
          displayName: 'Máy B',
          slotCount: 2,
        })
      ).id;
    });

    it('trả đúng hình dạng AvailableSlot, không lộ thông tin hợp đồng (BR-012)', async () => {
      const { items, total } = await service.listAvailableSlots(page);
      expect(total).toBe(4);
      expect(Object.keys(items[0]!).sort()).toEqual(
        [
          'graceFeePerDay',
          'interestLevel',
          'latitude',
          'locationId',
          'locationName',
          'longitude',
          'machineDisplayName',
          'machineId',
          'machineSlotCount',
          'monthlyRentPrice',
          'slotId',
          'slotNumber',
        ].sort(),
      );
    });

    it('slot chưa có giá niêm yết không xuất hiện (FR-SLT-19 AC3)', async () => {
      const [first] = await service.listSlotsByMachine(machineA);
      queries.slots.set(first!.id, { ...queries.slots.get(first!.id)!, monthlyRentPrice: null });
      const { items, total } = await service.listAvailableSlots(page);
      expect(total).toBe(3);
      expect(items.some((s) => s.slotId === first!.id)).toBe(false);
    });

    it('lọc theo máy và địa điểm', async () => {
      const byMachine = await service.listAvailableSlots({ ...page, machineId: machineB });
      expect(byMachine.items.every((s) => s.machineId === machineB)).toBe(true);
      expect(byMachine.total).toBe(2);

      const byLocation = await service.listAvailableSlots({ ...page, locationId: locA });
      expect(byLocation.items.every((s) => s.locationId === locA)).toBe(true);
    });

    it('loại slot đang thuê, slot của máy DISABLED và địa điểm INACTIVE', async () => {
      const [first] = await service.listSlotsByMachine(machineA);
      queries.slots.set(first!.id, { ...queries.slots.get(first!.id)!, currentRentalId: 'r-1' });
      expect((await service.listAvailableSlots(page)).total).toBe(3);

      queries.setMode(machineB, 'DISABLED');
      expect((await service.listAvailableSlots(page)).total).toBe(1);

      await service.softDeleteLocation(locA);
      expect((await service.listAvailableSlots(page)).total).toBe(0);
    });
  });

  describe('Phân quyền và xác thực lại ở tầng controller', () => {
    it('slot trống dùng quyền rental.request của Brand Admin, không phải machine.manage', () => {
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS, AvailableSlotsController)).toEqual([
        'rental.request',
      ]);
    });

    it('đổi chế độ máy và hiệu chuẩn slot cần X-Reauth-Token (FR-AUTH-09)', () => {
      expect(Reflect.getMetadata(REQUIRES_REAUTH, MachinesController.prototype.setMode)).toBe(true);
      expect(Reflect.getMetadata(REQUIRES_REAUTH, SlotsController.prototype.updateConfig)).toBe(
        true,
      );
    });

    it('test_FR_MNT_17_force_emergency_maintenance — chỉ một đường ép bảo trì: PUT /machines/{id}/mode, quyền machine.operate (ADR-0017)', () => {
      expect(
        Reflect.getMetadata(REQUIRED_PERMISSIONS, MachinesController.prototype.setMode),
      ).toEqual(['machine.operate']);
      expect('forceMaintenance' in MachinesController.prototype).toBe(false);
    });

    it('tách quyền đọc máy (machine.view) cho Operations Staff, giữ machine.manage cho quản trị và khóa MQTT (Task 2)', () => {
      // 1. Class-level vẫn gác bằng machine.manage cho các thao tác quản lý (đăng ký máy, xoay khóa MQTT, cập nhật máy)
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS, MachinesController)).toEqual([
        'machine.manage',
      ]);
      expect(
        Reflect.getMetadata(REQUIRED_PERMISSIONS, MachinesController.prototype.create),
      ).toBeUndefined();
      expect(
        Reflect.getMetadata(REQUIRED_PERMISSIONS, MachinesController.prototype.issueCredential),
      ).toBeUndefined();
      expect(
        Reflect.getMetadata(REQUIRED_PERMISSIONS, MachinesController.prototype.revokeCredential),
      ).toBeUndefined();

      // 2. Các endpoint đọc danh sách và chi tiết máy được tách cho machine.view để Ops xem được
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS, MachinesController.prototype.list)).toEqual([
        'machine.view',
      ]);
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS, MachinesController.prototype.get)).toEqual([
        'machine.view',
      ]);
      expect(
        Reflect.getMetadata(REQUIRED_PERMISSIONS, MachinesController.prototype.listSlots),
      ).toEqual(['machine.view']);
      expect(
        Reflect.getMetadata(REQUIRED_PERMISSIONS, MachinesController.prototype.listStatusHistory),
      ).toEqual(['machine.view']);

      // 3. Đọc địa điểm và slot cũng cho phép machine.view để Ops tải trang máy không bị 403
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS, LocationsController)).toEqual([
        'machine.manage',
      ]);
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS, LocationsController.prototype.list)).toEqual(
        ['machine.view'],
      );
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS, LocationsController.prototype.get)).toEqual([
        'machine.view',
      ]);
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS, SlotsController.prototype.get)).toEqual([
        'machine.view',
      ]);
    });
  });

  describe('FR-MCH-09 — máy DRAINING hiện số việc còn phải phục vụ (ADR-0015, ADR-0017)', () => {
    let machineId: string;

    beforeEach(async () => {
      const loc = await service.createLocation({ code: 'LOC_MNT', name: 'Điểm bảo trì' });
      const mch = await service.createMachine(SUPER_ADMIN, {
        locationId: loc.id,
        serialNumber: 'M_DRAIN_01',
        displayName: 'Máy Draining Test',
        slotCount: 2,
      });
      machineId = mch.id;
    });

    it('test_FR_MNT_05_read_only_draining — getMachine chỉ đọc, không tự chuyển MAINTENANCE', async () => {
      queries.setMode(machineId, 'DRAINING');
      queries.pendingOrdersByMachine.set(machineId, 2);
      const draining = await service.getMachine(machineId);
      expect(draining.operatingMode).toBe('DRAINING');
      expect(draining.drainingOrdersCount).toBe(2);

      // Hết việc: lời gọi đọc vẫn để nguyên DRAINING — tự chuyển MAINTENANCE là việc của DSP.
      queries.pendingOrdersByMachine.set(machineId, 0);
      const refreshed = await service.getMachine(machineId);
      expect(refreshed.operatingMode).toBe('DRAINING');
      expect(refreshed.drainingOrdersCount).toBe(0);
    });

    it('test_FR_MCH_09_display_operating_mode — listMachines hiển thị drainingOrdersCount', async () => {
      queries.setMode(machineId, 'DRAINING');
      queries.pendingOrdersByMachine.set(machineId, 5);

      const { items } = await service.listMachines({ page: 1, pageSize: 10 });
      const found = items.find((m) => m.id === machineId);
      expect(found?.operatingMode).toBe('DRAINING');
      expect(found?.drainingOrdersCount).toBe(5);
    });

    it('máy không DRAINING thì không có drainingOrdersCount', async () => {
      queries.pendingOrdersByMachine.set(machineId, 3);
      expect((await service.getMachine(machineId)).drainingOrdersCount).toBeUndefined();
    });
  });
});
