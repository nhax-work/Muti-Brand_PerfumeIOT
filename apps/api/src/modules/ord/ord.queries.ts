/**
 * SQL của module ORD: đơn hàng, lịch sử trạng thái, danh mục kiosk. Bảng `payments` và
 * `payment_events` thuộc `payment/payment.queries.ts` — dùng chung với phiên thuê slot (ADR-0008).
 *
 * Hàm nào nhận `executor` thì chạy được trong transaction của người gọi — tạo đơn và webhook đều
 * phải ghi nhiều bảng cùng số phận.
 */

import { Inject, Injectable } from '@nestjs/common';
import type { Schema } from '@scentstation/contracts';
import { sql, type Kysely, type Selectable, type Transaction } from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import { doorOpenOn, openRefillSessionOn } from './sales-stop.js';
import type {
  BrandStatus,
  CommandStatus,
  Json,
  KioskInteractionType,
  MachineConnectionStatus,
  MachineOperatingMode,
  OrderStatus,
  Orders,
  RevenueOwnerType,
  SlotRentalStatus,
  SlotStatus,
} from '../../shared/db/types.generated.js';
import {
  brandScopedOrders,
  machineScopedById,
  OCCUPYING_RENTAL_STATUSES,
  type BrandScope,
  type MachineScope,
} from '../../shared/scoping/index.js';

type Executor = Kysely<DB>;

export interface OrderRecord {
  readonly id: string;
  readonly brandId: string;
  readonly slotRentalId: string;
  readonly revenueOwner: RevenueOwnerType;
  readonly machineId: string;
  readonly slotId: string;
  readonly fragranceProductId: string;
  readonly productNameSnapshot: string;
  readonly amount: string;
  readonly currency: string;
  readonly status: OrderStatus;
  readonly paymentReference: string;
  readonly idempotencyKey: string;
  readonly expiresAt: Date;
  readonly paidAt: Date | null;
  readonly dispensedAt: Date | null;
  readonly failureCode: string | null;
  readonly needsManualReview: boolean;
  /** Lúc khách chạm "Tôi đã sẵn sàng" trên kiosk (FR-ORD-43, ADR-0062). */
  readonly readyConfirmedAt: Date | null;
  readonly createdAt: Date;
}

export interface KioskMachineRecord {
  readonly id: string;
  readonly serialNumber: string;
  readonly status: MachineConnectionStatus;
  readonly operatingMode: MachineOperatingMode;
  readonly timeZone: string;
  /** Có phiếu nạp STARTED — cả máy dừng nhận đơn (FR-INV-30, ADR-0015 mục 6). */
  readonly hasOpenRefillSession: boolean;
  readonly doorOpen?: boolean;
}

/** Một slot của máy kèm hóa đơn đang chiếm dụng (nếu có) — đủ để quyết định bán được hay không. */
export interface SlotOfferRecord {
  readonly adminEnabled?: boolean;
  readonly slotId: string;
  readonly slotNumber: number;
  readonly slotStatus: SlotStatus;
  readonly activeBottleId: string | null;
  readonly rentalId: string | null;
  readonly rentalStatus: SlotRentalStatus | null;
  readonly brandId: string | null;
  readonly brandName: string | null;
  readonly brandStatus: BrandStatus | null;
  readonly pricePerSpray: string | null;
  readonly currency: string | null;
  readonly productId: string | null;
  readonly productName: string | null;
  readonly productDescription: string | null;
  readonly productImageUrl: string | null;
  readonly productFragranceNotes: Json | null;
  readonly productAllergenCodes: readonly Schema<'AllergenCode'>[];
  readonly productOtherAllergens: string | null;
  readonly productStatus: string | null;
  readonly productDeletedAt: Date | null;
  /** `null` khi slot chưa hiệu chuẩn (FR-MCH-06) — lệnh xịt không có liều để gửi. */
  readonly calibratedDosageMl: string | null;
  /** Khác null khi slot bị khóa vì bình bị rút (FR-MCH-21, ADR-0062). */
  readonly bottleCheckRequiredAt?: Date | null;
}

