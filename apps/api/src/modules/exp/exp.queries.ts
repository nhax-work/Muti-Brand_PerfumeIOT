import { Inject, Injectable } from '@nestjs/common';
import type { components } from '@scentstation/contracts';
import { sql, type Kysely } from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import type { BottleReturnMethod, BottleStatus } from '../../shared/db/types.generated.js';
import { MEDIA_STORAGE, type MediaStorage } from '../../adapters/media/index.js';
import { SPEC_CONSTRAINTS } from '../../shared/config/constraints.generated.js';
import { relocationPending } from '../../shared/rentals/index.js';
import {
  brandNotHeld,
  MACHINE_OF,
  machineScopedById,
  type BrandHoldPeriod,
  type MachineScope,
} from '../../shared/scoping/index.js';

export type BottleReturnDto = components['schemas']['BottleReturn'];
export type BottleDto = components['schemas']['Bottle'];

export interface BottleReturnFilters {
  readonly brandId?: string;
  readonly open?: boolean;
  readonly page?: number;
  readonly pageSize?: number;
  /** Nhân viên kho chỉ thấy phiếu trả hàng của máy mình phụ trách (ADR-0068). */
  readonly machineScope?: MachineScope;
}

/** Ghi trong transaction của service để thông báo và audit cùng số phận với nghiệp vụ. */
type Executor = Kysely<DB>;

export interface RentalForReturnInfo {
  readonly id: string;
  readonly invoiceNumber: string | null;
  readonly brandId: string;
  readonly slotId: string;
  readonly status: string;
  readonly nonRenewalRequestedAt: Date | null;
  readonly returnMethod: BottleReturnMethod | null;
  readonly brandAddress: string | null;
  /** Kết quả gỡ máy: đã chọn hoàn tiền thì trả hàng theo lựa chọn này (FR-SLT-60). */
  readonly refundedRelocation: {
    readonly returnMethod: BottleReturnMethod;
    readonly shippingAddress: string | null;
  } | null;
}

/** Phiếu trả hàng còn mở cùng số hóa đơn — đủ để job nhắc hạn và thanh lý soạn thông báo. */
export interface OpenBottleReturnRow {
  readonly id: string;
  readonly brandId: string;
  readonly slotRentalId: string;
  readonly invoiceNumber: string | null;
  readonly pickupDeadline: Date;
}

/** Lượng còn lại của chai giữ theo ước tính `current_estimated_ml`, không cân (FR-INV-15, ADR-0019). */
export interface BottleToReturnInput {
  readonly bottleId: string;
}

export interface CreateBottleReturnData {
  readonly slotRentalId: string;
  readonly brandId: string;
  readonly returnMethod: BottleReturnMethod;
  readonly shippingAddress: string | null;
  readonly readyAt: Date;
  readonly pickupDeadline: Date;
  readonly createdBy: string;
  readonly bottles: readonly BottleToReturnInput[];
}

export interface HandoverBottleReturnData {
  readonly recipientName: string;
  readonly handedOverAt: Date;
  readonly handedOverBy: string;
  readonly trackingNumber: string | null;
}

function mapBottleRow(row: Record<string, unknown>): BottleDto {
  return {
    id: String(row.id),
    brandId: String(row.brand_id),
    owner: (row.owner as BottleDto['owner']) ?? 'BRAND',
    batchId: String(row.batch_id),
    fragranceProductId: row.fragrance_product_id ? String(row.fragrance_product_id) : undefined,
    identifier: String(row.identifier),
    initialVolumeMl: Number(row.initial_volume_ml),
    currentEstimatedMl: Number(row.current_estimated_ml),
    status: row.status as BottleDto['status'],
    installedSlotId: row.installed_slot_id ? String(row.installed_slot_id) : null,
    expiresAt: row.expires_at ? new Date(row.expires_at as string | Date).toISOString() : null,
    sourceRentalId: row.source_rental_id ? String(row.source_rental_id) : null,
    liquidatedAt: row.liquidated_at
      ? new Date(row.liquidated_at as string | Date).toISOString()
      : null,
    bottleReturnId: row.bottle_return_id ? String(row.bottle_return_id) : null,
    kind: (row.kind as BottleDto['kind']) ?? 'ORIGINAL',
    decantSessionId: row.decant_session_id ? String(row.decant_session_id) : null,
    // Phiếu trả hàng thương hiệu xem được — không kèm mã tem (ADR-0038 mục 5.3).
    sealCode: null,
  };
}

