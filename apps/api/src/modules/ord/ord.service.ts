/**
 * Đơn hàng một lượt xịt (FR-ORD-01..18, FR-REV-01..03).
 *
 * Không biết HTTP (QT2, ADR-0003): cùng các hàm này được gọi từ controller kiosk, từ webhook thanh
 * toán, và từ tuần 5 là từ luồng lệnh xịt (DSP) và scheduler.
 */

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { DoorAccessStore } from '../../shared/device/door-access.js';
import { MqttClientAdapter } from '../../adapters/mqtt/mqtt.client.js';
import { buildKioskDiagnostics } from './kiosk-diagnostics.js';
import type { Schema } from '@scentstation/contracts';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import type { Kysely } from 'kysely';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import type { DB } from '../../shared/db/index.js';
import type { KioskInteractionType, RevenueOwnerType } from '../../shared/db/types.generated.js';
import { AppError, notFoundFor } from '../../shared/errors/index.js';
import { formatAmount } from '../../shared/format/index.js';
import { PerMinuteRateLimiter } from '../../shared/http/rate-limiter.js';
import type { BrandScope, MachineScope } from '../../shared/scoping/index.js';
import { AlrService } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { canCreateDispenseCommand, canTransition } from './order-status.js';
import { queueWaitStartedAt } from './order-queue.js';
import {
  OrdQueries,
  type OrderRecord,
  type OrderSearchFilter,
  type OrderStateColumns,
  type SlotOfferRecord,
  type StatusChange,
} from './ord.queries.js';
import { newPaymentReference } from './payment/payment-reference.js';
import { PaymentQueries } from './payment/payment.queries.js';
import { PaymentService } from './payment/payment.service.js';
import { revenueOwnerFor } from './revenue-owner.js';
import { assertMachineAcceptsOrders } from './sales-stop.js';

type Order = Schema<'Order'>;
type OrderCreated = Schema<'OrderCreated'>;
type OrderStatusView = Schema<'OrderStatusView'>;
type KioskCatalog = Schema<'KioskCatalog'>;
type OrderStatusHistoryEntry = Schema<'OrderStatusHistoryEntry'>;

type Executor = Kysely<DB>;

/** Số lần thử lại khi mã tham chiếu ngẫu nhiên trùng (xác suất ~1/31⁶ mỗi ngày mỗi lần). */
const REFERENCE_ATTEMPTS = 3;
/** Quyền xử lý đơn cần kiểm tra và phiếu khiếu nại (FR-ORD-20). */
const ORDER_REFUND = 'order.refund';

/** Trạng thái khách cần mã tham chiếu sự cố để liên hệ hỗ trợ (FR-ORD-21). */
const SUPPORT_STATUSES = new Set(['FAILED', 'REFUND_PENDING', 'REFUNDED']);

export interface CreateOrderInput {
  readonly machineSerial: string;
  readonly slotId: string;
  readonly kioskSessionId?: string | undefined;
  /** Header Idempotency-Key — `orders.idempotency_key`. */
  readonly idempotencyKey: string;
}

export interface KioskInteractionInput {
  /** Khóa idempotency do kiosk sinh — `kiosk_interaction_events.event_id`. */
  readonly eventId: string;
  readonly eventType: KioskInteractionType;
  readonly slotId: string;
  readonly kioskSessionId: string;
  readonly occurredAt: Date;
}

/** Kết cục của đơn khi lệnh xịt kết thúc — spec/contracts/mqtt.md §6 "Ánh xạ". */
export interface DispenseOrderOutcome {
  readonly to: 'DISPENSED' | 'FAILED' | 'FORFEITED';
  /** Mã trong spec/errors.md (`PRESS_TIMEOUT`, `ACTUATOR_FAULT`…); `null` khi thành công. */
  readonly failureCode: string | null;
  readonly manualReview: boolean;
  /**
   * Lệnh đã bị quét sang `UNKNOWN` (và đơn bị cắm cờ kiểm tra) trước khi kết quả thật về. Kết cục
   * `FORFEITED` khi đó gỡ cờ: đơn mất lượt không bao giờ vào kiểm tra thủ công (FR-ORD-27).
   */
  readonly resolvesUnknown?: boolean;
  readonly commandToken: string;
  /** Thời điểm thiết bị kích hoạt cơ cấu (`executed_at`) — ghi vào `dispensed_at`. */
  readonly at: Date;
}

/** Kết quả webhook thanh toán thành công cho một đơn — cùng hình dạng với phía phiên thuê slot. */
export type OrderPaymentOutcome =
  | { readonly kind: 'PAID' }
  | { readonly kind: 'REFUND_PENDING'; readonly reason: 'ORDER_EXPIRED' | 'ORDER_NOT_PAYABLE' };

@Injectable()
export class OrdService {
  private readonly logger = new Logger('OrdService');
  /** NFR-SEC-06: số lần tạo đơn mới mỗi máy mỗi phút — chống spam làm nghẽn cổng thanh toán. */
  private readonly orderLimiter: PerMinuteRateLimiter;

  constructor(
    @Inject(OrdQueries) private readonly queries: OrdQueries,
    @Inject(PaymentService) private readonly payments: PaymentService,
    @Inject(PaymentQueries) private readonly paymentQueries: PaymentQueries,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(AlrService) private readonly alr: Pick<AlrService, 'notifyPermissionHolders'>,
    @Optional() @Inject(DoorAccessStore) private readonly doorAccess?: DoorAccessStore,
    @Optional() @Inject(MqttClientAdapter) private readonly mqtt?: MqttClientAdapter,
  ) {
    // Ngưỡng đọc lười: hằng có thể bị ghi đè qua biến môi trường (app-config.ts).
    this.orderLimiter = new PerMinuteRateLimiter(clock, () =>
      config.constraint('ORDER_RATE_LIMIT_PER_MIN'),
    );
  }

  // -----------------------------------------------------------------------------------
  // Kiosk
  // -----------------------------------------------------------------------------------

