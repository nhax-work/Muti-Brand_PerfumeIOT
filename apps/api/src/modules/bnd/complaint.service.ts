/**
 * Phiếu khiếu nại của thương hiệu gửi nền tảng (ADR-0039, FR-BND-12..14).
 *
 *   Brand Admin mở phiếu ─▶ OPEN (tin đầu tiên là nội dung mô tả)
 *   nền tảng nhắn       ─▶ ANSWERED      thương hiệu nhắn ─▶ OPEN
 *   một bên đóng        ─▶ CLOSED (không mở lại; nhắn hay đóng lần nữa → COMPLAINT_CLOSED)
 *
 * Phiếu không chặn hay đổi trạng thái nghiệp vụ nào khác — khiếu nại số liệu kỳ chi trả vẫn đi theo
 * FR-SLT-54. Thông báo ghi trong cùng transaction với thao tác (ADR-0039 mục 5).
 */

import { Inject, Injectable } from '@nestjs/common';
import type { Schema } from '@scentstation/contracts';
import { DEFAULT_LOCALE, translate, type MessageKey } from '@scentstation/i18n';
import type { Kysely } from 'kysely';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import type { DB } from '../../shared/db/index.js';
import { AppError, notFoundFor } from '../../shared/errors/index.js';
import type { BrandScope } from '../../shared/scoping/index.js';
import { AlrService } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import {
  ComplaintQueries,
  type ComplaintCategory,
  type ComplaintFilter,
  type ComplaintRecord,
  type ComplaintSide,
} from './complaint.queries.js';

type BrandComplaint = Schema<'BrandComplaint'>;
type BrandComplaintDetail = Schema<'BrandComplaintDetail'>;

/** Người xử lý phía nền tảng — cùng quyền với người xác minh pháp nhân (ADR-0039 mục 1). */
export const COMPLAINT_HANDLER_PERMISSION = 'brand.manage';

export interface CreateComplaintInput {
  readonly category: ComplaintCategory;
  readonly subject: string;
  readonly referenceText?: string | undefined;
  readonly message: string;
}

type NoticeKey =
  'complaintOpened' | 'complaintReplied' | 'complaintAnswered' | 'complaintClosedNotice';

