/**
 * Hàng trả bị hỏng khi vận chuyển (FR-EXP-29 ÷ 31, ADR-0037 mục 8). Chỉ áp dụng cho phiếu SHIP_TO_BRAND;
 * hàng nhận tại kho được kiểm ngay lúc bàn giao.
 *
 *   kho chụp ảnh đóng gói ─▶ bàn giao ─▶ thương hiệu xác nhận đã nhận (hoặc job sau 7 ngày)
 *   ─▶ báo hỏng trong RETURN_DAMAGE_REPORT_HOURS ─▶ Super Admin duyệt hoặc từ chối (xác thực lại)
 *   duyệt ─tx─▶ INV ghi chai DAMAGED ─▶ luồng bồi thường hiện có
 *
 * Phiếu không có ảnh đóng gói là phiếu bàn giao trước ADR-0037, không áp dụng luồng này. Máy chủ không
 * bao giờ tải link bằng chứng (tránh SSRF).
 */

import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Schema } from '@scentstation/contracts';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import {
  IMMUTABLE_CACHE_CONTROL,
  MEDIA_STORAGE,
  normalizeImage,
  type MediaStorage,
} from '../../adapters/media/index.js';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import { DATABASE, type Database } from '../../shared/db/index.js';
import { AppError, invalidField, notFoundFor } from '../../shared/errors/index.js';
import { formatVnDateTime } from '../../shared/format/index.js';
import type { BrandScope } from '../../shared/scoping/index.js';
import { AlrService } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { InvService } from '../inv/index.js';
import { ExpQueries, type BottleReturnDto } from './exp.queries.js';
import {
  ReturnShipmentQueries,
  type DamageReportRecord,
  type ReturnShipmentState,
} from './return-shipment.queries.js';

type DamageReport = Schema<'BottleReturnDamageReport'>;
export type DamageReportCreate = Schema<'BottleReturnDamageReportCreate'>;

const HOUR_MS = 60 * 60 * 1000;
const EVIDENCE_URL_MAX = 2048;
/** Người xử lý tiền bồi thường — chỉ Super Admin có quyền này. */
const REVENUE_MANAGE = 'revenue.manage';

@Injectable()
export class ReturnShipmentService {
  private readonly logger = new Logger('EXP/return-shipment');