  /** FR-ORD-01, FR-ORD-02: danh mục trên kiosk. Slot không bán được KHÔNG kèm thương hiệu (BR-012). */
  async getKioskCatalog(machineSerial: string): Promise<KioskCatalog> {
    const machine = await this.queries.findMachineBySerial(machineSerial);
    if (!machine) throw new AppError('NOT_FOUND', 'ord.machineNotFound');
    const offers = await this.queries.listSlotOffers(machine.id);
    const readings = await this.queries.latestDoorReadings(machine.id);
    const bottleReadings = await this.queries.latestBottleReadings(machine.id);
    const now = this.clock.now().getTime();
    const maxAge = this.config.constraint('MACHINE_OFFLINE_SEC') * 1000;
    const doors = ([1, 2] as const).map((doorNumber) => {
      const reading = readings.find((r) => r.reading_type === `DOOR_${doorNumber}_OPEN`);
      const age = reading ? now - reading.received_at.getTime() : Infinity;
      const fresh = machine.status === 'ONLINE' && age >= 0 && age <= maxAge;
      const value = reading?.numeric_value;
      const status: 'OPEN' | 'CLOSED' | 'UNKNOWN' =
        !fresh || value === null || value === undefined
          ? 'UNKNOWN'
          : Number(value) === 1
            ? 'OPEN'
            : 'CLOSED';
      return { doorNumber, status, measuredAt: reading?.measured_at.toISOString() ?? null };
    });
    return {
      ...(this.mqtt
        ? { diagnostics: buildKioskDiagnostics(this.mqtt.diagnostics(machineSerial)) }
        : {}),
      doors,
      bottles: [1, 2, 3, 4, 5].map((slotNumber) => {
        const reading = bottleReadings.find((r) => r.slot_number === slotNumber);
        const age = reading ? now - reading.received_at.getTime() : Infinity;
        const fresh = machine.status === 'ONLINE' && age >= 0 && age <= maxAge;
        const value = reading?.numeric_value;
        const status: 'PRESENT' | 'ABSENT' | 'UNKNOWN' =
          !fresh || value === null || value === undefined
            ? 'UNKNOWN'
            : Number(value) === 1
              ? 'PRESENT'
              : Number(value) === 0
                ? 'ABSENT'
                : 'UNKNOWN';
        return { slotNumber, status, measuredAt: reading?.measured_at.toISOString() ?? null };
      }),
      machineSerial: machine.serialNumber,
      machineStatus: machine.status,
      // Kiosk chọn màn tạm ngưng theo trường này, nên mọi lý do `createNew` từ chối đơn mới phải hiện
      // ở đây — nếu không khách chỉ biết máy ngừng bán sau khi đã bấm thanh toán (FR-INV-30).
      operatingMode:
        machine.operatingMode === 'NORMAL' &&
        (machine.hasOpenRefillSession || this.doorAccess?.until(machine.id) || machine.doorOpen)
          ? 'MAINTENANCE'
          : machine.operatingMode,
      items: offers.map((offer) => {
        const sellable = isSellable(offer);
        if (sellable || hasOfferDisplay(offer)) {
          return {
            slotId: offer.slotId,
            slotNumber: offer.slotNumber,
            available: sellable,
            brandName: offer.brandName,
            product: {
              id: offer.productId as string,
              name: offer.productName as string,
              description: offer.productDescription,
              imageUrl: offer.productImageUrl,
              fragranceNotes: (offer.productFragranceNotes ?? null) as Record<
                string,
                unknown
              > | null,
              allergenCodes: [...offer.productAllergenCodes],
              otherAllergens: offer.productOtherAllergens,
            },
            pricePerSpray: offer.pricePerSpray,
            currency: offer.currency ?? DEFAULT_CURRENCY,
          };
        }
        return {
          slotId: offer.slotId,
          slotNumber: offer.slotNumber,
          available: false,
          brandName: null,
          product: null,
          pricePerSpray: null,
          currency: DEFAULT_CURRENCY,
        };
      }),
    };
  }

  /**
   * FR-RPT-06, BR-007: ghi lượt xem / lượt chọn sản phẩm. Brand, hóa đơn và sản phẩm lấy từ hóa đơn
   * đang chiếm dụng slot phía server — không tin dữ liệu kiosk gửi. Sự kiện của slot không có hóa
   * đơn gắn sản phẩm bị bỏ qua (endpoint vẫn 202): thống kê không được chặn trải nghiệm khách.
   */
  async recordKioskInteractions(events: readonly KioskInteractionInput[]): Promise<void> {
    const slotIds = [...new Set(events.map((e) => e.slotId))];
    const targets = new Map(
      (await this.queries.listInteractionTargets(slotIds)).map((t) => [t.slotId, t]),
    );
    const rows = events.flatMap((e) => {
      const target = targets.get(e.slotId);
      return target
        ? [
            {
              ...target,
              eventId: e.eventId,
              eventType: e.eventType,
              kioskSessionId: e.kioskSessionId,
              occurredAt: e.occurredAt,
            },
          ]
        : [];
    });
    await this.queries.insertInteractionEvents(rows);
  }

  /**
   * FR-ORD-04..09, FR-REV-01/02, FR-ORD-24, FR-ORD-35: tạo đơn, chụp ảnh dữ liệu, mở thanh toán.
   *
   * @returns `replayed = true` khi Idempotency-Key đã dùng — trả lại đúng đơn và QR cũ (HTTP 200).
   */
  async createOrder(input: CreateOrderInput): Promise<{ replayed: boolean; body: OrderCreated }> {
    const existing = await this.queries.findByIdempotencyKey(input.idempotencyKey);
    if (existing) return { replayed: true, body: await this.replay(existing, input) };
    // Gửi lại cùng Idempotency-Key (ở trên) không tính — đó là cùng một đơn. Mọi lần tạo mới đều tính,
    // kể cả lần bị từ chối vì máy bận: đếm theo yêu cầu tới cổng, không theo đơn thành công.
    if (!this.orderLimiter.tryAcquire(input.machineSerial)) {
      throw new AppError('RATE_LIMITED', 'ord.orderRateLimited');
    }

    for (let attempt = 1; ; attempt++) {
      try {
        return { replayed: false, body: await this.createNew(input) };
      } catch (error) {
        const constraint = uniqueViolation(error);
        if (constraint === 'orders_idempotency_key_key') {
          // Hai yêu cầu cùng khóa tới đồng thời: yêu cầu kia đã thắng, trả lại đơn của nó.
          const winner = await this.queries.findByIdempotencyKey(input.idempotencyKey);
          if (winner) return { replayed: true, body: await this.replay(winner, input) };
        }
        if (constraint === 'uq_machine_open_order') {
          // Hai khách tạo đơn cùng lúc trên một máy: cả hai qua bước kiểm ở createNew, CSDL chỉ cho
          // một đơn chờ thanh toán (FR-ORD-35) — người chậm hơn nhận đúng mã như khi kiểm thấy.
          throw new AppError('MACHINE_BUSY', 'ord.machineBusy');
        }
        const referenceClash =
          constraint === 'orders_payment_reference_key' ||
          constraint === 'uq_payment_provider_reference';
        if (referenceClash && attempt < REFERENCE_ATTEMPTS) continue;
        throw error;
      }
    }
  }

