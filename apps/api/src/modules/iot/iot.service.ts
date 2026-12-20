/** Nhận dữ liệu thiết bị vào các bảng IOT đã có; thời gian kết nối dùng đồng hồ server. */
import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { diagnosticSlotAllowed } from '../../shared/device/diagnostic-policy.js';
import { DoorAccessStore } from '../../shared/device/door-access.js';
import { createCommandSigner } from '../../adapters/mqtt/command-signature.js';
import { AppError } from '../../shared/errors/index.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import { DATABASE, type Database } from '../../shared/db/index.js';
import type {
  DB,
  MachineConnectionStatus,
  MachineOperatingMode,
} from '../../shared/db/types.generated.js';
import type { Transaction } from 'kysely';
import { AlrService } from '../alr/index.js';
import { BottleCheckService, machineHasActiveDispenseWork } from '../mch/index.js';
import type { DeviceEvent, DeviceStatus, Heartbeat, Telemetry } from './iot.messages.js';
import { telemetrySlots } from './iot.messages.js';
import { wifiTransition } from './wifi-transition.js';

export interface DeviceConfiguration {
  readonly machineSerial: string;
  readonly payload: {
    schema_version: 1;
    machine_serial: string;
    ts: string;
    configuration_version: number;
    heartbeat_interval_sec: number;
    telemetry_interval_sec: number;
    operating_mode: string;
    press_window_sec: number;
    slot_timing_version: 1;
    door_access?: Record<string, string | number | boolean | null>;
    slots: {
      slot_number: number;
      enabled: boolean;
      diagnostic_enabled: boolean;
      calibrated_dosage_ml: number | null;
      actuator_run_ms: number | null;
    }[];
  };
}

