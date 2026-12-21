/**
 * Phiếu khiếu nại hoàn tiền thủ công (ADR-0012, FR-ORD-20, FR-ORD-28 ÷ 32).
 *
 * PayOS không dùng API hoàn tiền tự động: khách quét QR sự cố trên kiosk, gửi phiếu kèm tài khoản
 * nhận hoàn tiền; Operations Staff được phân công chuyển khoản tay rồi ghi nhận. Ba bất biến về dữ
 * liệu cá nhân (NFR-DAT-04):
 *   - tài khoản và liên hệ chỉ nằm trong refund_claims, mã hóa ở tầng ứng dụng;
 *   - chỉ người được phân công giải mã, sau khi xác thực lại — mỗi lần ghi AuditLog KHÔNG kèm dữ liệu;
 *   - tài khoản bị xóa ngay khi phiếu đóng (CHECK ở CSDL), liên hệ xóa sau
 *     REFUND_CLAIM_CONTACT_RETENTION_DAYS.
 *
 * Khách theo dõi phiếu bằng mã khiếu nại và email (ADR-0031, FR-ORD-36, FR-ORD-37): email gửi SAU
 * khi transaction đã commit, gửi lỗi chỉ ghi log và AuditLog — không làm hỏng thao tác.
 *
 * Phiếu không cần mã (ADR-0052, FR-ORD-41, FR-ORD-42): máy mất điện thì không có QR sự cố, khách điền
 * form và phiếu mở khi CHƯA có đơn. Hệ thống chỉ gợi ý đơn; người được phân công nối đơn rồi mới ghi
 * nhận hoàn tiền được.
 */

import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Schema } from '@scentstation/contracts';
import {
  DEFAULT_LOCALE,
  LOCALES,
  translate,
  type Locale,
  type MessageKey,
} from '@scentstation/i18n';
import { AuditService } from '../../../shared/audit/index.js';
import { resolveMachineScope } from '../../../shared/scoping/index.js';
import { CLOCK, type Clock } from '../../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../../shared/config/index.js';
import { decryptJson, encryptJson, PII_KEY_VERSION } from '../../../shared/crypto/pii-cipher.js';
import { AppError, invalidField } from '../../../shared/errors/index.js';
import { formatAmount, formatVnDateTime } from '../../../shared/format/index.js';
import type { RequestOrigin } from '../../../shared/http/request-origin.js';
import { PerMinuteRateLimiter } from '../../../shared/http/rate-limiter.js';
import type { RefundClaimIncident, RefundClaimStatus } from '../../../shared/db/types.generated.js';
import { AlrService } from '../../alr/index.js';
import type { AuthenticatedUser } from '../../auth/index.js';
import { OrdService } from '../ord.service.js';
import {
  claimTokenFor,
  claimViewKeyFor,
  contactDigestFor,
  formatClaimCode,
  generateClaimCode,
  isValidClaimToken,
  normalizeClaimCode,
  normalizeTransferContent,
  referenceInTransferContent,
  refundablePartsOf,
} from './claimability.js';
import {
  REFUND_CLAIM_MAILER,
  type ClaimOutcome,
  type RefundClaimMailer,
} from './refund-claim-mailer.js';
import { RefundClaimsQueries, type RefundClaimRecord } from './refund-claims.queries.js';

interface Claimant {
  /** Email nhận mã khiếu nại và kết quả (ADR-0031). */
  readonly contact: string;
  readonly locale?: Locale | undefined;
  readonly refundAccount: {
    readonly bankBin: string;
    readonly accountNumber: string;
    readonly accountName: string;
  };
}

export interface ClaimSubmission extends Claimant {
  readonly orderId: string;
  readonly claimToken: string;
}

/** Form không cần mã (ADR-0052). */
export interface ManualClaimSubmission extends Claimant {
  readonly machineSerial: string;
  readonly incident: RefundClaimIncident;
  readonly paidAt: Date;
  readonly amount: string;
  readonly transferContent: string;
  readonly product?: string | undefined;
  readonly description?: string | undefined;
}

type RefundClaim = Schema<'RefundClaim'>;
type RefundClaimDeclaration = Schema<'RefundClaimDeclaration'>;
type RefundClaimReceipt = Schema<'RefundClaimReceipt'>;
type RefundClaimTracking = Schema<'RefundClaimTracking'>;
type RefundAccountView = Schema<'RefundAccountView'>;

interface AccountSecret {
  readonly bankBin: string;
  readonly accountNumber: string;
  readonly accountName: string;
}

/** Phần khách gõ tự do trong form không cần mã — có thể chứa họ tên nên mã hóa cả khối. */
interface ManualStatement {
  readonly transferContent: string;
  readonly product: string | null;
  readonly description: string | null;
}