  /**
   * FR-ORD-11, FR-ORD-21, FR-ORD-26: trạng thái cho kiosk poll. Đơn quá hạn mà chưa ai chuyển thì
   * chuyển EXPIRED ngay tại đây (FR-ORD-16 AC1 "hoặc khi Kiosk kiểm tra trạng thái đơn").
   */
  async getKioskOrderStatus(orderId: string): Promise<OrderStatusView> {
    let order = await this.queries.findKioskOrder(orderId);
    if (!order) throw new AppError('NOT_FOUND', 'ord.orderNotFound');
    if (order.status === 'PENDING_PAYMENT' && order.expiresAt <= this.clock.now()) {
      await this.expireOrder(order.id);
      order = (await this.queries.findKioskOrder(orderId)) ?? order;
    }

    if (order.status === 'PAID') {
      const queueTimeoutMs = this.config.constraint('PAID_QUEUE_MAX_SEC') * 1000;
      const queueStart = queueWaitStartedAt(order, this.config.constraint('READY_CONFIRM_MAX_SEC'));
      if (queueStart && this.clock.now().getTime() - queueStart.getTime() >= queueTimeoutMs) {
        const timedOutOrderId = order.id;
        await this.queries.transaction(async (tx) => {
          await this.failBeforeDispense(tx, timedOutOrderId, 'QUEUE_TIMEOUT');
        });
        order = (await this.queries.findKioskOrder(orderId)) ?? order;
      }
    }

    const pressWindowMs = this.config.constraint('DISPENSE_PRESS_WINDOW_SEC') * 1000;
    const pressDeadline =
      order.commandStatus === 'ACKNOWLEDGED' && order.commandAcknowledgedAt
        ? new Date(order.commandAcknowledgedAt.getTime() + pressWindowMs).toISOString()
        : null;
    // FR-ORD-43: còn chờ khách chạm "Tôi đã sẵn sàng" — kiosk đếm ngược tới mốc máy chủ tự tạo lệnh.
    // Quá mốc thì null: đơn còn PAID lúc đó là đang chờ lượt (FR-DSP-26), không còn chờ khách.
    const readyAt =
      order.status === 'PAID' && order.paidAt && !order.readyConfirmedAt
        ? order.paidAt.getTime() + this.config.constraint('READY_CONFIRM_MAX_SEC') * 1000
        : null;
    const readyDeadline =
      readyAt !== null && readyAt > this.clock.now().getTime()
        ? new Date(readyAt).toISOString()
        : null;
    const needsSupport = order.needsManualReview || SUPPORT_STATUSES.has(order.status);

    return {
      orderId: order.id,
      status: order.status,
      revenueOwner: order.revenueOwner,
      dispenseStatus: order.commandStatus,
      failureCode: order.failureCode,
      slotNumber: order.slotNumber,
      pressDeadline,
      readyDeadline,
      supportReference: needsSupport ? order.paymentReference : null,
    };
  }

  // -----------------------------------------------------------------------------------
  // Khách xác nhận sẵn sàng (ADR-0062 mục 4)
  // -----------------------------------------------------------------------------------

  /**
   * FR-ORD-43: khách chạm "Tôi đã sẵn sàng" → ghi `ready_confirmed_at`; nhịp điều phối kế tiếp mới tạo
   * lệnh và sáng đèn (FR-DSP-01). Đơn vẫn PAID tới lúc đó.
   *
   * Không có lỗi trạng thái: đơn đã có lệnh vì quá READY_CONFIRM_MAX_SEC, đã kết thúc, chưa thanh toán
   * hay đã ghi trước đó thì trả trạng thái hiện tại, không đổi gì — kiosk đi theo `status` trả về.
   * Sai máy thì trả như không có đơn, như hủy đơn (FR-ORD-33).
   */
  async confirmKioskOrderReady(orderId: string, machineSerial: string): Promise<OrderStatusView> {
    const [order, machine] = await Promise.all([
      this.queries.findKioskOrder(orderId),
      this.queries.findMachineBySerial(machineSerial),
    ]);
    if (!order || !machine || order.machineId !== machine.id) {
      throw new AppError('NOT_FOUND', 'ord.orderNotFound');
    }
    if (await this.queries.confirmReady(orderId, this.clock.now())) {
      this.logger.log(`Đơn ${orderId}: khách xác nhận sẵn sàng`);
    }
    return this.getKioskOrderStatus(orderId);
  }

  // -----------------------------------------------------------------------------------
  // Khách hủy trên kiosk (ADR-0015 mục 3)
  // -----------------------------------------------------------------------------------

  /**
   * Khách xác nhận rời màn QR: hủy link ở cổng để khách không trả được nữa, rồi đơn
   * `PENDING_PAYMENT` → `EXPIRED` với lý do `CUSTOMER_CANCELLED` (không thêm trạng thái đơn mới).
   *
   * - Cổng báo đã/đang nhận tiền → KHÔNG hủy, ném `ORDER_NOT_CANCELLABLE`; kiosk ở lại chờ webhook.
   * - Không hỏi được cổng → vẫn hủy phía hệ thống: khách đã bỏ đi, và nếu tiền vẫn tới thì
   *   webhook đưa đơn vào REFUND_PENDING như tiền về sau hạn — không mất tiền, không xịt.
   * - Gọi lại khi đơn đã EXPIRED → trả trạng thái hiện tại (idempotent).
   *
   * Sai máy thì trả như không có đơn — không xác nhận đơn của máy khác có tồn tại.
   */
  async cancelKioskOrder(orderId: string, machineSerial: string): Promise<OrderStatusView> {
    const [order, machine] = await Promise.all([
      this.queries.findKioskOrder(orderId),
      this.queries.findMachineBySerial(machineSerial),
    ]);
    if (!order || !machine || order.machineId !== machine.id) {
      throw new AppError('NOT_FOUND', 'ord.orderNotFound');
    }
    if (order.status === 'EXPIRED') return this.getKioskOrderStatus(orderId);
    if (order.status !== 'PENDING_PAYMENT') {
      throw new AppError('ORDER_NOT_CANCELLABLE', 'ord.orderNotCancellable');
    }

    const outcome = await this.cancelPendingPayment(orderId, {
      reason: 'CUSTOMER_CANCELLED',
      actorType: 'DEVICE',
      gatewayNote: 'Customer cancelled at kiosk',
    });
    if (outcome === 'ALREADY_PAID') {
      throw new AppError('ORDER_NOT_CANCELLABLE', 'ord.orderNotCancellable');
    }

    const view = await this.getKioskOrderStatus(orderId);
    if (outcome !== 'CANCELLED' && view.status !== 'EXPIRED') {
      throw new AppError('ORDER_NOT_CANCELLABLE', 'ord.orderNotCancellable');
    }
    return view;
  }

