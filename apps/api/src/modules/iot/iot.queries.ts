/**
 * SQL đọc của module IOT — telemetry và sự kiện thiết bị (FR-IOT-04, 05, FR-MNT-08). Chỉ module iot
 * được import file này (QT3, ADR-0003). Đường ghi (nhận bản tin MQTT) nằm ở `iot.service.ts`.
 *
 * Hai bảng này không có `brand_id` (loại B, `shared/scoping`) và chỉ tài khoản nền tảng có
 * `machine.view` đọc được, nên không lọc theo thương hiệu.
 */

import { Inject, Injectable } from '@nestjs/common';
import type { Schema } from '@scentstation/contracts';
import { sql } from 'kysely';
import { DATABASE, type Database } from '../../shared/db/index.js';
import type { SlotReconciliationRow } from './slot-reconciliation.js';

type SensorReading = Schema<'SensorReading'>;
type DeviceEvent = Schema<'DeviceEvent'>;

export interface TelemetryFilter {
  readonly page: number;
  readonly pageSize: number;
  /** Bao gồm. */
  readonly from?: Date | undefined;
  /** Không bao gồm. */
  readonly to?: Date | undefined;
}

@Injectable()
export class IotQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async machineExists(machineId: string): Promise<boolean> {
    const row = await this.db
      .selectFrom('machines')
      .select('id')
      .where('id', '=', machineId)
      .executeTakeFirst();
    return row !== undefined;
  }

  async monitorMachine(machineId: string) {
    return this.db
      .selectFrom('machines')
      .select([
        'id',
        'serial_number',
        'status',
        'last_seen_at',
        'firmware_version',
        'configuration_version',
        'simulator_enabled',
      ])
      .where('id', '=', machineId)
      .executeTakeFirst();
  }

  async sensorReadings(
    machineId: string,
    filter: TelemetryFilter & {
      readonly slotId?: string | undefined;
      readonly readingType?: string | undefined;
    },
  ): Promise<{ items: SensorReading[]; total: number }> {
    const base = this.db
      .selectFrom('sensor_readings')
      .where('machine_id', '=', machineId)
      .$if(filter.from !== undefined, (qb) => qb.where('measured_at', '>=', filter.from!))
      .$if(filter.to !== undefined, (qb) => qb.where('measured_at', '<', filter.to!))
      .$if(filter.slotId !== undefined, (qb) => qb.where('slot_id', '=', filter.slotId!))
      .$if(filter.readingType !== undefined, (qb) =>
        qb.where('reading_type', '=', filter.readingType!),
      );
    const [rows, count] = await Promise.all([
      base
        .select([
          'id',
          'machine_id',
          'slot_id',
          'reading_type',
          'numeric_value',
          'payload',
          'unit',
          'measured_at',
        ])
        .orderBy('measured_at', 'desc')
        .orderBy('id', 'asc')
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        machineId: r.machine_id,
        slotId: r.slot_id,
        readingType: r.reading_type,
        numericValue: r.numeric_value === null ? null : Number(r.numeric_value),
        payload: (r.payload as Record<string, unknown> | null) ?? null,
        unit: r.unit,
        measuredAt: r.measured_at.toISOString(),
      })),
      total: Number(count.total),
    };
  }

  async deviceEvents(
    machineId: string,
    filter: TelemetryFilter,
  ): Promise<{ items: DeviceEvent[]; total: number }> {
    const base = this.db
      .selectFrom('device_events')
      .where('machine_id', '=', machineId)
      .$if(filter.from !== undefined, (qb) => qb.where('occurred_at', '>=', filter.from!))
      .$if(filter.to !== undefined, (qb) => qb.where('occurred_at', '<', filter.to!));
    const [rows, count] = await Promise.all([
      base
        .select([
          'id',
          'machine_id',
          'device_event_id',
          'event_type',
          'payload',
          'occurred_at',
          'received_at',
        ])
        .orderBy('occurred_at', 'desc')
        .orderBy('id', 'asc')
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        machineId: r.machine_id,
        deviceEventId: r.device_event_id,
        eventType: r.event_type,
        payload: (r.payload as Record<string, unknown> | null) ?? null,
        occurredAt: r.occurred_at.toISOString(),
        receivedAt: r.received_at.toISOString(),
      })),
      total: Number(count.total),
    };
  }

  /**
   * FR-IOT-16: mỗi slot của máy kèm chai đang lắp, BOTTLE_PRESENCE gần nhất và số lượt xịt thành công từ
   * lúc lắp chai, tách lượt khách và lượt thử. Lượt tính theo lúc máy chạy (`executed_at`), thiếu thì lúc
   * nhận kết quả. Trả `null` khi máy không tồn tại.
   */
  async slotReconciliation(
    machineId: string,
  ): Promise<{ online: boolean; rows: SlotReconciliationRow[] } | null> {
    const machine = await this.db
      .selectFrom('machines')
      .select('status')
      .where('id', '=', machineId)
      .executeTakeFirst();
    if (!machine) return null;

    const { rows } = await sql<{
      slot_id: string;
      slot_number: number;
      bottle_id: string | null;
      identifier: string | null;
      product_name: string | null;
      installed_at: Date | null;
      initial_volume_ml: string | null;
      current_estimated_ml: string | null;
      calibrated_dosage_ml: string | null;
      bottle_check_required_at: Date | null;
      presence_value: string | null;
      presence_measured_at: Date | null;
      presence_received_at: Date | null;
      customer_count: string;
      test_count: string;
    }>`
      SELECT s.id AS slot_id,
             s.slot_number,
             b.id AS bottle_id,
             b.identifier,
             p.name AS product_name,
             b.installed_at,
             b.initial_volume_ml,
             b.current_estimated_ml,
             s.calibrated_dosage_ml,
             s.bottle_check_required_at,
             rd.numeric_value AS presence_value,
             rd.measured_at AS presence_measured_at,
             rd.received_at AS presence_received_at,
             coalesce(cnt.customer_count, 0) AS customer_count,
             coalesce(cnt.test_count, 0) AS test_count
        FROM machine_slots s
        LEFT JOIN bottles b ON b.id = s.active_bottle_id
        LEFT JOIN fragrance_products p ON p.id = b.fragrance_product_id
        LEFT JOIN LATERAL (
          SELECT sr.numeric_value, sr.measured_at, sr.received_at
            FROM sensor_readings sr
           WHERE sr.machine_id = s.machine_id
             AND sr.slot_id = s.id
             AND sr.reading_type = 'BOTTLE_PRESENCE'
           ORDER BY sr.received_at DESC, sr.id DESC
           LIMIT 1
        ) rd ON true
        LEFT JOIN LATERAL (
          SELECT count(*) FILTER (WHERE dc.command_type = 'CUSTOMER') AS customer_count,
                 count(*) FILTER (WHERE dc.command_type = 'DIAGNOSTIC') AS test_count
            FROM dispense_commands dc
            JOIN dispense_results dr ON dr.command_id = dc.id AND dr.success
           WHERE dc.slot_id = s.id
             AND b.installed_at IS NOT NULL
             AND coalesce(dr.executed_at, dr.received_at) >= b.installed_at
        ) cnt ON true
       WHERE s.machine_id = ${machineId}
       ORDER BY s.slot_number`.execute(this.db);

    return {
      online: machine.status === 'ONLINE',
      rows: rows.map((r) => ({
        slotId: r.slot_id,
        slotNumber: r.slot_number,
        bottleId: r.bottle_id,
        bottleIdentifier: r.identifier,
        productName: r.product_name,
        installedAt: r.installed_at,
        initialVolumeMl: r.initial_volume_ml,
        currentEstimatedMl: r.current_estimated_ml,
        calibratedDosageMl: r.calibrated_dosage_ml,
        bottleCheckRequiredAt: r.bottle_check_required_at,
        presenceValue: r.presence_value,
        presenceMeasuredAt: r.presence_measured_at,
        presenceReceivedAt: r.presence_received_at,
        customerCount: Number(r.customer_count),
        testCount: Number(r.test_count),
      })),
    };
  }
}
