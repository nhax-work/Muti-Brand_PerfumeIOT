/**
 * SQL của `machine_outages` và `rental_extensions` (FR-SLT-57, 58, ADR-0037 mục 5). Chỉ module slt được
 * import file này (QT3). Lịch sử trạng thái máy và phiếu bảo trì chỉ ĐỌC.
 */

import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type RawBuilder } from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import { renewalPaidFee } from '../../shared/rentals/grace-fee-sql.js';
import type {
  MachineConnectionStatus,
  MachineOperatingMode,
  MachineOutageStatus,
} from '../../shared/db/types.generated.js';
import type {
  InspectionWindow,
  MachineState,
  MachineStateChange,
  OutageSegment,
} from './outage-timeline.js';

type Executor = Kysely<DB>;

/** Loại phiếu kiểm tra định kỳ (FR-MNT-19) — đoạn làm phiếu này không tính là ngừng bán. */
const PERIODIC_INSPECTION = 'PERIODIC_INSPECTION';

export interface TrackedMachine {
  readonly id: string;
  /** Mốc dựng tiếp: lúc bắt đầu lần ngừng còn mở, hoặc lúc kết thúc lần gần nhất đã ghi. */
  readonly from: Date;
  readonly hasOngoing: boolean;
}

export interface OutageRecord {
  readonly id: string;
  readonly machineId: string;
  readonly machineDisplayName: string;
  readonly locationName: string;
  readonly startedAt: Date;
  readonly endedAt: Date | null;
  readonly status: MachineOutageStatus;
  readonly decidedByName: string | null;
  readonly decidedAt: Date | null;
  readonly decisionNote: string | null;
  readonly createdAt: Date;
}

export interface OutageFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly status?: MachineOutageStatus | undefined;
  readonly machineId?: string | undefined;
}

export interface OutageCauseRecord {
  readonly occurredAt: Date;
  readonly connectionStatus: MachineConnectionStatus | null;
  readonly operatingMode: MachineOperatingMode | null;
  readonly reason: string | null;
}

/** Hóa đơn có phần kỳ thuê giao với lần ngừng; `seconds` đã cộng các hóa đơn RENEWED trước nó. */
export interface OverlappingRental {
  readonly rentalId: string;
  readonly seconds: number;
}

export interface OutageRentalRecord {
  readonly rentalId: string;
  readonly invoiceNumber: string | null;
  readonly brandId: string;
  readonly brandName: string;
  readonly slotNumber: number;
  readonly days: number;
  readonly previousEndsAt: Date;
  readonly newEndsAt: Date;
  readonly deductedGraceFee: string;
}

export interface RentalExtensionRecord {
  readonly outageStartedAt: Date;
  readonly outageEndedAt: Date;
  readonly days: number;
  readonly previousEndsAt: Date;
  readonly newEndsAt: Date;
  readonly deductedGraceFee: string;
  readonly createdAt: Date;
}

/**
 * Số giây lần ngừng \`o\` giao với kỳ thuê của hóa đơn \`c\`. Tính trong SQL để giữ micro giây — đúng 24 giờ
 * thì không bù, hơn một chút thì có.
 */
function overlapSeconds(now: Date): RawBuilder<string> {
  return sql<string>`greatest(extract(epoch from
    least(c.ends_at, coalesce(o.ended_at, ${now}::timestamptz)) - greatest(c.starts_at, o.started_at)), 0)`;
}

/**
 * Lúc hóa đơn `r` bắt đầu dùng slot hiện tại. Hóa đơn chuyển slot giữa kỳ chỉ tính lần ngừng của máy mới
 * từ lúc kỳ thuê chạy tiếp; còn chờ chạy tiếp thì chưa tính gì (ADR-0037 mục 6).
 */
function usingSlotSince(r: string): RawBuilder<Date> {
  return sql<Date>`greatest(${sql.ref(`${r}.starts_at`)},
    (select max(coalesce(rl.resumed_at, '9999-12-31'::timestamptz))
       from rental_relocations rl
      where rl.slot_rental_id = ${sql.ref(`${r}.id`)}
        and rl.status = 'RELOCATED' and rl.superseded_at is null))`;
}