  /**
   * Hủy một đơn chờ thanh toán: hủy link ở cổng rồi PENDING_PAYMENT → EXPIRED. Dùng chung cho khách
   * hủy trên kiosk (FR-ORD-33) và máy bị ép bảo trì (FR-MNT-17, ADR-0017).
   *
   * Gọi cổng NGOÀI transaction: không giữ khóa đơn trong lúc chờ mạng (webhook cần khóa đó).
   *
   * @returns `ALREADY_PAID` — cổng báo đã/đang nhận tiền, đơn để nguyên cho webhook;
   *   `NOT_PENDING` — đơn đã rời PENDING_PAYMENT trước khi lấy được khóa
   */
  private async cancelPendingPayment(
    orderId: string,
    options: {
      readonly reason: string;
      readonly actorType: 'DEVICE' | 'USER';
      readonly actorId?: string;
      readonly gatewayNote: string;
    },
  ): Promise<'CANCELLED' | 'ALREADY_PAID' | 'NOT_PENDING'> {
    let gatewayCancelled = false;
    try {
      const result = await this.payments.cancelPendingAtGateway({ orderId }, options.gatewayNote);
      if (result?.kind === 'ALREADY_PAID') return 'ALREADY_PAID';
      gatewayCancelled = result !== null;
    } catch (error) {
      if (error instanceof AppError) throw error;
      // Không hỏi được cổng: vẫn hủy phía hệ thống — tiền nếu vẫn tới thì webhook đưa đơn vào
      // REFUND_PENDING như tiền về sau hạn, không mất tiền, không xịt.
      this.logger.warn(
        `Không hủy được link thanh toán của đơn ${orderId} ở cổng — vẫn hủy phía hệ thống: ${String(error)}`,
      );
    }

    const cancelled = await this.queries.transaction(async (tx) => {
      const locked = await this.queries.lockOrder(orderId, tx);
      // Webhook vừa chạy xong trước khi lấy được khóa — đơn đã đi tiếp, không đụng nữa.
      if (!locked || locked.status !== 'PENDING_PAYMENT') return false;
      await this.transition(
        tx,
        {
          orderId: locked.id,
          brandId: locked.brandId,
          from: 'PENDING_PAYMENT',
          to: 'EXPIRED',
          reason: options.reason,
          actorType: options.actorType,
          ...(options.actorId ? { actorId: options.actorId } : {}),
          metadata: { gatewayCancelled },
          at: this.clock.now(),
        },
        {},
      );
      await this.payments.closeCancelled({ orderId }, tx);
      return true;
    });
    return cancelled ? 'CANCELLED' : 'NOT_PENDING';
  }

  // -----------------------------------------------------------------------------------
  // Máy bị ép bảo trì (FR-MNT-17, ADR-0017 mục 6) — MCH gọi, MCH không tự ghi bảng orders
  // -----------------------------------------------------------------------------------

  /**
   * Đơn đã trả tiền đang chờ lượt không còn lượt nào tới → FAILED `FORCED_MAINTENANCE` + kiểm tra
   * thủ công (FR-MNT-17 AC2, FR-ORD-19). Chạy trong `tx` đổi chế độ máy của MCH.
   *
   * Đơn đã có lệnh xịt (DISPENSE_REQUESTED) KHÔNG đụng: thiết bị có thể vẫn đang xịt. Máy nhận cấu
   * hình MAINTENANCE thì từ chối lệnh chưa sáng đèn, và DSP đưa đơn vào FAILED + kiểm tra thủ công.
   *
   * @returns số đơn đã chuyển FAILED
   */
  async failQueuedOrdersOnMachine(tx: Executor, machineId: string): Promise<number> {
    let failed = 0;
    for (const id of await this.queries.listOrderIdsOnMachine(machineId, ['PAID'], tx)) {
      if (await this.failBeforeDispense(tx, id, 'FORCED_MAINTENANCE')) failed++;
    }
    return failed;
  }

  /**
   * Hủy các đơn chờ thanh toán trên máy vừa bị ép bảo trì, như khách hủy trên kiosk: hủy link ở cổng
   * rồi EXPIRED, lý do `MACHINE_FORCED_MAINTENANCE`. Gọi SAU khi MCH commit chế độ MAINTENANCE — máy
   * đã dừng nhận đơn (và `createNew` khóa dòng máy) nên không có đơn mới chen vào. Đơn mà cổng báo đã
   * nhận tiền thì để webhook xử lý; chờ lượt quá `PAID_QUEUE_MAX_SEC` sẽ thành FAILED (FR-ORD-34).
   *
   * @returns số đơn đã hủy
   */
  async cancelUnpaidOrdersOnMachine(machineId: string, actorId: string): Promise<number> {
    let cancelled = 0;
    for (const id of await this.queries.listOrderIdsOnMachine(machineId, ['PENDING_PAYMENT'])) {
      const outcome = await this.cancelPendingPayment(id, {
        reason: 'MACHINE_FORCED_MAINTENANCE',
        actorType: 'USER',
        actorId,
        gatewayNote: 'Machine forced into maintenance',
      });
      if (outcome === 'CANCELLED') cancelled++;
    }
    return cancelled;
  }

  // -----------------------------------------------------------------------------------
  // Hết hạn thanh toán (FR-ORD-16)
  // -----------------------------------------------------------------------------------