@Injectable()
export class IotService {
  // Chỉ cache nội dung đã publish thành công; version và dữ liệu nguồn vẫn nằm trong DB.
  private readonly published = new Map<string, string>();
  // connection_id trong heartbeat gần nhất của từng máy (mqtt.md §2.1). Chỉ giữ trong bộ nhớ: sau khi
  // backend khởi động lại thì bỏ qua di chúc tới khi có heartbeat, MACHINE_OFFLINE_SEC vẫn bắt được.
  private readonly connections = new Map<string, string>();

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(DoorAccessStore) private readonly doorAccess: DoorAccessStore,
    @Inject(BottleCheckService) private readonly bottleCheck: BottleCheckService,
  ) {}

  async heartbeat(message: Heartbeat): Promise<boolean> {
    return this.db.transaction().execute(async (tx) => {
      const machine = await tx
        .selectFrom('machines')
        .select([
          'id',
          'status',
          'configuration_version',
          'operating_mode',
          'last_seen_at',
          'last_uptime_sec',
        ])
        .where('serial_number', '=', message.machine_serial)
        .forUpdate()
        .executeTakeFirst();
      if (!machine) return false;
      const now = this.clock.now();
      if (message.connection_id) this.connections.set(machine.id, message.connection_id);
      else this.connections.delete(machine.id);
      await tx
        .updateTable('machines')
        .set({
          status: 'ONLINE',
          last_seen_at: now,
          ...(message.uptime_sec === undefined
            ? {}
            : { last_uptime_sec: String(message.uptime_sec) }),
          firmware_version: message.firmware_version,
          updated_at: now,
        })
        .where('id', '=', machine.id)
        .execute();
      if (machine.status !== 'ONLINE') {
        await this.history(tx, machine.id, machine.status, 'ONLINE', now);
        if (machine.last_seen_at)
          await this.connectionEvent(tx, machine.id, 'CONNECTION_RESTORED', now, {
            previous_status: machine.status,
            status: 'ONLINE',
            last_heartbeat_at: machine.last_seen_at.toISOString(),
            heartbeat_gap_sec: Math.max(
              0,
              Math.floor((now.getTime() - machine.last_seen_at.getTime()) / 1000),
            ),
            cause: 'UNKNOWN',
            evidence: 'HEARTBEAT_RECEIVED',
          });
      }
      if (
        message.uptime_sec !== undefined &&
        machine.last_uptime_sec !== null &&
        message.uptime_sec < Number(machine.last_uptime_sec)
      ) {
        await this.connectionEvent(tx, machine.id, 'DEVICE_RESTARTED', now, {
          previous_uptime_sec: Number(machine.last_uptime_sec),
          uptime_sec: message.uptime_sec,
          cause: 'UNKNOWN',
          evidence: 'UPTIME_RESET',
        });
      }
      // Thiết bị lưu version vào flash và bỏ qua bản tin có version ≤ version đang giữ (mqtt.md §7).
      // CSDL tụt version (khôi phục, reset) thì nâng lên bằng thiết bị, để lần đẩy kế tiếp được áp.
      if (message.configuration_version > machine.configuration_version) {
        await tx
          .updateTable('machines')
          .set({ configuration_version: message.configuration_version })
          .where('id', '=', machine.id)
          .execute();
      }
      if (
        message.configuration_version !== machine.configuration_version ||
        message.operating_mode !== deviceOperatingMode(machine.operating_mode)
      ) {
        this.published.delete(machine.id);
      }
      // Chế độ/version trong heartbeat là dữ liệu báo cáo, không được ghi đè cấu hình quản trị.
      return true;
    });
  }

  async telemetry(message: Telemetry): Promise<boolean> {
    return this.db.transaction().execute(async (tx) => {
      const machine = await tx
        .selectFrom('machines')
        .select('id')
        .where('serial_number', '=', message.machine_serial)
        .forUpdate()
        .executeTakeFirst();
      if (!machine) return false;
      const slots = await tx
        .selectFrom('machine_slots')
        .select(['id', 'slot_number'])
        .where('machine_id', '=', machine.id)
        .execute();
      const ids = new Map(slots.map((s) => [s.slot_number, s.id]));
      // Không ghi một phần bản tin khi thiết bị khai báo slot không thuộc máy.
      if (message.slots.some((s) => !ids.has(s.slot_number))) return false;
      const measuredAt = new Date(message.ts);
      const receivedAt = this.clock.now();
      if (message.wifi) {
        const previous = await tx
          .selectFrom('sensor_readings')
          .select(['payload', 'measured_at'])
          .where('machine_id', '=', machine.id)
          .where('reading_type', '=', 'WIFI_STATUS')
          .orderBy('measured_at', 'desc')
          .orderBy('received_at', 'desc')
          .limit(1)
          .executeTakeFirst();
        // Bản tin gửi bù tới muộn không được tạo sự kiện quay lại mạng cũ.
        if (!previous || measuredAt.getTime() > previous.measured_at.getTime()) {
          const type = wifiTransition(previous?.payload, message.wifi);
          if (type) {
            const last = previous?.payload as Record<string, unknown> | null | undefined;
            await this.connectionEvent(tx, machine.id, type, receivedAt, {
              previous_role: last?.role ?? null,
              previous_ssid: last?.ssid ?? null,
              role: message.wifi.role,
              ssid: message.wifi.ssid,
              evidence: 'WIFI_TELEMETRY',
            });
          }
        }
      }
      const readings: {
        machine_id: string;
        slot_id: string | null;
        reading_type: string;
        numeric_value: string | null;
        unit: string | null;
        payload: string;
        measured_at: Date;
        received_at: Date;
      }[] = [];
      const add = (
        type: string,
        slot: string | null,
        value: number | null,
        unit: string | null,
        payload: unknown,
      ) => {
        readings.push({
          machine_id: machine.id,
          slot_id: slot,
          reading_type: type,
          numeric_value: value === null ? null : String(value),
          unit,
          payload: JSON.stringify(payload),
          measured_at: measuredAt,
          received_at: receivedAt,
        });
      };
      add('DOOR_OPEN', null, message.door_open ? 1 : 0, null, { door_open: message.door_open });
      if (message.door_alarm) {
        add('DOOR_ALARM', null, message.door_alarm.buzzer_on ? 1 : 0, null, message.door_alarm);
      }
      for (const door of [1, 2] as const) {
        const open = message.door_alarm?.[`door_${door}_open`];
        const valid =
          message.door_alarm?.sensor_present &&
          message.door_alarm?.inputs_valid !== false &&
          typeof open === 'boolean';
        add(`DOOR_${door}_OPEN`, null, valid ? (open ? 1 : 0) : null, null, {
          door_number: door,
          status: valid ? (open ? 'OPEN' : 'CLOSED') : 'UNKNOWN',
        });
      }
      add('POWER_STATUS', null, null, null, { power_status: message.power_status });
      if (message.wifi)
        add('WIFI_STATUS', null, message.wifi.connected ? 1 : 0, null, message.wifi);
      if (message.driver)
        add(
          'DRIVER_STATUS',
          null,
          message.driver.healthy && !message.driver.hard_timeout ? 1 : 0,
          null,
          message.driver,
        );
      const actuatorSlots = telemetrySlots(message);
      for (const slot of actuatorSlots) {
        const id = ids.get(slot.slot_number)!;
        add('ACTUATOR_STATUS', id, null, null, slot);
        const bottle = slot.bottle_presence ?? {
          state: 'UNKNOWN',
          sample_valid: false,
          sample_age_ms: null,
        };
        add(
          'BOTTLE_PRESENCE',
          id,
          bottle.state === 'PRESENT' ? 1 : bottle.state === 'ABSENT' ? 0 : null,
          null,
          bottle,
        );
        if (slot.estimated_remaining_ml !== undefined) {
          add('ESTIMATED_REMAINING_ML', id, slot.estimated_remaining_ml, 'ml', slot);
        }
      }
      await tx.insertInto('sensor_readings').values(readings).execute();
      // Telemetry không ghi đè tồn kho: số đo và ước tính bán hàng là hai nguồn khác nhau.

      // FR-MCH-21, FR-ALR-19: bình bị rút khỏi slot đang có chai thì khóa slot (ADR-0062 mục 1).
      for (const slot of actuatorSlots) {
        await this.bottleCheck.onBottleReported(tx, {
          machineId: machine.id,
          slotId: ids.get(slot.slot_number)!,
          state: slot.bottle_presence?.state ?? 'UNKNOWN',
          // Đồng hồ máy chủ: đồng hồ bo có thể chưa đồng bộ, mà mốc này hiện cho người vận hành.
          at: receivedAt,
        });
      }
      // FR-ALR-18: cửa vừa mở ngoài phiếu thì cảnh báo ngay (ADR-0038 mục 3).
      if (message.door_open) await this.alr.checkDoorOpened(tx, machine.id, measuredAt);
      // FR-ALR-05: cơ cấu xịt báo lỗi (mqtt.md §3). Lỗi kéo dài qua nhiều bản tin chỉ là một cảnh báo.
      for (const slot of actuatorSlots.filter((s) => s.actuator_status === 'FAULT')) {
        const slotId = ids.get(slot.slot_number)!;
        const params = { slot: slot.slot_number };
        await this.alr.raiseAlert(
          {
            brandId: await this.activeBrandOf(tx, slotId),
            machineId: machine.id,
            slotId,
            type: 'ACTUATOR_FAULT',
            severity: 'HIGH',
            deduplicationKey: `actuator-fault:${slotId}`,
            title: translate(DEFAULT_LOCALE, 'alr.actuatorFaultTitle', params),
            description: translate(DEFAULT_LOCALE, 'alr.actuatorFaultContent', params),
            at: measuredAt,
          },
          tx,
          'IGNORE',
        );
      }
      return true;
    });
  }

  /** Thương hiệu của hóa đơn đang hiệu lực trên slot; null khi slot trống. */
  private async activeBrandOf(tx: Transaction<DB>, slotId: string): Promise<string | null> {
    const row = await tx
      .selectFrom('slot_rentals')
      .select('brand_id')
      .where('slot_id', '=', slotId)
      .where('status', 'in', ['ACTIVE', 'EXPIRING', 'GRACE'])
      .executeTakeFirst();
    return row?.brand_id ?? null;
  }

  async event(message: DeviceEvent): Promise<boolean> {
    const machine = await this.db
      .selectFrom('machines')
      .select('id')
      .where('serial_number', '=', message.machine_serial)
      .executeTakeFirst();
    if (!machine) return false;
    await this.db
      .insertInto('device_events')
      .values({
        machine_id: machine.id,
        device_event_id: message.device_event_id,
        event_type: message.event_type,
        occurred_at: new Date(message.ts),
        received_at: this.clock.now(),
        payload: JSON.stringify(message.payload ?? {}),
      })
      .onConflict((oc) => oc.columns(['machine_id', 'device_event_id']).doNothing())
      .execute();
    return true;
  }

  /**
   * Tin di chúc (mqtt.md §2.1, ADR-0062 mục 8): broker báo kết nối của máy vừa mất mà không có
   * DISCONNECT. Chỉ tin di chúc của đúng kết nối đang gửi heartbeat mới hạ máy xuống OFFLINE — di chúc
   * của kết nối cũ tới muộn không được đè lên kết nối mới.
   *
   * @returns `true` nếu đã chuyển máy sang OFFLINE
   */
  async connectionWill(message: DeviceStatus): Promise<boolean> {
    return this.db.transaction().execute(async (tx) => {
      const machine = await tx
        .selectFrom('machines')
        .select(['id', 'status', 'last_seen_at'])
        .where('serial_number', '=', message.machine_serial)
        .where('simulator_enabled', '=', false)
        .forUpdate()
        .executeTakeFirst();
      if (!machine || machine.status === 'OFFLINE') return false;
      if (this.connections.get(machine.id) !== message.connection_id) return false;
      this.connections.delete(machine.id);
      const now = this.clock.now();
      await this.markOffline(tx, machine, now, {
        ...(machine.last_seen_at
          ? {
              last_heartbeat_at: machine.last_seen_at.toISOString(),
              heartbeat_gap_sec: Math.max(
                0,
                Math.floor((now.getTime() - machine.last_seen_at.getTime()) / 1000),
              ),
            }
          : {}),
        connection_id: message.connection_id,
        evidence: 'BROKER_WILL',
      });
      return true;
    });
  }

  async sweepConnections(): Promise<number> {
    const now = this.clock.now();
    const unstableMs =
      this.config.constraint('HEARTBEAT_INTERVAL_SEC') *
      this.config.constraint('MACHINE_UNSTABLE_MISSED') *
      1000;
    const offlineMs = this.config.constraint('MACHINE_OFFLINE_SEC') * 1000;
    return this.db.transaction().execute(async (tx) => {
      const machines = await tx
        .selectFrom('machines')
        .select(['id', 'status', 'last_seen_at'])
        .where('simulator_enabled', '=', false)
        .forUpdate()
        .execute();
      let count = 0;
      for (const machine of machines) {
        const elapsed = machine.last_seen_at
          ? now.getTime() - new Date(machine.last_seen_at).getTime()
          : Infinity;
        const next =
          elapsed >= offlineMs ? 'OFFLINE' : elapsed >= unstableMs ? 'UNSTABLE' : 'ONLINE';
        // Chỉ đi xuống theo thời gian (mqtt.md §2): máy bị di chúc hạ OFFLINE vẫn có last_seen_at mới,
        // nhưng chỉ heartbeat mới được đưa nó về ONLINE.
        if (CONNECTION_RANK[next] <= CONNECTION_RANK[machine.status]) continue;
        const evidence = machine.last_seen_at
          ? {
              last_heartbeat_at: machine.last_seen_at.toISOString(),
              heartbeat_gap_sec: Math.max(0, Math.floor(elapsed / 1000)),
              threshold_sec: (next === 'OFFLINE' ? offlineMs : unstableMs) / 1000,
              evidence: 'HEARTBEAT_TIMEOUT',
            }
          : null;
        if (next === 'OFFLINE') {
          await this.markOffline(tx, machine, now, evidence);
        } else {
          await this.setConnectionStatus(tx, machine, next, now);
          if (evidence)
            await this.connectionEvent(tx, machine.id, 'CONNECTION_UNSTABLE', now, {
              previous_status: machine.status,
              status: next,
              ...evidence,
              cause: 'UNKNOWN',
            });
        }
        count++;
      }
      return count;
    });
  }

  /** Đồng bộ config từ DB; tăng version bằng DB, không lấy version do thiết bị báo làm nguồn sự thật. */
  async syncConfigurations(
    publish: (message: DeviceConfiguration) => Promise<void>,
  ): Promise<void> {
    const machines = await this.db
      .selectFrom('machines')
      .select(['id', 'serial_number', 'operating_mode'])
      .where('simulator_enabled', '=', false)
      .execute();
    for (const machine of machines) {
      const content = await this.configurationContent(machine);
      const fingerprint = JSON.stringify(content);
      if (this.published.get(machine.id) === fingerprint) continue;
      await this.publishConfiguration(machine, content, publish);
    }
  }

  /**
   * FR-IOT-06: đẩy lại cấu hình của một máy NGAY, kể cả khi nội dung không đổi — tăng
   * `configuration_version` để thiết bị chắc chắn áp bản mới (mqtt.md §7). Khác `syncConfigurations`,
   * không bỏ qua máy mô phỏng: người vận hành chủ động yêu cầu.
   *
   * @param publish `null` khi chưa nối broker — version vẫn tăng, và cache được xóa để nhịp đồng bộ kế
   *   tiếp publish lại ngay khi có kết nối.
   * @returns version mới, hoặc `null` nếu máy không tồn tại
   */
  async pushConfiguration(
    machineId: string,
    publish: ((message: DeviceConfiguration) => Promise<void>) | null,
  ): Promise<number | null> {
    const machine = await this.db
      .selectFrom('machines')
      .select(['id', 'serial_number', 'operating_mode'])
      .where('id', '=', machineId)
      .executeTakeFirst();
    if (!machine) return null;
    if (!publish) {
      const version = await this.bumpConfigurationVersion(machine.id);
      this.published.delete(machine.id);
      return version;
    }
    return this.publishConfiguration(machine, await this.configurationContent(machine), publish);
  }

  private async configurationContent(machine: {
    id: string;
    operating_mode: MachineOperatingMode;
  }) {
    const slots = await this.db
      .selectFrom('machine_slots')
      .select([
        'slot_number',
        'status',
        'active_bottle_id',
        'calibrated_dosage_ml',
        'actuator_run_ms',
        'admin_enabled',
        'bottle_check_required_at',
      ])
      .where('machine_id', '=', machine.id)
      .orderBy('slot_number')
      .execute();
    const access = await this.doorAccessState(machine.id);
    if (!access) throw new Error('Machine disappeared while building configuration');
    const now = this.clock.now().getTime();
    // Renew active service grants once a minute. A stale retained grant expires locally.
    const leaseEnd = Math.floor(now / 60000) * 60000 + 120000;
    return {
      door_access: {
        allowed: access.authorized,
        expires_at: access.authorized
          ? new Date(
              access.serviceAuthorized
                ? leaseEnd
                : Math.min(leaseEnd, Date.parse(access.manualUntil!)),
            ).toISOString()
          : null,
      },
      heartbeat_interval_sec: this.config.constraint('HEARTBEAT_INTERVAL_SEC'),
      telemetry_interval_sec: this.config.constraint('HEARTBEAT_INTERVAL_SEC') * 2,
      operating_mode: deviceOperatingMode(machine.operating_mode),
      press_window_sec: this.config.constraint('DISPENSE_PRESS_WINDOW_SEC'),
      slot_timing_version: 1 as const,
      slots: slots.map((s) => ({
        slot_number: s.slot_number,
        enabled:
          s.admin_enabled &&
          s.status === 'AVAILABLE' &&
          s.active_bottle_id !== null &&
          s.calibrated_dosage_ml !== null &&
          // FR-MCH-21: slot bị khóa vì bình bị rút thì máy cũng tắt đèn nút của slot đó.
          s.bottle_check_required_at === null,
        diagnostic_enabled: diagnosticSlotAllowed(s.status, s.calibrated_dosage_ml),
        calibrated_dosage_ml:
          s.calibrated_dosage_ml === null ? null : Number(s.calibrated_dosage_ml),
        actuator_run_ms: s.actuator_run_ms,
      })),
    };
  }

  private async bumpConfigurationVersion(machineId: string): Promise<number> {
    const row = await this.db
      .updateTable('machines')
      .set((eb) => ({ configuration_version: eb('configuration_version', '+', 1) }))
      .where('id', '=', machineId)
      .returning('configuration_version')
      .executeTakeFirstOrThrow();
    return row.configuration_version;
  }

  private async publishConfiguration(
    machine: { id: string; serial_number: string },
    content: Awaited<ReturnType<IotService['configurationContent']>>,
    publish: (message: DeviceConfiguration) => Promise<void>,
  ): Promise<number> {
    const version = await this.bumpConfigurationVersion(machine.id);
    await publish({
      machineSerial: machine.serial_number,
      payload: {
        schema_version: 1,
        machine_serial: machine.serial_number,
        ts: this.clock.now().toISOString(),
        configuration_version: version,
        ...content,
        door_access: this.signDoorAccess(machine.serial_number, version, content.door_access),
      },
    });
    this.published.set(machine.id, JSON.stringify(content));
    return version;
  }

  private signDoorAccess(
    serial: string,
    version: number,
    access: { allowed: boolean; expires_at: string | null },
  ) {
    const grant = {
      schema_version: 1,
      command_type: 'DOOR_ACCESS',
      machine_serial: serial,
      configuration_version: version,
      ...access,
    };
    return { ...grant, signature: createCommandSigner(this.config.dispenseSigningKey).sign(grant) };
  }

  async doorAccessState(machineId: string) {
    const machine = await this.db
      .selectFrom('machines as m')
      .select(['m.id', 'm.operating_mode'])
      .select((eb) => [
        eb
          .exists(
            eb
              .selectFrom('refill_sessions as r')
              .select('r.id')
              .whereRef('r.machine_id', '=', 'm.id')
              .where('r.status', '=', 'STARTED'),
          )
          .as('refilling'),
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
    if (!machine) return null;
    const manual = this.doorAccess.until(machineId);
    const serviceAuthorized =
      machine.operating_mode === 'MAINTENANCE' ||
      machine.operating_mode === 'TEST' ||
      Boolean(machine.refilling) ||
      Boolean(machine.repairing);
    return {
      authorized: serviceAuthorized || manual !== null,
      serviceAuthorized,
      manualUntil: manual === null ? null : new Date(manual).toISOString(),
    };
  }

  async setDoorAccess(machineId: string, seconds: number): Promise<boolean> {
    return this.db.transaction().execute(async (tx) => {
      const machine = await tx
        .selectFrom('machines')
        .select(['id', 'status'])
        .where('id', '=', machineId)
        .forUpdate()
        .executeTakeFirst();
      if (!machine) return false;
      if (seconds > 0) {
        if (machine.status !== 'ONLINE')
          throw new AppError('MACHINE_OFFLINE', 'ord.machineOffline');
        if (await machineHasActiveDispenseWork(machineId, tx))
          throw new AppError('MACHINE_BUSY', 'ord.machineBusy');
      }
      this.doorAccess.set(machineId, seconds);
      this.published.delete(machineId);
      return true;
    });
  }

  private async setConnectionStatus(
    tx: Transaction<DB>,
    machine: { id: string; status: MachineConnectionStatus },
    next: MachineConnectionStatus,
    now: Date,
  ): Promise<void> {
    await tx
      .updateTable('machines')
      .set({ status: next, updated_at: now })
      .where('id', '=', machine.id)
      .execute();
    await this.history(tx, machine.id, machine.status, next, now, 'SYSTEM');
  }

  /** OFFLINE do hết giờ heartbeat hay do di chúc đều ghi lịch sử, sự kiện và cảnh báo như nhau. */
  private async markOffline(
    tx: Transaction<DB>,
    machine: { id: string; status: MachineConnectionStatus },
    now: Date,
    evidence: Record<string, unknown> | null,
  ): Promise<void> {
    await this.setConnectionStatus(tx, machine, 'OFFLINE', now);
    if (evidence)
      await this.connectionEvent(tx, machine.id, 'CONNECTION_LOST', now, {
        previous_status: machine.status,
        status: 'OFFLINE',
        ...evidence,
        cause: 'UNKNOWN',
      });
    await this.alr.raiseAlert(
      {
        machineId: machine.id,
        type: 'MACHINE_OFFLINE',
        severity: 'HIGH',
        deduplicationKey: `machine-offline:${machine.id}`,
        title: translate(DEFAULT_LOCALE, 'alr.machineOfflineAlertTitle'),
        at: now,
      },
      tx,
    );
  }

  private async connectionEvent(
    tx: Transaction<DB>,
    machineId: string,
    type: string,
    at: Date,
    payload: Record<string, unknown>,
  ) {
    await tx
      .insertInto('device_events')
      .values({
        machine_id: machineId,
        device_event_id: `server:${randomUUID()}`,
        event_type: type,
        occurred_at: at,
        received_at: at,
        payload: JSON.stringify({ source: 'SERVER', ...payload }),
      })
      .execute();
  }

  private async history(
    tx: Transaction<DB>,
    id: string,
    from: MachineConnectionStatus,
    to: MachineConnectionStatus,
    at: Date,
    source: 'HEARTBEAT' | 'SYSTEM' = 'HEARTBEAT',
  ): Promise<void> {
    await tx
      .insertInto('machine_status_histories')
      .values({
        machine_id: id,
        from_connection_status: from,
        to_connection_status: to,
        source,
        occurred_at: at,
      })
      .execute();
  }
}

const CONNECTION_RANK: Record<MachineConnectionStatus, number> = {
  ONLINE: 0,
  UNSTABLE: 1,
  OFFLINE: 2,
};

/**
 * Chế độ gửi xuống thiết bị (mqtt.md §7). DRAINING chỉ tồn tại ở backend (ADR-0015 mục 7): thiết bị
 * phải tiếp tục xử lý lệnh của đơn đã trả tiền nên vẫn nhận NORMAL, tới khi máy thật sự MAINTENANCE.
 * Heartbeat cũng so theo giá trị này — so với DRAINING thô thì mọi heartbeat đều "lệch" và cấu hình bị
 * publish lại liên tục.
 */
export function deviceOperatingMode(
  mode: MachineOperatingMode,
): Exclude<MachineOperatingMode, 'DRAINING'> {
  return mode === 'DRAINING' ? 'NORMAL' : mode;
}
