/**
 * Truy vấn cơ sở dữ liệu của module MCH (Machine, Slot, Location).
 * Sử dụng Kysely với schema kiểu tĩnh (ADR-0003).
 */

import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import type {
  CredentialStatus,
  MachineConnectionStatus,
  MachineOperatingMode,
  SlotStatus,
} from '../../shared/db/types.generated.js';
import { REVENUE_ORDER_STATUSES } from '../../shared/rentals/index.js';
import {
  HOLDING_RENTAL_STATUSES,
  OCCUPYING_RENTAL_STATUSES,
  machineScopedById,
  machineScopedLocation,
  type MachineScope,
} from '../../shared/scoping/index.js';
import type { SlotOrderCount } from './interest-level.js';

type Executor = Kysely<DB>;

/** Quyền xử lý phiếu bảo trì — cùng mã với `MAINTENANCE_HANDLE` của MNT (MCH không import MNT). */
const MAINTENANCE_PERMISSION = 'maintenance.handle';

/** Máy đến hạn kiểm tra định kỳ (FR-MNT-19). */
export interface PeriodicDueMachine {
  readonly id: string;
  readonly displayName: string;
  readonly serialNumber: string;
  readonly dueAt: Date;
  /** Nhân viên phụ trách; null khi chưa gán hoặc người đó không còn xử lý được phiếu bảo trì. */
  readonly staffId: string | null;
}

export interface LocationRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly address: string | null;
  readonly timezone: string;
  /** Tọa độ trên bản đồ; cùng null khi chưa có (FR-SLT-62). */
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly status: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface LocationFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly status?: string | undefined;
  /** Nhân sự chỉ thấy địa điểm có máy mình phụ trách (ADR-0070). */
  readonly scope?: MachineScope | undefined;
}

export interface MachineRecord {
  readonly id: string;
  readonly locationId: string;
  readonly serialNumber: string;
  readonly displayName: string;
  readonly status: MachineConnectionStatus;
  readonly operatingMode: MachineOperatingMode;
  readonly lastSeenAt: Date | null;
  readonly firmwareVersion: string | null;
  readonly configurationVersion: number;
  readonly simulatorEnabled: boolean;
  /** Nhãn camera an ninh quay máy (ADR-0032, FR-MCH-20). */
  readonly cameraLabel: string | null;
  /** Lúc báo gỡ máy và lý do; cùng null khi máy còn hoạt động (FR-SLT-59). */
  readonly decommissionedAt: Date | null;
  readonly decommissionReason: string | null;
  /** Người phụ trách máy (ADR-0066 mục 1). */
  readonly operationsStaffId: string | null;
  readonly inventoryStaffId: string | null;
  /** Tên hai người phụ trách — chỉ trang chi tiết máy đọc (findMachineById). */
  readonly operationsStaffName?: string | null;
  readonly inventoryStaffName?: string | null;
  readonly periodicMaintenanceIntervalDays: number;
  readonly nextPeriodicMaintenanceAt: Date;
  readonly lastPeriodicMaintenanceAt: Date | null;
  readonly slotCount: number;
  readonly drainingOrdersCount?: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface MachineFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly locationId?: string | undefined;
  readonly status?: MachineConnectionStatus | undefined;
  readonly operatingMode?: MachineOperatingMode | undefined;
  /** Nhân sự chỉ thấy máy mình phụ trách (ADR-0070). */
  readonly scope?: MachineScope | undefined;
}

export interface MachineSlotRecord {
  readonly adminEnabled?: boolean;
  readonly id: string;
  readonly machineId: string;
  readonly slotNumber: number;
  readonly activeBottleId: string | null;
  readonly calibratedDosageMl: number | null;
  readonly actuatorRunMs: number | null;
  readonly lowStockThresholdMl: number | null;
  readonly estimatedRemainingMl: number;
  readonly estimatedRemainingSprays: number;
  readonly status: SlotStatus;
  readonly version: number;
  readonly currentRentalId: string | null;
  /** Giá thuê niêm yết mỗi tháng (FR-SLT-32). NULL = chưa mở cho thuê. */
  readonly monthlyRentPrice: string | null;
  /** Phí lưu kho ân hạn mỗi ngày (ADR-0037). */
  readonly graceFeePerDay: string;
  /** Slot bị khóa vì bình bị rút (FR-MCH-21, ADR-0062); null khi không khóa. */
  readonly bottleCheckRequiredAt?: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface AvailableSlotFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly machineId?: string | undefined;
  readonly locationId?: string | undefined;
}

export interface AvailableSlotRecord {
  readonly slotId: string;
  readonly slotNumber: number;
  readonly machineId: string;
  readonly machineDisplayName: string;
  /** Số slot chưa xóa của máy — màn thuê vẽ đủ dãy ô (FR-SLT-19). */
  readonly machineSlotCount: number;
  readonly locationId: string;
  readonly locationName: string;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly monthlyRentPrice: string;
  readonly graceFeePerDay: string;
}

export interface MachineStatusHistoryFilter {
  readonly page: number;
  readonly pageSize: number;
}

export interface MachineStatusHistoryRecord {
  readonly id: string;
  readonly fromConnectionStatus: MachineConnectionStatus | null;
  readonly toConnectionStatus: MachineConnectionStatus | null;
  readonly fromOperatingMode: MachineOperatingMode | null;
  readonly toOperatingMode: MachineOperatingMode | null;
  readonly reason: string | null;
  readonly source: string;
  readonly changedBy: string | null;
  readonly occurredAt: Date;
}

/**
 * Metadata credential của máy. KHÔNG có trường bí mật: `public_key_or_secret_hash` không bao giờ
 * rời khỏi lớp truy vấn (NFR-SEC-05).
 */
export interface DeviceCredentialRecord {
  readonly id: string;
  readonly machineId: string;
  readonly credentialIdentifier: string;
  readonly status: CredentialStatus;
  readonly issuedAt: Date;
  readonly expiresAt: Date | null;
  readonly revokedAt: Date | null;
  readonly lastAuthenticatedAt: Date | null;
}

/**
 * Hóa đơn làm slot KHÔNG còn trống để chào thuê (FR-SLT-19 AC2): bốn trạng thái chiếm dụng cộng
 * DRAFT — đang giữ chỗ chờ thanh toán, hoặc đã thanh toán chờ nạp hàng (ADR-0006). Cùng tập với
 * `excl_slot_rental_overlap`.
 */
const RENTAL_BLOCKING_STATUSES = ['DRAFT', ...OCCUPYING_RENTAL_STATUSES] as const;