  /**
   * Chuyển một đơn quá hạn sang EXPIRED; không làm gì nếu đơn đã rời PENDING_PAYMENT.
   *
   * Hủy link ở cổng TRƯỚC (ngoài transaction, như `cancelKioskOrder`), không chỉ trông vào `expiredAt`
   * đã gửi lúc tạo link: khách có thể đã mở màn chuyển khoản lúc mã còn hạn và bấm xác nhận sau hạn —
   * hủy chủ động đóng tài khoản ảo của đơn ngay mốc hết hạn thay vì chờ cổng tự áp hạn (ADR-0016).
   *
   * Cổng báo đã nhận tiền → KHÔNG chuyển EXPIRED: webhook sẽ tới và tự quyết theo thời điểm giao dịch
   * (trả trước hạn → PAID, sau hạn → REFUND_PENDING — `settleOrderPayment`). Chuyển EXPIRED ở đây sẽ
   * biến khách trả đúng hạn thành khách phải hoàn tiền.
   */
  async expireOrder(orderId: string): Promise<boolean> {
    const order = await this.queries.findKioskOrder(orderId);
    if (!order || order.status !== 'PENDING_PAYMENT' || order.expiresAt > this.clock.now()) {
      return false;
    }
    let gatewayCancelled = false;
    try {
      const result = await this.payments.cancelPendingAtGateway(
        { orderId },
        'Order payment expired',
      );
      if (result?.kind === 'ALREADY_PAID') return false;
      gatewayCancelled = result !== null;
    } catch (error) {
      // Không hỏi được cổng: vẫn hết hạn phía hệ thống — link còn `expiredAt` của cổng, và tiền nếu
      // vẫn tới thì webhook đưa đơn vào REFUND_PENDING.
      this.logger.warn(
        `Không hủy được link thanh toán của đơn quá hạn ${orderId} ở cổng: ${String(error)}`,
      );
    }
    return this.queries.transaction((tx) =>
      this.expireIfOverdue(tx, orderId, { gatewayCancelled }),
    );
  }

  /**
   * Thân của `expireOrder`, chạy trong `tx` của người gọi — khóa đơn rồi mới xét hạn. Gọi trực tiếp
   * (trong transaction tạo đơn) thì không hủy được link ở cổng; link đó còn `expiredAt` của cổng.
   */
  private async expireIfOverdue(
    tx: Executor,
    orderId: string,
    metadata?: { readonly gatewayCancelled: boolean },
  ): Promise<boolean> {
    const order = await this.queries.lockOrder(orderId, tx);
    const now = this.clock.now();
    if (!order || order.status !== 'PENDING_PAYMENT' || order.expiresAt > now) return false;
    await this.transition(
      tx,
      {
        orderId: order.id,
        brandId: order.brandId,
        from: 'PENDING_PAYMENT',
        to: 'EXPIRED',
        reason: 'ORDER_PAYMENT_TTL',
        actorType: 'SYSTEM',
        ...(metadata ? { metadata } : {}),
        at: now,
      },
      {},
    );
    await this.paymentQueries.closePending({ orderId: order.id }, 'EXPIRED', tx);
    return true;
  }

  /**
   * Quét đơn quá hạn (FR-ORD-16 AC1) — cho scheduler. Bù được sau downtime vì quét theo
   * `expires_at <= now`, không theo mốc đã lỡ.
   *
   * @returns số đơn đã chuyển EXPIRED
   */
  async expireOverdueOrders(batchSize = 200): Promise<number> {
    const ids = await this.queries.listOverduePendingOrderIds(this.clock.now(), batchSize);
    let expired = 0;
    for (const id of ids) {
      if (await this.expireOrder(id)) expired++;
    }
    return expired;
  }

  // -----------------------------------------------------------------------------------
  // State machine (FR-ORD-10, FR-ORD-18) — điểm DUY NHẤT được đổi orders.status
  // -----------------------------------------------------------------------------------

  /**
   * Đổi trạng thái đơn và ghi lịch sử, trong `tx` của người gọi. Người gọi phải khóa đơn trước
   * (`lockOrder`) và tự kiểm điều kiện nghiệp vụ; hàm này chỉ chặn cạnh không có trong state machine.
   *
   * Tuần 5 (DSP) gọi hàm này cho PAID → DISPENSE_REQUESTED → DISPENSED / FAILED / FORFEITED.
   */
  async transition(
    tx: Executor,
    change: StatusChange & { readonly from: NonNullable<StatusChange['from']> },
    columns: OrderStateColumns,
  ): Promise<OrderRecord> {
    if (!canTransition(change.from, change.to)) {
      throw new Error(
        `Chuyển trạng thái đơn không hợp lệ: ${change.from} → ${change.to} (FR-ORD-10)`,
      );
    }
    // Người gọi đã khóa đơn, nên đọc cờ trước khi chuyển là nhất quán với lúc ghi.
    const wasFlagged =
      columns.needsManualReview === true
        ? ((await this.queries.lockOrder(change.orderId, tx))?.needsManualReview ?? false)
        : true;
    const updated = await this.queries.applyTransition(change, columns, tx);
    if (!updated) {
      throw new Error(
        `Đơn ${change.orderId} không còn ở ${change.from} — người gọi phải lockOrder trước khi chuyển`,
      );
    }
    if (!wasFlagged) await this.notifyManualReview(tx, updated);
    return updated;
  }

  /** Cắm cờ kiểm tra thủ công; báo người xử lý khi cờ vừa bật (không báo lại đơn đã có cờ). */
  private async flagForReview(tx: Executor, orderId: string): Promise<void> {
    const flagged = await this.queries.flagManualReview(orderId, tx);
    if (flagged) await this.notifyManualReview(tx, flagged);
  }

  /**
   * Đơn đã trả tiền mà cần người xem để hoàn (FR-ORD-19, FR-ORD-20) — báo người có `order.refund`
   * thay vì đợi họ tự mở danh sách đơn cần kiểm tra.
   */
  private async notifyManualReview(tx: Executor, order: OrderRecord): Promise<void> {
    const params = {
      order: order.paymentReference,
      amount: formatAmount(order.amount),
      currency: order.currency,
    };
    await this.alr.notifyPermissionHolders(
      tx,
      {
        brandId: order.brandId,
        type: 'ORDER_MANUAL_REVIEW',
        subject: translate(DEFAULT_LOCALE, 'ord.manualReviewSubject', params),
        content: translate(DEFAULT_LOCALE, 'ord.manualReviewContent', params),
        referenceId: order.id,
        at: this.clock.now(),
      },
      ORDER_REFUND,
      { machineId: order.machineId },
    );
  }

  /** Khóa đơn trong `tx` — cho webhook và (tuần 5) luồng lệnh xịt. */
  lockOrder(tx: Executor, orderId: string): Promise<OrderRecord | null> {
    return this.queries.lockOrder(orderId, tx);
  }

  // -----------------------------------------------------------------------------------
  // Webhook thanh toán — phần của đơn kiosk (gọi từ PaymentWebhookService)
  // -----------------------------------------------------------------------------------