type MediaUrls = Pick<MediaStorage, 'publicUrl'>;

function mapReturnRow(
  row: Record<string, unknown>,
  bottles: readonly BottleDto[],
  media: MediaUrls,
): BottleReturnDto {
  const iso = (value: unknown) => (value ? new Date(value as string | Date).toISOString() : null);
  const photos = row.packing_photos as string[];
  const receivedAt = iso(row.received_at);
  return {
    id: String(row.id),
    slotRentalId: String(row.slot_rental_id),
    brandId: String(row.brand_id),
    returnMethod: row.return_method as BottleReturnMethod,
    shippingAddress: (row.shipping_address as string | null) ?? null,
    readyAt: new Date(row.ready_at as string | Date).toISOString(),
    pickupDeadline: new Date(row.pickup_deadline as string | Date).toISOString(),
    handedOverAt: iso(row.handed_over_at),
    recipientName: (row.recipient_name as string | null) ?? null,
    trackingNumber: (row.tracking_number as string | null) ?? null,
    forfeitedAt: iso(row.forfeited_at),
    packingPhotoUrls: photos.map((key) => media.publicUrl(key)),
    awaitingReceipt:
      row.return_method === 'SHIP_TO_BRAND' &&
      Boolean(row.handed_over_at) &&
      !receivedAt &&
      photos.length > 0,
    receivedAt,
    autoReceived: receivedAt !== null && row.received_by === null,
    damageReportUntil: receivedAt
      ? new Date(
          new Date(receivedAt).getTime() +
            SPEC_CONSTRAINTS.RETURN_DAMAGE_REPORT_HOURS * 60 * 60 * 1000,
        ).toISOString()
      : null,
    hasPendingDamageReport: Boolean(row.has_pending_damage_report),
    bottles: [...bottles],
    createdAt: new Date(row.created_at as string | Date).toISOString(),
  };
}

/** Phiếu còn báo cáo hỏng chờ duyệt, để Super Admin tìm ra phiếu cần xử lý (FR-EXP-31). */
const HAS_PENDING_REPORT = sql<boolean>`exists (
  select 1 from bottle_return_damage_reports rp
   where rp.bottle_return_id = bottle_returns.id and rp.status = 'PENDING')`.as(
  'has_pending_damage_report',
);

