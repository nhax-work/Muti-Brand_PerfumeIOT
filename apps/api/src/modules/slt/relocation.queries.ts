/**
 * SQL của `rental_relocations` và việc chuyển slot, kết thúc hóa đơn khi gỡ máy (FR-SLT-59 ÷ 61,
 * ADR-0037 mục 6). Chỉ module slt được import file này (QT3).
 *
 * Thứ tự khóa chung: máy → thương hiệu → slot → hóa đơn (theo UUID) → bản ghi chuyển slot.
 */

import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import type {
  BottleReturnMethod,
  RentalRelocationStatus,
  SlotRentalStatus,
} from '../../shared/db/types.generated.js';
import {
  brandNotHeld,
  brandScopedByColumn,
  lockBrandHold,
  type BrandHoldPeriod,
  type BrandScope,
} from '../../shared/scoping/index.js';
import type { RelocatableRental } from './relocation-value.js';

type Executor = Kysely<DB>;

/** Hóa đơn chặn slot — cùng tập với `excl_slot_rental_overlap`. */
const BLOCKING = sql`('DRAFT', 'ACTIVE', 'EXPIRING', 'GRACE', 'LIQUIDATED')`;

export interface AffectedRental extends RelocatableRental {
  readonly id: string;
  readonly brandId: string;
  readonly slotId: string;
  readonly slotNumber: number;
  readonly invoiceNumber: string | null;
  /** Lần chuyển slot trước mà kỳ thuê chưa kịp chạy tiếp. */
  readonly waitingRelocationId: string | null;
}

export interface RelocationRecord {
  readonly id: string;
  readonly slotRentalId: string;
  readonly invoiceNumber: string | null;
  readonly rentalStatus: SlotRentalStatus;
  readonly monthlyRentPrice: string | null;
  readonly currency: string;
  readonly brandId: string;
  readonly brandName: string;
  readonly machineId: string;
  readonly machineDisplayName: string;
  readonly locationName: string;
  readonly decommissionReason: 'MACHINE_REMOVED' | 'LOCATION_CLOSED';
  readonly fromSlotId: string;
  readonly fromSlotNumber: number;
  readonly status: RentalRelocationStatus;
  readonly notifiedAt: Date;
  readonly notifiedBy: string;
  readonly respondBy: Date;
  readonly remainingDays: number;
  readonly remainingValue: string;
  readonly toSlotId: string | null;
  readonly toSlotNumber: number | null;
  readonly toMachineDisplayName: string | null;
  readonly returnMethod: BottleReturnMethod | null;
  readonly shippingAddress: string | null;
  readonly decidedAt: Date | null;
  readonly decidedBy: string | null;
  readonly resumedAt: Date | null;
  readonly refundReference: string | null;
  readonly refundedAt: Date | null;
}

export interface RelocationFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly status?: RentalRelocationStatus | undefined;
  readonly machineId?: string | undefined;
  readonly slotRentalId?: string | undefined;
}

export interface RelocationSlotRecord {
  readonly slotId: string;
  readonly slotNumber: number;
  readonly machineId: string;
  readonly machineDisplayName: string;
  readonly locationName: string;
  readonly monthlyRentPrice: string;
}

export interface TargetSlot {
  readonly machineId: string;
  readonly monthlyRentPrice: string | null;
  readonly status: string;
  readonly hasBottle: boolean;
  readonly isRented: boolean;
  readonly machineInService: boolean;
}