  /**
   * Webhook báo thanh toán thành công cho `orderId` — đã qua chữ ký, chống trùng, đối chiếu số tiền.
   *
   * Chấp nhận khi đơn còn PENDING_PAYMENT và cổng ghi nhận giao dịch TRƯỚC hạn đơn — khách trả lúc
   * 4:59 mà webhook tới lúc 5:01 vẫn là khách đã trả đúng hạn. Còn lại (đơn đã EXPIRED, hoặc trả sau
   * hạn) → REFUND_PENDING + kiểm tra thủ công, KHÔNG xịt (FR-ORD-16 AC3).
   */
  async settleOrderPayment(
    tx: Executor,
    payment: {
      readonly orderId: string;
      readonly paymentId: string;
      readonly transactionId: string;
      /** Payment đã bị đóng vì khách hủy trên kiosk (ADR-0015) — chỉ đổi mã lý do ghi lịch sử. */
      readonly cancelledByCustomer?: boolean;
    },
    paidAt: Date,
  ): Promise<OrderPaymentOutcome> {
    const order = await this.queries.lockOrder(payment.orderId, tx);
    if (!order) throw new Error(`Payment ${payment.paymentId} trỏ tới đơn không tồn tại`);
    const now = this.clock.now();
    const metadata = { paymentId: payment.paymentId, transactionId: payment.transactionId };

    if (order.status === 'PENDING_PAYMENT' && paidAt <= order.expiresAt) {
      await this.transition(
        tx,
        {
          orderId: order.id,
          brandId: order.brandId,
          from: 'PENDING_PAYMENT',
          to: 'PAID',
          reason: 'PAYMENT_CONFIRMED',
          actorType: 'PAYMENT_PROVIDER',
          metadata,
          at: now,
        },
        { paidAt },
      );
      // Lệnh xịt KHÔNG tạo ở đây: vòng điều phối DSP nhặt đơn PAID sau khi transaction này commit
      // (outbox), máy còn lệnh CUSTOMER hiệu lực thì đơn giữ PAID "chờ lượt" (FR-DSP-01, 26).
      return { kind: 'PAID' };
    }

    let current = order;
    if (current.status === 'PENDING_PAYMENT') {
      current = await this.transition(
        tx,
        {
          orderId: order.id,
          brandId: order.brandId,
          from: 'PENDING_PAYMENT',
          to: 'EXPIRED',
          reason: 'ORDER_PAYMENT_TTL',
          actorType: 'SYSTEM',
          at: now,
        },
        {},
      );
    }
    if (current.status === 'EXPIRED') {
      await this.transition(
        tx,
        {
          orderId: order.id,
          brandId: order.brandId,
          from: 'EXPIRED',
          to: 'REFUND_PENDING',
          reason: payment.cancelledByCustomer ? 'PAID_AFTER_CANCEL' : 'PAID_AFTER_EXPIRY',
          actorType: 'PAYMENT_PROVIDER',
          metadata,
          at: now,
        },
        { needsManualReview: true },
      );
      return { kind: 'REFUND_PENDING', reason: 'ORDER_EXPIRED' };
    }

    // Đơn đã đi tiếp bằng đường khác — không thể xảy ra khi mỗi đơn một payment, nhưng tiền đã về
    // thì phải có người xem, không được im lặng.
    await this.flagForReview(tx, order.id);
    return { kind: 'REFUND_PENDING', reason: 'ORDER_NOT_PAYABLE' };
  }

  /** FR-ORD-14 AC2: số tiền lệch thì cắm cờ kiểm tra thủ công, không đổi trạng thái. */
  async flagOrderForReview(tx: Executor, orderId: string): Promise<void> {
    await this.flagForReview(tx, orderId);
  }

  // -----------------------------------------------------------------------------------
  // Hoàn tiền thủ công qua phiếu khiếu nại (ADR-0012, FR-ORD-20) — gọi từ RefundClaimsService
  // -----------------------------------------------------------------------------------

  /**
   * Đơn khách đã trả tiền mà không nhận được lượt xịt, nay đã được chuyển khoản hoàn: đưa về
   * REFUNDED theo đúng state machine (qua REFUND_PENDING nếu cần) và gỡ cờ kiểm tra thủ công.
   */
  async markRefunded(
    tx: Executor,
    orderId: string,
    actorId: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    let order = await this.queries.lockOrder(orderId, tx);
    if (!order) throw new Error(`Phiếu khiếu nại trỏ tới đơn không tồn tại: ${orderId}`);
    const at = this.clock.now();
    const base = { orderId: order.id, brandId: order.brandId, actorType: 'USER' as const, actorId };

    if (
      order.status === 'PAID' ||
      order.status === 'DISPENSE_REQUESTED' ||
      order.status === 'EXPIRED'
    ) {
      order = await this.transition(
        tx,
        {
          ...base,
          from: order.status,
          to: 'REFUND_PENDING',
          reason: 'REFUND_CLAIM_ACCEPTED',
          metadata,
          at,
        },
        {},
      );
    }
    if (order.status !== 'FAILED' && order.status !== 'REFUND_PENDING') {
      throw new Error(`Đơn ${orderId} ở ${order.status} không ghi nhận hoàn tiền được`);
    }
    await this.transition(
      tx,
      {
        ...base,
        from: order.status,
        to: 'REFUNDED',
        reason: 'MANUAL_REFUND_RECORDED',
        metadata,
        at,
      },
      { needsManualReview: false },
    );
  }

  /** Đã xử lý xong phần cần người xem (chỉ hoàn chuyển khoản thừa, hoặc phiếu bị từ chối). */
  async clearManualReview(tx: Executor, orderId: string): Promise<void> {
    await this.queries.clearManualReview(orderId, tx);
  }

  // -----------------------------------------------------------------------------------
  // Lệnh xịt — phần của đơn (gọi từ DSP trong transaction của DSP)
  // -----------------------------------------------------------------------------------

  /**
   * FR-ORD-17, FR-DSP-01: PAID → DISPENSE_REQUESTED khi DSP ghi lệnh xịt cho đơn.
   *
   * @returns đơn sau khi chuyển; `null` nếu đơn không còn ở PAID (người gọi bỏ qua, không ghi lệnh)
   */
  async startDispense(tx: Executor, orderId: string): Promise<OrderRecord | null> {
    const order = await this.queries.lockOrder(orderId, tx);
    if (!order || !canCreateDispenseCommand(order.status)) return null;
    return this.transition(
      tx,
      {
        orderId: order.id,
        brandId: order.brandId,
        from: 'PAID',
        to: 'DISPENSE_REQUESTED',
        reason: 'DISPENSE_REQUESTED',
        actorType: 'SYSTEM',
        at: this.clock.now(),
      },
      {},
    );
  }