/** Kiosk chỉ bán bằng VND; loại tiền và số tiền thật lấy lại theo đơn khi nối. */
const MANUAL_CURRENCY = 'VND';
const CANDIDATE_LIMIT = 20;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const JOB_BATCH = 100;
/** Số lần thử lại khi mã khiếu nại sinh ra trùng mã đã có — xác suất ~ số phiếu / 2^50. */
const CODE_ATTEMPTS = 3;
/** Đủ để phân biệt email với số điện thoại của phiếu tạo trước ADR-0031; định dạng đã kiểm lúc nhận. */
const LOOKS_LIKE_EMAIL = /^[^\s@]+@[^\s@]+$/;
/** Quyền xử lý phiếu khiếu nại và đơn cần kiểm tra (FR-ORD-20) — người nhận phiếu mới. */
const ORDER_REFUND = 'order.refund';

@Injectable()
export class RefundClaimsService {
  private readonly logger = new Logger('ORD/refund-claims');
  private readonly limiter: PerMinuteRateLimiter;
  private readonly lookupLimiter: PerMinuteRateLimiter;

  constructor(
    @Inject(RefundClaimsQueries) private readonly queries: RefundClaimsQueries,
    @Inject(OrdService) private readonly orders: OrdService,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(REFUND_CLAIM_MAILER) private readonly mailer: RefundClaimMailer,
  ) {
    this.limiter = new PerMinuteRateLimiter(clock, () =>
      config.constraint('REFUND_CLAIM_RATE_LIMIT_PER_MIN'),
    );
    this.lookupLimiter = new PerMinuteRateLimiter(clock, () =>
      config.constraint('REFUND_CLAIM_LOOKUP_RATE_LIMIT_PER_MIN'),
    );
  }

  // -----------------------------------------------------------------------------------
  // Kiosk và khách (FR-ORD-28, FR-ORD-29)
  // -----------------------------------------------------------------------------------

  /** Mã khiếu nại cho QR sự cố; `null` nếu đơn không có gì để hoàn, đã có phiếu, hoặc chưa cấu hình. */
  async claimTokenForOrder(orderId: string): Promise<string | null> {
    const { refundAccountEncKey: key, refundClaimTokenSecret: secret } = this.config;
    if (!key || !secret) return null;
    const order = await this.queries.findClaimOrder(orderId);
    if (!order || order.hasClaim || !refundablePartsOf(order, order.extraTransfers)) return null;
    return claimTokenFor(secret, orderId);
  }

  /**
   * Mã khiếu nại trả kèm lúc tạo đơn, chưa xét điều kiện: kiosk giữ sẵn để mất mạng vẫn hiện được QR
   * sự cố ngay, không phải chờ hỏi lại trạng thái đơn. An toàn vì {@link submit} vẫn kiểm điều kiện
   * hoàn tiền — đơn chưa trả tiền hay đã xịt xong thì bị từ chối. `null` khi chưa cấu hình bí mật.
   */
  claimTokenForNewOrder(orderId: string): string | null {
    const { refundAccountEncKey: key, refundClaimTokenSecret: secret } = this.config;
    if (!key || !secret) return null;
    return claimTokenFor(secret, orderId);
  }

  async submit(input: ClaimSubmission, origin: RequestOrigin): Promise<RefundClaimReceipt> {
    if (!this.limiter.tryAcquire(origin.ip ?? 'unknown')) {
      throw new AppError('RATE_LIMITED', 'ord.claimRateLimited');
    }
    const { key, secret } = this.requireSecrets();

    // Mã sai, đơn không tồn tại: cùng một câu trả lời — không lộ đơn nào có thật.
    if (!isValidClaimToken(secret, input.orderId, input.claimToken)) {
      throw new AppError('NOT_FOUND', 'ord.claimNotFound');
    }
    const order = await this.queries.findClaimOrder(input.orderId);
    if (!order) throw new AppError('NOT_FOUND', 'ord.claimNotFound');
    if (order.hasClaim) throw new AppError('CLAIM_ALREADY_OPEN', 'ord.claimAlreadyOpen');
    const parts = refundablePartsOf(order, order.extraTransfers);
    if (!parts) throw new AppError('ORDER_NOT_CLAIMABLE', 'ord.orderNotClaimable');

    const now = this.clock.now();
    const claim = await this.withFreshCode((publicCode) =>
      this.queries.transaction(async (tx) => {
        const created = await this.queries.insert(
          {
            publicCode,
            locale: input.locale ?? DEFAULT_LOCALE,
            orderId: order.id,
            brandId: order.brandId,
            refundOrder: parts.refundOrder,
            amount: parts.amount,
            currency: order.currency,
            accountCiphertext: encryptJson(key, input.refundAccount satisfies AccountSecret),
            contactCiphertext: encryptJson(key, input.contact),
            keyVersion: PII_KEY_VERSION,
            consentedAt: now,
          },
          tx,
        );
        if (!created) return null;
        // AuditLog chỉ thêm, không xóa được (FR-AUD-09) — tuyệt đối không ghi tài khoản hay liên hệ.
        await this.audit.log(
          {
            actorType: 'ANONYMOUS',
            brandId: order.brandId,
            action: 'ord.refund_claim.created',
            targetType: 'RefundClaim',
            targetId: created.id,
            sourceIp: origin.ip,
            userAgent: origin.userAgent,
            metadata: {
              orderId: order.id,
              amount: parts.amount,
              refundOrder: parts.refundOrder,
              extraTransfers: parts.extraTransfers,
            },
          },
          tx,
        );
        // Phiếu có hạn REFUND_CLAIM_SLA_HOURS — báo người xử lý ngay, không đợi tới lúc quá hạn.
        await this.alr.notifyPermissionHolders(
          tx,
          this.claimNotice(created, 'REFUND_CLAIM_SUBMITTED', 'ord.claimSubmitted', now),
          ORDER_REFUND,
          { machineId: order.machineId },
        );
        // ADR-0066 mục 2: phiếu đã tự giao cho người vận hành phụ trách máy.
        if (created.assignedTo) {
          await this.alr.notifyUsers(
            tx,
            this.claimNotice(created, 'REFUND_CLAIM_ASSIGNED', 'ord.claimAssigned', now),
            [created.assignedTo],
          );
        }
        return created;
      }),
    );
    if (!claim) throw new AppError('CLAIM_ALREADY_OPEN', 'ord.claimAlreadyOpen');

    await this.notifyCustomer(claim.id, 'RECEIPT');
    return toReceipt(claim);
  }

