/**
 * Trạng thái công tắc bình của một slot mà nghiệp vụ được phép tin (ADR-0060, ADR-0062).
 *
 * Cùng quy tắc với cấu hình kiosk và thẻ đối chiếu bình (FR-IOT-16): chỉ tin số đo khi máy đang `ONLINE`
 * và bản tin không cũ quá `MACHINE_OFFLINE_SEC`; ngoài ra là `UNKNOWN`. Khóa slot (FR-MCH-21) và đóng phiếu
 * nạp (FR-INV-43) dùng chung hàm này để hai nơi không hiểu "máy báo" theo hai cách.
 */

import { sql, type Kysely, type Transaction } from 'kysely';
import type { DB } from '../db/types.generated.js';

type Executor = Kysely<DB> | Transaction<DB>;

export type BottlePresenceState = 'PRESENT' | 'ABSENT' | 'UNKNOWN';

export interface PresenceReading {
  /** `sensor_readings.numeric_value` của BOTTLE_PRESENCE: 1 có bình, 0 không có, null máy báo UNKNOWN. */
  readonly value: string | number | null;
  readonly receivedAt: Date | null;
}

export interface PresenceFreshness {
  /** Máy đang ONLINE. */
  readonly online: boolean;
  readonly now: Date;
  /** MACHINE_OFFLINE_SEC tính bằng mili giây. */
  readonly maxAgeMs: number;
}

/** Số đo cũ, máy không ONLINE hay máy báo UNKNOWN thì không kết luận được gì. */
export function presenceOf(
  reading: PresenceReading | null,
  rule: PresenceFreshness,
): BottlePresenceState {
  if (!rule.online || !reading?.receivedAt || reading.value === null) return 'UNKNOWN';
  const age = rule.now.getTime() - reading.receivedAt.getTime();
  if (age < 0 || age > rule.maxAgeMs) return 'UNKNOWN';
  const value = Number(reading.value);
  return value === 1 ? 'PRESENT' : value === 0 ? 'ABSENT' : 'UNKNOWN';
}

/** Trạng thái công tắc bình hiện tại của slot, đọc số đo BOTTLE_PRESENCE gần nhất. */
export async function currentBottlePresence(
  executor: Executor,
  slotId: string,
  now: Date,
  maxAgeMs: number,
): Promise<BottlePresenceState> {
  const row = await executor
    .selectFrom('machine_slots as s')
    .innerJoin('machines as m', 'm.id', 's.machine_id')
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom('sensor_readings as sr')
          .select(['sr.numeric_value', 'sr.received_at'])
          .whereRef('sr.machine_id', '=', 's.machine_id')
          .whereRef('sr.slot_id', '=', 's.id')
          .where('sr.reading_type', '=', 'BOTTLE_PRESENCE')
          .orderBy('sr.received_at', 'desc')
          .orderBy('sr.id', 'desc')
          .limit(1)
          .as('rd'),
      (join) => join.onTrue(),
    )
    .select(['m.status', 'rd.numeric_value', 'rd.received_at'])
    .where('s.id', '=', slotId)
    .executeTakeFirst();
  if (!row) return 'UNKNOWN';
  return presenceOf(
    { value: row.numeric_value, receivedAt: row.received_at },
    { online: row.status === 'ONLINE', now, maxAgeMs },
  );
}

/**
 * Bằng chứng đã thay bình (FR-INV-43): trong khoảng `[from, to]` máy đã báo ABSENT, rồi sau đó báo
 * PRESENT. Tính theo lúc máy chủ nhận bản tin.
 */
export async function bottleSwapObserved(
  executor: Executor,
  slotId: string,
  from: Date,
  to: Date,
): Promise<boolean> {
  // Lọc kèm machine_id để dùng được idx_sensor_readings (machine_id, slot_id, measured_at).
  const { rows } = await sql<{ observed: boolean }>`
    SELECT EXISTS (
      SELECT 1
        FROM machine_slots s
        JOIN sensor_readings absent
          ON absent.machine_id = s.machine_id
         AND absent.slot_id = s.id
        JOIN sensor_readings present
          ON present.machine_id = s.machine_id
         AND present.slot_id = s.id
         AND present.reading_type = 'BOTTLE_PRESENCE'
         AND present.numeric_value = 1
         AND present.received_at > absent.received_at
         AND present.received_at <= ${to}
       WHERE s.id = ${slotId}
         AND absent.reading_type = 'BOTTLE_PRESENCE'
         AND absent.numeric_value = 0
         AND absent.received_at >= ${from}
         AND absent.received_at <= ${to}
    ) AS observed`.execute(executor);
  return rows[0]?.observed === true;
}