/** Hóa đơn đang chiếm dụng một slot và đã gắn sản phẩm — đích ghi sự kiện tương tác kiosk. */
export interface InteractionTarget {
  readonly slotId: string;
  readonly machineId: string;
  readonly slotRentalId: string;
  readonly brandId: string;
  readonly fragranceProductId: string;
}

export interface NewInteractionEvent extends InteractionTarget {
  readonly eventId: string;
  readonly eventType: KioskInteractionType;
  readonly kioskSessionId: string;
  readonly occurredAt: Date;
}

export interface KioskOrderRecord extends OrderRecord {
  readonly slotNumber: number;
  readonly commandStatus: CommandStatus | null;
  readonly commandAcknowledgedAt: Date | null;
}

export interface OrderHistoryRecord {
  readonly id: string;
  readonly fromStatus: OrderStatus | null;
  readonly toStatus: OrderStatus;
  readonly reason: string | null;
  readonly actorType: string;
  readonly actorId: string | null;
  readonly occurredAt: Date;
}

export interface OrderSearchFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly from?: Date | undefined;
  readonly to?: Date | undefined;
  readonly machineId?: string | undefined;
  readonly slotId?: string | undefined;
  readonly locationId?: string | undefined;
  readonly fragranceProductId?: string | undefined;
  readonly paymentReference?: string | undefined;
  readonly status?: OrderStatus | undefined;
  /** Nhân sự chỉ thấy đơn của máy mình phụ trách (ADR-0070). */
  readonly machineScope?: MachineScope | undefined;
}

export interface NewOrder {
  readonly brandId: string;
  readonly slotRentalId: string;
  readonly revenueOwner: RevenueOwnerType;
  readonly machineId: string;
  readonly slotId: string;
  readonly fragranceProductId: string;
  readonly productNameSnapshot: string;
  readonly amount: string;
  readonly currency: string;
  readonly paymentReference: string;
  readonly idempotencyKey: string;
  readonly expiresAt: Date;
  readonly createdAt: Date;
}

export interface StatusChange {
  readonly orderId: string;
  readonly brandId: string;
  readonly from: OrderStatus | null;
  readonly to: OrderStatus;
  /** Mã lý do (FR-ORD-18 AC2): `PAYMENT_CONFIRMED`, `ORDER_PAYMENT_TTL`, `ACTUATOR_FAULT`… */
  readonly reason: string;
  readonly actorType: 'SYSTEM' | 'USER' | 'DEVICE' | 'PAYMENT_PROVIDER';
  readonly actorId?: string | null;
  readonly metadata?: Record<string, unknown>;
  readonly at: Date;
}

/** Cột được cập nhật cùng lúc đổi trạng thái — KHÔNG gồm cột ảnh chụp (trigger ADR-0009 chặn). */
export interface OrderStateColumns {
  readonly paidAt?: Date;
  readonly dispensedAt?: Date;
  readonly failureCode?: string | null;
  readonly needsManualReview?: boolean;
}