  /**
   * FR-ORD-41 (ADR-0052): khách không có mã QR sự cố. Phiếu mở khi chưa có đơn; câu trả lời không cho
   * biết có đơn khớp hay không — người lạ không dò được đơn nào có thật.
   */
  async submitManual(
    input: ManualClaimSubmission,
    origin: RequestOrigin,
  ): Promise<RefundClaimReceipt> {
    if (!this.limiter.tryAcquire(origin.ip ?? 'unknown')) {
      throw new AppError('RATE_LIMITED', 'ord.claimRateLimited');
    }
    const { key, secret } = this.requireSecrets();
    const now = this.clock.now();

    const maxDays = this.config.constraint('REFUND_CLAIM_MANUAL_MAX_AGE_DAYS');
    if (input.paidAt.getTime() > now.getTime()) {
      throw invalidField('paidAt', 'ord.claimPaidAtInFuture');
    }
    if (input.paidAt.getTime() < now.getTime() - maxDays * DAY_MS) {
      throw invalidField('paidAt', 'ord.claimPaidAtTooOld', { days: maxDays });
    }
    if (input.incident === 'OTHER' && !input.description) {
      throw invalidField('description', 'ord.claimDescriptionRequired');
    }
    const machineId = await this.queries.findMachineIdBySerial(input.machineSerial);
    if (!machineId) throw invalidField('machineSerial', 'ord.claimMachineUnknown');

    // Form không cần mã nên có thể bị dùng để gửi thư tới email người khác — chặn theo email.
    const contactDigest = contactDigestFor(secret, input.contact);
    const open = await this.queries.countOpenByContact(contactDigest);
    if (open >= this.config.constraint('REFUND_CLAIM_MANUAL_MAX_OPEN_PER_EMAIL')) {
      throw new AppError('RATE_LIMITED', 'ord.claimTooManyOpen');
    }

    const statement: ManualStatement = {
      transferContent: input.transferContent,
      product: input.product || null,
      description: input.description || null,
    };
    const claim = await this.withFreshCode((publicCode) =>
      this.queries.transaction(async (tx) => {
        const created = await this.queries.insertManual(
          {
            publicCode,
            locale: input.locale ?? DEFAULT_LOCALE,
            currency: MANUAL_CURRENCY,
            machineId,
            incident: input.incident,
            paidAt: input.paidAt,
            amount: input.amount,
            statementCiphertext: encryptJson(key, statement),
            contactDigest,
            accountCiphertext: encryptJson(key, input.refundAccount satisfies AccountSecret),
            contactCiphertext: encryptJson(key, input.contact),
            keyVersion: PII_KEY_VERSION,
            consentedAt: now,
          },
          tx,
        );
        // Không ghi phần khách gõ tự do: AuditLog không xóa được, mà nội dung có thể chứa họ tên.
        await this.audit.log(
          {
            actorType: 'ANONYMOUS',
            action: 'ord.refund_claim.created',
            targetType: 'RefundClaim',
            targetId: created.id,
            sourceIp: origin.ip,
            userAgent: origin.userAgent,
            metadata: {
              source: created.source,
              machineId,
              incident: input.incident,
              paidAt: input.paidAt.toISOString(),
              amount: created.amount,
            },
          },
          tx,
        );
        await this.alr.notifyPermissionHolders(
          tx,
          this.claimNotice(created, 'REFUND_CLAIM_SUBMITTED', 'ord.claimSubmitted', now),
          ORDER_REFUND,
          { machineId },
        );
        // ADR-0066 mục 2: phiếu đã tự giao cho người vận hành phụ trách máy.
        if (created.assignedTo) {
          await this.alr.notifyUsers(
            tx,
            this.claimNotice(created, 'REFUND_CLAIM_ASSIGNED', 'ord.claimAssigned', now),
            [created.assignedTo],
          );
        }
        return created;
      }),
    );

    await this.notifyCustomer(claim.id, 'RECEIPT');
    return toReceipt(claim);
  }