@Injectable()
export class ExpQueries {
  /** Chỉ lộ dữ liệu cần cho kho trả hàng, không lộ giá thuê hay nội dung hợp đồng. */
  async listReturnCandidates(
    filters: { page: number; pageSize: number; q?: string; machineScope?: MachineScope },
    now: Date,
  ) {
    type CandidateRow = {
      id: string;
      invoice_number: string | null;
      brand_name: string;
      brand_id: string;
      machine_name: string;
      machine_serial: string;
      slot_number: number;
      ends_at: Date;
      status: string;
      non_renewal: boolean;
      refunded: boolean;
      pending: boolean;
      bottles: Array<{
        id: string;
        identifier: string;
        status: string;
        currentEstimatedMl: number;
        location: 'WAREHOUSE' | 'SLOT';
      }>;
    };
    const result = await sql<{ items: CandidateRow[]; total: string }>`
      WITH candidates AS (
        SELECT r.id, r.invoice_number, r.brand_id, br.name AS brand_name,
               m.display_name AS machine_name, m.serial_number AS machine_serial,
               s.slot_number, r.ends_at, r.status,
               r.non_renewal_requested_at IS NOT NULL AS non_renewal,
               EXISTS (SELECT 1 FROM rental_relocations rr WHERE rr.slot_rental_id = r.id
                         AND rr.status IN ('REFUND_PENDING', 'REFUNDED')) AS refunded,
               ${relocationPending('r.id')} AS pending,
               stock.bottles
          FROM slot_rentals r
          JOIN brands br ON br.id = r.brand_id
          JOIN machine_slots s ON s.id = r.slot_id
          JOIN machines m ON m.id = s.machine_id
          CROSS JOIN LATERAL (
            SELECT jsonb_agg(jsonb_build_object(
                     'id', b.id, 'identifier', b.identifier, 'status', b.status,
                     'currentEstimatedMl', b.current_estimated_ml,
                     'location', CASE WHEN s.active_bottle_id = b.id THEN 'SLOT' ELSE 'WAREHOUSE' END)
                     ORDER BY b.identifier) AS bottles
              FROM bottles b
             WHERE b.brand_id = r.brand_id AND b.owner = 'BRAND' AND b.bottle_return_id IS NULL
               AND b.status IN ('IN_STOCK', 'INSTALLED', 'LOW', 'EMPTY', 'EXPIRED', 'DAMAGED')
               AND (s.active_bottle_id = b.id OR
                    (b.status <> 'INSTALLED' AND NOT EXISTS
                      (SELECT 1 FROM machine_slots other_slot WHERE other_slot.active_bottle_id = b.id)))
          ) stock
         WHERE r.status IN ('ACTIVE', 'EXPIRING', 'GRACE', 'TERMINATED')
           AND (r.ends_at <= ${now} OR r.non_renewal_requested_at IS NOT NULL OR r.status = 'TERMINATED')
           AND stock.bottles IS NOT NULL
           AND ${machineScopedById(filters.machineScope ?? { kind: 'UNRESTRICTED' }, 'm.id')}
           AND (${filters.q ?? ''} = '' OR concat_ws(' ', r.id::text, r.invoice_number,
                 br.name, m.display_name, m.serial_number) ILIKE ${'%' + (filters.q ?? '') + '%'})
      ), paged AS (
        SELECT * FROM candidates ORDER BY ends_at, id
         LIMIT ${filters.pageSize} OFFSET ${(filters.page - 1) * filters.pageSize}
      )
      SELECT coalesce(jsonb_agg(paged ORDER BY ends_at, id), '[]'::jsonb) AS items,
             (SELECT count(*) FROM candidates) AS total FROM paged
    `.execute(this.db);
    return {
      items: (result.rows[0]?.items ?? []).map((r) => ({
        slotRentalId: r.id,
        invoiceNumber: r.invoice_number,
        brandId: r.brand_id,
        brandName: r.brand_name,
        machineName: r.machine_name,
        machineSerial: r.machine_serial,
        slotNumber: r.slot_number,
        endsAt: new Date(r.ends_at).toISOString(),
        status: r.status,
        canCreate: !r.pending && (r.non_renewal || (r.status === 'TERMINATED' && r.refunded)),
        blockedReason: r.pending
          ? ('AWAITING_RELOCATION' as const)
          : !r.non_renewal && !(r.status === 'TERMINATED' && r.refunded)
            ? ('NON_RENEWAL_REQUIRED' as const)
            : null,
        bottles: r.bottles,
      })),
      total: Number(result.rows[0]?.total ?? 0),
    };
  }

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MEDIA_STORAGE) private readonly media: MediaStorage,
  ) {}

  async listBottleReturns(
    filters: BottleReturnFilters,
  ): Promise<{ items: BottleReturnDto[]; total: number }> {
    const page = Math.max(1, filters.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
    const offset = (page - 1) * pageSize;

    let countQuery = this.db
      .selectFrom('bottle_returns')
      .select((eb) => eb.fn.countAll<string>().as('count'));

    let selectQuery = this.db
      .selectFrom('bottle_returns')
      .selectAll('bottle_returns')
      .select(HAS_PENDING_REPORT)
      .orderBy('bottle_returns.created_at', 'desc')
      .limit(pageSize)
      .offset(offset);

    if (filters.machineScope) {
      const inScope = machineScopedById(
        filters.machineScope,
        MACHINE_OF.bottleReturn('bottle_returns'),
      );
      countQuery = countQuery.where(inScope);
      selectQuery = selectQuery.where(inScope);
    }

    if (filters.brandId) {
      countQuery = countQuery.where('brand_id', '=', filters.brandId);
      selectQuery = selectQuery.where('brand_id', '=', filters.brandId);
    }

    if (filters.open) {
      countQuery = countQuery.where('handed_over_at', 'is', null).where('forfeited_at', 'is', null);
      selectQuery = selectQuery
        .where('handed_over_at', 'is', null)
        .where('forfeited_at', 'is', null);
    }

    const [countRes, rows] = await Promise.all([
      countQuery.executeTakeFirst(),
      selectQuery.execute(),
    ]);

    const total = Number(countRes?.count ?? 0);
    if (rows.length === 0) {
      return { items: [], total };
    }

    const returnIds = rows.map((r: { id: string }) => r.id);
    const bottlesRows = await this.db
      .selectFrom('bottles')
      .selectAll('bottles')
      .where('bottle_return_id', 'in', returnIds)
      .execute();

    const bottlesByReturnId = new Map<string, BottleDto[]>();
    for (const b of bottlesRows) {
      const returnId = b.bottle_return_id!;
      const list = bottlesByReturnId.get(returnId) ?? [];
      list.push(mapBottleRow(b as Record<string, unknown>));
      bottlesByReturnId.set(returnId, list);
    }

    const items = rows.map((r: Record<string, unknown>) =>
      mapReturnRow(r, bottlesByReturnId.get(String(r.id)) ?? [], this.media),
    );

    return { items, total };
  }

  async findBottleReturnById(
    id: string,
    executor: Executor = this.db,
  ): Promise<BottleReturnDto | null> {
    const row = await executor
      .selectFrom('bottle_returns')
      .selectAll('bottle_returns')
      .select(HAS_PENDING_REPORT)
      .where('id', '=', id)
      .executeTakeFirst();

    if (!row) return null;

    const bottlesRows = await executor
      .selectFrom('bottles')
      .selectAll('bottles')
      .where('bottle_return_id', '=', id)
      .execute();

    const bottles = bottlesRows.map((b: Record<string, unknown>) => mapBottleRow(b));
    return mapReturnRow(row as Record<string, unknown>, bottles, this.media);
  }

  async findRentalForReturn(
    slotRentalId: string,
    executor: Executor = this.db,
  ): Promise<RentalForReturnInfo | null> {
    const row = await executor
      .selectFrom('slot_rentals')
      .innerJoin('brands', 'brands.id', 'slot_rentals.brand_id')
      .leftJoin('rental_relocations as rl', (join) =>
        join
          .onRef('rl.slot_rental_id', '=', 'slot_rentals.id')
          .on('rl.status', 'in', ['REFUND_PENDING', 'REFUNDED']),
      )
      .select([
        'rl.return_method as refund_return_method',
        'rl.shipping_address as refund_shipping_address',
        'slot_rentals.id',
        'slot_rentals.invoice_number',
        'slot_rentals.brand_id',
        'slot_rentals.slot_id',
        'slot_rentals.status',
        'slot_rentals.non_renewal_requested_at',
        'slot_rentals.return_method',
        'brands.contact_info',
      ])
      .where('slot_rentals.id', '=', slotRentalId)
      .executeTakeFirst();

    if (!row) return null;

    let address: string | null = null;
    if (row.contact_info && typeof row.contact_info === 'object') {
      const ci = row.contact_info as { address?: string };
      if (typeof ci.address === 'string' && ci.address.trim()) {
        address = ci.address.trim();
      }
    }

    return {
      id: row.id,
      invoiceNumber: row.invoice_number,
      brandId: row.brand_id,
      slotId: row.slot_id,
      status: row.status,
      nonRenewalRequestedAt: row.non_renewal_requested_at
        ? new Date(row.non_renewal_requested_at)
        : null,
      returnMethod: row.return_method,
      brandAddress: address,
      refundedRelocation: row.refund_return_method
        ? { returnMethod: row.refund_return_method, shippingAddress: row.refund_shipping_address }
        : null,
    };
  }

  /**
   * Khóa hóa đơn rồi kiểm thương hiệu đã chọn xong cách xử lý khi gỡ máy chưa (FR-SLT-59) — chưa chọn mà
   * đóng hóa đơn thì mất quyền được chuyển slot hoặc hoàn tiền.
   */
  async lockRentalAwaitingChoice(rentalId: string, tx: Executor): Promise<boolean> {
    await tx
      .selectFrom('slot_rentals')
      .select('id')
      .where('id', '=', rentalId)
      .forUpdate()
      .execute();
    const row = await tx
      .selectFrom('slot_rentals')
      .select(relocationPending('slot_rentals.id').as('pending'))
      .where('id', '=', rentalId)
      .executeTakeFirst();
    return row?.pending ?? false;
  }

  async findBottlesByIds(bottleIds: readonly string[]) {
    if (bottleIds.length === 0) return [];
    return this.db
      .selectFrom('bottles')
      .selectAll('bottles')
      .where('id', 'in', [...bottleIds])
      .execute();
  }

  async lockReturnableBottles(
    bottleIds: readonly string[],
    brandId: string,
    slotId: string,
    tx: Executor,
  ) {
    return tx
      .selectFrom('bottles as b')
      .select('b.id')
      .where('b.id', 'in', [...bottleIds])
      .where('b.brand_id', '=', brandId)
      .where('b.owner', '=', 'BRAND')
      .where('b.bottle_return_id', 'is', null)
      .where('b.status', 'in', ['IN_STOCK', 'INSTALLED', 'LOW', 'EMPTY', 'EXPIRED', 'DAMAGED'])
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('machine_slots as ms')
              .select('ms.id')
              .whereRef('ms.active_bottle_id', '=', 'b.id')
              .where('ms.id', '<>', slotId),
          ),
        ),
      )
      .orderBy('b.id')
      .forUpdate()
      .execute();
  }

  /** Tạo phiếu, tháo chai, khóa slot và đóng hóa đơn — chạy trong `trx` của service. */
  async createBottleReturn(data: CreateBottleReturnData, trx: Executor): Promise<BottleReturnDto> {
    // 1. Tạo bản ghi bottle_returns
    const [insertedReturn] = await trx
      .insertInto('bottle_returns')
      .values({
        slot_rental_id: data.slotRentalId,
        brand_id: data.brandId,
        return_method: data.returnMethod,
        shipping_address: data.shippingAddress,
        ready_at: data.readyAt,
        pickup_deadline: data.pickupDeadline,
        created_by: data.createdBy,
      })
      .returningAll()
      .execute();

    if (!insertedReturn) {
      throw new Error('Failed to insert bottle return record');
    }

    const returnId = insertedReturn.id;

    // 2. Cập nhật các chai trong phiếu:
    // status = 'RETURNED_TO_BRAND', bottle_return_id = returnId, removed_at
    for (const item of data.bottles) {
      await trx
        .updateTable('bottles')
        .set({
          status: 'RETURNED_TO_BRAND' as BottleStatus,
          bottle_return_id: returnId,
          removed_at: data.readyAt,
          updated_at: new Date(),
        })
        .where('id', '=', item.bottleId)
        .where('brand_id', '=', data.brandId)
        .execute();
    }

    // 3. Cập nhật slot máy: chuyển status UNAVAILABLE (FR-MCH-17), tháo chai active_bottle_id = null
    // Lấy slotId từ rental
    const rental = await trx
      .selectFrom('slot_rentals')
      .select(['slot_id'])
      .where('id', '=', data.slotRentalId)
      .executeTakeFirst();

    if (rental?.slot_id) {
      await trx
        .updateTable('machine_slots')
        .set({
          status: 'UNAVAILABLE',
          active_bottle_id: null,
          updated_at: new Date(),
        })
        .where('id', '=', rental.slot_id)
        .execute();
    }

    // 4. Cập nhật hóa đơn slot_rentals sang CLOSED. Hóa đơn kết thúc do gỡ máy giữ TERMINATED.
    await trx
      .updateTable('slot_rentals')
      .set({
        status: 'CLOSED',
        updated_at: new Date(),
      })
      .where('id', '=', data.slotRentalId)
      .where('status', '<>', 'TERMINATED')
      .execute();

    return (await this.findBottleReturnById(returnId, trx))!;
  }

  async handOverBottleReturn(
    id: string,
    data: HandoverBottleReturnData,
    executor: Executor,
  ): Promise<BottleReturnDto | null> {
    const updated = await executor
      .updateTable('bottle_returns')
      .set({
        handed_over_at: data.handedOverAt,
        handed_over_by: data.handedOverBy,
        recipient_name: data.recipientName,
        tracking_number: data.trackingNumber,
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .where('handed_over_at', 'is', null)
      .where('forfeited_at', 'is', null)
      .returning('id')
      .executeTakeFirst();
    return updated ? this.findBottleReturnById(id, executor) : null;
  }

  /**
   * Quét các phiếu đến mốc pickup_deadline - 3 ngày chưa gửi email nhắc Brand Admin (FR-EXP-28).
   */
  async findExpiringReturnsForReminder(now: Date): Promise<OpenBottleReturnRow[]> {
    const threshold = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    return (
      this.openReturns()
        .where('br.reminder_sent_at', 'is', null)
        .where('br.pickup_deadline', '<=', threshold)
        // Phiếu đã quá hạn thì job thanh lý báo thay — không nhắc một hạn đã qua.
        .where('br.pickup_deadline', '>', now)
        .execute()
        .then((rows) => rows.map(toOpenReturnRow))
    );
  }

  /**
   * Đánh dấu đã nhắc. Chỉ phiếu chưa nhắc và còn mở mới đổi — hai nhịp job chồng nhau không nhắc
   * hai lần.
   *
   * @returns true nếu nhịp này là nhịp đánh dấu
   */
  async markReminderSent(id: string, sentAt: Date, executor: Executor): Promise<boolean> {
    const result = await executor
      .updateTable('bottle_returns')
      .set({
        reminder_sent_at: sentAt,
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .where('reminder_sent_at', 'is', null)
      .where('handed_over_at', 'is', null)
      .where('forfeited_at', 'is', null)
      .executeTakeFirst();
    return Number(result.numUpdatedRows) > 0;
  }

  /**
   * Quét các phiếu đã quá pickup_deadline mà chưa nhận (FR-EXP-28).
   */
  async findOverdueReturns(now: Date): Promise<OpenBottleReturnRow[]> {
    return this.openReturns()
      .where('br.pickup_deadline', '<', now)
      .execute()
      .then((rows) => rows.map(toOpenReturnRow));
  }

  /**
   * Gỡ đình chỉ: dời hạn nhận hàng của phiếu còn mở đúng bằng phần thời gian bị giữ, tính từ mốc muộn hơn
   * giữa lúc bị giữ và lúc phiếu sẵn sàng. Xóa mốc đã nhắc để thương hiệu được nhắc theo hạn mới.
   */
  async shiftPickupDeadlines(
    hold: BrandHoldPeriod,
    tx: Executor,
  ): Promise<{ id: string; before: Date; after: Date }[]> {
    const { rows } = await sql<{ id: string; before: Date; after: Date }>`
      WITH due AS (
        SELECT id, pickup_deadline AS deadline,
               greatest(${hold.heldFrom}::timestamptz, ready_at) AS held_from
          FROM bottle_returns
         WHERE brand_id = ${hold.brandId} AND handed_over_at IS NULL AND forfeited_at IS NULL
           FOR UPDATE
      )
      UPDATE bottle_returns r
         SET pickup_deadline = due.deadline + (${hold.releasedAt}::timestamptz - due.held_from),
             reminder_sent_at = NULL,
             updated_at = ${hold.releasedAt}
        FROM due
       WHERE r.id = due.id
         AND due.deadline > due.held_from
         AND ${hold.releasedAt}::timestamptz > due.held_from
      RETURNING r.id, due.deadline AS before, r.pickup_deadline AS after`.execute(tx);
    return rows;
  }

  /**
   * Phiếu chưa bàn giao, chưa thanh lý, kèm số hóa đơn. Bỏ qua thương hiệu đang bị giữ: hàng chưa nhận
   * được nên hạn đang tạm dừng (FR-BND-11).
   */
  private openReturns() {
    return this.db
      .selectFrom('bottle_returns as br')
      .innerJoin('slot_rentals as sr', 'sr.id', 'br.slot_rental_id')
      .select([
        'br.id',
        'br.brand_id',
        'br.slot_rental_id',
        'br.pickup_deadline',
        'sr.invoice_number',
      ])
      .where('br.handed_over_at', 'is', null)
      .where('br.forfeited_at', 'is', null)
      .where(brandNotHeld('br.brand_id'));
  }

  /**
   * Chuyển quyền sở hữu các chai của phiếu quá hạn sang PLATFORM và LIQUIDATED.
   *
   * @returns true nếu nhịp này thanh lý phiếu — phiếu vừa được bàn giao hay đã thanh lý thì không
   */
  async forfeitBottleReturn(id: string, now: Date, executor: Executor): Promise<boolean> {
    const result = await executor
      .updateTable('bottle_returns')
      .set({
        forfeited_at: now,
        updated_at: new Date(),
      })
      .where('id', '=', id)
      // Hạn có thể vừa được dời khi gỡ đình chỉ (FR-BND-11).
      .where('pickup_deadline', '<', now)
      .where('handed_over_at', 'is', null)
      .where('forfeited_at', 'is', null)
      .executeTakeFirst();
    if (Number(result.numUpdatedRows) === 0) return false;

    await executor
      .updateTable('bottles')
      .set({
        status: 'LIQUIDATED' as BottleStatus,
        owner: 'PLATFORM',
        liquidated_at: now,
        updated_at: new Date(),
      })
      .where('bottle_return_id', '=', id)
      .execute();
    return true;
  }
}

function toOpenReturnRow(row: {
  id: string;
  brand_id: string;
  slot_rental_id: string;
  pickup_deadline: Date | string;
  invoice_number: string | null;
}): OpenBottleReturnRow {
  return {
    id: row.id,
    brandId: row.brand_id,
    slotRentalId: row.slot_rental_id,
    invoiceNumber: row.invoice_number,
    pickupDeadline: new Date(row.pickup_deadline),
  };
}