@Injectable()
export class OrdQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Mở transaction; mọi hàm nhận `executor` chạy được bên trong. */
  transaction<T>(work: (tx: Transaction<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(work);
  }

  // -----------------------------------------------------------------------------------
  // Kiosk: máy, slot, danh mục
  // -----------------------------------------------------------------------------------

  async latestDoorReadings(machineId: string) {
    return this.db
      .selectFrom('sensor_readings')
      .select(['reading_type', 'numeric_value', 'measured_at', 'received_at'])
      .distinctOn('reading_type')
      .where('machine_id', '=', machineId)
      .where('reading_type', 'in', ['DOOR_1_OPEN', 'DOOR_2_OPEN'])
      .orderBy('reading_type')
      .orderBy('received_at', 'desc')
      .orderBy('id', 'desc')
      .execute();
  }

  async latestBottleReadings(machineId: string) {
    return this.db
      .selectFrom('sensor_readings as sr')
      .innerJoin('machine_slots as slot', 'slot.id', 'sr.slot_id')
      .select(['slot.slot_number', 'sr.numeric_value', 'sr.measured_at', 'sr.received_at'])
      .distinctOn('slot.slot_number')
      .where('sr.machine_id', '=', machineId)
      .where('slot.machine_id', '=', machineId)
      .where('sr.reading_type', '=', 'BOTTLE_PRESENCE')
      .orderBy('slot.slot_number')
      .orderBy('sr.received_at', 'desc')
      .orderBy('sr.id', 'desc')
      .execute();
  }

  /**
   * @param lock khóa dòng `machines` (chỉ dùng trong transaction tạo đơn). Mở phiếu nạp (INV) và ép
   *   bảo trì (MCH) khóa cùng dòng, nên không thao tác nào chen vào giữa bước kiểm "máy nhận đơn" và
   *   bước ghi đơn (FR-INV-30, FR-INV-32, ADR-0015, ADR-0017).
   */
  async findMachineBySerial(serialNumber: string, executor: Executor = this.db, lock = false) {
    const row = await executor
      .selectFrom('machines as m')
      .innerJoin('locations as l', 'l.id', 'm.location_id')
      .select(['m.id', 'm.serial_number', 'm.status', 'm.operating_mode', 'l.timezone'])
      .select(openRefillSessionOn('m.id').as('has_open_refill_session'))
      .select(doorOpenOn('m.id').as('door_open'))
      .where('m.serial_number', '=', serialNumber)
      .$if(lock, (qb) => qb.forUpdate('m'))
      .executeTakeFirst();
    if (!row) return null;
    const record: KioskMachineRecord = {
      id: row.id,
      serialNumber: row.serial_number,
      status: row.status,
      operatingMode: row.operating_mode,
      timeZone: row.timezone,
      hasOpenRefillSession: Boolean(row.has_open_refill_session),
      doorOpen: Boolean(row.door_open),
    };
    return record;
  }

  /**
   * Mọi slot của máy kèm hóa đơn đang chiếm dụng. `uq_slot_active_rental` bảo đảm mỗi slot tối đa
   * một hóa đơn ở trạng thái chiếm dụng, nên LEFT JOIN không nhân bản dòng.
   *
   * @param slotId chỉ lấy một slot (tạo đơn); bỏ trống để lấy cả máy (danh mục kiosk)
   */
  async listSlotOffers(
    machineId: string,
    slotId?: string,
    executor: Executor = this.db,
  ): Promise<SlotOfferRecord[]> {
    let query = executor
      .selectFrom('machine_slots as ms')
      .leftJoin('slot_rentals as sr', (join) =>
        join
          .onRef('sr.slot_id', '=', 'ms.id')
          .on('sr.status', 'in', [...OCCUPYING_RENTAL_STATUSES]),
      )
      .leftJoin('brands as b', 'b.id', 'sr.brand_id')
      .leftJoin('fragrance_products as fp', 'fp.id', 'sr.fragrance_product_id')
      .select([
        'ms.id as slot_id',
        'ms.slot_number',
        'ms.status as slot_status',
        'ms.admin_enabled',
        'ms.active_bottle_id',
        'sr.id as rental_id',
        'sr.status as rental_status',
        'sr.brand_id',
        'sr.price_per_spray',
        'sr.currency',
        'b.name as brand_name',
        'b.status as brand_status',
        'fp.id as product_id',
        'fp.name as product_name',
        'fp.description as product_description',
        'fp.image_url as product_image_url',
        'fp.fragrance_notes as product_fragrance_notes',
        'fp.allergen_codes as product_allergen_codes',
        'fp.other_allergens as product_other_allergens',
        'fp.status as product_status',
        'fp.deleted_at as product_deleted_at',
        'ms.calibrated_dosage_ml',
        'ms.bottle_check_required_at',
      ])
      .where('ms.machine_id', '=', machineId)
      .orderBy('ms.slot_number');
    if (slotId) query = query.where('ms.id', '=', slotId);

    const rows = await query.execute();
    return rows.map((r) => ({
      slotId: r.slot_id,
      slotNumber: r.slot_number,
      slotStatus: r.slot_status,
      adminEnabled: r.admin_enabled,
      activeBottleId: r.active_bottle_id,
      rentalId: r.rental_id,
      rentalStatus: r.rental_status,
      brandId: r.brand_id,
      brandName: r.brand_name,
      brandStatus: r.brand_status,
      pricePerSpray: r.price_per_spray,
      currency: r.currency,
      productId: r.product_id,
      productName: r.product_name,
      productDescription: r.product_description,
      productImageUrl: r.product_image_url,
      productFragranceNotes: r.product_fragrance_notes,
      productAllergenCodes: (r.product_allergen_codes ?? []) as Schema<'AllergenCode'>[],
      productOtherAllergens: r.product_other_allergens,
      productStatus: r.product_status,
      productDeletedAt: r.product_deleted_at,
      calibratedDosageMl: r.calibrated_dosage_ml,
      bottleCheckRequiredAt: r.bottle_check_required_at,
    }));
  }

  /** FR-ORD-24: máy đang có lệnh CUSTOMER chờ bấm nút (cùng tập trạng thái với index 3b). */
  async machineHasActiveCustomerCommand(machineId: string, executor: Executor = this.db) {
    const row = await executor
      .selectFrom('dispense_commands')
      .select('id')
      .where('machine_id', '=', machineId)
      .where('command_type', '=', 'CUSTOMER')
      .where('status', 'in', ['CREATED', 'SENT', 'ACKNOWLEDGED'])
      .executeTakeFirst();
    return row !== undefined;
  }

  /**
   * FR-ORD-35: đơn chờ thanh toán của máy (cùng tập trạng thái với `uq_machine_open_order` — tối đa
   * một). `expiresAt` để người gọi biết đơn đó còn chặn máy hay đã quá hạn mà job chưa quét.
   */
  async findOpenOrderOnMachine(
    machineId: string,
    executor: Executor = this.db,
  ): Promise<{ readonly id: string; readonly expiresAt: Date } | null> {
    const row = await executor
      .selectFrom('orders')
      .select(['id', 'expires_at'])
      .where('machine_id', '=', machineId)
      .where('status', 'in', ['CREATED', 'PENDING_PAYMENT'])
      .executeTakeFirst();
    return row ? { id: row.id, expiresAt: row.expires_at } : null;
  }

  // -----------------------------------------------------------------------------------
  // Kiosk: tương tác (FR-RPT-06)
  // -----------------------------------------------------------------------------------

  /**
   * Hóa đơn đang chiếm dụng từng slot và đã gắn sản phẩm — nguồn brand/rental/product cho sự kiện
   * tương tác. Slot không có hóa đơn như vậy không xuất hiện trong kết quả.
   */
  async listInteractionTargets(slotIds: readonly string[]): Promise<InteractionTarget[]> {
    if (slotIds.length === 0) return [];
    const rows = await this.db
      .selectFrom('machine_slots as ms')
      .innerJoin('slot_rentals as sr', 'sr.slot_id', 'ms.id')
      .select([
        'ms.id as slot_id',
        'ms.machine_id',
        'sr.id as rental_id',
        'sr.brand_id',
        'sr.fragrance_product_id',
      ])
      .where('ms.id', 'in', [...slotIds])
      .where('sr.status', 'in', [...OCCUPYING_RENTAL_STATUSES])
      .where('sr.fragrance_product_id', 'is not', null)
      .execute();
    return rows.map((r) => ({
      slotId: r.slot_id,
      machineId: r.machine_id,
      slotRentalId: r.rental_id,
      brandId: r.brand_id,
      fragranceProductId: r.fragrance_product_id as string,
    }));
  }

  /** `event_id` là khóa idempotency — gửi lại cùng eventId không tạo bản ghi mới. */
  async insertInteractionEvents(events: readonly NewInteractionEvent[]): Promise<void> {
    if (events.length === 0) return;
    await this.db
      .insertInto('kiosk_interaction_events')
      .values(
        events.map((e) => ({
          event_id: e.eventId,
          event_type: e.eventType,
          brand_id: e.brandId,
          slot_rental_id: e.slotRentalId,
          machine_id: e.machineId,
          slot_id: e.slotId,
          fragrance_product_id: e.fragranceProductId,
          kiosk_session_id: e.kioskSessionId,
          occurred_at: e.occurredAt,
        })),
      )
      .onConflict((oc) => oc.column('event_id').doNothing())
      .execute();
  }

  // -----------------------------------------------------------------------------------
  // Đơn hàng
  // -----------------------------------------------------------------------------------

  async findByIdempotencyKey(key: string, executor: Executor = this.db) {
    const row = await executor
      .selectFrom('orders')
      .selectAll()
      .where('idempotency_key', '=', key)
      .executeTakeFirst();
    return row ? toOrderRecord(row) : null;
  }

  /** Khóa đơn để đổi trạng thái — webhook và job hết hạn không giẫm lên nhau. */
  async lockOrder(orderId: string, executor: Executor): Promise<OrderRecord | null> {
    const row = await executor
      .selectFrom('orders')
      .selectAll()
      .where('id', '=', orderId)
      .forUpdate()
      .executeTakeFirst();
    return row ? toOrderRecord(row) : null;
  }

  async insertOrder(order: NewOrder, executor: Executor): Promise<OrderRecord> {
    const row = await executor
      .insertInto('orders')
      .values({
        brand_id: order.brandId,
        slot_rental_id: order.slotRentalId,
        revenue_owner: order.revenueOwner,
        machine_id: order.machineId,
        slot_id: order.slotId,
        fragrance_product_id: order.fragranceProductId,
        product_name_snapshot: order.productNameSnapshot,
        amount: order.amount,
        currency: order.currency,
        status: 'CREATED',
        payment_reference: order.paymentReference,
        idempotency_key: order.idempotencyKey,
        expires_at: order.expiresAt,
        created_at: order.createdAt,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    return toOrderRecord(row);
  }

  /** Một dòng lịch sử chuyển trạng thái (FR-ORD-18); dòng đầu của đơn là null → CREATED. */
  async insertHistory(change: StatusChange, executor: Executor): Promise<void> {
    await executor
      .insertInto('order_status_histories')
      .values({
        brand_id: change.brandId,
        order_id: change.orderId,
        from_status: change.from,
        to_status: change.to,
        reason: change.reason,
        metadata: change.metadata ? JSON.stringify(change.metadata) : null,
        actor_type: change.actorType,
        actor_id: change.actorId ?? null,
        occurred_at: change.at,
      })
      .execute();
  }

  /**
   * Đổi trạng thái có điều kiện `status = from` và ghi lịch sử, trong cùng executor. Trả `null` nếu
   * đơn không còn ở `from` — người gọi đã khóa đơn thì điều này không xảy ra.
   */
  async applyTransition(
    change: StatusChange & { readonly from: OrderStatus },
    columns: OrderStateColumns,
    executor: Executor,
  ): Promise<OrderRecord | null> {
    const row = await executor
      .updateTable('orders')
      .set({
        status: change.to,
        ...(columns.paidAt !== undefined ? { paid_at: columns.paidAt } : {}),
        ...(columns.dispensedAt !== undefined ? { dispensed_at: columns.dispensedAt } : {}),
        ...(columns.failureCode !== undefined ? { failure_code: columns.failureCode } : {}),
        ...(columns.needsManualReview !== undefined
          ? { needs_manual_review: columns.needsManualReview }
          : {}),
      })
      .where('id', '=', change.orderId)
      .where('status', '=', change.from)
      .returningAll()
      .executeTakeFirst();
    if (!row) return null;
    await this.insertHistory(change, executor);
    return toOrderRecord(row);
  }

  /**
   * Cắm cờ kiểm tra thủ công mà không đổi trạng thái (FR-ORD-14 AC2).
   *
   * @returns đơn vừa được cắm cờ; null nếu đơn đã có cờ từ trước — người gọi chỉ báo một lần
   */
  async flagManualReview(orderId: string, executor: Executor): Promise<OrderRecord | null> {
    const row = await executor
      .updateTable('orders')
      .set({ needs_manual_review: true })
      .where('id', '=', orderId)
      .where('needs_manual_review', '=', false)
      .returningAll()
      .executeTakeFirst();
    return row ? toOrderRecord(row) : null;
  }

  async clearManualReview(orderId: string, executor: Executor): Promise<void> {
    await executor
      .updateTable('orders')
      .set({ needs_manual_review: false })
      .where('id', '=', orderId)
      .execute();
  }

  /** Đơn PENDING_PAYMENT đã quá hạn, cũ nhất trước — cho job FR-ORD-16. */
  async listOverduePendingOrderIds(now: Date, limit: number): Promise<string[]> {
    const rows = await this.db
      .selectFrom('orders')
      .select('id')
      .where('status', '=', 'PENDING_PAYMENT')
      .where('expires_at', '<=', now)
      .orderBy('expires_at')
      .limit(limit)
      .execute();
    return rows.map((r) => r.id);
  }

  /** Trạng thái đơn cho kiosk: kèm số slot và lệnh CUSTOMER mới nhất (FR-ORD-11, FR-ORD-26). */
  async findKioskOrder(orderId: string): Promise<KioskOrderRecord | null> {
    const row = await this.db
      .selectFrom('orders as o')
      .innerJoin('machine_slots as ms', 'ms.id', 'o.slot_id')
      .leftJoinLateral(
        (eb) =>
          eb
            .selectFrom('dispense_commands as dc')
            .select(['dc.status', 'dc.acknowledged_at'])
            .whereRef('dc.order_id', '=', 'o.id')
            .where('dc.command_type', '=', 'CUSTOMER')
            .orderBy('dc.created_at', 'desc')
            .limit(1)
            .as('cmd'),
        (join) => join.onTrue(),
      )
      .selectAll('o')
      .select([
        'ms.slot_number',
        'cmd.status as command_status',
        'cmd.acknowledged_at as command_acknowledged_at',
      ])
      .where('o.id', '=', orderId)
      .executeTakeFirst();
    if (!row) return null;
    return {
      ...toOrderRecord(row),
      slotNumber: row.slot_number,
      commandStatus: row.command_status,
      commandAcknowledgedAt: row.command_acknowledged_at,
    };
  }

  /**
   * FR-ORD-43: ghi lúc khách chạm "Tôi đã sẵn sàng". Chỉ đơn PAID chưa có lệnh và chưa ghi — gọi lại,
   * hay gọi khi vòng ghi lệnh vừa nhặt đơn, không đổi gì.
   *
   * @returns true khi vừa ghi
   */
  async confirmReady(orderId: string, at: Date): Promise<boolean> {
    const result = await this.db
      .updateTable('orders')
      // GREATEST: đồng hồ lệch vài mili giây cũng không vi phạm chk_order_ready_after_paid.
      .set({ ready_confirmed_at: sql<Date>`GREATEST(${at}::timestamptz, paid_at)` })
      .where('id', '=', orderId)
      .where('status', '=', 'PAID')
      .where('ready_confirmed_at', 'is', null)
      .executeTakeFirst();
    return Number(result.numUpdatedRows) > 0;
  }

  // -----------------------------------------------------------------------------------
  // Tra cứu đơn cho web quản trị (FR-ORD-18, FR-ORD-22) — luôn qua brandScopedOrders
  // -----------------------------------------------------------------------------------

  async search(
    scope: BrandScope,
    filter: OrderSearchFilter,
  ): Promise<{ items: OrderRecord[]; total: number }> {
    let base = this.db
      .selectFrom('orders as o')
      .innerJoin('machines as m', 'm.id', 'o.machine_id')
      .where(brandScopedOrders(scope, 'o'))
      .where(machineScopedById(filter.machineScope ?? { kind: 'UNRESTRICTED' }, 'o.machine_id'));
    if (filter.from) base = base.where('o.created_at', '>=', filter.from);
    if (filter.to) base = base.where('o.created_at', '<', filter.to);
    if (filter.machineId) base = base.where('o.machine_id', '=', filter.machineId);
    if (filter.slotId) base = base.where('o.slot_id', '=', filter.slotId);
    // Lọc địa điểm qua machines chỉ để thu hẹp; phạm vi thương hiệu vẫn nằm ở brandScopedOrders.
    if (filter.locationId) base = base.where('m.location_id', '=', filter.locationId);
    if (filter.fragranceProductId) {
      base = base.where('o.fragrance_product_id', '=', filter.fragranceProductId);
    }
    if (filter.paymentReference) {
      base = base.where('o.payment_reference', '=', filter.paymentReference);
    }
    if (filter.status) base = base.where('o.status', '=', filter.status);

    const [rows, count] = await Promise.all([
      base
        .selectAll('o')
        .orderBy('o.created_at', 'desc')
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { items: rows.map(toOrderRecord), total: Number(count.total) };
  }

  /**
   * FR-ORD-19, FR-RPT-05: đơn khách đã trả tiền mà chưa nhận được lượt xịt và chưa được hoàn —
   * đơn bị gắn cờ kiểm tra thủ công, hoặc tiền về sau hạn (REFUND_PENDING). Cũ nhất trước: mục tiêu
   * BR-002 là xử lý trong 24 giờ.
   */
  async listNeedingReview(
    scope: BrandScope,
    page: { readonly page: number; readonly pageSize: number },
    machineScope: MachineScope = { kind: 'UNRESTRICTED' },
  ): Promise<{ items: OrderRecord[]; total: number }> {
    const base = this.db
      .selectFrom('orders as o')
      .where(brandScopedOrders(scope, 'o'))
      .where(machineScopedById(machineScope, 'o.machine_id'))
      .where('o.status', '<>', 'REFUNDED')
      .where((eb) =>
        eb.or([eb('o.needs_manual_review', '=', true), eb('o.status', '=', 'REFUND_PENDING')]),
      );

    const [rows, count] = await Promise.all([
      base
        .selectAll('o')
        .orderBy('o.created_at', 'asc')
        .limit(page.pageSize)
        .offset((page.page - 1) * page.pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { items: rows.map(toOrderRecord), total: Number(count.total) };
  }

  async findById(scope: BrandScope, orderId: string): Promise<OrderRecord | null> {
    const row = await this.db
      .selectFrom('orders as o')
      .selectAll('o')
      .where('o.id', '=', orderId)
      .where(brandScopedOrders(scope, 'o'))
      .executeTakeFirst();
    return row ? toOrderRecord(row) : null;
  }

  async listHistory(orderId: string): Promise<OrderHistoryRecord[]> {
    const rows = await this.db
      .selectFrom('order_status_histories')
      .select(['id', 'from_status', 'to_status', 'reason', 'actor_type', 'actor_id', 'occurred_at'])
      .where('order_id', '=', orderId)
      // Hai dòng tạo đơn (null → CREATED → PENDING_PAYMENT) cùng một mốc thời gian vì ghi trong một
      // transaction; dòng có from_status NULL luôn đứng đầu.
      .orderBy('occurred_at')
      .orderBy(sql`from_status is null`, 'desc')
      .execute();
    return rows.map((r) => ({
      id: r.id,
      fromStatus: r.from_status,
      toStatus: r.to_status,
      reason: r.reason,
      actorType: r.actor_type,
      actorId: r.actor_id,
      occurredAt: r.occurred_at,
    }));
  }

  /** Đơn trên máy theo trạng thái, cũ trước — cho máy bị ép bảo trì (FR-MNT-17, ADR-0017). */
  async listOrderIdsOnMachine(
    machineId: string,
    statuses: readonly OrderStatus[],
    executor: Executor = this.db,
  ): Promise<string[]> {
    const rows = await executor
      .selectFrom('orders')
      .select('id')
      .where('machine_id', '=', machineId)
      .where('status', 'in', [...statuses])
      .orderBy('created_at')
      .orderBy('id')
      .execute();
    return rows.map((r) => r.id);
  }
}

function toOrderRecord(row: Selectable<Orders>): OrderRecord {
  return {
    id: row.id,
    brandId: row.brand_id,
    slotRentalId: row.slot_rental_id,
    revenueOwner: row.revenue_owner,
    machineId: row.machine_id,
    slotId: row.slot_id,
    fragranceProductId: row.fragrance_product_id,
    productNameSnapshot: row.product_name_snapshot,
    amount: row.amount,
    currency: row.currency,
    status: row.status,
    paymentReference: row.payment_reference,
    idempotencyKey: row.idempotency_key,
    expiresAt: row.expires_at,
    paidAt: row.paid_at,
    dispensedAt: row.dispensed_at,
    failureCode: row.failure_code,
    needsManualReview: row.needs_manual_review,
    readyConfirmedAt: row.ready_confirmed_at,
    createdAt: row.created_at,
  };
}