/** Phần phí ân hạn trong khoảng được bù mà đã trừ vào kỳ chi trả — không sửa lùi, hoàn ngoài hệ thống. */
function deductedFee(
  rentalId: RawBuilder<unknown>,
  from: RawBuilder<unknown>,
  to: RawBuilder<unknown>,
): RawBuilder<string> {
  return sql<string>`(
    select coalesce(sum((select coalesce(sum(a.amount),0) from brand_payout_grace_fees a where a.rental_grace_fee_id=f.id) + ${renewalPaidFee}), 0)::numeric(19, 4)
      from rental_grace_fees f
     where f.slot_rental_id = ${rentalId} and f.period_start >= ${from} and f.period_start < ${to})`;
}

/**
 * FR-EXP-14 (ADR-0037 mục 5.2): hóa đơn `rentalId` còn lần ngừng chờ duyệt có thể cộng ngày cho nó, kể cả
 * lần ngừng giao với hóa đơn RENEWED trước nó. Dùng trong câu lệnh ngoài, `rentalId` là cột của câu đó.
 */
export function awaitingOutageDecision(
  rentalId: RawBuilder<unknown>,
  now: Date,
  minHours: number,
): RawBuilder<boolean> {
  return sql<boolean>`exists (
    with recursive c as (
      select r0.id, r0.previous_rental_id, r0.slot_id, ${usingSlotSince('r0')} as starts_at,
             r0.ends_at
        from slot_rentals r0 where r0.id = ${rentalId}
      union all
      select p.id, p.previous_rental_id, p.slot_id, ${usingSlotSince('p')}, p.ends_at
        from c join slot_rentals p on p.id = c.previous_rental_id
       where p.status = 'RENEWED'
    )
    select 1
      from c
      join machine_slots s on s.id = c.slot_id
      join machine_outages o on o.machine_id = s.machine_id and o.status = 'PENDING'
     group by o.id
    having sum(${overlapSeconds(now)}) > ${minHours}::numeric * 3600)`;
}