  /**
   * FR-DSP-17, FR-ORD-19, FR-ORD-27: kết quả thiết bị cho đơn đang DISPENSE_REQUESTED.
   *
   * `DISPENSED` chỉ được gọi khi thiết bị báo `success = true` — không suy từ ACK hay timeout.
   *
   * @returns `false` nếu đơn đã rời DISPENSE_REQUESTED (bản tin đến trễ hoặc trùng) — không đổi gì
   */
  async finishDispense(
    tx: Executor,
    orderId: string,
    outcome: DispenseOrderOutcome,
  ): Promise<boolean> {
    const order = await this.queries.lockOrder(orderId, tx);
    if (!order || order.status !== 'DISPENSE_REQUESTED') return false;
    await this.transition(
      tx,
      {
        orderId: order.id,
        brandId: order.brandId,
        from: 'DISPENSE_REQUESTED',
        to: outcome.to,
        reason:
          outcome.to === 'DISPENSED' ? 'DISPENSE_CONFIRMED' : (outcome.failureCode ?? outcome.to),
        actorType: 'DEVICE',
        metadata: { commandToken: outcome.commandToken },
        at: this.clock.now(),
      },
      {
        ...(outcome.to === 'DISPENSED' ? { dispensedAt: outcome.at } : {}),
        ...(outcome.failureCode ? { failureCode: outcome.failureCode } : {}),
        ...(outcome.manualReview ? { needsManualReview: true } : {}),
        ...(outcome.to === 'FORFEITED' && outcome.resolvesUnknown
          ? { needsManualReview: false }
          : {}),
      },
    );
    return true;
  }

  /**
   * PAID → FAILED + kiểm tra thủ công khi không thể ghi lệnh xịt cho đơn đã trả tiền — ví dụ slot
   * mất hiệu chuẩn giữa lúc thanh toán và lúc sáng đèn, hoặc chờ lượt quá PAID_QUEUE_MAX_SEC
   * (`QUEUE_TIMEOUT`, FR-ORD-34). Khách đã trả tiền nên phải có người hoàn (FR-ORD-19, FR-ORD-20);
   * để đơn nằm PAID thì khách đứng chờ một lượt không bao giờ tới.
   *
   * @returns `false` nếu đơn không còn ở PAID — không đổi gì
   */
  async failBeforeDispense(tx: Executor, orderId: string, failureCode: string): Promise<boolean> {
    const order = await this.queries.lockOrder(orderId, tx);
    if (!order || order.status !== 'PAID') return false;
    await this.transition(
      tx,
      {
        orderId: order.id,
        brandId: order.brandId,
        from: 'PAID',
        to: 'FAILED',
        reason: failureCode,
        actorType: 'SYSTEM',
        at: this.clock.now(),
      },
      { failureCode, needsManualReview: true },
    );
    return true;
  }

  // -----------------------------------------------------------------------------------
  // Web quản trị (FR-ORD-18, FR-ORD-22) — phạm vi qua brandScopedOrders
  // -----------------------------------------------------------------------------------

  async search(
    scope: BrandScope,
    filter: OrderSearchFilter,
  ): Promise<{ items: Order[]; total: number }> {
    const { items, total } = await this.queries.search(scope, filter);
    return { items: items.map(toOrderDto), total };
  }

  /** FR-ORD-19, FR-RPT-05: hàng việc của nhân viên xử lý sự cố và hoàn tiền thủ công. */
  async listNeedingReview(
    scope: BrandScope,
    page: { readonly page: number; readonly pageSize: number },
    machineScope?: MachineScope,
  ): Promise<{ items: Order[]; total: number }> {
    const { items, total } = await this.queries.listNeedingReview(scope, page, machineScope);
    return { items: items.map(toOrderDto), total };
  }

  async get(actor: AuthenticatedUser, scope: BrandScope, orderId: string): Promise<Order> {
    const order = await this.queries.findById(scope, orderId);
    if (!order) throw notFoundFor(actor);
    return toOrderDto(order);
  }

  async history(
    actor: AuthenticatedUser,
    scope: BrandScope,
    orderId: string,
  ): Promise<OrderStatusHistoryEntry[]> {
    // Kiểm phạm vi trên chính đơn trước: bảng lịch sử không có revenue_owner để lọc.
    const order = await this.queries.findById(scope, orderId);
    if (!order) throw notFoundFor(actor);
    const rows = await this.queries.listHistory(orderId);
    return rows.map((r) => ({
      id: r.id,
      fromStatus: r.fromStatus,
      toStatus: r.toStatus,
      reason: r.reason,
      actorType: r.actorType as OrderStatusHistoryEntry['actorType'],
      actorId: r.actorId,
      occurredAt: r.occurredAt.toISOString(),
    }));
  }

  // -----------------------------------------------------------------------------------
  // Nội bộ
  // -----------------------------------------------------------------------------------