  constructor(
    @Inject(ReturnShipmentQueries) private readonly queries: ReturnShipmentQueries,
    @Inject(ExpQueries) private readonly returns: ExpQueries,
    @Inject(InvService) private readonly inventory: InvService,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  // -----------------------------------------------------------------------------------
  // Ảnh đóng gói (FR-EXP-29)
  // -----------------------------------------------------------------------------------

  /**
   * Kiểm trước để không xử lý ảnh vô ích, ghi ảnh lên kho, rồi kiểm lại dưới khóa phiếu: hai lần tải cùng
   * lúc không vượt số ảnh tối đa, và ảnh không lọt vào sau khi bàn giao.
   */
  async addPackingPhoto(
    actor: AuthenticatedUser,
    returnId: string,
    data: Buffer,
  ): Promise<BottleReturnDto> {
    const state = await this.queries.findState(returnId);
    if (!state) throw notFoundFor(actor);
    this.assertCanAddPhoto(state);

    const image = await normalizeImage(
      data,
      this.config.constraint('SHIPMENT_PHOTO_MAX_EDGE_PX'),
      'exp.packingPhotoUnsupported',
    );
    const key = `returns/${state.id}-${image.hash}.webp`;
    // Khóa theo nội dung: gửi lại đúng ảnh đã có thì không thêm.
    if (state.packingPhotos.includes(key)) return this.dto(returnId);
    await this.storage.put({
      key,
      body: image.body,
      contentType: 'image/webp',
      cacheControl: IMMUTABLE_CACHE_CONTROL,
    });

    try {
      await this.db.transaction().execute(async (tx) => {
        const locked = (await this.queries.findState(returnId, tx, true))!;
        if (locked.packingPhotos.includes(key)) return;
        this.assertCanAddPhoto(locked);
        await this.queries.addPackingPhoto(returnId, key, tx);
        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            brandId: locked.brandId,
            action: 'exp.bottle_return.packing_photo_added',
            targetType: 'BottleReturn',
            targetId: returnId,
            after: { key },
          },
          tx,
        );
      });
    } catch (err) {
      await this.removeUnusedPhoto(returnId, key);
      throw err;
    }
    return this.dto(returnId);
  }

  private assertCanAddPhoto(state: ReturnShipmentState): void {
    if (state.returnMethod !== 'SHIP_TO_BRAND' || state.handedOverAt || state.forfeitedAt) {
      throw new AppError('RENTAL_NOT_ACTIVE', 'exp.packingPhotoNotAllowed');
    }
    const max = this.config.constraint('SHIPMENT_PHOTO_MAX_PER_KIND');
    if (state.packingPhotos.length >= max) {
      throw invalidField('file', 'exp.packingPhotoLimit', { max });
    }
  }

  /** Lần tải khác có thể vừa lưu đúng ảnh này, khi đó không được xóa. Lỗi xóa chỉ ghi log. */
  private async removeUnusedPhoto(returnId: string, key: string): Promise<void> {
    try {
      const state = await this.queries.findState(returnId);
      if (!state?.packingPhotos.includes(key)) await this.storage.delete(key);
    } catch (err) {
      this.logger.warn(`Không xóa được ảnh ${key}: ${(err as Error).message}`);
    }
  }

  // -----------------------------------------------------------------------------------
  // Xác nhận đã nhận (FR-EXP-30)
  // -----------------------------------------------------------------------------------

  async confirmReceived(
    actor: AuthenticatedUser,
    scope: BrandScope,
    returnId: string,
  ): Promise<BottleReturnDto> {
    await this.ownReturn(actor, scope, returnId);
    await this.db.transaction().execute(async (tx) => {
      const locked = (await this.queries.findState(returnId, tx, true))!;
      if (
        locked.returnMethod !== 'SHIP_TO_BRAND' ||
        !locked.handedOverAt ||
        locked.receivedAt ||
        locked.packingPhotos.length === 0
      ) {
        throw new AppError('RENTAL_NOT_ACTIVE', 'exp.returnNotAwaitingReceipt');
      }
      const at = this.clock.now();
      await this.queries.markReceived(returnId, { at, by: actor.userId }, tx);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: locked.brandId,
          action: 'exp.bottle_return.received',
          targetType: 'BottleReturn',
          targetId: returnId,
          after: { receivedAt: at.toISOString() },
        },
        tx,
      );
    });
    return this.dto(returnId);
  }

  /** Job: quá `RETURN_AUTO_RECEIVE_DAYS` mà chưa xác nhận. @returns số phiếu vừa tự xác nhận */
  async autoReceive(): Promise<number> {
    const days = this.config.constraint('RETURN_AUTO_RECEIVE_DAYS');
    return this.db.transaction().execute(async (tx) => {
      const now = this.clock.now();
      const received = await this.queries.autoReceive(now, days, tx);
      for (const item of received) {
        await this.audit.log(
          {
            actorType: 'SYSTEM',
            brandId: item.brandId,
            action: 'exp.bottle_return.auto_received',
            targetType: 'BottleReturn',
            targetId: item.id,
            after: { receivedAt: item.receivedAt.toISOString() },
          },
          tx,
        );
        const params = {
          invoiceNumber: item.invoiceNumber ?? item.id,
          reportUntil: formatVnDateTime(this.reportDeadline(item.receivedAt)),
        };
        await this.alr.notifyBrandAdmins(
          tx,
          {
            brandId: item.brandId,
            type: 'BOTTLE_RETURN_AUTO_RECEIVED',
            subject: translate(DEFAULT_LOCALE, 'exp.returnAutoReceivedSubject', params),
            content: translate(DEFAULT_LOCALE, 'exp.returnAutoReceivedContent', params),
            referenceId: item.id,
            at: now,
          },
          ['IN_APP'],
        );
      }
      return received.length;
    });
  }

  // -----------------------------------------------------------------------------------
  // Báo hỏng (FR-EXP-31)
  // -----------------------------------------------------------------------------------

  /** Super Admin xem mọi phiếu, Brand Admin chỉ phiếu của mình. */
  async listReports(
    actor: AuthenticatedUser,
    scope: BrandScope,
    returnId: string,
  ): Promise<DamageReport[]> {
    if (scope.kind !== 'BRAND') assertSuperAdmin(actor);
    const state = await this.queries.findState(returnId);
    if (!state || (scope.kind === 'BRAND' && state.brandId !== scope.brandId)) {
      throw notFoundFor(actor);
    }
    return (await this.queries.listReports(returnId)).map(toReportDto);
  }

  async report(
    actor: AuthenticatedUser,
    scope: BrandScope,
    returnId: string,
    input: DamageReportCreate,
  ): Promise<DamageReport> {
    await this.ownReturn(actor, scope, returnId);
    const evidenceUrl = safeEvidenceUrl(input.evidenceUrl);
    const id = await this.db
      .transaction()
      .execute(async (tx) => {
        const state = (await this.queries.findState(returnId, tx, true))!;
        // Chai không thuộc phiếu của thương hiệu trả như ngoài phạm vi (FR-AUTH-08).
        const bottle = await this.queries.bottleInReturn(input.bottleId, returnId, tx);
        if (!bottle) throw notFoundFor(actor);
        if (!state.receivedAt) throw new AppError('RENTAL_NOT_ACTIVE', 'exp.returnNotReceived');
        const at = this.clock.now();
        if (at > this.reportDeadline(state.receivedAt)) {
          throw new AppError('RETURN_DAMAGE_WINDOW_CLOSED', 'exp.damageWindowClosed', {
            hours: this.config.constraint('RETURN_DAMAGE_REPORT_HOURS'),
          });
        }
        if (bottle.status !== 'RETURNED_TO_BRAND') {
          throw invalidField('bottleId', 'exp.damageBottleNotReturned');
        }
        const reportId = await this.queries.insertReport(
          {
            returnId,
            bottleId: input.bottleId,
            brandId: state.brandId,
            description: input.description.trim(),
            evidenceUrl,
            createdBy: actor.userId,
            at,
          },
          tx,
        );
        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            brandId: state.brandId,
            action: 'exp.return_damage.reported',
            targetType: 'bottle_return_damage_report',
            targetId: reportId,
            severity: 'WARNING',
            after: { status: 'PENDING', bottleId: input.bottleId },
            metadata: { bottleReturnId: returnId },
          },
          tx,
        );
        const params = { invoiceNumber: state.invoiceNumber ?? returnId };
        await this.alr.notifyPermissionHolders(
          tx,
          {
            brandId: state.brandId,
            type: 'RETURN_DAMAGE_REPORTED',
            subject: translate(DEFAULT_LOCALE, 'exp.damageReportedSubject', params),
            content: translate(DEFAULT_LOCALE, 'exp.damageReportedContent', params),
            referenceId: returnId,
            at,
          },
          REVENUE_MANAGE,
        );
        return reportId;
      })
      .catch((error: unknown) => {
        const e = error as { code?: string; constraint?: string };
        if (e.code === '23505' && e.constraint === 'uq_return_damage_report_bottle') {
          throw invalidField('bottleId', 'exp.damageAlreadyReported');
        }
        throw error;
      });
    return toReportDto((await this.queries.findReport(id))!);
  }

  /** Xác thực lại ở controller. Duyệt được cả khi thương hiệu bị giữ, nhưng khoản đền chưa chi được. */
  async approve(actor: AuthenticatedUser, id: string, note: string | null): Promise<DamageReport> {
    return this.decide(actor, id, 'APPROVED', note);
  }

  async reject(actor: AuthenticatedUser, id: string, reason: string): Promise<DamageReport> {
    return this.decide(actor, id, 'REJECTED', reason);
  }

  private async decide(
    actor: AuthenticatedUser,
    id: string,
    status: 'APPROVED' | 'REJECTED',
    note: string | null,
  ): Promise<DamageReport> {
    assertSuperAdmin(actor);
    await this.db.transaction().execute(async (tx) => {
      const report = await this.queries.lockReport(id, tx);
      if (!report) throw notFoundFor(actor);
      if (report.status !== 'PENDING') {
        throw new AppError('RETURN_DAMAGE_ALREADY_DECIDED', 'exp.damageAlreadyDecided');
      }
      const state = (await this.queries.findState(report.bottleReturnId, tx))!;
      if (state.handedOverBy === actor.userId) {
        throw new AppError('FORBIDDEN_SCOPE', 'exp.damageSelfReview');
      }
      const at = this.clock.now();
      if (status === 'APPROVED') {
        await this.inventory.damageReturnedBottle(tx, actor, {
          bottleId: report.bottleId,
          bottleReturnId: report.bottleReturnId,
          reason: report.description,
          reportedAt: report.createdAt,
        });
      }
      await this.queries.decideReport(id, { status, by: actor.userId, at, note }, tx);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: report.brandId,
          action:
            status === 'APPROVED' ? 'exp.return_damage.approved' : 'exp.return_damage.rejected',
          targetType: 'bottle_return_damage_report',
          targetId: id,
          severity: 'WARNING',
          before: { status: 'PENDING' },
          after: { status, note },
          metadata: { bottleId: report.bottleId, bottleReturnId: report.bottleReturnId },
        },
        tx,
      );
      const params = { bottle: report.bottleIdentifier };
      const key = status === 'APPROVED' ? 'exp.damageApproved' : 'exp.damageRejected';
      await this.alr.notifyBrandAdmins(
        tx,
        {
          brandId: report.brandId,
          type: `RETURN_DAMAGE_${status}`,
          subject: translate(DEFAULT_LOCALE, `${key}Subject`, params),
          content: translate(DEFAULT_LOCALE, `${key}Content`, params),
          referenceId: report.bottleReturnId,
          at,
        },
        ['IN_APP'],
      );
    });
    return toReportDto((await this.queries.findReport(id))!);
  }

  // -----------------------------------------------------------------------------------

  /** Thao tác của thương hiệu — tài khoản nền tảng không làm thay. */
  private async ownReturn(
    actor: AuthenticatedUser,
    scope: BrandScope,
    returnId: string,
  ): Promise<void> {
    if (scope.kind !== 'BRAND') throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    const state = await this.queries.findState(returnId);
    if (state?.brandId !== scope.brandId) throw notFoundFor(actor);
  }

  private reportDeadline(receivedAt: Date): Date {
    const hours = this.config.constraint('RETURN_DAMAGE_REPORT_HOURS');
    return new Date(receivedAt.getTime() + hours * HOUR_MS);
  }

  private async dto(returnId: string): Promise<BottleReturnDto> {
    return (await this.returns.findBottleReturnById(returnId))!;
  }
}