  /** FR-ORD-36: tiến độ cho khách — không có tài khoản, liên hệ hay tên nhân viên. */
  async track(rawCode: string, origin: RequestOrigin): Promise<RefundClaimTracking> {
    if (!this.lookupLimiter.tryAcquire(origin.ip ?? 'unknown')) {
      throw new AppError('RATE_LIMITED', 'ord.claimLookupRateLimited');
    }
    const code = normalizeClaimCode(rawCode);
    // Sai định dạng và không tồn tại: cùng một câu trả lời.
    const claim = code ? await this.queries.findByCode(code) : null;
    if (!claim) throw new AppError('NOT_FOUND', 'ord.claimNotFound');

    const open = claim.status === 'OPEN';
    const rejected = claim.status === 'REJECTED';
    return {
      code: formatClaimCode(claim.publicCode),
      status: claim.status,
      stage: open ? (claim.assignedAt ? 'PROCESSING' : 'RECEIVED') : claim.status,
      amount: claim.amount,
      currency: claim.currency as RefundClaimTracking['currency'],
      createdAt: claim.createdAt.toISOString(),
      dueAt: open ? this.slaDueAt(claim).toISOString() : null,
      closedAt: claim.closedAt?.toISOString() ?? null,
      payoutReference: claim.status === 'REFUNDED' ? claim.payoutReference : null,
      resolutionNote: rejected ? claim.resolutionNote : null,
      hasEvidence: rejected && (await this.queries.countEvidence(claim.id)).stored > 0,
    };
  }

  // -----------------------------------------------------------------------------------
  // Operations Staff (FR-ORD-20, FR-ORD-30)
  // -----------------------------------------------------------------------------------

  async list(
    actor: AuthenticatedUser,
    filter: {
      page: number;
      pageSize: number;
      status?: RefundClaimStatus | undefined;
      assignedToMe?: boolean | undefined;
      code?: string | undefined;
    },
  ): Promise<{ items: RefundClaim[]; total: number }> {
    let publicCode: string | undefined;
    if (filter.code !== undefined) {
      const normalized = normalizeClaimCode(filter.code);
      // Mã sai định dạng thì không phiếu nào khớp — trả danh sách rỗng, không báo lỗi.
      if (!normalized) return { items: [], total: 0 };
      publicCode = normalized;
    }
    const { items, total } = await this.queries.list({
      page: filter.page,
      pageSize: filter.pageSize,
      status: filter.status,
      assignedTo: filter.assignedToMe ? actor.userId : undefined,
      publicCode,
      machineScope: resolveMachineScope(actor),
    });
    return { items: items.map((c) => this.toDto(c)), total };
  }

  async get(id: string): Promise<RefundClaim> {
    return this.toDto(await this.requireClaim(id));
  }