@Injectable()
export class OutageQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  // -----------------------------------------------------------------------------------
  // Phát hiện (FR-SLT-57)
  // -----------------------------------------------------------------------------------

  async trackedMachines(
    machineId?: string,
    executor: Executor = this.db,
  ): Promise<TrackedMachine[]> {
    const { rows } = await sql<{ id: string; from_at: Date; ongoing: boolean }>`
      select m.id, ongoing.started_at is not null as ongoing,
             coalesce(ongoing.started_at,
                      greatest(m.outage_tracked_since,
                               (select max(ended_at) from machine_outages where machine_id = m.id)))
               as from_at
        from machines m
        left join machine_outages ongoing
               on ongoing.machine_id = m.id and ongoing.ended_at is null
       -- Không tính từ lúc báo gỡ máy; lần đang dở đã được quyết định lúc báo gỡ.
       where m.decommissioned_at is null
         and ${machineId === undefined ? sql`true` : sql`m.id = ${machineId}`}`.execute(executor);
    return rows.map((r) => ({ id: r.id, from: r.from_at, hasOngoing: r.ongoing }));
  }

  /**
   * Trạng thái máy ngay tại `at`. Trước mốc đó chưa có lịch sử thì lấy giá trị cũ của lần đổi đầu tiên sau
   * mốc; chưa đổi lần nào thì lấy giá trị hiện tại.
   */
  async stateAt(machineId: string, at: Date, executor: Executor = this.db): Promise<MachineState> {
    const { rows } = await sql<{
      connection: MachineConnectionStatus;
      mode: MachineOperatingMode;
    }>`
      select coalesce(
               (select to_connection_status from machine_status_histories
                 where machine_id = m.id and to_connection_status is not null
                   and occurred_at <= ${at} order by occurred_at desc limit 1),
               (select from_connection_status from machine_status_histories
                 where machine_id = m.id and from_connection_status is not null
                   and occurred_at > ${at} order by occurred_at limit 1),
               m.status) as connection,
             coalesce(
               (select to_operating_mode from machine_status_histories
                 where machine_id = m.id and to_operating_mode is not null
                   and occurred_at <= ${at} order by occurred_at desc limit 1),
               (select from_operating_mode from machine_status_histories
                 where machine_id = m.id and from_operating_mode is not null
                   and occurred_at > ${at} order by occurred_at limit 1),
               m.operating_mode) as mode
        from machines m
       where m.id = ${machineId}`.execute(executor);
    return rows[0]!;
  }

  async stateChanges(
    machineId: string,
    from: Date,
    executor: Executor = this.db,
  ): Promise<MachineStateChange[]> {
    const rows = await executor
      .selectFrom('machine_status_histories')
      .select(['occurred_at', 'to_connection_status', 'to_operating_mode'])
      .where('machine_id', '=', machineId)
      .where('occurred_at', '>', from)
      .orderBy('occurred_at')
      .execute();
    return rows.map((r) => ({
      at: r.occurred_at,
      connection: r.to_connection_status,
      mode: r.to_operating_mode,
    }));
  }

  /** Phiếu định kỳ chưa đạt PASS thì vẫn đang làm — `post_tested_at` của lần FAIL không kết thúc phiếu. */
  async inspections(
    machineId: string,
    from: Date,
    executor: Executor = this.db,
  ): Promise<InspectionWindow[]> {
    const { rows } = await sql<{ started_at: Date; done_at: Date | null }>`
      select * from (
        select started_at,
               case when post_test_result = 'PASS' then post_tested_at else closed_at end as done_at
          from maintenance_tickets
         where machine_id = ${machineId}
           and category = ${PERIODIC_INSPECTION}
           and started_at is not null) t
       where done_at is null or done_at > ${from}`.execute(executor);
    return rows.map((r) => ({ from: r.started_at, to: r.done_at }));
  }

  /** Ghi một lần ngừng, hoặc ghi lúc kết thúc của lần còn mở. Lần đã kết thúc không bị sửa. */
  async saveOutage(machineId: string, segment: OutageSegment, tx: Executor): Promise<boolean> {
    const result = await sql`
      insert into machine_outages (machine_id, started_at, ended_at)
      values (${machineId}, ${segment.startedAt}, ${segment.endedAt})
      on conflict (machine_id, started_at) do update
         set ended_at = excluded.ended_at
       where machine_outages.ended_at is null and excluded.ended_at is not null`.execute(tx);
    return (result.numAffectedRows ?? 0n) > 0n;
  }

  // -----------------------------------------------------------------------------------
  // Duyệt (FR-SLT-58)
  // -----------------------------------------------------------------------------------

  async list(filter: OutageFilter): Promise<{ items: OutageRecord[]; total: number }> {
    let base = this.base(this.db);
    if (filter.status) base = base.where('o.status', '=', filter.status);
    if (filter.machineId) base = base.where('o.machine_id', '=', filter.machineId);
    const [count, rows] = await Promise.all([
      base
        .clearSelect()
        .select((eb) => eb.fn.countAll<string>().as('total'))
        .executeTakeFirstOrThrow(),
      base
        .orderBy('o.started_at', 'desc')
        .orderBy('o.id')
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize)
        .execute(),
    ]);
    return { items: rows.map(toOutageRecord), total: Number(count.total) };
  }

  async find(id: string, executor: Executor = this.db): Promise<OutageRecord | null> {
    const row = await this.base(executor).where('o.id', '=', id).executeTakeFirst();
    return row ? toOutageRecord(row) : null;
  }

  async lockOutage(
    id: string,
    tx: Executor,
  ): Promise<{ status: MachineOutageStatus; endedAt: Date | null } | null> {
    const row = await tx
      .selectFrom('machine_outages')
      .select(['status', 'ended_at'])
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    return row ? { status: row.status, endedAt: row.ended_at } : null;
  }

  /** Các lần ngừng chờ duyệt của máy. */
  async pendingOutages(
    machineId: string,
    tx: Executor,
  ): Promise<{ id: string; endedAt: Date | null }[]> {
    const rows = await tx
      .selectFrom('machine_outages')
      .select(['id', 'ended_at'])
      .where('machine_id', '=', machineId)
      .where('status', '=', 'PENDING')
      .execute();
    return rows.map((r) => ({ id: r.id, endedAt: r.ended_at }));
  }

  async closeOutage(id: string, at: Date, tx: Executor): Promise<void> {
    await tx
      .updateTable('machine_outages')
      .set({ ended_at: at })
      .where('id', '=', id)
      .where('ended_at', 'is', null)
      .execute();
  }

  /** Trạng thái lúc bắt đầu và mọi lần đổi trong lần ngừng, để Super Admin biết nguyên nhân. */
  async causes(outageId: string): Promise<OutageCauseRecord[]> {
    const { rows } = await sql<{
      occurred_at: Date;
      to_connection_status: MachineConnectionStatus | null;
      to_operating_mode: MachineOperatingMode | null;
      reason: string | null;
    }>`
      select h.occurred_at, h.to_connection_status, h.to_operating_mode, h.reason
        from machine_outages o
        join machine_status_histories h on h.machine_id = o.machine_id
       where o.id = ${outageId}
         and h.occurred_at >= o.started_at
         and (o.ended_at is null or h.occurred_at <= o.ended_at + interval '1 millisecond')
       order by h.occurred_at
       limit 100`.execute(this.db);
    return rows.map((r) => ({
      occurredAt: r.occurred_at,
      connectionStatus: r.to_connection_status,
      operatingMode: r.to_operating_mode,
      reason: r.reason,
    }));
  }

  /** Khóa theo thứ tự UUID mọi hóa đơn đang giữ slot của máy, gồm cả hóa đơn gia hạn DRAFT. */
  async lockMachineRentals(machineId: string, tx: Executor): Promise<void> {
    await sql`
      select r.id
        from slot_rentals r
        join machine_slots s on s.id = r.slot_id
       where s.machine_id = ${machineId}
         and r.status in ('DRAFT', 'ACTIVE', 'EXPIRING', 'GRACE', 'LIQUIDATED')
       order by r.id
         for update of r`.execute(tx);
  }

  /**
   * Hóa đơn ACTIVE/EXPIRING/GRACE trên máy có kỳ thuê giao với lần ngừng. Kỳ của các hóa đơn RENEWED nối
   * trước được cộng vào hóa đơn còn hiệu lực cuối chuỗi, rồi mới làm tròn, nên không bù trùng.
   */
  async overlappingRentals(
    outageId: string,
    now: Date,
    executor: Executor = this.db,
  ): Promise<OverlappingRental[]> {
    const { rows } = await sql<{ target_id: string; seconds: string }>`
      with recursive c as (
        select r.id as target_id, r.id, r.previous_rental_id, r.slot_id,
               ${usingSlotSince('r')} as starts_at, r.ends_at
          from slot_rentals r
          join machine_slots s on s.id = r.slot_id
          join machine_outages o on o.machine_id = s.machine_id
         where o.id = ${outageId} and r.status in ('ACTIVE', 'EXPIRING', 'GRACE')
        union all
        select c.target_id, p.id, p.previous_rental_id, p.slot_id, ${usingSlotSince('p')},
               p.ends_at
          from c join slot_rentals p on p.id = c.previous_rental_id
         where p.status = 'RENEWED'
      )
      select c.target_id, sum(${overlapSeconds(now)}) as seconds
        from c
        join machine_slots s on s.id = c.slot_id
        join machine_outages o on o.machine_id = s.machine_id and o.id = ${outageId}
       group by c.target_id
       order by c.target_id`.execute(executor);
    return rows.map((r) => ({ rentalId: r.target_id, seconds: Number(r.seconds) }));
  }

  /** Kết quả dự kiến của từng hóa đơn nếu được cộng `days` ngày. */
  async previewRentals(
    targets: readonly { readonly rentalId: string; readonly days: number }[],
  ): Promise<OutageRentalRecord[]> {
    if (targets.length === 0) return [];
    const { rows } = await sql<OutageRentalRow>`
      select r.id, r.invoice_number, r.brand_id, b.name as brand_name, s.slot_number, t.days,
             r.ends_at as previous_ends_at, t.new_ends_at,
             ${deductedFee(sql`r.id`, sql`r.ends_at`, sql`t.new_ends_at`)} as deducted
        from unnest(${targets.map((t) => t.rentalId)}::uuid[], ${targets.map((t) => t.days)}::int[])
               as x (rental_id, days)
        join slot_rentals r on r.id = x.rental_id
        join brands b on b.id = r.brand_id
        join machine_slots s on s.id = r.slot_id
       cross join lateral (
         select x.days, r.ends_at + x.days * interval '24 hours' as new_ends_at) t
       order by s.slot_number`.execute(this.db);
    return rows.map(toOutageRental);
  }

  /** Ngày bù đã cộng khi duyệt. */
  async approvedRentals(outageId: string): Promise<OutageRentalRecord[]> {
    const { rows } = await sql<OutageRentalRow>`
      select r.id, r.invoice_number, r.brand_id, b.name as brand_name, s.slot_number, e.days,
             e.previous_ends_at, e.new_ends_at,
             ${deductedFee(sql`r.id`, sql`e.previous_ends_at`, sql`e.new_ends_at`)} as deducted
        from rental_extensions e
        join slot_rentals r on r.id = e.slot_rental_id
        join brands b on b.id = r.brand_id
        join machine_slots s on s.id = r.slot_id
       where e.outage_id = ${outageId}
       order by s.slot_number`.execute(this.db);
    return rows.map(toOutageRental);
  }

  async extensionsOf(rentalId: string): Promise<RentalExtensionRecord[]> {
    const { rows } = await sql<{
      started_at: Date;
      ended_at: Date;
      days: number;
      previous_ends_at: Date;
      new_ends_at: Date;
      deducted: string;
      created_at: Date;
    }>`
      select o.started_at, o.ended_at, e.days, e.previous_ends_at, e.new_ends_at, e.created_at,
             ${deductedFee(sql`e.slot_rental_id`, sql`e.previous_ends_at`, sql`e.new_ends_at`)}
               as deducted
        from rental_extensions e
        join machine_outages o on o.id = e.outage_id
       where e.slot_rental_id = ${rentalId}
       order by e.created_at`.execute(this.db);
    return rows.map((r) => ({
      outageStartedAt: r.started_at,
      outageEndedAt: r.ended_at,
      days: r.days,
      previousEndsAt: r.previous_ends_at,
      newEndsAt: r.new_ends_at,
      deductedGraceFee: r.deducted,
      createdAt: r.created_at,
    }));
  }

  /**
   * Cộng `days` × 24 giờ vào một hóa đơn đã khóa, theo đúng thứ tự của ADR-0037 mục 5.3:
   * dời hóa đơn gia hạn DRAFT trước (nếu chồng), dời hạn và tính lại trạng thái, ghi lịch sử, rồi miễn
   * các khoản phí nằm trong phần được bù.
   */
  async extendRental(
    params: {
      readonly outageId: string;
      readonly rentalId: string;
      readonly days: number;
      readonly expiringDays: number;
      readonly now: Date;
    },
    tx: Executor,
  ): Promise<{ brandId: string; invoiceNumber: string | null; newEndsAt: Date }> {
    const { rentalId, days, now } = params;
    const added = sql`${days}::int * interval '24 hours'`;
    await sql`
      update slot_rentals n
         set starts_at = r.ends_at + ${added},
             ends_at = n.ends_at + (r.ends_at + ${added} - n.starts_at)
        from slot_rentals r
       where r.id = ${rentalId}
         and n.previous_rental_id = r.id
         and n.status = 'DRAFT'
         and n.starts_at < r.ends_at + ${added}`.execute(tx);
    const { rows } = await sql<{
      brand_id: string;
      invoice_number: string | null;
      new_ends_at: Date;
    }>`
      with moved as (
        update slot_rentals
           set ends_at = ends_at + ${added},
               status = case
                 when ends_at + ${added} <= ${now} then status
                 when ends_at + ${added} <= ${now}::timestamptz + ${params.expiringDays}::int * interval '1 day'
                   then 'EXPIRING'
                 else 'ACTIVE' end::slot_rental_status,
               grace_ends_at = case
                 when ends_at + ${added} <= ${now} then grace_ends_at + ${added} end
         where id = ${rentalId}
        returning id, brand_id, invoice_number, ends_at
      ), logged as (
        insert into rental_extensions
               (outage_id, slot_rental_id, brand_id, days, previous_ends_at, new_ends_at, created_at)
        select ${params.outageId}, id, brand_id, ${days}, ends_at - ${added}, ends_at, ${now}
          from moved
      )
      select brand_id, invoice_number, ends_at as new_ends_at from moved`.execute(tx);
    const row = rows[0]!;
    await sql`
      update rental_grace_fees f
         set waived_at = ${now}, waived_reason = 'COMPENSATED'
        from slot_rentals r
       where r.id = ${rentalId}
         and f.slot_rental_id = r.id
         and f.waived_at is null
         and f.period_start < r.ends_at`.execute(tx);
    return {
      brandId: row.brand_id,
      invoiceNumber: row.invoice_number,
      newEndsAt: row.new_ends_at,
    };
  }

  async decide(
    id: string,
    decision: {
      readonly status: 'APPROVED' | 'REJECTED';
      readonly by: string;
      readonly at: Date;
      readonly note: string | null;
    },
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('machine_outages')
      .set({
        status: decision.status,
        decided_by: decision.by,
        decided_at: decision.at,
        decision_note: decision.note,
      })
      .where('id', '=', id)
      .execute();
  }

  private base(executor: Executor) {
    return executor
      .selectFrom('machine_outages as o')
      .innerJoin('machines as m', 'm.id', 'o.machine_id')
      .innerJoin('locations as l', 'l.id', 'm.location_id')
      .leftJoin('users as u', 'u.id', 'o.decided_by')
      .select([
        'o.id',
        'o.machine_id',
        'm.display_name',
        'l.name as location_name',
        'o.started_at',
        'o.ended_at',
        'o.status',
        'u.full_name as decided_by_name',
        'o.decided_at',
        'o.decision_note',
        'o.created_at',
      ]);
  }
}