@Injectable()
export class MchQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  // =========================================================================
  // 1. LOCATIONS
  // =========================================================================

  async listLocations(filter: LocationFilter): Promise<{ items: LocationRecord[]; total: number }> {
    let query = this.db
      .selectFrom('locations')
      .where(machineScopedLocation(filter.scope ?? { kind: 'UNRESTRICTED' }, 'locations.id'));
    if (filter.status) {
      query = query.where('status', '=', filter.status);
    }

    const countRow = await query
      .select((eb) => eb.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow();

    const rows = await query
      .selectAll()
      .orderBy('created_at', 'desc')
      .limit(filter.pageSize)
      .offset((filter.page - 1) * filter.pageSize)
      .execute();

    return {
      items: rows.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        address: r.address,
        timezone: r.timezone,
        latitude: r.latitude === null ? null : Number(r.latitude),
        longitude: r.longitude === null ? null : Number(r.longitude),
        status: r.status,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
      total: Number(countRow.total),
    };
  }

  async findLocationById(id: string): Promise<LocationRecord | null> {
    const row = await this.db
      .selectFrom('locations')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();

    if (!row) return null;
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      address: row.address,
      timezone: row.timezone,
      latitude: row.latitude === null ? null : Number(row.latitude),
      longitude: row.longitude === null ? null : Number(row.longitude),
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async findLocationByCode(code: string): Promise<LocationRecord | null> {
    const row = await this.db
      .selectFrom('locations')
      .selectAll()
      .where('code', '=', code)
      .executeTakeFirst();

    if (!row) return null;
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      address: row.address,
      timezone: row.timezone,
      latitude: row.latitude === null ? null : Number(row.latitude),
      longitude: row.longitude === null ? null : Number(row.longitude),
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async createLocation(data: {
    code: string;
    name: string;
    address?: string | null;
    timezone?: string;
    latitude?: number | null;
    longitude?: number | null;
  }): Promise<LocationRecord> {
    const row = await this.db
      .insertInto('locations')
      .values({
        code: data.code,
        name: data.name,
        address: data.address ?? null,
        timezone: data.timezone ?? 'Asia/Ho_Chi_Minh',
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        status: 'ACTIVE',
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    return {
      id: row.id,
      code: row.code,
      name: row.name,
      address: row.address,
      timezone: row.timezone,
      latitude: row.latitude === null ? null : Number(row.latitude),
      longitude: row.longitude === null ? null : Number(row.longitude),
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async updateLocation(
    id: string,
    data: {
      name?: string;
      address?: string | null;
      timezone?: string;
      latitude?: number | null;
      longitude?: number | null;
      status?: string;
    },
  ): Promise<LocationRecord | null> {
    const row = await this.db
      .updateTable('locations')
      .set({
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.address !== undefined ? { address: data.address } : {}),
        ...(data.timezone !== undefined ? { timezone: data.timezone } : {}),
        ...(data.latitude !== undefined ? { latitude: data.latitude } : {}),
        ...(data.longitude !== undefined ? { longitude: data.longitude } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst();

    if (!row) return null;
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      address: row.address,
      timezone: row.timezone,
      latitude: row.latitude === null ? null : Number(row.latitude),
      longitude: row.longitude === null ? null : Number(row.longitude),
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  // =========================================================================
  // 2. MACHINES
  // =========================================================================

  async listMachines(filter: MachineFilter): Promise<{ items: MachineRecord[]; total: number }> {
    let query = this.db
      .selectFrom('machines as m')
      .where(machineScopedById(filter.scope ?? { kind: 'UNRESTRICTED' }, 'm.id'));
    if (filter.locationId) {
      query = query.where('m.location_id', '=', filter.locationId);
    }
    if (filter.status) {
      query = query.where('m.status', '=', filter.status);
    }
    if (filter.operatingMode) {
      query = query.where('m.operating_mode', '=', filter.operatingMode);
    }

    const countRow = await query
      .select((eb) => eb.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow();

    const rows = await query
      .selectAll('m')
      .select((eb) =>
        eb
          .selectFrom('machine_slots as s')
          .whereRef('s.machine_id', '=', 'm.id')
          .select((subEb) => subEb.fn.countAll<string>().as('slot_count'))
          .as('slot_count'),
      )
      .orderBy('m.created_at', 'desc')
      .limit(filter.pageSize)
      .offset((filter.page - 1) * filter.pageSize)
      .execute();

    return {
      items: rows.map((r) => ({
        id: r.id,
        locationId: r.location_id,
        serialNumber: r.serial_number,
        displayName: r.display_name,
        status: r.status,
        operatingMode: r.operating_mode,
        lastSeenAt: r.last_seen_at,
        firmwareVersion: r.firmware_version,
        configurationVersion: r.configuration_version,
        simulatorEnabled: r.simulator_enabled,
        cameraLabel: r.camera_label,
        decommissionedAt: r.decommissioned_at,
        decommissionReason: r.decommission_reason,
        operationsStaffId: r.operations_staff_id,
        inventoryStaffId: r.inventory_staff_id,
        periodicMaintenanceIntervalDays: r.periodic_maintenance_interval_days,
        nextPeriodicMaintenanceAt: r.next_periodic_maintenance_at,
        lastPeriodicMaintenanceAt: r.last_periodic_maintenance_at,
        slotCount: Number(r.slot_count ?? 0),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
      total: Number(countRow.total),
    };
  }

  async findMachineById(id: string): Promise<MachineRecord | null> {
    const row = await this.db
      .selectFrom('machines as m')
      .selectAll('m')
      .select((eb) =>
        eb
          .selectFrom('machine_slots as s')
          .whereRef('s.machine_id', '=', 'm.id')
          .select((subEb) => subEb.fn.countAll<string>().as('slot_count'))
          .as('slot_count'),
      )
      .select((eb) => [
        eb
          .selectFrom('users as ou')
          .whereRef('ou.id', '=', 'm.operations_staff_id')
          .select('ou.full_name')
          .as('operations_staff_name'),
        eb
          .selectFrom('users as iu')
          .whereRef('iu.id', '=', 'm.inventory_staff_id')
          .select('iu.full_name')
          .as('inventory_staff_name'),
      ])
      .where('m.id', '=', id)
      .executeTakeFirst();

    if (!row) return null;
    return {
      id: row.id,
      locationId: row.location_id,
      serialNumber: row.serial_number,
      displayName: row.display_name,
      status: row.status,
      operatingMode: row.operating_mode,
      lastSeenAt: row.last_seen_at,
      firmwareVersion: row.firmware_version,
      configurationVersion: row.configuration_version,
      simulatorEnabled: row.simulator_enabled,
      cameraLabel: row.camera_label,
      decommissionedAt: row.decommissioned_at,
      decommissionReason: row.decommission_reason,
      operationsStaffId: row.operations_staff_id,
      inventoryStaffId: row.inventory_staff_id,
      operationsStaffName: row.operations_staff_name ?? null,
      inventoryStaffName: row.inventory_staff_name ?? null,
      periodicMaintenanceIntervalDays: row.periodic_maintenance_interval_days,
      nextPeriodicMaintenanceAt: row.next_periodic_maintenance_at,
      lastPeriodicMaintenanceAt: row.last_periodic_maintenance_at,
      slotCount: Number(row.slot_count ?? 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async findMachineBySerialNumber(serialNumber: string): Promise<MachineRecord | null> {
    const row = await this.db
      .selectFrom('machines')
      .selectAll()
      .where('serial_number', '=', serialNumber)
      .executeTakeFirst();

    if (!row) return null;
    return {
      id: row.id,
      locationId: row.location_id,
      serialNumber: row.serial_number,
      displayName: row.display_name,
      status: row.status,
      operatingMode: row.operating_mode,
      lastSeenAt: row.last_seen_at,
      firmwareVersion: row.firmware_version,
      configurationVersion: row.configuration_version,
      simulatorEnabled: row.simulator_enabled,
      cameraLabel: row.camera_label,
      decommissionedAt: row.decommissioned_at,
      decommissionReason: row.decommission_reason,
      operationsStaffId: row.operations_staff_id,
      inventoryStaffId: row.inventory_staff_id,
      periodicMaintenanceIntervalDays: row.periodic_maintenance_interval_days,
      nextPeriodicMaintenanceAt: row.next_periodic_maintenance_at,
      lastPeriodicMaintenanceAt: row.last_periodic_maintenance_at,
      slotCount: 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /**
   * Tạo máy và tự động tạo N slot ban đầu trong một transaction.
   */
  async createMachineWithSlots(data: {
    locationId: string;
    serialNumber: string;
    displayName: string;
    slotCount: number;
  }): Promise<MachineRecord> {
    return this.db.transaction().execute(async (trx) => {
      const machine = await trx
        .insertInto('machines')
        .values({
          location_id: data.locationId,
          serial_number: data.serialNumber,
          display_name: data.displayName,
          status: 'OFFLINE',
          operating_mode: 'NORMAL',
          simulator_enabled: false,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      // Sinh slotCount slots
      for (let i = 1; i <= data.slotCount; i++) {
        await trx
          .insertInto('machine_slots')
          .values({
            machine_id: machine.id,
            slot_number: i,
            status: 'AVAILABLE',
            estimated_remaining_ml: '0',
            estimated_remaining_sprays: 0,
          })
          .execute();
      }

      return {
        id: machine.id,
        locationId: machine.location_id,
        serialNumber: machine.serial_number,
        displayName: machine.display_name,
        status: machine.status,
        operatingMode: machine.operating_mode,
        lastSeenAt: machine.last_seen_at,
        firmwareVersion: machine.firmware_version,
        configurationVersion: machine.configuration_version,
        simulatorEnabled: machine.simulator_enabled,
        cameraLabel: machine.camera_label,
        decommissionedAt: machine.decommissioned_at,
        decommissionReason: machine.decommission_reason,
        operationsStaffId: machine.operations_staff_id,
        inventoryStaffId: machine.inventory_staff_id,
        periodicMaintenanceIntervalDays: machine.periodic_maintenance_interval_days,
        nextPeriodicMaintenanceAt: machine.next_periodic_maintenance_at,
        lastPeriodicMaintenanceAt: machine.last_periodic_maintenance_at,
        slotCount: data.slotCount,
        createdAt: machine.created_at,
        updatedAt: machine.updated_at,
      };
    });
  }

  async updateMachine(
    id: string,
    data: {
      displayName?: string;
      locationId?: string;
    },
  ): Promise<MachineRecord | null> {
    const row = await this.db
      .updateTable('machines')
      .set({
        ...(data.displayName !== undefined ? { display_name: data.displayName } : {}),
        ...(data.locationId !== undefined ? { location_id: data.locationId } : {}),
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst();

    if (!row) return null;
    return this.findMachineById(id);
  }

  /** FR-MCH-20: ghi nhãn camera; trả nhãn cũ để ghi AuditLog, `undefined` nếu không có máy. */
  async setCameraLabel(
    id: string,
    label: string | null,
  ): Promise<{ before: string | null } | undefined> {
    return this.db.transaction().execute(async (tx) => {
      const current = await tx
        .selectFrom('machines')
        .select('camera_label')
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!current) return undefined;
      await tx
        .updateTable('machines')
        .set({ camera_label: label, updated_at: new Date() })
        .where('id', '=', id)
        .execute();
      return { before: current.camera_label };
    });
  }

  /** FR-MNT-02, FR-MNT-18: tài khoản nền tảng đang hoạt động có quyền xử lý phiếu bảo trì. */
  async isMaintenanceStaff(userId: string, executor: Executor = this.db): Promise<boolean> {
    const row = await executor
      .selectFrom('users as u')
      .select('u.id')
      .where('u.id', '=', userId)
      .where(isMaintenanceStaff('u'))
      .executeTakeFirst();
    return row !== undefined;
  }

  /**
   * Đặt lịch kiểm tra định kỳ (FR-MNT-18). `nextDueAt = null` là giữ mốc hiện tại. Xóa mốc đã nhắc để
   * người phụ trách được báo lại nếu máy sắp đến hạn theo lịch mới.
   */
  async setPeriodicMaintenance(
    id: string,
    input: { intervalDays: number; nextDueAt: Date | null },
  ): Promise<{ before: { intervalDays: number; nextDueAt: string } } | undefined> {
    return this.db.transaction().execute(async (tx) => {
      const current = await tx
        .selectFrom('machines')
        .select(['periodic_maintenance_interval_days', 'next_periodic_maintenance_at'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!current) return undefined;

      const nextDueAt = input.nextDueAt ?? current.next_periodic_maintenance_at;
      await tx
        .updateTable('machines')
        .set({
          periodic_maintenance_interval_days: input.intervalDays,
          next_periodic_maintenance_at: nextDueAt,
          last_periodic_reminder_for: null,
          updated_at: new Date(),
        })
        .where('id', '=', id)
        .execute();

      return {
        before: {
          intervalDays: current.periodic_maintenance_interval_days,
          nextDueAt: current.next_periodic_maintenance_at.toISOString(),
        },
      };
    });
  }

  /** Máy đến hạn trước `horizon` mà mốc đó chưa được nhắc (FR-MNT-19). Bỏ qua máy DISABLED. */
  async listPeriodicDueMachineIds(horizon: Date): Promise<string[]> {
    const rows = await this.db
      .selectFrom('machines as m')
      .select('m.id')
      .where(periodicDue(horizon))
      .execute();
    return rows.map((r) => r.id);
  }

  /** Khóa máy và kiểm lại dưới khóa; `null` khi job khác vừa nhắc xong hoặc máy không còn đến hạn. */
  async lockPeriodicDueMachine(
    id: string,
    horizon: Date,
    tx: Executor,
  ): Promise<PeriodicDueMachine | null> {
    const row = await tx
      .selectFrom('machines as m')
      .select([
        'm.id',
        'm.display_name',
        'm.serial_number',
        'm.next_periodic_maintenance_at',
        'm.operations_staff_id',
      ])
      .where('m.id', '=', id)
      .where(periodicDue(horizon))
      .forUpdate()
      .executeTakeFirst();
    if (!row) return null;
    const staffId = row.operations_staff_id;
    return {
      id: row.id,
      displayName: row.display_name,
      serialNumber: row.serial_number,
      dueAt: row.next_periodic_maintenance_at,
      staffId: staffId && (await this.isMaintenanceStaff(staffId, tx)) ? staffId : null,
    };
  }

  /**
   * Chép mốc ngay trong CSDL: `timestamptz` chính xác tới micro giây, còn `Date` chỉ tới mili giây. Đi
   * vòng qua JS thì hai mốc không bao giờ bằng nhau và job nhắc lại ở mọi nhịp.
   */
  async markPeriodicReminded(id: string, tx: Executor): Promise<void> {
    await tx
      .updateTable('machines')
      .set((eb) => ({ last_periodic_reminder_for: eb.ref('next_periodic_maintenance_at') }))
      .where('id', '=', id)
      .execute();
  }

  /** Kiểm tra định kỳ đạt PASS: mốc tiếp theo tính từ lúc hoàn thành (FR-MNT-18). */
  async recordPeriodicDone(id: string, at: Date, tx: Executor): Promise<void> {
    await tx
      .updateTable('machines')
      .set({
        last_periodic_maintenance_at: at,
        next_periodic_maintenance_at: sql<Date>`${at}::timestamptz
          + make_interval(days => periodic_maintenance_interval_days)`,
        last_periodic_reminder_for: null,
        updated_at: at,
      })
      .where('id', '=', id)
      .execute();
  }

  transaction<T>(work: (tx: Transaction<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(work);
  }

  /** Khóa dòng máy, đọc chế độ và phiếu đang giữ máy trong bảo trì. */
  async lockMachineMode(
    id: string,
    tx: Executor,
  ): Promise<{
    readonly operatingMode: MachineOperatingMode;
    readonly maintenanceTicketId: string | null;
    readonly decommissionedAt: Date | null;
  } | null> {
    const row = await tx
      .selectFrom('machines')
      .select(['operating_mode', 'maintenance_ticket_id', 'decommissioned_at'])
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    return row
      ? {
          operatingMode: row.operating_mode,
          maintenanceTicketId: row.maintenance_ticket_id,
          decommissionedAt: row.decommissioned_at,
        }
      : null;
  }

  /**
   * Khóa máy, đổi chế độ và ghi lịch sử nguồn OPERATOR (FR-MCH-13). Khóa cùng dòng `machines` mà ORD
   * khóa khi tạo đơn, nên không đơn nào chen vào giữa lúc đổi chế độ (ADR-0015).
   *
   * Luôn ghi lại phiếu đang giữ máy trong bảo trì, kể cả khi chế độ không đổi: người vận hành đổi chế
   * độ thì phiếu cũ không còn được tự đưa máy về NORMAL (ADR-0037 mục 1.1, ADR-0050).
   *
   * @param next chế độ đích, tính từ chế độ hiện tại đọc SAU khi khóa
   * @param change.at lấy từ CLOCK sau khi khóa dòng máy, cùng đồng hồ với mốc PASS (FR-MNT-12)
   * @param change.ticketId phiếu đưa máy từ NORMAL vào bảo trì; null với mọi đường khác
   * @returns chế độ trước và sau, hoặc `null` nếu không có máy. Trùng nhau là không đổi gì.
   */
  async changeMode(
    id: string,
    next: (current: MachineOperatingMode) => MachineOperatingMode,
    change: {
      readonly reason: string | null;
      readonly actorId: string;
      readonly at: Date;
      readonly ticketId: string | null;
    },
    tx: Executor,
  ): Promise<{ before: MachineOperatingMode; after: MachineOperatingMode } | null> {
    const current = await this.lockMachineMode(id, tx);
    if (!current) return null;
    const before = current.operatingMode;
    const after = next(before);
    if (before === after && current.maintenanceTicketId === change.ticketId) {
      return { before, after };
    }

    await tx
      .updateTable('machines')
      .set({
        operating_mode: after,
        maintenance_ticket_id: change.ticketId,
        updated_at: change.at,
      })
      .where('id', '=', id)
      .execute();
    if (before === after) return { before, after };

    await tx
      .insertInto('machine_status_histories')
      .values({
        machine_id: id,
        from_operating_mode: before,
        to_operating_mode: after,
        reason: change.reason,
        source: 'OPERATOR',
        changed_by: change.actorId,
        occurred_at: change.at,
      })
      .execute();
    return { before, after };
  }

  /** Khóa nhiều máy theo thứ tự UUID, để hai thao tác trên cùng hai máy không chờ chéo nhau. */
  async lockMachines(
    ids: readonly string[],
    tx: Executor,
  ): Promise<{ id: string; displayName: string; decommissionedAt: Date | null }[]> {
    const rows = await tx
      .selectFrom('machines')
      .select(['id', 'display_name', 'decommissioned_at'])
      .where('id', 'in', [...ids])
      .orderBy('id')
      .forUpdate()
      .execute();
    return rows.map((r) => ({
      id: r.id,
      displayName: r.display_name,
      decommissionedAt: r.decommissioned_at,
    }));
  }

  /** FR-SLT-59: ghi lúc báo gỡ. Máy phải đã rời NORMAL (`chk_machine_decommissioned_not_normal`). */
  async markDecommissioned(id: string, reason: string, at: Date, tx: Executor): Promise<void> {
    await tx
      .updateTable('machines')
      .set({ decommissioned_at: at, decommission_reason: reason, updated_at: at })
      .where('id', '=', id)
      .execute();
  }

  /**
   * FR-MCH-09: việc máy DRAINING còn phải phục vụ — cùng điều kiện "cạn việc" mà DSP dùng để tự
   * chuyển MAINTENANCE: đơn chờ thanh toán, đơn chờ lượt và lệnh xịt khách hàng còn hiệu lực.
   */
  async countPendingOrdersAndCommands(machineId: string): Promise<number> {
    const row = await this.db
      .selectNoFrom((eb) => [
        eb
          .selectFrom('orders')
          .where('machine_id', '=', machineId)
          .where('status', 'in', ['CREATED', 'PENDING_PAYMENT', 'PAID'])
          .select((e) => e.fn.countAll<string>().as('n'))
          .as('orders'),
        eb
          .selectFrom('dispense_commands')
          .where('machine_id', '=', machineId)
          .where('command_type', '=', 'CUSTOMER')
          .where('status', 'in', ['CREATED', 'SENT', 'ACKNOWLEDGED'])
          .select((e) => e.fn.countAll<string>().as('n'))
          .as('commands'),
      ])
      .executeTakeFirstOrThrow();
    return Number(row.orders) + Number(row.commands);
  }

  /** Thương hiệu đang thuê slot trên máy — nhận thông báo máy vào bảo trì (FR-MNT-07). */
  async listBrandsOnMachine(machineId: string, executor: Executor): Promise<string[]> {
    const rows = await executor
      .selectFrom('slot_rentals as sr')
      .innerJoin('machine_slots as ms', 'ms.id', 'sr.slot_id')
      .select('sr.brand_id')
      .distinct()
      .where('ms.machine_id', '=', machineId)
      .where('sr.status', 'in', [...HOLDING_RENTAL_STATUSES])
      .execute();
    return rows.map((r) => r.brand_id);
  }

  // =========================================================================
  // 3. MACHINE SLOTS
  // =========================================================================

  async listSlotsByMachineId(machineId: string): Promise<MachineSlotRecord[]> {
    const rows = await this.db
      .selectFrom('machine_slots as s')
      .selectAll('s')
      .select((eb) =>
        eb
          .selectFrom('slot_rentals as r')
          .whereRef('r.slot_id', '=', 's.id')
          .where((q) =>
            q.or([
              q('r.status', 'in', OCCUPYING_RENTAL_STATUSES),
              q.and([q('r.status', '=', 'DRAFT'), q('r.paid_at', 'is not', null)]),
            ]),
          )
          .select('r.id')
          .limit(1)
          .as('current_rental_id'),
      )
      .where('s.machine_id', '=', machineId)
      .orderBy('s.slot_number', 'asc')
      .execute();

    return rows.map((r) => this.mapSlotRecord(r));
  }

  async findSlotById(id: string, executor: Executor = this.db): Promise<MachineSlotRecord | null> {
    const row = await executor
      .selectFrom('machine_slots as s')
      .selectAll('s')
      .select((eb) =>
        eb
          .selectFrom('slot_rentals as r')
          .whereRef('r.slot_id', '=', 's.id')
          .where((q) =>
            q.or([
              q('r.status', 'in', OCCUPYING_RENTAL_STATUSES),
              q.and([q('r.status', '=', 'DRAFT'), q('r.paid_at', 'is not', null)]),
            ]),
          )
          .select('r.id')
          .limit(1)
          .as('current_rental_id'),
      )
      .where('s.id', '=', id)
      .executeTakeFirst();

    if (!row) return null;
    return this.mapSlotRecord(row);
  }

  /**
   * Slot trống chào thuê (FR-SLT-19): đã có giá niêm yết, không có hóa đơn DRAFT/ACTIVE/EXPIRING/
   * GRACE/LIQUIDATED, slot chưa bị xóa, máy chưa DISABLED, địa điểm còn ACTIVE. Chỉ trả vị trí và
   * giá niêm yết — KHÔNG kèm dữ liệu thương hiệu từng thuê (BR-012).
   *
   * KHÔNG lọc `machine_slots.status = 'AVAILABLE'`: slot chỉ AVAILABLE khi đã có hóa đơn hiệu lực
   * và chai đang lắp (FR-MCH-16), tức là đúng những slot KHÔNG còn trống — lọc theo cột đó làm danh
   * sách luôn rỗng trên dữ liệu thật (ADR-0006, "Việc còn lại" mục 2). `DISABLED` là slot đã xóa.
   */
  async listAvailableSlots(
    filter: AvailableSlotFilter,
  ): Promise<{ items: AvailableSlotRecord[]; total: number }> {
    let base = this.db
      .selectFrom('machine_slots as s')
      .innerJoin('machines as m', 'm.id', 's.machine_id')
      .innerJoin('locations as l', 'l.id', 'm.location_id')
      .where('s.status', '<>', 'DISABLED')
      .where('s.admin_enabled', '=', true)
      .where('s.status', '<>', 'MAINTENANCE')
      .where('s.monthly_rent_price', 'is not', null)
      .where('m.operating_mode', '<>', 'DISABLED')
      .where('m.decommissioned_at', 'is', null)
      .where('l.status', '=', 'ACTIVE')
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('slot_rentals as r')
              .select('r.id')
              .whereRef('r.slot_id', '=', 's.id')
              .where('r.status', 'in', RENTAL_BLOCKING_STATUSES),
          ),
        ),
      );
    if (filter.machineId) base = base.where('m.id', '=', filter.machineId);
    if (filter.locationId) base = base.where('l.id', '=', filter.locationId);

    const countRow = await base
      .select((eb) => eb.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow();

    const rows = await base
      .select([
        's.id as slot_id',
        's.slot_number',
        'm.id as machine_id',
        'm.display_name as machine_display_name',
        (eb) =>
          eb
            .selectFrom('machine_slots as ms')
            .select((sub) => sub.fn.countAll<string>().as('n'))
            .whereRef('ms.machine_id', '=', 'm.id')
            .where('ms.status', '<>', 'DISABLED')
            .as('machine_slot_count'),
        'l.id as location_id',
        'l.name as location_name',
        'l.latitude',
        'l.longitude',
        's.monthly_rent_price',
        's.grace_fee_per_day',
      ])
      .orderBy('l.name', 'asc')
      .orderBy('m.display_name', 'asc')
      .orderBy('s.slot_number', 'asc')
      .limit(filter.pageSize)
      .offset((filter.page - 1) * filter.pageSize)
      .execute();

    return {
      items: rows.map((r) => ({
        slotId: r.slot_id,
        slotNumber: r.slot_number,
        machineId: r.machine_id,
        machineDisplayName: r.machine_display_name,
        machineSlotCount: Number(r.machine_slot_count),
        locationId: r.location_id,
        locationName: r.location_name,
        latitude: r.latitude === null ? null : Number(r.latitude),
        longitude: r.longitude === null ? null : Number(r.longitude),
        // Câu WHERE đã loại slot chưa có giá.
        monthlyRentPrice: r.monthly_rent_price as string,
        graceFeePerDay: r.grace_fee_per_day,
      })),
      total: Number(countRow.total),
    };
  }

  /**
   * FR-SLT-62: số đơn từ trước tới nay của mọi slot đang có giá niêm yết, kể cả slot đang thuê. Cùng tập đơn
   * với doanh thu, gồm cả đơn của hàng đã thanh lý. Chỉ dùng để chia mức, không bao giờ trả ra ngoài.
   */
  async slotOrderCounts(): Promise<SlotOrderCount[]> {
    const rows = await this.db
      .selectFrom('orders as o')
      .innerJoin('machine_slots as s', 's.id', 'o.slot_id')
      .innerJoin('machines as m', 'm.id', 's.machine_id')
      .select(['o.slot_id', sql<string>`count(*)`.as('orders')])
      .where(sql<boolean>`o.status = any(${sql.val(REVENUE_ORDER_STATUSES)}::order_status[])`)
      .where('o.paid_at', 'is not', null)
      .where('s.monthly_rent_price', 'is not', null)
      .where('s.status', '<>', 'DISABLED')
      .where('m.decommissioned_at', 'is', null)
      .groupBy('o.slot_id')
      .execute();
    return rows.map((r) => ({ slotId: r.slot_id, orders: Number(r.orders) }));
  }

  /** Phiên bản hợp đồng khung hiện hành — mức quan tâm chỉ hiện từ v2.0 (ADR-0037 mục 7). */
  async currentAgreementVersion(): Promise<string | null> {
    const row = await this.db
      .selectFrom('agreement_versions')
      .select('version')
      .where('is_current', '=', true)
      .executeTakeFirst();
    return row?.version ?? null;
  }

  async updateSlotConfig(
    id: string,
    data: {
      calibratedDosageMl?: number | null;
      actuatorRunMs?: number | null;
      lowStockThresholdMl?: number | null;
    },
    executor: Executor = this.db,
  ): Promise<MachineSlotRecord | null> {
    const row = await executor
      .updateTable('machine_slots')
      .set({
        ...(data.calibratedDosageMl !== undefined
          ? {
              calibrated_dosage_ml:
                data.calibratedDosageMl !== null ? String(data.calibratedDosageMl) : null,
            }
          : {}),
        ...(data.actuatorRunMs !== undefined ? { actuator_run_ms: data.actuatorRunMs } : {}),
        // Đổi liều thì quy lại số lượt từ lượng còn lại; không tính lại lịch sử (ADR-0019 mục 2).
        ...(data.calibratedDosageMl
          ? {
              estimated_remaining_sprays: sql<number>`floor(estimated_remaining_ml / ${String(data.calibratedDosageMl)}::numeric)::int`,
            }
          : {}),
        ...(data.lowStockThresholdMl !== undefined
          ? {
              low_stock_threshold_ml:
                data.lowStockThresholdMl !== null ? String(data.lowStockThresholdMl) : null,
            }
          : {}),
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst();

    if (!row) return null;
    return this.findSlotById(id, executor);
  }

  /** Cùng khóa dòng máy với ORD/DSP để thời gian không đổi giữa lượt khách. */
  hasActiveDispenseWork(machineId: string, executor: Executor): Promise<boolean> {
    return machineHasActiveDispenseWork(machineId, executor);
  }

  /**
   * Đổi trạng thái slot với khóa lạc quan: chỉ ghi khi `version` còn đúng giá trị đã đọc, để hai
   * thao tác đồng thời không ghi đè nhau. Trả null khi slot không còn hoặc đã bị đổi trước đó.
   */
  async updateSlotStatus(
    id: string,
    status: SlotStatus,
    expectedVersion: number,
    adminEnabled?: boolean,
  ): Promise<MachineSlotRecord | null> {
    const row = await this.db
      .updateTable('machine_slots')
      .set((eb) => ({
        status,
        ...(adminEnabled === undefined ? {} : { admin_enabled: adminEnabled }),
        version: eb('version', '+', 1),
        updated_at: new Date(),
      }))
      .where('id', '=', id)
      .where('version', '=', expectedVersion)
      .returningAll()
      .executeTakeFirst();

    if (!row) return null;
    return this.findSlotById(id);
  }

  // =========================================================================
  // 4. LỊCH SỬ TRẠNG THÁI MÁY (FR-MCH-13)
  // =========================================================================

  async listStatusHistory(
    machineId: string,
    filter: MachineStatusHistoryFilter,
  ): Promise<{ items: MachineStatusHistoryRecord[]; total: number }> {
    const base = this.db.selectFrom('machine_status_histories').where('machine_id', '=', machineId);

    const countRow = await base
      .select((eb) => eb.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow();

    // Thứ tự phụ theo id để phân trang ổn định khi nhiều hàng trùng occurred_at.
    const rows = await base
      .selectAll()
      .orderBy('occurred_at', 'desc')
      .orderBy('id', 'desc')
      .limit(filter.pageSize)
      .offset((filter.page - 1) * filter.pageSize)
      .execute();

    return {
      items: rows.map((r) => ({
        id: r.id,
        fromConnectionStatus: r.from_connection_status,
        toConnectionStatus: r.to_connection_status,
        fromOperatingMode: r.from_operating_mode,
        toOperatingMode: r.to_operating_mode,
        reason: r.reason,
        source: r.source,
        changedBy: r.changed_by,
        occurredAt: r.occurred_at,
      })),
      total: Number(countRow.total),
    };
  }

  // =========================================================================
  // 5. CREDENTIAL THIẾT BỊ (FR-MCH-02, NFR-SEC-05, NFR-SEC-07)
  // =========================================================================

  async findCredentialByMachineId(machineId: string): Promise<DeviceCredentialRecord | null> {
    const row = await this.db
      .selectFrom('device_credentials')
      .select([
        'id',
        'machine_id',
        'credential_identifier',
        'status',
        'issued_at',
        'expires_at',
        'revoked_at',
        'last_authenticated_at',
      ])
      .where('machine_id', '=', machineId)
      .executeTakeFirst();

    if (!row) return null;
    return toCredentialRecord(row);
  }

  /**
   * Cấp hoặc cấp lại credential.
   *
   * `device_credentials.machine_id` là UNIQUE (schema.sql §9), nên cấp lại KHÔNG chèn hàng thứ hai:
   * bộ cũ bị ghi đè tại chỗ, tức thu hồi và cấp mới là một thao tác nguyên tử (FR-MCH-02).
   * Chỉ nhận vào bản băm — bí mật gốc không đi qua lớp này.
   */
  async upsertCredential(data: {
    machineId: string;
    credentialIdentifier: string;
    secretHash: string;
  }): Promise<DeviceCredentialRecord> {
    const row = await this.db
      .insertInto('device_credentials')
      .values({
        machine_id: data.machineId,
        credential_identifier: data.credentialIdentifier,
        public_key_or_secret_hash: data.secretHash,
        status: 'ACTIVE',
        issued_at: new Date(),
      })
      .onConflict((oc) =>
        oc.column('machine_id').doUpdateSet({
          credential_identifier: data.credentialIdentifier,
          public_key_or_secret_hash: data.secretHash,
          status: 'ACTIVE',
          issued_at: new Date(),
          revoked_at: null,
          last_authenticated_at: null,
        }),
      )
      .returning([
        'id',
        'machine_id',
        'credential_identifier',
        'status',
        'issued_at',
        'expires_at',
        'revoked_at',
        'last_authenticated_at',
      ])
      .executeTakeFirstOrThrow();

    return toCredentialRecord(row);
  }

  async revokeCredential(machineId: string): Promise<DeviceCredentialRecord | null> {
    const row = await this.db
      .updateTable('device_credentials')
      .set({ status: 'REVOKED', revoked_at: new Date() })
      .where('machine_id', '=', machineId)
      .returning([
        'id',
        'machine_id',
        'credential_identifier',
        'status',
        'issued_at',
        'expires_at',
        'revoked_at',
        'last_authenticated_at',
      ])
      .executeTakeFirst();

    if (!row) return null;
    return toCredentialRecord(row);
  }

  private mapSlotRecord(r: {
    admin_enabled?: boolean;
    id: string;
    machine_id: string;
    slot_number: number;
    active_bottle_id: string | null;
    calibrated_dosage_ml: string | number | null;
    actuator_run_ms: number | null;
    low_stock_threshold_ml: string | number | null;
    estimated_remaining_ml: string | number;
    estimated_remaining_sprays: number;
    status: SlotStatus;
    version: number;
    current_rental_id?: string | null;
    monthly_rent_price: string | null;
    grace_fee_per_day: string;
    bottle_check_required_at?: Date | null;
    created_at: Date;
    updated_at: Date;
  }): MachineSlotRecord {
    return {
      id: r.id,
      machineId: r.machine_id,
      slotNumber: r.slot_number,
      adminEnabled: r.admin_enabled ?? true,
      activeBottleId: r.active_bottle_id,
      calibratedDosageMl: r.calibrated_dosage_ml !== null ? Number(r.calibrated_dosage_ml) : null,
      actuatorRunMs: r.actuator_run_ms,
      lowStockThresholdMl:
        r.low_stock_threshold_ml !== null ? Number(r.low_stock_threshold_ml) : null,
      estimatedRemainingMl: Number(r.estimated_remaining_ml),
      estimatedRemainingSprays: r.estimated_remaining_sprays,
      status: r.status,
      version: r.version,
      currentRentalId: r.current_rental_id ?? null,
      monthlyRentPrice: r.monthly_rent_price,
      graceFeePerDay: r.grace_fee_per_day,
      bottleCheckRequiredAt: r.bottle_check_required_at ?? null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  // =========================================================================
  // KHÓA SLOT KHI RÚT BÌNH (FR-MCH-21, ADR-0062 mục 1)
  // =========================================================================

  /**
   * Khóa slot đang có chai khi máy báo không có bình, trừ khi slot đang có phiếu nạp mở. Chỉ một câu
   * UPDATE có điều kiện nên hai bản tin tới cùng lúc không khóa hai lần.
   *
   * @returns slot vừa bị khóa, hoặc `null` nếu không khóa (không có chai, đã khóa, đang nạp)
   */
  async lockSlotForMissingBottle(
    slotId: string,
    at: Date,
    executor: Executor,
  ): Promise<{ machineId: string; slotNumber: number; activeBottleId: string } | null> {
    const row = await executor
      .updateTable('machine_slots as s')
      .set({ bottle_check_required_at: at })
      .where('s.id', '=', slotId)
      .where('s.active_bottle_id', 'is not', null)
      .where('s.bottle_check_required_at', 'is', null)
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom('refill_sessions as rs')
              .select('rs.id')
              .whereRef('rs.slot_id', '=', 's.id')
              .where('rs.status', '=', 'STARTED'),
          ),
        ),
      )
      .returning(['s.machine_id', 's.slot_number', 's.active_bottle_id'])
      .executeTakeFirst();
    if (!row?.active_bottle_id) return null;
    return {
      machineId: row.machine_id,
      slotNumber: row.slot_number,
      activeBottleId: row.active_bottle_id,
    };
  }

  /** Máy ở chế độ bảo trì hoặc có phiếu bảo trì đang làm: rút bình là việc của người sửa, không cảnh báo. */
  async machineUnderRepair(machineId: string, executor: Executor): Promise<boolean> {
    const row = await executor
      .selectFrom('machines as m')
      .select((eb) => [
        'm.operating_mode',
        eb
          .exists(
            eb
              .selectFrom('maintenance_tickets as t')
              .select('t.id')
              .whereRef('t.machine_id', '=', 'm.id')
              .where('t.status', '=', 'IN_PROGRESS'),
          )
          .as('repairing'),
      ])
      .where('m.id', '=', machineId)
      .executeTakeFirst();
    return row?.operating_mode === 'MAINTENANCE' || Boolean(row?.repairing);
  }

  /** Thương hiệu của hóa đơn đang bán trên slot — người nhận cảnh báo của đúng slot đó (BR-012). */
  async sellingBrandOfSlot(slotId: string, executor: Executor): Promise<string | null> {
    const row = await executor
      .selectFrom('slot_rentals')
      .select('brand_id')
      .where('slot_id', '=', slotId)
      .where('status', 'in', ['ACTIVE', 'EXPIRING', 'GRACE'])
      .executeTakeFirst();
    return row?.brand_id ?? null;
  }

  /** Khóa dòng slot kèm mã tem của chai đang lắp, để mở khóa bằng mã tem. */
  async lockSlotForBottleCheck(
    slotId: string,
    executor: Executor,
  ): Promise<{
    machineId: string;
    slotNumber: number;
    bottleCheckRequiredAt: Date | null;
    activeBottleId: string | null;
    sealCode: string | null;
    brandId: string | null;
  } | null> {
    const slot = await executor
      .selectFrom('machine_slots')
      .select(['machine_id', 'slot_number', 'bottle_check_required_at', 'active_bottle_id'])
      .where('id', '=', slotId)
      .forUpdate()
      .executeTakeFirst();
    if (!slot) return null;
    const bottle = slot.active_bottle_id
      ? await executor
          .selectFrom('bottles')
          .select(['seal_code', 'brand_id'])
          .where('id', '=', slot.active_bottle_id)
          .executeTakeFirst()
      : undefined;
    return {
      machineId: slot.machine_id,
      slotNumber: slot.slot_number,
      bottleCheckRequiredAt: slot.bottle_check_required_at,
      activeBottleId: slot.active_bottle_id,
      sealCode: bottle?.seal_code ?? null,
      brandId: bottle?.brand_id ?? null,
    };
  }

  async clearBottleCheck(slotId: string, executor: Executor): Promise<void> {
    await executor
      .updateTable('machine_slots')
      .set({ bottle_check_required_at: null })
      .where('id', '=', slotId)
      .execute();
  }

  /** FR-MNT-12: máy còn phiếu chưa xong — chưa đóng và chưa đạt PASS, ở bất kỳ trạng thái nào. */
  async hasUnfinishedPostTest(machineId: string, executor: Executor = this.db): Promise<boolean> {
    const row = await executor
      .selectFrom('maintenance_tickets')
      .select('id')
      .where('machine_id', '=', machineId)
      .where('status', '<>', 'CLOSED')
      .where('post_test_result', 'is distinct from', 'PASS')
      .limit(1)
      .executeTakeFirst();
    return row !== undefined;
  }

  /** Phiếu đã đạt checklist PASS (ADR-0042). */
  async isTicketPassed(ticketId: string, executor: Executor): Promise<boolean> {
    const row = await executor
      .selectFrom('maintenance_tickets')
      .select('id')
      .where('id', '=', ticketId)
      .where('post_test_result', '=', 'PASS')
      .executeTakeFirst();
    return row !== undefined;
  }

  /**
   * FR-MNT-12 (ADR-0037 mục 1.3): từ lần về NORMAL gần nhất, máy đã vào MAINTENANCE mà chưa có phiếu nào
   * đạt PASS sau lần vào MAINTENANCE gần nhất. Xét theo lịch sử chế độ nên đi vòng qua DISABLED vẫn bị
   * chặn; máy mới chỉ DRAINING thì không cần PASS.
   */
  async lacksPassSinceMaintenance(machineId: string, executor: Executor): Promise<boolean> {
    const { rows } = await sql<{ lacks: boolean }>`
      SELECT h.entered IS NOT NULL
             AND (h.restored IS NULL OR h.entered > h.restored)
             AND NOT EXISTS (
               SELECT 1 FROM maintenance_tickets t
                WHERE t.machine_id = ${machineId}
                  AND t.post_test_result = 'PASS'
                  AND t.post_tested_at > h.entered
             ) AS lacks
        FROM (
          SELECT max(occurred_at) FILTER (WHERE to_operating_mode = 'MAINTENANCE') AS entered,
                 max(occurred_at) FILTER (WHERE to_operating_mode = 'NORMAL')      AS restored
            FROM machine_status_histories
           WHERE machine_id = ${machineId}
        ) h`.execute(executor);
    return rows[0]?.lacks === true;
  }
}

/** Người xử lý được phiếu bảo trì: tài khoản nền tảng đang hoạt động, có quyền qua bất kỳ vai trò nào. */
function isMaintenanceStaff(alias: string) {
  const u = sql.ref(alias);
  return sql<boolean>`(${u}.status = 'ACTIVE' AND ${u}.brand_id IS NULL AND EXISTS (
    SELECT 1
      FROM user_roles ur
      JOIN role_permissions rp ON rp.role_id = ur.role_id
      JOIN permissions p ON p.id = rp.permission_id
     WHERE ur.user_id = ${u}.id AND p.code = ${MAINTENANCE_PERMISSION}
  ))`;
}

/** Điều kiện "máy `m` đến hạn kiểm tra định kỳ và chưa nhắc cho mốc này". */
function periodicDue(horizon: Date) {
  return sql<boolean>`(m.operating_mode <> 'DISABLED'
    AND m.decommissioned_at IS NULL
    AND m.next_periodic_maintenance_at <= ${horizon}
    AND m.last_periodic_reminder_for IS DISTINCT FROM m.next_periodic_maintenance_at)`;
}

function toCredentialRecord(row: {
  id: string;
  machine_id: string;
  credential_identifier: string;
  status: CredentialStatus;
  issued_at: Date;
  expires_at: Date | null;
  revoked_at: Date | null;
  last_authenticated_at: Date | null;
}): DeviceCredentialRecord {
  return {
    id: row.id,
    machineId: row.machine_id,
    credentialIdentifier: row.credential_identifier,
    status: row.status,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    lastAuthenticatedAt: row.last_authenticated_at,
  };
}

/**
 * Máy đang có lượt dở: đơn chưa xịt xong hoặc lệnh còn hiệu lực trên thiết bị.
 *
 * Lệnh `UNKNOWN` KHÔNG tính (FR-DSP-19): nó chỉ thành `UNKNOWN` sau khi đã quá hạn bấm và hạn phản hồi,
 * còn đơn của nó giữ `DISPENSE_REQUESTED` chờ kiểm tra thủ công, có khi nhiều ngày. Vì vậy đơn
 * `DISPENSE_REQUESTED` xét qua lệnh của nó, không xét qua trạng thái đơn.
 */
export async function machineHasActiveDispenseWork(
  machineId: string,
  executor: Executor,
): Promise<boolean> {
  const order = await executor
    .selectFrom('orders')
    .select('id')
    .where('machine_id', '=', machineId)
    .where('status', 'in', ['CREATED', 'PENDING_PAYMENT', 'PAID'])
    .executeTakeFirst();
  if (order) return true;
  const command = await executor
    .selectFrom('dispense_commands')
    .select('id')
    .where('machine_id', '=', machineId)
    .where('status', 'in', ['CREATED', 'SENT', 'ACKNOWLEDGED'])
    .executeTakeFirst();
  return command !== undefined;
}