  private async createNew(input: CreateOrderInput): Promise<OrderCreated> {
    return this.queries.transaction(async (tx) => {
      const machine = await this.queries.findMachineBySerial(input.machineSerial, tx, true);
      if (!machine) throw new AppError('NOT_FOUND', 'ord.machineNotFound');
      // Phiếu nạp mở (FR-INV-30 AC3), DRAINING, MAINTENANCE → MACHINE_IN_MAINTENANCE.
      assertMachineAcceptsOrders(machine);
      if (this.doorAccess?.until(machine.id) || machine.doorOpen)
        throw new AppError('MACHINE_IN_MAINTENANCE', 'ord.machineInMaintenance');

      const [offer] = await this.queries.listSlotOffers(machine.id, input.slotId, tx);
      if (!offer) throw new AppError('NOT_FOUND', 'ord.slotNotFound');
      if (!isSellable(offer)) throw new AppError('SLOT_UNAVAILABLE', 'ord.slotUnavailable');
      if (await this.queries.machineHasActiveCustomerCommand(machine.id, tx)) {
        throw new AppError('MACHINE_BUSY', 'ord.machineBusy');
      }
      // FR-ORD-35 (ADR-0015): mỗi máy một đơn chờ thanh toán. Đơn đã quá hạn mà job chưa quét thì
      // hết hạn ngay tại đây — khách sau không phải đứng chờ nhịp job. Đơn còn hạn → khách trước
      // vẫn đang ở màn QR.
      const open = await this.queries.findOpenOrderOnMachine(machine.id, tx);
      if (open) {
        if (open.expiresAt > this.clock.now())
          throw new AppError('MACHINE_BUSY', 'ord.machineBusy');
        await this.expireIfOverdue(tx, open.id);
      }

      const revenueOwner = revenueOwnerFor(
        offer.rentalStatus as NonNullable<typeof offer.rentalStatus>,
      );
      const now = this.clock.now();
      const expiresAt = new Date(
        now.getTime() + this.config.constraint('ORDER_PAYMENT_TTL_SEC') * 1000,
      );
      const reference = newPaymentReference('ORD', now, machine.timeZone);
      const sale = saleOf(offer, revenueOwner as RevenueOwnerType);

      const created = await this.queries.insertOrder(
        {
          ...sale,
          machineId: machine.id,
          slotId: offer.slotId,
          paymentReference: reference,
          idempotencyKey: input.idempotencyKey,
          expiresAt,
          createdAt: now,
        },
        tx,
      );
      await this.queries.insertHistory(
        {
          orderId: created.id,
          brandId: created.brandId,
          from: null,
          to: 'CREATED',
          reason: 'ORDER_CREATED',
          actorType: 'SYSTEM',
          metadata: input.kioskSessionId ? { kioskSessionId: input.kioskSessionId } : undefined,
          at: now,
        },
        tx,
      );
      const order = await this.transition(
        tx,
        {
          orderId: created.id,
          brandId: created.brandId,
          from: 'CREATED',
          to: 'PENDING_PAYMENT',
          reason: 'PAYMENT_REQUESTED',
          actorType: 'SYSTEM',
          at: now,
        },
        {},
      );
      const intent = await this.payments.createPending(
        {
          brandId: order.brandId,
          target: { orderId: order.id },
          reference,
          amount: order.amount,
          currency: order.currency,
          expiresAt,
          description: `ScentStation ${reference}`,
        },
        tx,
      );
      return { order: toOrderDto(order), qrPayload: intent.qrPayload ?? '', qrImageUrl: null };
    });
  }

  private async replay(order: OrderRecord, input: CreateOrderInput): Promise<OrderCreated> {
    // Cùng khóa nhưng khác slot là lỗi phía kiosk (dùng lại khóa cho ý định khác) — không được
    // trả về một đơn của slot mà khách không chọn.
    if (order.slotId !== input.slotId) {
      throw new AppError('VALIDATION_ERROR', 'ord.idempotencyKeyReused');
    }
    const intent = await this.payments.findLatestIntentForOrder(order.id);
    return { order: toOrderDto(order), qrPayload: intent?.qrPayload ?? '', qrImageUrl: null };
  }
}

const DEFAULT_CURRENCY = 'VND';

/**
 * Slot bán được (FR-ORD-01, FR-ORD-04, FR-SLT-29, FR-BND-04): slot AVAILABLE, có hóa đơn ở trạng
 * thái bán được, đã gắn chai, đã cấu hình sản phẩm và giá, sản phẩm còn kinh doanh, thương hiệu không bị đình chỉ.
 */
export function isSellable(offer: SlotOfferRecord): boolean {
  return (
    offer.adminEnabled !== false &&
    offer.slotStatus === 'AVAILABLE' &&
    // Cùng điều kiện với config gửi ESP: chưa gắn chai thì thiết bị khóa slot.
    offer.activeBottleId !== null &&
    offer.rentalId !== null &&
    offer.rentalStatus !== null &&
    revenueOwnerFor(offer.rentalStatus) !== null &&
    offer.pricePerSpray !== null &&
    offer.productId !== null &&
    offer.productName !== null &&
    offer.productStatus === 'ACTIVE' &&
    offer.productDeletedAt === null &&
    offer.brandStatus === 'ACTIVE' &&
    // Chưa hiệu chuẩn thì lệnh xịt không có liều để gửi (FR-MCH-06, mqtt.md §5 `dosage_ml`).
    offer.calibratedDosageMl !== null &&
    // Bình bị rút, chưa ai đối chiếu mã tem (FR-MCH-21, ADR-0062 mục 1).
    (offer.bottleCheckRequiredAt ?? null) === null
  );
}

/**
 * Slot đã có thương hiệu thuê và gắn sản phẩm chưa bị xóa — khi tạm ngưng (rút chai, tắt công tắc,
 * bảo trì, chưa hiệu chuẩn...) vẫn trả thông tin để kiosk làm mờ thay vì ẩn trắng.
 */
function hasOfferDisplay(offer: SlotOfferRecord): boolean {
  return (
    offer.rentalId !== null &&
    offer.rentalStatus !== null &&
    revenueOwnerFor(offer.rentalStatus) !== null &&
    offer.productId !== null &&
    offer.productName !== null &&
    offer.productDeletedAt === null
  );
}

/** Ảnh chụp đơn từ slot bán được (FR-ORD-05) — gọi sau `isSellable`. */
function saleOf(offer: SlotOfferRecord, revenueOwner: RevenueOwnerType) {
  return {
    brandId: offer.brandId as string,
    slotRentalId: offer.rentalId as string,
    revenueOwner,
    fragranceProductId: offer.productId as string,
    productNameSnapshot: offer.productName as string,
    amount: offer.pricePerSpray as string,
    currency: offer.currency ?? DEFAULT_CURRENCY,
  };
}

function uniqueViolation(error: unknown): string | null {
  const e = error as { code?: string; constraint?: string };
  return e.code === '23505' ? (e.constraint ?? null) : null;
}

export function toOrderDto(order: OrderRecord): Order {
  return {
    id: order.id,
    brandId: order.brandId,
    slotRentalId: order.slotRentalId,
    revenueOwner: order.revenueOwner,
    machineId: order.machineId,
    slotId: order.slotId,
    fragranceProductId: order.fragranceProductId,
    productNameSnapshot: order.productNameSnapshot,
    amount: order.amount,
    currency: order.currency,
    status: order.status,
    paymentReference: order.paymentReference,
    expiresAt: order.expiresAt.toISOString(),
    paidAt: order.paidAt ? order.paidAt.toISOString() : null,
    dispensedAt: order.dispensedAt ? order.dispensedAt.toISOString() : null,
    failureCode: order.failureCode,
    needsManualReview: order.needsManualReview,
    createdAt: order.createdAt.toISOString(),
  };
}
