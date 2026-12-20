/**
 * Nghiệp vụ quản lý Máy, Slot và Địa điểm (module MCH).
 * Tuân thủ quy ước kiến trúc ADR-0003, ràng buộc BR-003, BR-012 và FR-MCH-01..17.
 */

import { createHash, randomBytes } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { Schema } from '@scentstation/contracts';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import type { Kysely } from 'kysely';
import { AuditService } from '../../shared/audit/index.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import type { DB } from '../../shared/db/index.js';
import { AppError, invalidField } from '../../shared/errors/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import {
  agreementMajor,
  INTEREST_MIN_AGREEMENT_MAJOR,
  interestLevels,
  type InterestLevel,
} from './interest-level.js';
import {
  MchQueries,
  type AvailableSlotFilter,
  type AvailableSlotRecord,
  type DeviceCredentialRecord,
  type MachineStatusHistoryFilter,
  type MachineStatusHistoryRecord,
  type LocationFilter,
  type LocationRecord,
  type MachineFilter,
  type MachineRecord,
  type MachineSlotRecord,
  type PeriodicDueMachine,
} from './mch.queries.js';

export type LocationDto = Schema<'Location'>;
// openapi có `default` cho timezone nên kiểu sinh ra đánh dấu bắt buộc; service tự điền mặc định.
export type LocationCreateInput = Omit<Schema<'LocationCreate'>, 'timezone'> & {
  timezone?: string | undefined;
};
export type MachineDto = Schema<'Machine'>;
export type MachineCreateInput = Schema<'MachineCreate'>;
export type MachineSlotDto = Schema<'MachineSlot'>;
export type AvailableSlotDto = Schema<'AvailableSlot'>;
export type SlotConfigUpdateInput = Schema<'SlotConfigUpdate'>;
export type MachineModeUpdateInput = Schema<'MachineModeUpdate'>;
export type MachineStatusHistoryEntryDto = Schema<'MachineStatusHistoryEntry'>;
export type DeviceCredentialDto = Schema<'DeviceCredential'>;
export type DeviceCredentialIssuedDto = Schema<'DeviceCredentialIssued'>;

type Audit = Pick<AuditService, 'log'>;

function toLocationDto(r: LocationRecord): LocationDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    address: r.address,
    timezone: r.timezone,
    latitude: r.latitude,
    longitude: r.longitude,
    status: r.status as 'ACTIVE' | 'INACTIVE',
  };
}

function toMachineDto(r: MachineRecord): MachineDto {
  return {
    id: r.id,
    locationId: r.locationId,
    serialNumber: r.serialNumber,
    displayName: r.displayName,
    status: r.status,
    operatingMode: r.operatingMode,
    lastSeenAt: r.lastSeenAt ? r.lastSeenAt.toISOString() : null,
    firmwareVersion: r.firmwareVersion,
    configurationVersion: r.configurationVersion,
    slotCount: r.slotCount,
    cameraLabel: r.cameraLabel,
    decommissionedAt: r.decommissionedAt?.toISOString() ?? null,
    decommissionReason: r.decommissionReason as MachineDto['decommissionReason'],
    operationsStaffId: r.operationsStaffId,
    inventoryStaffId: r.inventoryStaffId,
    ...(r.operationsStaffName !== undefined
      ? {
          operationsStaffName: r.operationsStaffName,
          inventoryStaffName: r.inventoryStaffName ?? null,
        }
      : {}),
    // Tên cũ, giữ cho client đọc trước ADR-0066 (cùng giá trị với operationsStaffId).
    periodicMaintenanceStaffId: r.operationsStaffId,
    periodicMaintenanceIntervalDays: r.periodicMaintenanceIntervalDays,
    nextPeriodicMaintenanceAt: r.nextPeriodicMaintenanceAt.toISOString(),
    lastPeriodicMaintenanceAt: r.lastPeriodicMaintenanceAt?.toISOString() ?? null,
    ...(r.drainingOrdersCount !== undefined ? { drainingOrdersCount: r.drainingOrdersCount } : {}),
  };
}