@Injectable()
export class BrandComplaintService {
  constructor(
    @Inject(ComplaintQueries) private readonly queries: ComplaintQueries,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** FR-BND-12: chỉ tài khoản thuộc thương hiệu mở phiếu, cho chính thương hiệu đó. */
  async create(
    actor: AuthenticatedUser,
    scope: BrandScope,
    input: CreateComplaintInput,
  ): Promise<BrandComplaintDetail> {
    if (scope.kind !== 'BRAND') throw new AppError('FORBIDDEN_SCOPE', 'bnd.complaintBrandOnly');
    const now = this.clock.now();
    const id = await this.queries.transaction(async (tx) => {
      const complaintId = await this.queries.insertComplaint(
        {
          brandId: scope.brandId,
          createdBy: actor.userId,
          category: input.category,
          subject: input.subject,
          referenceText: input.referenceText ?? null,
          at: now,
        },
        tx,
      );
      await this.queries.insertMessage(
        {
          complaintId,
          authorUserId: actor.userId,
          authorSide: 'BRAND',
          body: input.message,
          at: now,
        },
        tx,
      );
      const complaint = (await this.queries.findComplaint(scope, complaintId, tx))!;
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: complaint.brandId,
          action: 'bnd.complaint.created',
          targetType: 'brand_complaint',
          targetId: complaintId,
          severity: 'INFO',
          metadata: { complaintNumber: complaint.complaintNumber, category: complaint.category },
        },
        tx,
      );
      await this.notifyPlatform(tx, complaint, 'complaintOpened', 'BRAND_COMPLAINT_OPENED', now);
      return complaintId;
    });
    return this.get(actor, scope, id);
  }

  /** FR-BND-14 AC1, AC2: phạm vi thương hiệu lọc ở truy vấn; tài khoản nền tảng thấy mọi phiếu. */
  async list(
    scope: BrandScope,
    filter: ComplaintFilter,
  ): Promise<{ items: BrandComplaint[]; total: number }> {
    const { items, total } = await this.queries.listComplaints(scope, filter);
    return { items: items.map(toComplaintDto), total };
  }

  async get(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
  ): Promise<BrandComplaintDetail> {
    const complaint = await this.queries.findComplaint(scope, id);
    if (!complaint) throw notFoundFor(actor);
    return this.toDetail(scope, complaint);
  }

  /**
   * FR-BND-13 AC1, AC2: bên vừa nhắn đặt trạng thái — thương hiệu → OPEN (chờ nền tảng), nền tảng →
   * ANSWERED (chờ thương hiệu) — và báo bên kia (FR-BND-14 AC3).
   */
  async reply(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
    body: string,
  ): Promise<BrandComplaintDetail> {
    const side = sideOf(actor, scope);
    const now = this.clock.now();
    await this.queries.transaction(async (tx) => {
      const complaint = await this.queries.lockComplaint(scope, id, tx);
      if (!complaint) throw notFoundFor(actor);
      if (complaint.status === 'CLOSED')
        throw new AppError('COMPLAINT_CLOSED', 'bnd.complaintClosed');

      await this.queries.insertMessage(
        { complaintId: id, authorUserId: actor.userId, authorSide: side, body, at: now },
        tx,
      );
      await this.queries.markMessaged(id, side === 'BRAND' ? 'OPEN' : 'ANSWERED', now, tx);
      if (side === 'BRAND') {
        await this.notifyPlatform(
          tx,
          complaint,
          'complaintReplied',
          'BRAND_COMPLAINT_REPLIED',
          now,
        );
      } else {
        await this.notifyBrand(tx, complaint, 'complaintAnswered', 'BRAND_COMPLAINT_ANSWERED', now);
      }
    });
    return this.get(actor, scope, id);
  }

  /** FR-BND-13 AC3, AC4: một bên đóng; phiếu CLOSED không đóng lại được. Nền tảng đóng thì báo thương hiệu. */
  async close(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
  ): Promise<BrandComplaintDetail> {
    const side = sideOf(actor, scope);
    const now = this.clock.now();
    await this.queries.transaction(async (tx) => {
      const complaint = await this.queries.lockComplaint(scope, id, tx);
      if (!complaint) throw notFoundFor(actor);
      if (complaint.status === 'CLOSED')
        throw new AppError('COMPLAINT_CLOSED', 'bnd.complaintClosed');

      await this.queries.markClosed(id, actor.userId, now, tx);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: complaint.brandId,
          action: 'bnd.complaint.closed',
          targetType: 'brand_complaint',
          targetId: id,
          severity: 'INFO',
          metadata: { complaintNumber: complaint.complaintNumber, closedBy: side },
        },
        tx,
      );
      if (side === 'PLATFORM') {
        await this.notifyBrand(
          tx,
          complaint,
          'complaintClosedNotice',
          'BRAND_COMPLAINT_CLOSED',
          now,
        );
      }
    });
    return this.get(actor, scope, id);
  }

  private async toDetail(
    scope: BrandScope,
    complaint: ComplaintRecord,
  ): Promise<BrandComplaintDetail> {
    const messages = await this.queries.listMessages(complaint.id);
    return {
      ...toComplaintDto(complaint),
      messages: messages.map((m) => ({
        id: m.id,
        authorSide: m.authorSide,
        // Thương hiệu chỉ thấy "nền tảng" trả lời, không thấy tên nhân sự (openapi BrandComplaintMessage).
        authorName: scope.kind === 'BRAND' && m.authorSide === 'PLATFORM' ? null : m.authorName,
        body: m.body,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }

  private async notifyPlatform(
    tx: Kysely<DB>,
    complaint: ComplaintRecord,
    key: NoticeKey,
    type: string,
    at: Date,
  ): Promise<void> {
    const text = notice(complaint, key);
    await this.alr.notifyPermissionHolders(
      tx,
      { brandId: complaint.brandId, type, ...text, referenceId: complaint.id, at },
      COMPLAINT_HANDLER_PERMISSION,
    );
  }

  private async notifyBrand(
    tx: Kysely<DB>,
    complaint: ComplaintRecord,
    key: NoticeKey,
    type: string,
    at: Date,
  ): Promise<void> {
    const text = notice(complaint, key);
    await this.alr.notifyBrandAdmins(
      tx,
      { brandId: complaint.brandId, type, ...text, referenceId: complaint.id, at },
      ['IN_APP', 'EMAIL'],
    );
  }
}

/**
 * Bên của người thao tác. Phía nền tảng chỉ người có `brand.manage` được trả lời hay đóng phiếu — endpoint
 * mở cho `report.brand` để Brand Admin dùng được, nên kiểm thêm ở đây.
 */
function sideOf(actor: AuthenticatedUser, scope: BrandScope): ComplaintSide {
  if (scope.kind === 'BRAND') return 'BRAND';
  if (!actor.permissions.has(COMPLAINT_HANDLER_PERMISSION)) {
    throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
  }
  return 'PLATFORM';
}

function notice(complaint: ComplaintRecord, key: NoticeKey): { subject: string; content: string } {
  const params = {
    number: complaint.complaintNumber,
    brand: complaint.brandName,
    subject: complaint.subject,
  };
  return {
    subject: translate(DEFAULT_LOCALE, `bnd.${key}Subject` as MessageKey, params),
    content: translate(DEFAULT_LOCALE, `bnd.${key}Content` as MessageKey, params),
  };
}

function toComplaintDto(c: ComplaintRecord): BrandComplaint {
  return {
    id: c.id,
    complaintNumber: c.complaintNumber,
    brandId: c.brandId,
    brandName: c.brandName,
    category: c.category,
    subject: c.subject,
    referenceText: c.referenceText,
    status: c.status,
    lastMessageAt: c.lastMessageAt.toISOString(),
    closedAt: c.closedAt ? c.closedAt.toISOString() : null,
    createdAt: c.createdAt.toISOString(),
  };
}