@Injectable()
export class RelocationQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  // -----------------------------------------------------------------------------------
  // Báo gỡ máy (FR-SLT-59)
  // -----------------------------------------------------------------------------------

  /**
   * Máy còn phiên thuê chưa thanh toán hoặc phiếu nạp đang mở. Phiên đã hết giờ giữ chỗ nhưng chưa bị hủy
   * vẫn tính, vì webhook tới muộn vẫn ghi nhận được.
   */
  async hasOpenWork(machineId: string, tx: Executor): Promise<boolean> {
    const { rows } = await sql<{ open: boolean }>`
      select exists (
               select 1
                 from slot_rentals r
                 join machine_slots s on s.id = r.slot_id
                where s.machine_id = ${machineId} and r.status = 'DRAFT' and r.paid_at is null)
          or exists (
               select 1 from refill_sessions
                where machine_id = ${machineId} and status = 'STARTED') as open`.execute(tx);
    return rows[0]!.open;
  }

  /** Khóa chia sẻ theo thứ tự UUID mọi thương hiệu có hóa đơn trên máy, trước khi khóa hóa đơn. */
  async lockMachineBrands(machineId: string, tx: Executor): Promise<void> {
    await sql`
      select b.id from brands b
       where b.id in (select r.brand_id
                        from slot_rentals r
                        join machine_slots s on s.id = r.slot_id
                       where s.machine_id = ${machineId} and r.status in ${BLOCKING})
       order by b.id
         for share`.execute(tx);
  }

  /**
   * Hóa đơn phải cho thương hiệu chọn: DRAFT đã trả tiền, ACTIVE, EXPIRING, GRACE. Hóa đơn gia hạn DRAFT
   * đi cùng hóa đơn còn hiệu lực trước nó nên không có dòng riêng. Gọi sau khi đã khóa hóa đơn của máy.
   */
  async affectedRentals(machineId: string, tx: Executor): Promise<AffectedRental[]> {
    const { rows } = await sql<{
      id: string;
      brand_id: string;
      slot_id: string;
      slot_number: number;
      invoice_number: string | null;
      status: SlotRentalStatus;
      starts_at: Date;
      ends_at: Date;
      duration_months: number | null;
      rent_amount: string | null;
      storage_amount: string | null;
      compensated_days: string;
      waiting_id: string | null;
      waiting_days: number | null;
      renewal_amount: string;
    }>`
      select r.id, r.brand_id, r.slot_id, s.slot_number, r.invoice_number, r.status, r.starts_at,
             r.ends_at, r.duration_months, r.rent_amount, r.storage_amount,
             (select coalesce(sum(e.days), 0) from rental_extensions e
               where e.slot_rental_id = r.id) as compensated_days,
             w.id as waiting_id, w.remaining_days as waiting_days,
             (select coalesce(sum(n.rent_amount + n.storage_amount), 0)::numeric(19, 4)
                from slot_rentals n
               where n.previous_rental_id = r.id and n.status = 'DRAFT'
                 and n.paid_at is not null) as renewal_amount
        from slot_rentals r
        join machine_slots s on s.id = r.slot_id
        left join rental_relocations w
               on w.slot_rental_id = r.id and w.status = 'RELOCATED'
              and w.resumed_at is null and w.superseded_at is null
       where s.machine_id = ${machineId}
         and (r.status in ('ACTIVE', 'EXPIRING', 'GRACE')
              or (r.status = 'DRAFT' and r.paid_at is not null
                  and not exists (
                    select 1 from slot_rentals p
                     where p.id = r.previous_rental_id
                       and p.status in ('ACTIVE', 'EXPIRING', 'GRACE'))))
       order by r.id`.execute(tx);
    return rows.map((r) => ({
      id: r.id,
      brandId: r.brand_id,
      slotId: r.slot_id,
      slotNumber: r.slot_number,
      invoiceNumber: r.invoice_number,
      status: r.status,
      startsAt: r.starts_at,
      endsAt: r.ends_at,
      durationMonths: r.duration_months,
      rentAmount: r.rent_amount,
      storageAmount: r.storage_amount,
      compensatedDays: Number(r.compensated_days),
      waitingRelocationId: r.waiting_id,
      waitingDays: r.waiting_days,
      paidRenewalAmount: r.renewal_amount,
    }));
  }

  async supersede(id: string, at: Date, tx: Executor): Promise<void> {
    await tx
      .updateTable('rental_relocations')
      .set({ superseded_at: at })
      .where('id', '=', id)
      .execute();
  }

  async insert(
    row: {
      readonly rental: AffectedRental;
      readonly machineId: string;
      readonly notifiedAt: Date;
      readonly notifiedBy: string;
      readonly respondBy: Date;
      readonly remainingDays: number;
      readonly remainingValue: string;
    },
    tx: Executor,
  ): Promise<string> {
    const inserted = await tx
      .insertInto('rental_relocations')
      .values({
        slot_rental_id: row.rental.id,
        brand_id: row.rental.brandId,
        machine_id: row.machineId,
        from_slot_id: row.rental.slotId,
        notified_at: row.notifiedAt,
        notified_by: row.notifiedBy,
        respond_by: row.respondBy,
        remaining_days: row.remainingDays,
        remaining_value: row.remainingValue,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return inserted.id;
  }

  // -----------------------------------------------------------------------------------
  // Xem
  // -----------------------------------------------------------------------------------

  async list(
    scope: BrandScope,
    filter: RelocationFilter,
  ): Promise<{ items: RelocationRecord[]; total: number }> {
    let base = this.base(this.db).where(brandScopedByColumn(scope, 'rl.brand_id'));
    if (filter.status) base = base.where('rl.status', '=', filter.status);
    if (filter.machineId) base = base.where('rl.machine_id', '=', filter.machineId);
    if (filter.slotRentalId) base = base.where('rl.slot_rental_id', '=', filter.slotRentalId);
    const [count, rows] = await Promise.all([
      base
        .clearSelect()
        .select((eb) => eb.fn.countAll<string>().as('total'))
        .executeTakeFirstOrThrow(),
      base
        .orderBy('rl.notified_at', 'desc')
        .orderBy('rl.id')
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize)
        .execute(),
    ]);
    return { items: rows.map(toRecord), total: Number(count.total) };
  }

  async find(
    scope: BrandScope,
    id: string,
    executor: Executor = this.db,
  ): Promise<RelocationRecord | null> {
    const row = await this.base(executor)
      .where('rl.id', '=', id)
      .where(brandScopedByColumn(scope, 'rl.brand_id'))
      .executeTakeFirst();
    return row ? toRecord(row) : null;
  }

  /**
   * Slot chuyển tới được: còn trống, ở máy khác đang hoạt động, cùng giá thuê đã chụp. Chỉ trả vị trí và
   * giá, không nói gì về thương hiệu từng thuê (BR-012).
   */
  async candidateSlots(
    relocation: Pick<RelocationRecord, 'machineId' | 'monthlyRentPrice'>,
  ): Promise<RelocationSlotRecord[]> {
    const { rows } = await sql<{
      slot_id: string;
      slot_number: number;
      machine_id: string;
      display_name: string;
      location_name: string;
      monthly_rent_price: string;
    }>`
      select s.id as slot_id, s.slot_number, m.id as machine_id, m.display_name,
             l.name as location_name, s.monthly_rent_price
        from machine_slots s
        join machines m on m.id = s.machine_id
        join locations l on l.id = m.location_id
       where m.id <> ${relocation.machineId}
         and m.decommissioned_at is null
         and m.operating_mode = 'NORMAL'
         and l.status = 'ACTIVE'
         and s.status <> 'DISABLED'
         and s.status <> 'MAINTENANCE' and s.admin_enabled = true
         and s.active_bottle_id is null
         and s.monthly_rent_price = ${relocation.monthlyRentPrice}::numeric
         and not exists (
           select 1 from slot_rentals r where r.slot_id = s.id and r.status in ${BLOCKING})
       order by l.name, m.display_name, s.slot_number
       limit 200`.execute(this.db);
    return rows.map((r) => ({
      slotId: r.slot_id,
      slotNumber: r.slot_number,
      machineId: r.machine_id,
      machineDisplayName: r.display_name,
      locationName: r.location_name,
      monthlyRentPrice: r.monthly_rent_price,
    }));
  }

  // -----------------------------------------------------------------------------------
  // Quyết định (FR-SLT-60)
  // -----------------------------------------------------------------------------------

  /** Khóa chia sẻ thương hiệu. @returns thương hiệu có đang bị giữ không (hạn chọn tạm dừng) */
  isBrandHeld(brandId: string, tx: Executor): Promise<boolean> {
    return lockBrandHold(brandId, tx);
  }

  async machineOfSlot(slotId: string, executor: Executor = this.db): Promise<string | null> {
    const row = await executor
      .selectFrom('machine_slots')
      .select('machine_id')
      .where('id', '=', slotId)
      .executeTakeFirst();
    return row?.machine_id ?? null;
  }

  /** Khóa hai slot theo thứ tự UUID rồi đọc slot đích. Máy chứa chúng phải được khóa trước. */
  async lockTargetSlot(
    fromSlotId: string,
    toSlotId: string,
    tx: Executor,
  ): Promise<TargetSlot | null> {
    await tx
      .selectFrom('machine_slots')
      .select('id')
      .where('id', 'in', [fromSlotId, toSlotId])
      .orderBy('id')
      .forUpdate()
      .execute();
    const { rows } = await sql<{
      machine_id: string;
      monthly_rent_price: string | null;
      status: string;
      has_bottle: boolean;
      is_rented: boolean;
      in_service: boolean;
    }>`
      select s.machine_id, s.monthly_rent_price, s.status,
             s.active_bottle_id is not null as has_bottle,
             exists (select 1 from slot_rentals r
                      where r.slot_id = s.id and r.status in ${BLOCKING}) as is_rented,
             (s.admin_enabled = true and s.status <> 'MAINTENANCE' and m.decommissioned_at is null and m.operating_mode = 'NORMAL'
              and l.status = 'ACTIVE') as in_service
        from machine_slots s
        join machines m on m.id = s.machine_id
        join locations l on l.id = m.location_id
       where s.id = ${toSlotId}`.execute(tx);
    const row = rows[0];
    return row
      ? {
          machineId: row.machine_id,
          monthlyRentPrice: row.monthly_rent_price,
          status: row.status,
          hasBottle: row.has_bottle,
          isRented: row.is_rented,
          machineInService: row.in_service,
        }
      : null;
  }

  /** Khóa hóa đơn cùng hóa đơn gia hạn DRAFT theo UUID, rồi khóa bản ghi và đọc lại. */
  async lockForDecision(
    relocation: Pick<RelocationRecord, 'id' | 'slotRentalId'>,
    tx: Executor,
  ): Promise<RelocationRecord> {
    await sql`
      select id from slot_rentals
       where id = ${relocation.slotRentalId}
          or (previous_rental_id = ${relocation.slotRentalId} and status = 'DRAFT')
       order by id
         for update`.execute(tx);
    await tx
      .selectFrom('rental_relocations')
      .select('id')
      .where('id', '=', relocation.id)
      .forUpdate()
      .execute();
    return (await this.find({ kind: 'UNRESTRICTED' }, relocation.id, tx))!;
  }

  /**
   * Chuyển hóa đơn sang slot mới. Kỳ tạm giữ chỗ tới hết thời gian chờ lắp chai cộng số ngày còn lại; kỳ
   * thật được đặt lúc lắp chai (`resume`, hoặc kích hoạt với hóa đơn chưa bắt đầu).
   */
  async moveRental(
    params: {
      readonly rentalId: string;
      readonly toSlotId: string;
      readonly at: Date;
      readonly stockingDays: number;
      readonly remainingDays: number;
      readonly expiringDays: number;
    },
    tx: Executor,
  ): Promise<void> {
    const waiting = sql`${params.at}::timestamptz + ${params.stockingDays}::int * interval '24 hours'`;
    // Hóa đơn gia hạn còn ở slot cũ nên dời hóa đơn chính trước không chồng kỳ với nó.
    await sql`
      update slot_rentals
         set slot_id = ${params.toSlotId},
             starts_at = case when status = 'DRAFT' then ${params.at} else starts_at end,
             ends_at = case
               when status = 'DRAFT' and duration_months is not null
                 then ${waiting} + duration_months * interval '1 month'
               else ${waiting} + ${params.remainingDays}::int * interval '24 hours' end,
             status = case
               when status = 'DRAFT' then status
               when ${params.stockingDays + params.remainingDays}::int <= ${params.expiringDays}::int
                 then 'EXPIRING'
               else 'ACTIVE' end::slot_rental_status,
             updated_at = ${params.at}
       where id = ${params.rentalId}`.execute(tx);
    await sql`
      update slot_rentals n
         set slot_id = r.slot_id,
             starts_at = r.ends_at,
             ends_at = r.ends_at + (n.ends_at - n.starts_at),
             updated_at = ${params.at}
        from slot_rentals r
       where r.id = ${params.rentalId}
         and n.previous_rental_id = r.id
         and n.status = 'DRAFT'`.execute(tx);
  }

  async markRelocated(
    id: string,
    decision: { readonly toSlotId: string; readonly by: string; readonly at: Date },
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('rental_relocations')
      .set({
        status: 'RELOCATED',
        to_slot_id: decision.toSlotId,
        decided_at: decision.at,
        decided_by: decision.by,
      })
      .where('id', '=', id)
      .execute();
  }

  /** Kết thúc hóa đơn cùng hóa đơn gia hạn DRAFT đã trả, và ghi cách trả hàng. */
  async terminateForRefund(
    relocation: Pick<RelocationRecord, 'id' | 'slotRentalId' | 'notifiedBy'>,
    decision: {
      readonly returnMethod: BottleReturnMethod;
      readonly shippingAddress: string | null;
      readonly by: string | null;
      readonly at: Date;
      readonly reason: string;
      /** Giá trị hoàn bằng 0: ghi đã hoàn luôn với mã này. */
      readonly zeroReference: string | null;
    },
    tx: Executor,
  ): Promise<void> {
    await sql`
      update slot_rentals
         set status = 'TERMINATED', terminated_reason = ${decision.reason},
             updated_at = ${decision.at}
       where id = ${relocation.slotRentalId}
          or (previous_rental_id = ${relocation.slotRentalId} and status = 'DRAFT')`.execute(tx);
    const zero = decision.zeroReference !== null;
    await tx
      .updateTable('rental_relocations')
      .set({
        status: zero ? 'REFUNDED' : 'REFUND_PENDING',
        return_method: decision.returnMethod,
        shipping_address: decision.shippingAddress,
        decided_at: decision.at,
        decided_by: decision.by,
        refund_reference: decision.zeroReference,
        refunded_by: zero ? relocation.notifiedBy : null,
        refunded_at: zero ? decision.at : null,
      })
      .where('id', '=', relocation.id)
      .execute();
  }

  /** Bản ghi quá hạn trả lời; thương hiệu đang bị giữ thì hạn tạm dừng (FR-BND-11). */
  async findOverdue(now: Date, batchSize: number): Promise<RelocationRecord[]> {
    const rows = await this.base(this.db)
      .where('rl.status', '=', 'PENDING')
      .where('rl.respond_by', '<=', now)
      .where(brandNotHeld('rl.brand_id'))
      .orderBy('rl.respond_by')
      .limit(batchSize)
      .execute();
    return rows.map(toRecord);
  }

  // -----------------------------------------------------------------------------------
  // Chạy tiếp kỳ thuê ở slot mới
  // -----------------------------------------------------------------------------------

  async findOverdueWaiting(decidedBefore: Date, batchSize: number): Promise<string[]> {
    const rows = await this.db
      .selectFrom('rental_relocations as rl')
      .innerJoin('slot_rentals as sr', 'sr.id', 'rl.slot_rental_id')
      .select('rl.slot_rental_id')
      .where('rl.status', '=', 'RELOCATED')
      .where('rl.resumed_at', 'is', null)
      .where('rl.superseded_at', 'is', null)
      .where('rl.decided_at', '<=', decidedBefore)
      .where('sr.status', 'in', ['ACTIVE', 'EXPIRING'])
      .orderBy('rl.decided_at')
      .limit(batchSize)
      .execute();
    return rows.map((r) => r.slot_rental_id);
  }

  /** Hóa đơn đang chờ chạy tiếp: chính hóa đơn này, hoặc hóa đơn mà nó gia hạn. Đọc không khóa. */
  async waitingRentalId(rentalId: string, executor: Executor): Promise<string | null> {
    const row = await executor
      .selectFrom('rental_relocations as rl')
      .innerJoin('slot_rentals as sr', (join) =>
        join.on((eb) =>
          eb.or([
            eb('sr.id', '=', eb.ref('rl.slot_rental_id')),
            eb('sr.previous_rental_id', '=', eb.ref('rl.slot_rental_id')),
          ]),
        ),
      )
      .select('rl.slot_rental_id')
      .where('sr.id', '=', rentalId)
      .where('rl.status', '=', 'RELOCATED')
      .where('rl.resumed_at', 'is', null)
      .where('rl.superseded_at', 'is', null)
      .executeTakeFirst();
    return row?.slot_rental_id ?? null;
  }

  /** Lần chuyển slot còn chờ chạy tiếp của một hóa đơn đã khóa. */
  async lockWaiting(
    rentalId: string,
    tx: Executor,
  ): Promise<{ id: string; remainingDays: number; decidedAt: Date } | null> {
    const row = await tx
      .selectFrom('rental_relocations')
      .select(['id', 'remaining_days', 'decided_at'])
      .where('slot_rental_id', '=', rentalId)
      .where('status', '=', 'RELOCATED')
      .where('resumed_at', 'is', null)
      .where('superseded_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    return row
      ? { id: row.id, remainingDays: row.remaining_days, decidedAt: row.decided_at! }
      : null;
  }

  /**
   * Kỳ thuê chạy tiếp lúc `at`: hạn mới = `at` + số ngày còn lại, hóa đơn gia hạn DRAFT dời theo và giữ
   * độ dài. Hóa đơn và lần chuyển slot phải được khóa trước.
   *
   * @returns hạn mới
   */
  async resume(
    params: {
      readonly relocationId: string;
      readonly rentalId: string;
      readonly remainingDays: number;
      readonly expiringDays: number;
      readonly at: Date;
    },
    tx: Executor,
  ): Promise<Date> {
    const endsAt = new Date(params.at.getTime() + params.remainingDays * 24 * 60 * 60 * 1000);
    const moveRenewal = () =>
      sql`
        update slot_rentals
           set starts_at = ${endsAt}, ends_at = ${endsAt}::timestamptz + (ends_at - starts_at),
               updated_at = ${params.at}
         where previous_rental_id = ${params.rentalId} and status = 'DRAFT'`.execute(tx);
    const current = await tx
      .selectFrom('slot_rentals')
      .select('ends_at')
      .where('id', '=', params.rentalId)
      .executeTakeFirstOrThrow();
    // Hạn lùi ra sau thì dời hóa đơn gia hạn trước, ngược lại dời sau, để không lúc nào chồng kỳ.
    const later = endsAt > current.ends_at;
    if (later) await moveRenewal();
    await tx
      .updateTable('slot_rentals')
      .set({
        ends_at: endsAt,
        status: params.remainingDays <= params.expiringDays ? 'EXPIRING' : 'ACTIVE',
        updated_at: params.at,
      })
      .where('id', '=', params.rentalId)
      .execute();
    if (!later) await moveRenewal();
    await this.markResumed(params.relocationId, params.at, tx);
    return endsAt;
  }

  async markResumed(id: string, at: Date, tx: Executor): Promise<void> {
    await tx
      .updateTable('rental_relocations')
      .set({ resumed_at: at })
      .where('id', '=', id)
      .execute();
  }

  // -----------------------------------------------------------------------------------
  // Hoàn tiền (FR-SLT-61) và gỡ đình chỉ (FR-BND-11)
  // -----------------------------------------------------------------------------------

  async lockRelocation(id: string, tx: Executor): Promise<RelocationRecord | null> {
    await tx
      .selectFrom('rental_relocations')
      .select('id')
      .where('id', '=', id)
      .forUpdate()
      .execute();
    return this.find({ kind: 'UNRESTRICTED' }, id, tx);
  }

  /** Cùng điều kiện với chi trả doanh thu (FR-SLT-53). Chỉ đọc hai cờ, không đọc bản mã hóa tài khoản. */
  async canReceiveMoney(brandId: string, tx: Executor): Promise<boolean> {
    const row = await tx
      .selectFrom('brands')
      .select('id')
      .where('id', '=', brandId)
      .where('legal_verified_at', 'is not', null)
      .where('payout_account_ciphertext', 'is not', null)
      .executeTakeFirst();
    return Boolean(row);
  }

  async markRefunded(
    id: string,
    refund: { readonly reference: string; readonly by: string; readonly at: Date },
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('rental_relocations')
      .set({
        status: 'REFUNDED',
        refund_reference: refund.reference,
        refunded_by: refund.by,
        refunded_at: refund.at,
      })
      .where('id', '=', id)
      .execute();
  }

  /** Dời hạn chọn đúng bằng phần thời gian bị giữ, tính từ mốc muộn hơn giữa lúc bị giữ và lúc báo gỡ. */
  async shiftResponseDeadlines(
    hold: BrandHoldPeriod,
    tx: Executor,
  ): Promise<{ id: string; before: Date; after: Date }[]> {
    const { rows } = await sql<{ id: string; before: Date; after: Date }>`
      WITH due AS (
        SELECT id, respond_by AS deadline,
               greatest(${hold.heldFrom}::timestamptz, notified_at) AS held_from
          FROM rental_relocations
         WHERE brand_id = ${hold.brandId} AND status = 'PENDING'
         ORDER BY id
           FOR UPDATE
      )
      UPDATE rental_relocations r
         SET respond_by = due.deadline + (${hold.releasedAt}::timestamptz - due.held_from)
        FROM due
       WHERE r.id = due.id
         AND due.deadline > due.held_from
         AND ${hold.releasedAt}::timestamptz > due.held_from
      RETURNING r.id, due.deadline AS before, r.respond_by AS after`.execute(tx);
    return rows;
  }

  private base(executor: Executor) {
    return executor
      .selectFrom('rental_relocations as rl')
      .innerJoin('slot_rentals as sr', 'sr.id', 'rl.slot_rental_id')
      .innerJoin('brands as b', 'b.id', 'rl.brand_id')
      .innerJoin('machines as m', 'm.id', 'rl.machine_id')
      .innerJoin('locations as l', 'l.id', 'm.location_id')
      .innerJoin('machine_slots as fs', 'fs.id', 'rl.from_slot_id')
      .leftJoin('machine_slots as ts', 'ts.id', 'rl.to_slot_id')
      .leftJoin('machines as tm', 'tm.id', 'ts.machine_id')
      .select([
        'rl.id',
        'rl.slot_rental_id',
        'sr.invoice_number',
        'sr.status as rental_status',
        'sr.monthly_rent_price',
        'sr.currency',
        'rl.brand_id',
        'b.name as brand_name',
        'rl.machine_id',
        'm.display_name as machine_name',
        'm.decommission_reason',
        'l.name as location_name',
        'rl.from_slot_id',
        'fs.slot_number as from_slot_number',
        'rl.status',
        'rl.notified_at',
        'rl.notified_by',
        'rl.respond_by',
        'rl.remaining_days',
        'rl.remaining_value',
        'rl.to_slot_id',
        'ts.slot_number as to_slot_number',
        'tm.display_name as to_machine_name',
        'rl.return_method',
        'rl.shipping_address',
        'rl.decided_at',
        'rl.decided_by',
        'rl.resumed_at',
        'rl.refund_reference',
        'rl.refunded_at',
      ]);
  }
}

function toRecord(r: {
  id: string;
  slot_rental_id: string;
  invoice_number: string | null;
  rental_status: SlotRentalStatus;
  monthly_rent_price: string | null;
  currency: string;
  brand_id: string;
  brand_name: string;
  machine_id: string;
  machine_name: string;
  decommission_reason: string | null;
  location_name: string;
  from_slot_id: string;
  from_slot_number: number;
  status: RentalRelocationStatus;
  notified_at: Date;
  notified_by: string;
  respond_by: Date;
  remaining_days: number;
  remaining_value: string;
  to_slot_id: string | null;
  to_slot_number: number | null;
  to_machine_name: string | null;
  return_method: BottleReturnMethod | null;
  shipping_address: string | null;
  decided_at: Date | null;
  decided_by: string | null;
  resumed_at: Date | null;
  refund_reference: string | null;
  refunded_at: Date | null;
}): RelocationRecord {
  return {
    id: r.id,
    slotRentalId: r.slot_rental_id,
    invoiceNumber: r.invoice_number,
    rentalStatus: r.rental_status,
    monthlyRentPrice: r.monthly_rent_price,
    currency: r.currency,
    brandId: r.brand_id,
    brandName: r.brand_name,
    machineId: r.machine_id,
    machineDisplayName: r.machine_name,
    locationName: r.location_name,
    decommissionReason: r.decommission_reason as RelocationRecord['decommissionReason'],
    fromSlotId: r.from_slot_id,
    fromSlotNumber: r.from_slot_number,
    status: r.status,
    notifiedAt: r.notified_at,
    notifiedBy: r.notified_by,
    respondBy: r.respond_by,
    remainingDays: r.remaining_days,
    remainingValue: r.remaining_value,
    toSlotId: r.to_slot_id,
    toSlotNumber: r.to_slot_number,
    toMachineDisplayName: r.to_machine_name,
    returnMethod: r.return_method,
    shippingAddress: r.shipping_address,
    decidedAt: r.decided_at,
    decidedBy: r.decided_by,
    resumedAt: r.resumed_at,
    refundReference: r.refund_reference,
    refundedAt: r.refunded_at,
  };
}