export function toSlotDto(r: MachineSlotRecord): MachineSlotDto {
  return {
    id: r.id,
    adminEnabled: r.adminEnabled ?? true,
    machineId: r.machineId,
    slotNumber: r.slotNumber,
    status: r.adminEnabled === false && r.status === 'AVAILABLE' ? 'UNAVAILABLE' : r.status,
    calibratedDosageMl: r.calibratedDosageMl,
    actuatorRunMs: r.actuatorRunMs,
    lowStockThresholdMl: r.lowStockThresholdMl,
    estimatedRemainingMl: r.estimatedRemainingMl,
    estimatedRemainingSprays: r.estimatedRemainingSprays,
    activeBottleId: r.activeBottleId,
    currentRentalId: r.currentRentalId,
    monthlyRentPrice: r.monthlyRentPrice,
    graceFeePerDay: r.graceFeePerDay,
    bottleCheckRequiredAt: r.bottleCheckRequiredAt?.toISOString() ?? null,
  };
}

function toAvailableSlotDto(
  r: AvailableSlotRecord,
  interestLevel: InterestLevel | null,
): AvailableSlotDto {
  return {
    slotId: r.slotId,
    machineId: r.machineId,
    machineDisplayName: r.machineDisplayName,
    slotNumber: r.slotNumber,
    machineSlotCount: r.machineSlotCount,
    locationId: r.locationId,
    locationName: r.locationName,
    latitude: r.latitude,
    longitude: r.longitude,
    interestLevel,
    monthlyRentPrice: r.monthlyRentPrice,
    graceFeePerDay: r.graceFeePerDay,
  };
}

/** Giá trị `source` hợp lệ theo openapi.yaml (MachineStatusHistoryEntry.source). */
const HISTORY_SOURCES = ['HEARTBEAT', 'OPERATOR', 'SYSTEM'] as const;
type HistorySource = (typeof HISTORY_SOURCES)[number];

/**
 * `machine_status_histories.source` là `varchar(30)` nên CSDL không chặn giá trị lạ, trong khi
 * contract chỉ nhận ba giá trị. Bản ghi cũ từng được ghi bằng `'API'` (sai contract, đã sửa ở
 * `mch.queries.ts`); quy về `SYSTEM` để endpoint không trả ra giá trị ngoài enum.
 */
function toHistorySource(raw: string): HistorySource {
  return (HISTORY_SOURCES as readonly string[]).includes(raw) ? (raw as HistorySource) : 'SYSTEM';
}

function toStatusHistoryDto(r: MachineStatusHistoryRecord): MachineStatusHistoryEntryDto {
  return {
    id: r.id,
    fromConnectionStatus: r.fromConnectionStatus,
    toConnectionStatus: r.toConnectionStatus,
    fromOperatingMode: r.fromOperatingMode,
    toOperatingMode: r.toOperatingMode,
    reason: r.reason,
    source: toHistorySource(r.source),
    changedBy: r.changedBy,
    occurredAt: r.occurredAt.toISOString(),
  };
}

function toCredentialDto(r: DeviceCredentialRecord): DeviceCredentialDto {
  return {
    id: r.id,
    machineId: r.machineId,
    credentialIdentifier: r.credentialIdentifier,
    status: r.status,
    issuedAt: r.issuedAt.toISOString(),
    expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null,
    lastAuthenticatedAt: r.lastAuthenticatedAt ? r.lastAuthenticatedAt.toISOString() : null,
  };
}

@Injectable()
export class MchService {
  constructor(
    @Inject(MchQueries) private readonly queries: MchQueries,
    @Inject(AuditService) private readonly audit: Audit,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'constraint'>,
  ) {}

  // =========================================================================
  // LOCATIONS
  // =========================================================================

  async listLocations(filter: LocationFilter): Promise<{ items: LocationDto[]; total: number }> {
    const { items, total } = await this.queries.listLocations(filter);
    return { items: items.map(toLocationDto), total };
  }

  async getLocation(id: string): Promise<LocationDto> {
    const record = await this.queries.findLocationById(id);
    if (!record) {
      throw new AppError('NOT_FOUND', 'mch.locationNotFound');
    }
    return toLocationDto(record);
  }