  /**
   * ADR-0066 mục 2: phiếu tự giao cho người vận hành phụ trách máy lúc tạo, nên endpoint chỉ còn cho
   * **tự nhận** phiếu chưa giao ai.
   */
  async assign(actor: AuthenticatedUser, id: string, assigneeId: string): Promise<RefundClaim> {
    if (assigneeId !== actor.userId) throw new AppError('FORBIDDEN_SCOPE', 'common.assignSelfOnly');
    if (!(await this.queries.isActiveOperationsStaff(assigneeId))) {
      throw invalidField('assigneeId', 'ord.assigneeNotOperations');
    }
    const at = this.clock.now();
    await this.queries.transaction(async (tx) => {
      const claim = await this.queries.lockById(id, tx);
      if (!claim) throw new AppError('NOT_FOUND', 'ord.claimNotFound');
      if (claim.status !== 'OPEN') throw new AppError('VALIDATION_ERROR', 'ord.claimClosed');
      if (claim.assignedTo && claim.assignedTo !== actor.userId) {
        throw new AppError('ALREADY_ASSIGNED', 'common.alreadyAssigned');
      }
      await this.queries.assign(id, assigneeId, at, tx);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: claim.brandId,
          action: 'ord.refund_claim.assigned',
          targetType: 'RefundClaim',
          targetId: id,
          before: { assignedTo: claim.assignedTo },
          after: { assignedTo: assigneeId },
        },
        tx,
      );
      // Tự nhận việc thì không cần báo chính mình; giao lại cho cùng người cũng không báo lần hai.
      if (assigneeId !== actor.userId && assigneeId !== claim.assignedTo) {
        await this.alr.notifyUsers(
          tx,
          this.claimNotice(claim, 'REFUND_CLAIM_ASSIGNED', 'ord.claimAssigned', at),
          [assigneeId],
        );
      }
    });
    return this.get(id);
  }

  /** FR-ORD-42: thông tin khách khai và đơn có khả năng khớp — không có tài khoản hay email. */
  async declaration(id: string): Promise<RefundClaimDeclaration> {
    const { key } = this.requireSecrets();
    const claim = await this.requireClaim(id);
    const report = await this.queries.findManualReport(id);
    if (!report) throw new AppError('NOT_FOUND', 'ord.claimNotManual');
    const statement = report.statement ? decryptJson<ManualStatement>(key, report.statement) : null;
    const transferContent = statement?.transferContent ?? '';

    const maxAgeDays = this.config.constraint('REFUND_CLAIM_MANUAL_MAX_AGE_DAYS');
    const windowMs = this.config.constraint('REFUND_CLAIM_MATCH_WINDOW_HOURS') * HOUR_MS;
    const candidates =
      claim.status === 'OPEN'
        ? await this.queries.listClaimCandidates({
            machineId: report.machineId,
            paidAt: report.paidAt,
            windowMs,
            // Nới thêm khoảng giờ: khách khai đúng mốc xa nhất mà đơn thật tạo sớm hơn một chút.
            oldest: new Date(claim.createdAt.getTime() - maxAgeDays * DAY_MS - windowMs),
            transferContent: normalizeTransferContent(transferContent),
            excludeClaimId: id,
            limit: CANDIDATE_LIMIT,
          })
        : [];
    return {
      machineSerial: report.machineSerial,
      machineName: report.machineName,
      incident: report.incident,
      paidAt: report.paidAt.toISOString(),
      amount: report.amount,
      transferContent: statement?.transferContent ?? null,
      product: statement?.product ?? null,
      description: statement?.description ?? null,
      candidates: candidates.map((c) => ({
        orderId: c.id,
        paymentReference: c.paymentReference,
        status: c.status,
        amount: c.amount,
        currency: c.currency as RefundClaim['currency'],
        paidAt: c.settledAt.toISOString(),
        productName: c.productName,
        slotNumber: c.slotNumber,
        machineSerial: c.machineSerial,
        referenceMatched: referenceInTransferContent(c.paymentReference, transferContent),
        claimable: refundablePartsOf(c, c.extraTransfers) !== null,
        hasClaim: c.hasClaim,
      })),
    };
  }

  /** FR-ORD-42: người được phân công chọn đơn sau khi đối chiếu — số tiền hoàn lấy theo đơn. */
  async linkOrder(actor: AuthenticatedUser, id: string, orderId: string): Promise<RefundClaim> {
    const at = this.clock.now();
    try {
      await this.queries.transaction(async (tx) => {
        const claim = await this.queries.lockById(id, tx);
        if (!claim) throw new AppError('NOT_FOUND', 'ord.claimNotFound');
        if (claim.assignedTo !== actor.userId) {
          throw new AppError('CLAIM_NOT_ASSIGNED', 'ord.claimNotAssigned');
        }
        if (claim.status !== 'OPEN') throw new AppError('VALIDATION_ERROR', 'ord.claimClosed');
        if (claim.source !== 'MANUAL_FORM') {
          throw new AppError('VALIDATION_ERROR', 'ord.claimNotManual');
        }
        if (claim.orderId === orderId) return;
        // Bằng chứng camera gắn theo khung giờ của đơn cũ — đổi đơn thì bằng chứng thành sai.
        if (claim.orderId && (await this.queries.countEvidence(id, tx)).active > 0) {
          throw new AppError('VALIDATION_ERROR', 'ord.claimRelinkHasEvidence');
        }
        const order = await this.queries.findClaimOrder(orderId, tx);
        if (!order) throw new AppError('NOT_FOUND', 'ord.claimOrderNotFound');
        if (order.hasClaim) throw new AppError('CLAIM_ALREADY_OPEN', 'ord.claimOrderTaken');
        const parts = refundablePartsOf(order, order.extraTransfers);
        if (!parts) throw new AppError('ORDER_NOT_CLAIMABLE', 'ord.orderNotClaimable');

        await this.queries.linkOrder(
          id,
          {
            orderId,
            brandId: order.brandId,
            refundOrder: parts.refundOrder,
            amount: parts.amount,
            currency: order.currency,
            by: actor.userId,
            at,
          },
          tx,
        );
        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            brandId: order.brandId,
            action: 'ord.refund_claim.order_linked',
            targetType: 'RefundClaim',
            targetId: id,
            before: { orderId: claim.orderId, amount: claim.amount },
            after: { orderId, amount: parts.amount, refundOrder: parts.refundOrder },
          },
          tx,
        );
      });
    } catch (err: unknown) {
      // Đơn vừa được phiếu khác giữ trong lúc nối: CSDL chỉ cho một phiếu mỗi đơn.
      if (isConflictOn(err, 'uq_refund_claim_order')) {
        throw new AppError('CLAIM_ALREADY_OPEN', 'ord.claimOrderTaken');
      }
      throw err;
    }
    return this.get(id);
  }

  /** Nội dung thông báo về một phiếu — hạn xử lý tính từ lúc khách gửi (FR-ORD-31). */
  private claimNotice(
    claim: Pick<
      RefundClaimRecord,
      'id' | 'paymentReference' | 'brandId' | 'amount' | 'currency' | 'createdAt'
    >,
    type: string,
    key: 'ord.claimSubmitted' | 'ord.claimAssigned',
    at: Date,
  ) {
    const slaMs = this.config.constraint('REFUND_CLAIM_SLA_HOURS') * 60 * 60 * 1000;
    const params = {
      amount: formatAmount(claim.amount),
      currency: claim.currency,
      order: claim.paymentReference ?? '',
      deadline: formatVnDateTime(new Date(claim.createdAt.getTime() + slaMs)),
    };
    // Phiếu chưa nối đơn (ADR-0052) thì không có mã đơn để nêu.
    const contentKey = claim.paymentReference ? `${key}Content` : `${key}UnlinkedContent`;
    return {
      brandId: claim.brandId,
      type,
      subject: translate(DEFAULT_LOCALE, `${key}Subject` as MessageKey, params),
      content: translate(DEFAULT_LOCALE, contentKey as MessageKey, params),
      referenceId: claim.id,
      at,
    };
  }

  /** FR-ORD-30: chỉ người được phân công, đã xác thực lại (guard). */
  async viewAccount(
    actor: AuthenticatedUser,
    id: string,
    origin: RequestOrigin,
  ): Promise<RefundAccountView> {
    const { key } = this.requireSecrets();
    const claim = await this.requireClaim(id);
    if (claim.assignedTo !== actor.userId) {
      throw new AppError('CLAIM_NOT_ASSIGNED', 'ord.claimNotAssigned');
    }
    const secrets = await this.queries.findSecretsById(id);
    if (claim.status !== 'OPEN' || !secrets?.account) {
      throw new AppError('VALIDATION_ERROR', 'ord.claimClosed');
    }
    const account = decryptJson<AccountSecret>(key, secrets.account);
    const contact = secrets.contact ? decryptJson<string>(key, secrets.contact) : null;

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      brandId: claim.brandId,
      action: 'ord.refund_claim.account_viewed',
      targetType: 'RefundClaim',
      targetId: id,
      severity: 'WARNING',
      sourceIp: origin.ip,
      userAgent: origin.userAgent,
    });
    return { ...account, contact };
  }

  async recordPayout(
    actor: AuthenticatedUser,
    id: string,
    input: { payoutReference: string; note?: string | undefined },
  ): Promise<RefundClaim> {
    await this.closeAsAssignee(actor, id, async (claim, tx, at) => {
      // FR-ORD-42: chưa biết đơn nào thì chưa được chuyển tiền (chk_refund_claim_refunded_has_order).
      if (!claim.orderId) throw new AppError('VALIDATION_ERROR', 'ord.claimNotLinked');
      if (claim.refundOrder) {
        await this.orders.markRefunded(tx, claim.orderId, actor.userId, { refundClaimId: id });
      } else {
        await this.orders.clearManualReview(tx, claim.orderId);
      }
      await this.queries.close(
        id,
        {
          status: 'REFUNDED',
          at,
          resolvedBy: actor.userId,
          payoutReference: input.payoutReference,
          resolutionNote: input.note ?? null,
        },
        tx,
      );
      return {
        action: 'ord.refund_claim.refunded',
        after: { status: 'REFUNDED', payoutReference: input.payoutReference, amount: claim.amount },
      };
    });
    await this.notifyCustomer(id, 'CLOSED');
    return this.get(id);
  }

  async reject(actor: AuthenticatedUser, id: string, reason: string): Promise<RefundClaim> {
    await this.closeAsAssignee(actor, id, async (claim, tx, at) => {
      // FR-ORD-38 (ADR-0032): khách nói không nhận được lượt xịt mà dữ liệu máy không đủ tin — muốn bác
      // thì phải có hình camera độc lập. Chỉ khiếu nại chuyển khoản thừa thì bằng chứng là sao kê.
      // Phiếu chưa nối đơn (ADR-0052) thì không có lượt xịt nào để trích hình.
      if (claim.orderId) {
        if (claim.refundOrder && (await this.queries.countEvidence(claim.id, tx)).active === 0) {
          throw new AppError('EVIDENCE_REQUIRED', 'evd.evidenceRequired');
        }
        // Đã có người xem và quyết không hoàn — đơn rời danh sách kiểm tra thủ công.
        await this.orders.clearManualReview(tx, claim.orderId);
      }
      await this.queries.close(
        id,
        { status: 'REJECTED', at, resolvedBy: actor.userId, resolutionNote: reason },
        tx,
      );
      return { action: 'ord.refund_claim.rejected', after: { status: 'REJECTED', reason } };
    });
    await this.notifyCustomer(id, 'CLOSED');
    return this.get(id);
  }

  // -----------------------------------------------------------------------------------
  // Job (FR-ORD-31, FR-ORD-32)
  // -----------------------------------------------------------------------------------

  /** Một nhịp: hết hạn phiếu bỏ quên, cảnh báo quá SLA, xóa liên hệ quá hạn giữ. */
  async runMaintenance(): Promise<{ expired: number; alerted: number; contactsPurged: number }> {
    const now = this.clock.now();
    const day = 24 * 60 * 60 * 1000;

    let expired = 0;
    const openedBefore = new Date(
      now.getTime() - this.config.constraint('REFUND_CLAIM_MAX_OPEN_DAYS') * day,
    );
    for (const id of await this.queries.listStaleOpenIds(openedBefore, JOB_BATCH)) {
      const closed = await this.queries.transaction(async (tx) => {
        const claim = await this.queries.lockById(id, tx);
        if (!claim || claim.status !== 'OPEN') return false;
        await this.queries.close(id, { status: 'EXPIRED', at: now, resolvedBy: null }, tx);
        await this.audit.log(
          {
            actorType: 'SYSTEM',
            brandId: claim.brandId,
            action: 'ord.refund_claim.expired',
            targetType: 'RefundClaim',
            targetId: id,
            severity: 'WARNING',
          },
          tx,
        );
        return true;
      });
      if (closed) {
        expired += 1;
        await this.notifyCustomer(id, 'CLOSED');
      }
    }

    let alerted = 0;
    const slaBefore = new Date(
      now.getTime() - this.config.constraint('REFUND_CLAIM_SLA_HOURS') * 60 * 60 * 1000,
    );
    // Chống trùng bằng uq_alert_dedup_unresolved (FR-ALR-07): còn cảnh báo chưa xử lý thì không tạo thêm.
    for (const breach of await this.queries.listSlaBreaches(slaBefore)) {
      const raised = await this.alr.raiseAlert(
        {
          brandId: breach.brandId,
          machineId: breach.machineId,
          type: 'REFUND_CLAIM_SLA_BREACHED',
          severity: 'HIGH',
          deduplicationKey: `REFUND_CLAIM_SLA:${breach.id}`,
          title: 'Phiếu khiếu nại hoàn tiền quá hạn xử lý',
          description: `Phiếu ${breach.id} mở từ ${breach.createdAt.toISOString()} chưa được xử lý (BR-002).`,
          at: now,
        },
        undefined,
        'IGNORE',
      );
      if (raised) alerted += 1;
    }

    const closedBefore = new Date(
      now.getTime() - this.config.constraint('REFUND_CLAIM_CONTACT_RETENTION_DAYS') * day,
    );
    const contactsPurged = await this.queries.purgeContacts(closedBefore, now);

    return { expired, alerted, contactsPurged };
  }

  // -----------------------------------------------------------------------------------
  // Nội bộ
  // -----------------------------------------------------------------------------------

  private async closeAsAssignee(
    actor: AuthenticatedUser,
    id: string,
    work: (
      claim: RefundClaimRecord,
      tx: Parameters<Parameters<RefundClaimsQueries['transaction']>[0]>[0],
      at: Date,
    ) => Promise<{ action: string; after: Record<string, unknown> }>,
  ): Promise<void> {
    const at = this.clock.now();
    await this.queries.transaction(async (tx) => {
      const claim = await this.queries.lockById(id, tx);
      if (!claim) throw new AppError('NOT_FOUND', 'ord.claimNotFound');
      if (claim.assignedTo !== actor.userId) {
        throw new AppError('CLAIM_NOT_ASSIGNED', 'ord.claimNotAssigned');
      }
      if (claim.status !== 'OPEN') throw new AppError('VALIDATION_ERROR', 'ord.claimClosed');
      const { action, after } = await work(claim, tx, at);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: claim.brandId,
          action,
          targetType: 'RefundClaim',
          targetId: id,
          before: { status: claim.status },
          after,
        },
        tx,
      );
    });
  }

  /**
   * Thử lại khi mã khiếu nại vừa sinh trùng mã đã có (uq_refund_claim_public_code). Lỗi trùng làm hỏng
   * transaction nên phải chạy lại cả transaction, không chỉ câu INSERT.
   */
  private async withFreshCode<T>(work: (publicCode: string) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await work(generateClaimCode());
      } catch (err: unknown) {
        // Trùng đơn khi gửi phiếu đã xử lý bằng ON CONFLICT — không tới đây.
        if (attempt >= CODE_ATTEMPTS || !isConflictOn(err, 'uq_refund_claim_public_code')) {
          throw err;
        }
      }
    }
  }

  /**
   * FR-ORD-37: email cho khách, gửi sau khi transaction đã commit. Không bao giờ ném — khách vẫn có
   * mã trên màn hình và tra cứu được. Không gửi khi liên hệ đã bị xóa hoặc là số điện thoại (phiếu
   * tạo trước ADR-0031). AuditLog ghi kết quả, KHÔNG ghi địa chỉ email.
   */
  private async notifyCustomer(claimId: string, kind: 'RECEIPT' | 'CLOSED'): Promise<void> {
    const { refundAccountEncKey: key, refundClaimTokenSecret: secret } = this.config;
    if (!key || !secret) return;
    try {
      const claim = await this.queries.findById(claimId);
      const secrets = await this.queries.findSecretsById(claimId);
      if (!claim || !secrets?.contact) return;
      const to = decryptJson<string>(key, secrets.contact);
      if (!LOOKS_LIKE_EMAIL.test(to)) return;

      const locale = toLocale(claim.locale);
      const code = formatClaimCode(claim.publicCode);
      const link =
        `${this.config.adminWebBaseUrl}/claim/status?code=${encodeURIComponent(code)}` +
        `&key=${encodeURIComponent(claimViewKeyFor(secret, claim.id))}`;
      const delivered =
        kind === 'RECEIPT'
          ? await this.mailer.sendReceipt({
              to,
              locale,
              code,
              amount: formatAmount(claim.amount),
              currency: claim.currency,
              deadline: formatVnDateTime(this.slaDueAt(claim)),
              link,
            })
          : await this.mailer.sendClosed({
              to,
              locale,
              code,
              outcome: claim.status as ClaimOutcome,
              link,
            });

      await this.audit.log({
        actorType: 'SYSTEM',
        brandId: claim.brandId,
        action: 'ord.refund_claim.customer_notified',
        targetType: 'RefundClaim',
        targetId: claim.id,
        severity: delivered ? 'INFO' : 'WARNING',
        metadata: { kind, status: claim.status, delivered },
      });
    } catch (err: unknown) {
      this.logger.warn(
        `Không gửi được email ${kind} cho phiếu ${claimId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private slaDueAt(claim: Pick<RefundClaimRecord, 'createdAt'>): Date {
    const slaMs = this.config.constraint('REFUND_CLAIM_SLA_HOURS') * 60 * 60 * 1000;
    return new Date(claim.createdAt.getTime() + slaMs);
  }

  private async requireClaim(id: string): Promise<RefundClaimRecord> {
    const claim = await this.queries.findById(id);
    if (!claim) throw new AppError('NOT_FOUND', 'ord.claimNotFound');
    return claim;
  }

  private requireSecrets(): { key: Buffer; secret: string } {
    const { refundAccountEncKey: key, refundClaimTokenSecret: secret } = this.config;
    if (!key || !secret) throw new Error(this.missingSecretsMessage());
    return { key, secret };
  }

  private missingSecretsMessage(): string {
    const message =
      'Thiếu REFUND_ACCOUNT_ENC_KEY hoặc REFUND_CLAIM_TOKEN_SECRET — tính năng khiếu nại hoàn tiền đang tắt (ADR-0012).';
    this.logger.error(message);
    return message;
  }

  private toDto(claim: RefundClaimRecord): RefundClaim {
    return {
      id: claim.id,
      code: formatClaimCode(claim.publicCode),
      source: claim.source,
      orderId: claim.orderId,
      paymentReference: claim.paymentReference,
      status: claim.status,
      refundOrder: claim.refundOrder,
      amount: claim.amount,
      currency: claim.currency as RefundClaim['currency'],
      hasRefundAccount: claim.hasRefundAccount,
      assignedTo: claim.assignedTo,
      assignedAt: claim.assignedAt?.toISOString() ?? null,
      payoutReference: claim.payoutReference,
      resolutionNote: claim.resolutionNote,
      createdAt: claim.createdAt.toISOString(),
      closedAt: claim.closedAt?.toISOString() ?? null,
      slaDueAt: this.slaDueAt(claim).toISOString(),
    };
  }
}

function toReceipt(claim: RefundClaimRecord): RefundClaimReceipt {
  return {
    id: claim.id,
    code: formatClaimCode(claim.publicCode),
    status: claim.status,
    amount: claim.amount,
    currency: claim.currency as RefundClaimReceipt['currency'],
    createdAt: claim.createdAt.toISOString(),
  };
}

function toLocale(value: string): Locale {
  return (LOCALES as readonly string[]).includes(value) ? (value as Locale) : DEFAULT_LOCALE;
}

/** Lỗi trùng khóa (23505) trên đúng ràng buộc `constraint`. */
function isConflictOn(err: unknown, constraint: string): boolean {
  const e = err as { code?: string; constraint?: string } | null;
  return e?.code === '23505' && e.constraint === constraint;
}