function assertSuperAdmin(actor: AuthenticatedUser): void {
  if (!actor.roles.includes('PLATFORM_SUPER_ADMIN')) {
    throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
  }
}

/**
 * Chỉ nhận link https, không kèm thông tin đăng nhập. Trả dạng đã chuẩn hóa: trình duyệt của người duyệt
 * mở đúng địa chỉ đã kiểm, không phải chuỗi gốc có thể chứa ký tự điều khiển.
 */
export function safeEvidenceUrl(value: string): string {
  const invalid = () => invalidField('evidenceUrl', 'exp.damageEvidenceUrlInvalid');
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw invalid();
  }
  if (url.protocol !== 'https:' || url.username || url.password) throw invalid();
  if (url.href.length > EVIDENCE_URL_MAX) throw invalid();
  return url.href;
}

function toReportDto(r: DamageReportRecord): DamageReport {
  return {
    id: r.id,
    bottleReturnId: r.bottleReturnId,
    bottleId: r.bottleId,
    bottleIdentifier: r.bottleIdentifier,
    productName: r.productName,
    brandId: r.brandId,
    description: r.description,
    evidenceUrl: r.evidenceUrl,
    status: r.status,
    decidedByName: r.decidedByName,
    decidedAt: r.decidedAt?.toISOString() ?? null,
    decisionNote: r.decisionNote,
    compensationAmount: r.compensationAmount,
    compensationStatus: r.compensationStatus,
    noCompensationReason: r.noCompensationReason,
    createdAt: r.createdAt.toISOString(),
  };
}