  async createLocation(input: LocationCreateInput): Promise<LocationDto> {
    const existing = await this.queries.findLocationByCode(input.code);
    if (existing) {
      throw new AppError('VALIDATION_ERROR', 'mch.locationCodeTaken', { code: input.code });
    }

    const created = await this.queries.createLocation({
      code: input.code,
      name: input.name,
      address: input.address ?? null,
      timezone: input.timezone ?? 'Asia/Ho_Chi_Minh',
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
    });
    return toLocationDto(created);
  }

  async updateLocation(
    id: string,
    input: Partial<LocationCreateInput> & { status?: string },
  ): Promise<LocationDto> {
    const existing = await this.queries.findLocationById(id);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'mch.locationNotFound');
    }

    const updated = await this.queries.updateLocation(id, {
      name: input.name,
      address: input.address,
      timezone: input.timezone,
      latitude: input.latitude,
      longitude: input.longitude,
      status: input.status,
    });
    if (!updated) {
      throw new AppError('NOT_FOUND', 'mch.locationNotFound');
    }
    return toLocationDto(updated);
  }

  /**
   * Xóa mềm địa điểm: chuyển trạng thái sang INACTIVE.
   */
  async softDeleteLocation(id: string): Promise<LocationDto> {
    const existing = await this.queries.findLocationById(id);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'mch.locationNotFound');
    }

    const updated = await this.queries.updateLocation(id, { status: 'INACTIVE' });
    if (!updated) {
      throw new AppError('NOT_FOUND', 'mch.locationNotFound');
    }
    return toLocationDto(updated);
  }

  // =========================================================================
  // MACHINES
  // =========================================================================

  async listMachines(filter: MachineFilter): Promise<{ items: MachineDto[]; total: number }> {
    const { items, total } = await this.queries.listMachines(filter);
    const enriched = await Promise.all(
      items.map(async (m) => {
        if (m.operatingMode === 'DRAINING') {
          const pendingCount = await this.queries.countPendingOrdersAndCommands(m.id);
          return toMachineDto({ ...m, drainingOrdersCount: pendingCount });
        }
        return toMachineDto(m);
      }),
    );
    return { items: enriched, total };
  }

  async getMachine(id: string): Promise<MachineDto> {
    const record = await this.queries.findMachineById(id);
    if (!record) {
      throw new AppError('NOT_FOUND', 'mch.machineNotFound');
    }

    if (record.operatingMode === 'DRAINING') {
      const pendingCount = await this.queries.countPendingOrdersAndCommands(id);
      return toMachineDto({ ...record, drainingOrdersCount: pendingCount });
    }

    return toMachineDto(record);
  }

  /**
   * Đăng ký máy mới (FR-MCH-01, FR-MCH-04, FR-MCH-05):
   * Gán địa điểm hợp lệ và tự động sinh số slot theo slotCount.
   */
  async createMachine(actor: AuthenticatedUser, input: MachineCreateInput): Promise<MachineDto> {
    const location = await this.queries.findLocationById(input.locationId);
    if (!location || location.status !== 'ACTIVE') {
      throw new AppError('VALIDATION_ERROR', 'mch.locationInactive');
    }

    const existingSerial = await this.queries.findMachineBySerialNumber(input.serialNumber);
    if (existingSerial) {
      throw new AppError('VALIDATION_ERROR', 'mch.serialTaken', {
        serialNumber: input.serialNumber,
      });
    }

    if (input.slotCount <= 0) {
      throw new AppError('VALIDATION_ERROR', 'mch.slotCountPositive');
    }

    const created = await this.queries.createMachineWithSlots({
      locationId: input.locationId,
      serialNumber: input.serialNumber,
      displayName: input.displayName,
      slotCount: input.slotCount,
    });

    return toMachineDto(created);
  }

  /** FR-MCH-20 (ADR-0032 mục 5): nhãn camera an ninh — chuỗi rỗng hay null là xóa nhãn. */
  async setCameraLabel(
    actor: AuthenticatedUser,
    id: string,
    label: string | null,
  ): Promise<MachineDto> {
    const value = label?.trim() || null;
    const changed = await this.queries.setCameraLabel(id, value);
    if (!changed) throw new AppError('NOT_FOUND', 'mch.machineNotFound');
    if (changed.before !== value) {
      await this.audit.log({
        actorType: 'USER',
        actorId: actor.userId,
        action: 'mch.machine.camera_label_changed',
        targetType: 'Machine',
        targetId: id,
        before: { cameraLabel: changed.before },
        after: { cameraLabel: value },
      });
    }
    return this.getMachine(id);
  }

  /**
   * FR-MNT-18: chu kỳ và mốc kiểm tra định kỳ tiếp theo của máy. Người nhận phiếu định kỳ là người vận hành
   * phụ trách máy (ADR-0066 mục 1), đặt qua MachineStaffService.
   */
  async setPeriodicMaintenance(
    actor: AuthenticatedUser,
    id: string,
    input: { intervalDays: number; nextDueAt?: string | null | undefined },
  ): Promise<MachineDto> {
    const changed = await this.queries.setPeriodicMaintenance(id, {
      intervalDays: input.intervalDays,
      nextDueAt: input.nextDueAt ? new Date(input.nextDueAt) : null,
    });
    if (!changed) throw new AppError('NOT_FOUND', 'mch.machineNotFound');

    const machine = await this.getMachine(id);
    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'mch.machine.periodic_maintenance_updated',
      targetType: 'machine',
      targetId: id,
      before: changed.before,
      after: {
        intervalDays: input.intervalDays,
        nextDueAt: machine.nextPeriodicMaintenanceAt,
      },
    });
    return machine;
  }

  /** FR-MNT-02, FR-MNT-18: người được giao phiếu phải là nhân sự nền tảng xử lý được bảo trì. */
  isMaintenanceStaff(userId: string): Promise<boolean> {
    return this.queries.isMaintenanceStaff(userId);
  }

  // Lịch kiểm tra định kỳ — MNT điều phối, MCH giữ dữ liệu trên `machines` (ADR-0037 mục 1.1, QT3).

  listPeriodicDueMachineIds(horizon: Date): Promise<string[]> {
    return this.queries.listPeriodicDueMachineIds(horizon);
  }

  lockPeriodicDueMachine(
    tx: Kysely<DB>,
    id: string,
    horizon: Date,
  ): Promise<PeriodicDueMachine | null> {
    return this.queries.lockPeriodicDueMachine(id, horizon, tx);
  }

  markPeriodicReminded(tx: Kysely<DB>, id: string): Promise<void> {
    return this.queries.markPeriodicReminded(id, tx);
  }

  async updateMachine(
    id: string,
    input: { displayName?: string; locationId?: string },
  ): Promise<MachineDto> {
    const machine = await this.queries.findMachineById(id);
    if (!machine) {
      throw new AppError('NOT_FOUND', 'mch.machineNotFound');
    }

    if (input.locationId) {
      const location = await this.queries.findLocationById(input.locationId);
      if (!location || location.status !== 'ACTIVE') {
        throw new AppError('VALIDATION_ERROR', 'mch.newLocationInactive');
      }
    }

    const updated = await this.queries.updateMachine(id, input);
    if (!updated) {
      throw new AppError('NOT_FOUND', 'mch.machineNotFound');
    }
    return toMachineDto(updated);
  }

  // =========================================================================
  // LỊCH SỬ TRẠNG THÁI MÁY (FR-MCH-13)
  // =========================================================================

  async listStatusHistory(
    machineId: string,
    filter: MachineStatusHistoryFilter,
  ): Promise<{ items: MachineStatusHistoryEntryDto[]; total: number }> {
    const machine = await this.queries.findMachineById(machineId);
    if (!machine) {
      throw new AppError('NOT_FOUND', 'mch.machineNotFound');
    }

    const { items, total } = await this.queries.listStatusHistory(machineId, filter);
    return { items: items.map(toStatusHistoryDto), total };
  }

  // =========================================================================
  // CREDENTIAL THIẾT BỊ (FR-MCH-02, FR-AUTH-11, FR-IOT-08)
  // =========================================================================

  /** Chỉ metadata. Bí mật gốc không tồn tại ở đây để mà lộ (NFR-SEC-05). */
  async getDeviceCredential(machineId: string): Promise<DeviceCredentialDto> {
    await this.requireMachine(machineId);

    const credential = await this.queries.findCredentialByMachineId(machineId);
    if (!credential) {
      throw new AppError('NOT_FOUND', 'mch.credentialNotIssued');
    }
    return toCredentialDto(credential);
  }

  /**
   * Cấp hoặc cấp lại credential MQTT của máy (FR-MCH-02, NFR-SEC-07).
   *
   * Bí mật gốc chỉ tồn tại trong phản hồi này — CSDL chỉ giữ bản băm, nên không có đường lấy lại.
   * Cấp lại ghi đè bộ cũ, tức thu hồi và cấp mới diễn ra trong một thao tác.
   *
   * Định danh giữ nguyên theo số sê-ri: broker dùng nó làm client id, đổi mỗi lần xoay khóa sẽ làm
   * hỏng ACL đang cấu hình. Thứ xoay là bí mật, không phải định danh.
   */
  async issueDeviceCredential(
    actor: AuthenticatedUser,
    machineId: string,
  ): Promise<DeviceCredentialIssuedDto> {
    const machine = await this.requireMachine(machineId);
    const previous = await this.queries.findCredentialByMachineId(machineId);

    const secret = randomBytes(32).toString('base64url');
    const issued = await this.queries.upsertCredential({
      machineId,
      credentialIdentifier: `machine-${machine.serialNumber}`,
      secretHash: createHash('sha256').update(secret).digest('hex'),
    });

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'mch.machine.credential_issued',
      targetType: 'machine',
      targetId: machineId,
      // Xoay khóa làm thiết bị đang chạy mất kết nối cho tới khi nạp bí mật mới.
      severity: 'WARNING',
      before: previous
        ? { status: previous.status, issuedAt: previous.issuedAt.toISOString() }
        : null,
      after: { status: issued.status, issuedAt: issued.issuedAt.toISOString() },
    });

    return { ...toCredentialDto(issued), secret };
  }

  /** Thu hồi credential: broker từ chối kết nối từ thiết bị này ngay sau đó (FR-IOT-08). */
  async revokeDeviceCredential(actor: AuthenticatedUser, machineId: string): Promise<void> {
    await this.requireMachine(machineId);

    const previous = await this.queries.findCredentialByMachineId(machineId);
    const revoked = await this.queries.revokeCredential(machineId);
    if (!revoked) {
      throw new AppError('NOT_FOUND', 'mch.credentialNotIssued');
    }

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'mch.machine.credential_revoked',
      targetType: 'machine',
      targetId: machineId,
      severity: 'HIGH',
      before: previous ? { status: previous.status } : null,
      after: { status: revoked.status },
    });
  }

  private async requireMachine(machineId: string): Promise<MachineRecord> {
    const machine = await this.queries.findMachineById(machineId);
    if (!machine) {
      throw new AppError('NOT_FOUND', 'mch.machineNotFound');
    }
    return machine;
  }

  // =========================================================================
  // MACHINE SLOTS
  // =========================================================================

  async listSlotsByMachine(machineId: string): Promise<MachineSlotDto[]> {
    const machine = await this.queries.findMachineById(machineId);
    if (!machine) {
      throw new AppError('NOT_FOUND', 'mch.machineNotFound');
    }
    const slots = await this.queries.listSlotsByMachineId(machineId);
    return slots.map(toSlotDto);
  }

  async getSlot(id: string): Promise<MachineSlotDto> {
    const slot = await this.queries.findSlotById(id);
    if (!slot) {
      throw new AppError('NOT_FOUND', 'mch.slotNotFound');
    }
    return toSlotDto(slot);
  }

  /**
   * Cấu hình slot (FR-MCH-06, ADR-0045); IOT tự đồng bộ khi nội dung cấu hình thay đổi.
   */
  async updateSlotConfig(
    actor: AuthenticatedUser,
    id: string,
    input: SlotConfigUpdateInput,
  ): Promise<MachineSlotDto> {
    const slot = await this.queries.findSlotById(id);
    if (!slot) {
      throw new AppError('NOT_FOUND', 'mch.slotNotFound');
    }

    if (input.calibratedDosageMl !== undefined && input.calibratedDosageMl <= 0) {
      throw new AppError('VALIDATION_ERROR', 'mch.dosagePositive');
    }
    if (input.lowStockThresholdMl !== undefined && input.lowStockThresholdMl < 0) {
      throw new AppError('VALIDATION_ERROR', 'mch.thresholdNonNegative');
    }

    if (input.actuatorRunMs !== undefined) {
      if (
        input.actuatorRunMs !== null &&
        (!Number.isInteger(input.actuatorRunMs) ||
          input.actuatorRunMs <= 0 ||
          input.actuatorRunMs >= this.config.constraint('ACTUATOR_MAX_MS'))
      ) {
        throw new AppError('VALIDATION_ERROR', 'mch.invalidPumpDuration');
      }
      return this.queries.transaction(async (tx) => {
        const machineMode = await this.queries.lockMachineMode(slot.machineId, tx);
        if (!machineMode) {
          throw new AppError('NOT_FOUND', 'mch.machineNotFound');
        }
        if (machineMode.operatingMode === 'TEST')
          throw new AppError('MACHINE_BUSY', 'mch.testExitFirst');
        const current = await this.queries.findSlotById(id, tx);
        if (!current) throw new AppError('NOT_FOUND', 'mch.slotNotFound');
        if (
          input.actuatorRunMs !== current.actuatorRunMs &&
          (await this.queries.hasActiveDispenseWork(current.machineId, tx))
        ) {
          throw new AppError('MACHINE_BUSY', 'ord.machineBusy');
        }
        return this.saveSlotConfig(actor, current, input, tx);
      });
    }
    return this.saveSlotConfig(actor, slot, input);
  }

  private async saveSlotConfig(
    actor: AuthenticatedUser,
    slot: MachineSlotRecord,
    input: SlotConfigUpdateInput,
    executor?: Kysely<DB>,
  ): Promise<MachineSlotDto> {
    const updated = await this.queries.updateSlotConfig(slot.id, input, executor);
    if (!updated) {
      throw new AppError('NOT_FOUND', 'mch.slotNotFound');
    }

    await this.audit.log(
      {
        actorType: 'USER',
        actorId: actor.userId,
        action: 'mch.slot.config_updated',
        targetType: 'machine_slot',
        targetId: slot.id,
        before: {
          calibratedDosageMl: slot.calibratedDosageMl,
          actuatorRunMs: slot.actuatorRunMs,
          lowStockThresholdMl: slot.lowStockThresholdMl,
        },
        after: {
          calibratedDosageMl: updated.calibratedDosageMl,
          actuatorRunMs: updated.actuatorRunMs,
          lowStockThresholdMl: updated.lowStockThresholdMl,
        },
      },
      executor,
    );
    return toSlotDto(updated);
  }

  /**
   * Bật hoặc tắt slot từ xa (FR-MCH-12, FR-MCH-17).
   *
   * Chuyển giữa AVAILABLE ↔ UNAVAILABLE, và bật lại slot MAINTENANCE — trạng thái slot chỉ có khi hệ
   * thống tự tắt sau CONSECUTIVE_FAIL_ALERT lượt lỗi liên tiếp; Operations Staff bật lại sau khi
   * kiểm tra (FR-MCH-18, ADR-0015). Slot DISABLED (đã xóa mềm) không bật được bằng endpoint này. Gọi
   * lặp lại cùng trạng thái thì trả về như cũ. Tắt slot đang có hợp đồng vẫn cho phép (ops cần xử lý
   * sự cố) nhưng ghi WARNING.
   */
  async setSlotEnabled(
    actor: AuthenticatedUser,
    id: string,
    enabled: boolean,
    reason?: string,
  ): Promise<MachineSlotDto> {
    const slot = await this.queries.findSlotById(id);
    if (!slot) {
      throw new AppError('NOT_FOUND', 'mch.slotNotFound');
    }

    if (enabled) {
      if (slot.status === 'AVAILABLE' && slot.adminEnabled !== false) return toSlotDto(slot);
      if (
        slot.status !== 'AVAILABLE' &&
        slot.status !== 'UNAVAILABLE' &&
        slot.status !== 'MAINTENANCE'
      ) {
        throw invalidField('enabled', 'mch.slotNotDirectlyEnableable', {
          status: translate(DEFAULT_LOCALE, `slotStatus.${slot.status}`),
        });
      }
      const machine = await this.queries.findMachineById(slot.machineId);
      if (!machine || machine.operatingMode === 'DISABLED') {
        throw invalidField('enabled', 'mch.machineDisabledCannotEnableSlot');
      }
    } else if (slot.status === 'DISABLED' || slot.adminEnabled === false) {
      return toSlotDto(slot);
    }

    const newStatus = enabled ? 'AVAILABLE' : 'UNAVAILABLE';
    const updated = await this.queries.updateSlotStatus(slot.id, newStatus, slot.version, enabled);
    if (!updated) throw invalidField('id', 'mch.slotChangedConcurrently');

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: enabled ? 'mch.slot.enabled' : 'mch.slot.disabled',
      targetType: 'machine_slot',
      targetId: id,
      severity: !enabled && slot.currentRentalId ? 'WARNING' : 'INFO',
      before: { status: slot.status, adminEnabled: slot.adminEnabled ?? true },
      after: { status: updated.status, adminEnabled: enabled },
      metadata: { reason: reason ?? null, currentRentalId: slot.currentRentalId },
    });
    return toSlotDto(updated);
  }

  /**
   * Xóa mềm slot: chuyển trạng thái sang DISABLED.
   * Không cho xóa slot đang có hợp đồng thuê (SLOT_OCCUPIED).
   */
  async softDeleteSlot(actor: AuthenticatedUser, id: string): Promise<MachineSlotDto> {
    const slot = await this.queries.findSlotById(id);
    if (!slot) {
      throw new AppError('NOT_FOUND', 'mch.slotNotFound');
    }
    if (slot.currentRentalId) {
      throw new AppError('SLOT_OCCUPIED', 'mch.slotOccupied');
    }
    if (slot.status === 'DISABLED') return toSlotDto(slot);

    const updated = await this.changeSlotStatus(slot, 'DISABLED');

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'mch.slot.deleted',
      targetType: 'machine_slot',
      targetId: id,
      severity: 'WARNING',
      before: { status: slot.status },
      after: { status: updated.status },
    });
    return toSlotDto(updated);
  }

  /**
   * Danh sách slot thuê được trên toàn hệ thống, lọc theo máy/địa điểm (FR-SLT-19).
   */
  async listAvailableSlots(
    filter: AvailableSlotFilter,
  ): Promise<{ items: AvailableSlotDto[]; total: number }> {
    const [{ items, total }, levels] = await Promise.all([
      this.queries.listAvailableSlots(filter),
      this.interestLevels(),
    ]);
    return { items: items.map((s) => toAvailableSlotDto(s, levels.get(s.slotId) ?? null)), total };
  }

  /**
   * FR-SLT-62: mức quan tâm chia trên mọi slot có giá, kể cả slot đang thuê; nơi gọi chỉ được lấy mức của
   * slot còn trống (ngoại lệ có giới hạn của BR-012). Hợp đồng hiện hành trước v2.0 thì tắt.
   */
  private async interestLevels(): Promise<Map<string, InterestLevel>> {
    const version = await this.queries.currentAgreementVersion();
    if (agreementMajor(version) < INTEREST_MIN_AGREEMENT_MAJOR) return new Map();
    return interestLevels(
      await this.queries.slotOrderCounts(),
      this.config.constraint('INTEREST_MIN_RANKED_SLOTS'),
    );
  }

  private async changeSlotStatus(
    slot: MachineSlotRecord,
    status: 'AVAILABLE' | 'UNAVAILABLE' | 'DISABLED',
  ): Promise<MachineSlotRecord> {
    const updated = await this.queries.updateSlotStatus(slot.id, status, slot.version);
    if (!updated) {
      // Slot đã bị một thao tác khác đổi giữa lúc đọc và lúc ghi (khóa lạc quan theo version).
      throw invalidField('id', 'mch.slotChangedConcurrently');
    }
    return updated;
  }
}