interface OutageRentalRow {
  readonly id: string;
  readonly invoice_number: string | null;
  readonly brand_id: string;
  readonly brand_name: string;
  readonly slot_number: number;
  readonly days: number;
  readonly previous_ends_at: Date;
  readonly new_ends_at: Date;
  readonly deducted: string;
}

function toOutageRental(r: OutageRentalRow): OutageRentalRecord {
  return {
    rentalId: r.id,
    invoiceNumber: r.invoice_number,
    brandId: r.brand_id,
    brandName: r.brand_name,
    slotNumber: r.slot_number,
    days: r.days,
    previousEndsAt: r.previous_ends_at,
    newEndsAt: r.new_ends_at,
    deductedGraceFee: r.deducted,
  };
}

function toOutageRecord(r: {
  id: string;
  machine_id: string;
  display_name: string;
  location_name: string;
  started_at: Date;
  ended_at: Date | null;
  status: MachineOutageStatus;
  decided_by_name: string | null;
  decided_at: Date | null;
  decision_note: string | null;
  created_at: Date;
}): OutageRecord {
  return {
    id: r.id,
    machineId: r.machine_id,
    machineDisplayName: r.display_name,
    locationName: r.location_name,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    status: r.status,
    decidedByName: r.decided_by_name,
    decidedAt: r.decided_at,
    decisionNote: r.decision_note,
    createdAt: r.created_at,
  };
}
