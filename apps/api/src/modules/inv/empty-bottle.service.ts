/**
 * Quy trình cấp chai nền tảng rỗng cho thương hiệu tự chiết (ADR-0061):
 * Brand yêu cầu (`REQUESTED`) → Inventory xác nhận xuất (`ISSUED`) → Brand xác nhận nhận (`RECEIVED`/`DISCREPANCY`).
 */

import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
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
import { APP_CONFIG, SPEC_CONSTRAINTS, type AppConfig } from '../../shared/config/index.js';
import type { EmptyBottleIssueStatus } from '../../shared/db/types.generated.js';
import { AppError, invalidField } from '../../shared/errors/index.js';
import type { BrandScope, MachineScope } from '../../shared/scoping/index.js';
import { AlrService } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { EmptyBottleQueries } from './empty-bottle.queries.js';
import { InvQueries, type EmptyBottleIssueRecord } from './inv.queries.js';
import { isInventoryStaff } from './inv.service.js';
import { formatSealCode, generateSealCode } from '../../shared/format/seal-code.js';
import { prepareShipmentEvidence } from './shipment-evidence-media.js';

export type EmptyBottleIssue = Schema<'EmptyBottleIssue'>;

@Injectable()
export class EmptyBottleService {
  constructor(
    @Inject(EmptyBottleQueries) private readonly queries: EmptyBottleQueries,
    @Inject(InvQueries) private readonly invQueries: InvQueries,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'constraint'>,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(
    scope: BrandScope,
    filter: {
      readonly page: number;
      readonly pageSize: number;
      readonly machineScope?: MachineScope | undefined;
      readonly status?: EmptyBottleIssueStatus | undefined;
    },
    actor?: AuthenticatedUser,
  ): Promise<{ items: EmptyBottleIssue[]; total: number }> {
    const { items, total } = await this.queries.list(scope, filter);
    return { items: items.map((r) => toEmptyBottleIssueDto(r, actor)), total };
  }

  async create(
    actor: AuthenticatedUser,
    scope: BrandScope,
    input: {
      readonly brandId?: string | undefined;
      readonly plannedVolumeMl?: number | undefined;
      readonly quantity?: number | undefined;
      readonly shippingAddress?: string | undefined;
      readonly useProfileAddress?: boolean | undefined;
      readonly notes?: string | undefined;
    },
  ): Promise<EmptyBottleIssue> {
    const maxBottleMl = this.config.constraint('PLATFORM_BOTTLE_MAX_ML');
    const plannedMl = input.plannedVolumeMl;
    if (plannedMl !== undefined && (!Number.isFinite(plannedMl) || plannedMl <= 0)) {
      throw invalidField('plannedVolumeMl', 'inv.emptyIssueQuantityInvalid');
    }
    const resolvedQty =
      input.quantity ?? (plannedMl !== undefined ? Math.ceil(plannedMl / maxBottleMl) : 0);
    if (!Number.isInteger(resolvedQty) || resolvedQty <= 0) {
      throw invalidField('quantity', 'inv.emptyIssueQuantityInvalid');
    }
    const notes = input.notes?.trim() || null;

    if (scope.kind === 'BRAND') {
      const id = await this.queries.transaction(async (tx) => {
        const brandInfo = await this.queries.findBrandInfo(scope.brandId, tx);
        let resolvedAddress: string | null = null;
        if (input.useProfileAddress) {
          resolvedAddress = brandInfo?.address?.trim() || null;
          if (!resolvedAddress) {
            throw invalidField('shippingAddress', 'inv.emptyIssueProfileAddressMissing');
          }
        } else {
          resolvedAddress = input.shippingAddress?.trim() || null;
          if (!resolvedAddress) {
            throw invalidField('shippingAddress', 'inv.emptyIssueShippingAddressRequired');
          }
        }

        const now = this.clock.now();
        const issueId = await this.queries.insertRequested(
          {
            brandId: scope.brandId,
            requestedQuantity: resolvedQty,
            plannedVolumeMl: plannedMl !== undefined ? String(plannedMl) : null,
            shippingAddress: resolvedAddress,
            notes,
            requestedBy: actor.userId,
          },
          tx,
        );
        const brandName = brandInfo?.name ?? '';
        const params = { brand: brandName, quantity: resolvedQty };
        await this.alr.notifyUsers(
          tx,
          {
            brandId: scope.brandId,
            type: 'EMPTY_BOTTLE_REQUESTED',
            subject: translate(DEFAULT_LOCALE, 'inv.emptyIssueRequestedSubject', params),
            content: translate(DEFAULT_LOCALE, 'inv.emptyIssueRequestedContent', params),
            referenceId: issueId,
            at: now,
          },
          await this.invQueries.findActiveInventoryStaff(tx, scope.brandId),
        );
        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            brandId: scope.brandId,
            action: 'inv.empty_bottle.requested',
            targetType: 'EmptyBottleIssue',
            targetId: issueId,
            after: { requestedQuantity: resolvedQty, plannedVolumeMl: plannedMl ?? null },
          },
          tx,
        );
        return issueId;
      });
      return toEmptyBottleIssueDto((await this.queries.findById(id))!, actor);
    }

    // Inventory Staff / Super Admin chủ động tạo phiếu xuất thẳng ở trạng thái ISSUED.
    if (!actor.permissions.has('inventory.manage')) {
      throw new AppError('FORBIDDEN_SCOPE', 'inv.brandAccountOnly');
    }
    if (!input.brandId) {
      throw invalidField('brandId', 'inv.brandNotFound');
    }
    const targetBrandId = input.brandId;
    const id = await this.queries.transaction(async (tx) => {
      const brandInfo = await this.queries.findBrandInfo(targetBrandId, tx);
      if (!brandInfo) throw invalidField('brandId', 'inv.brandNotFound');
      const resolvedAddress = input.shippingAddress?.trim() || brandInfo.address?.trim() || null;
      const now = this.clock.now();
      const issueId = await this.queries.insertDirectIssued(
        {
          brandId: targetBrandId,
          quantity: resolvedQty,
          boxSealCode: generateSealCode(),
          shippingAddress: resolvedAddress,
          notes,
          actorId: actor.userId,
          now,
        },
        tx,
      );
      const params = { quantity: resolvedQty };
      await this.alr.notifyBrandAdmins(
        tx,
        {
          brandId: targetBrandId,
          type: 'EMPTY_BOTTLE_ISSUED',
          subject: translate(DEFAULT_LOCALE, 'inv.emptyIssueIssuedSubject', params),
          content: translate(DEFAULT_LOCALE, 'inv.emptyIssueIssuedContent', params),
          referenceId: issueId,
          at: now,
        },
        ['IN_APP'],
      );
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: targetBrandId,
          action: 'inv.empty_bottle.issued',
          targetType: 'EmptyBottleIssue',
          targetId: issueId,
          after: { issuedQuantity: resolvedQty },
        },
        tx,
      );
      return issueId;
    });
    return toEmptyBottleIssueDto((await this.queries.findById(id))!, actor);
  }

  async addPackingPhoto(
    actor: AuthenticatedUser,
    id: string,
    fileBuffer: Buffer,
  ): Promise<EmptyBottleIssue> {
    const normalized = await normalizeImage(
      fileBuffer,
      this.config.constraint('SHIPMENT_PHOTO_MAX_EDGE_PX'),
      'inv.shipmentPhotoUnsupported',
    );
    const key = `empty-bottle-issues/${id}-${normalized.hash}.webp`;
    const url = await this.storage.put({
      key,
      body: normalized.body,
      contentType: 'image/webp',
      cacheControl: IMMUTABLE_CACHE_CONTROL,
    });
    try {
      await this.queries.transaction(async (tx) => {
        const record = await this.queries.lockById(id, tx);
        if (!record) throw new AppError('NOT_FOUND', 'inv.emptyIssueNotFound');
        if (record.status !== 'REQUESTED' && record.status !== 'ISSUED') {
          throw new AppError('SHIPMENT_ALREADY_PROCESSED', 'inv.emptyIssueInvalidState');
        }
        const max = this.config.constraint('SHIPMENT_PHOTO_MAX_PER_KIND');
        if (record.packingPhotoUrls.length >= max) {
          throw invalidField('file', 'inv.shipmentPhotoLimit', { max });
        }
        const next = [...record.packingPhotoUrls, url];
        await this.queries.setPackingPhotos(id, next, this.clock.now(), tx);
        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            brandId: record.brandId,
            action: 'inv.empty_bottle.packing_photo_added',
            targetType: 'EmptyBottleIssue',
            targetId: id,
            after: { url },
          },
          tx,
        );
      });
    } catch (err) {
      await this.storage.delete(key).catch(() => undefined);
      throw err;
    }
    return toEmptyBottleIssueDto((await this.queries.findById(id))!, actor);
  }

  async prepareBoxSeal(actor: AuthenticatedUser, id: string): Promise<EmptyBottleIssue> {
    await this.queries.transaction(async (tx) => {
      const record = await this.queries.lockById(id, tx);
      if (!record) throw new AppError('NOT_FOUND', 'inv.emptyIssueNotFound');
      if (record.status !== 'REQUESTED') {
        throw new AppError('SHIPMENT_ALREADY_PROCESSED', 'inv.emptyIssueInvalidState');
      }
      if (!record.boxSealCode) {
        await this.queries.setBoxSealCode(id, generateSealCode(), this.clock.now(), tx);
      }
    });
    return toEmptyBottleIssueDto((await this.queries.findById(id))!, actor);
  }

  async issue(
    actor: AuthenticatedUser,
    id: string,
    input: { readonly issuedQuantity?: number | undefined; readonly notes?: string | undefined },
  ): Promise<EmptyBottleIssue> {
    await this.queries.transaction(async (tx) => {
      const record = await this.queries.lockById(id, tx);
      if (!record) throw new AppError('NOT_FOUND', 'inv.emptyIssueNotFound');
      if (record.status !== 'REQUESTED') {
        throw new AppError('SHIPMENT_ALREADY_PROCESSED', 'inv.emptyIssueInvalidState');
      }
      const qty = input.issuedQuantity ?? record.requestedQuantity;
      if (!Number.isInteger(qty) || qty <= 0) {
        throw invalidField('issuedQuantity', 'inv.emptyIssueQuantityInvalid');
      }
      // ADR-0065 mục 3: xuất thiếu thì brand không đủ chai cho lượng hàng đã báo — kho chỉ được xuất bằng
      // hoặc nhiều hơn số chai yêu cầu (và số chai gợi ý theo ml dự kiến).
      const minimum = minimumIssueQuantity(record);
      if (qty < minimum) {
        throw invalidField('issuedQuantity', 'inv.emptyIssueQuantityBelowRequested', {
          min: minimum,
        });
      }
      const notes = input.notes !== undefined ? input.notes.trim() || null : record.notes;
      const now = this.clock.now();
      const boxSealCode = record.boxSealCode ?? generateSealCode();
      await this.queries.markIssued(
        id,
        { issuedQuantity: qty, boxSealCode, notes, issuedBy: actor.userId, now },
        tx,
      );
      await this.alr.notifyBrandAdmins(
        tx,
        {
          brandId: record.brandId,
          type: 'EMPTY_BOTTLE_ISSUED',
          subject: translate(DEFAULT_LOCALE, 'inv.emptyIssueIssuedSubject', { quantity: qty }),
          content: translate(DEFAULT_LOCALE, 'inv.emptyIssueIssuedContent', { quantity: qty }),
          referenceId: id,
          at: now,
        },
        ['IN_APP'],
      );
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: record.brandId,
          action: 'inv.empty_bottle.issued',
          targetType: 'EmptyBottleIssue',
          targetId: id,
          before: { status: record.status },
          after: { status: 'ISSUED', issuedQuantity: qty },
        },
        tx,
      );
    });
    return toEmptyBottleIssueDto((await this.queries.findById(id))!, actor);
  }

  async addUnboxingEvidence(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
    data: Buffer,
  ): Promise<EmptyBottleIssue> {
    if (scope.kind !== 'BRAND') throw new AppError('FORBIDDEN_SCOPE', 'inv.brandAccountOnly');
    const initial = await this.queries.findById(id);
    if (!initial || initial.brandId !== scope.brandId) {
      throw new AppError('NOT_FOUND', 'inv.emptyIssueNotFound');
    }
    if (initial.status !== 'ISSUED') {
      throw new AppError('SHIPMENT_ALREADY_PROCESSED', 'inv.emptyIssueInvalidState');
    }
    if (data.length > this.config.constraint('SHIPMENT_EVIDENCE_VIDEO_MAX_BYTES')) {
      throw new AppError('FILE_TOO_LARGE', 'inv.shipmentEvidenceTooLarge', { maxMb: 50 });
    }
    const media = await prepareShipmentEvidence(
      data,
      this.config.constraint('SHIPMENT_PHOTO_MAX_BYTES'),
      this.config.constraint('SHIPMENT_PHOTO_MAX_EDGE_PX'),
    );
    const evidenceId = randomUUID();
    const key = `empty-bottle-unboxing/${id}/${evidenceId}.${media.extension}`;
    const url = await this.storage.put({
      key,
      body: media.body,
      contentType: media.contentType,
      cacheControl: IMMUTABLE_CACHE_CONTROL,
    });
    try {
      await this.queries.transaction(async (tx) => {
        const record = await this.queries.lockById(id, tx);
        if (!record || record.brandId !== scope.brandId) {
          throw new AppError('NOT_FOUND', 'inv.emptyIssueNotFound');
        }
        if (record.status !== 'ISSUED') {
          throw new AppError('SHIPMENT_ALREADY_PROCESSED', 'inv.emptyIssueInvalidState');
        }
        const max = this.config.constraint('SHIPMENT_EVIDENCE_MAX_FILES');
        if (record.unboxingEvidence.length >= max) {
          throw invalidField('file', 'inv.shipmentEvidenceLimit', { max });
        }
        const evidence = {
          id: evidenceId,
          url,
          mediaType: media.mediaType,
          contentType: media.contentType,
          createdAt: this.clock.now().toISOString(),
        };
        await this.queries.setUnboxingEvidence(
          id,
          [...record.unboxingEvidence, evidence],
          this.clock.now(),
          tx,
        );
        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            brandId: record.brandId,
            action: 'inv.empty_bottle.unboxing_added',
            targetType: 'EmptyBottleIssue',
            targetId: id,
            after: { evidenceId, mediaType: media.mediaType },
          },
          tx,
        );
      });
    } catch (err) {
      await this.storage.delete(key).catch(() => undefined);
      throw err;
    }
    return toEmptyBottleIssueDto((await this.queries.findById(id))!, actor);
  }

  async removeUnboxingEvidence(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
    evidenceId: string,
  ): Promise<EmptyBottleIssue> {
    if (scope.kind !== 'BRAND') throw new AppError('FORBIDDEN_SCOPE', 'inv.brandAccountOnly');
    const url = await this.queries.transaction(async (tx) => {
      const record = await this.queries.lockById(id, tx);
      if (!record || record.brandId !== scope.brandId) {
        throw new AppError('NOT_FOUND', 'inv.emptyIssueNotFound');
      }
      if (record.status !== 'ISSUED') {
        throw new AppError('SHIPMENT_ALREADY_PROCESSED', 'inv.emptyIssueInvalidState');
      }
      const target = record.unboxingEvidence.find((e) => e.id === evidenceId);
      if (!target) throw new AppError('NOT_FOUND', 'inv.shipmentEvidenceNotFound');
      await this.queries.setUnboxingEvidence(
        id,
        record.unboxingEvidence.filter((e) => e.id !== evidenceId),
        this.clock.now(),
        tx,
      );
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: record.brandId,
          action: 'inv.empty_bottle.unboxing_removed',
          targetType: 'EmptyBottleIssue',
          targetId: id,
          before: { evidenceId },
        },
        tx,
      );
      return target.url;
    });
    const key = this.storage.keyFromUrl(url);
    if (key) await this.storage.delete(key).catch(() => undefined);
    return toEmptyBottleIssueDto((await this.queries.findById(id))!, actor);
  }

  async confirmReceipt(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
    input: { readonly receivedQuantity: number; readonly discrepancyNotes?: string | undefined },
  ): Promise<EmptyBottleIssue> {
    if (scope.kind !== 'BRAND') throw new AppError('FORBIDDEN_SCOPE', 'inv.brandAccountOnly');
    if (!Number.isInteger(input.receivedQuantity) || input.receivedQuantity < 0) {
      throw invalidField('receivedQuantity', 'inv.emptyIssueQuantityInvalid');
    }

    await this.queries.transaction(async (tx) => {
      const record = await this.queries.lockById(id, tx);
      if (!record || record.brandId !== scope.brandId) {
        throw new AppError('NOT_FOUND', 'inv.emptyIssueNotFound');
      }
      if (record.status !== 'ISSUED') {
        throw new AppError('SHIPMENT_ALREADY_PROCESSED', 'inv.emptyIssueInvalidState');
      }
      if (record.unboxingEvidence.length === 0) {
        throw invalidField('unboxingEvidence', 'inv.emptyIssueUnboxingRequired');
      }
      const issuedQty = record.issuedQuantity ?? record.requestedQuantity;
      const discrepancy = input.receivedQuantity !== issuedQty;
      const notes = input.discrepancyNotes?.trim() || null;
      if (discrepancy && !notes) {
        throw invalidField('discrepancyNotes', 'inv.emptyIssueDiscrepancyNotesRequired');
      }
      const nextStatus = discrepancy ? 'DISCREPANCY' : 'RECEIVED';
      const now = this.clock.now();

      // ADR-0061: sinh đúng số mã tem theo số chai rỗng thực nhận để brand in và dán lên chai.
      const sealSet = new Set<string>();
      while (sealSet.size < input.receivedQuantity) {
        const candidates: string[] = [];
        const needed = input.receivedQuantity - sealSet.size;
        for (let i = 0; i < needed; i++) {
          const code = generateSealCode();
          if (!sealSet.has(code)) candidates.push(code);
        }
        const existing = await this.invQueries.findExistingSealCodes(candidates, tx);
        for (const c of candidates) {
          if (!existing.has(c) && sealSet.size < input.receivedQuantity) {
            sealSet.add(c);
          }
        }
      }
      const sealCodes = [...sealSet];

      await this.queries.markReceived(
        id,
        {
          status: nextStatus,
          receivedQuantity: input.receivedQuantity,
          discrepancyNotes: discrepancy ? notes : null,
          sealCodes,
          receivedBy: actor.userId,
          now,
        },
        tx,
      );
      const staffIds = await this.invQueries.findActiveInventoryStaff(tx, record.brandId);
      const subject = discrepancy
        ? translate(DEFAULT_LOCALE, 'inv.emptyIssueDiscrepancySubject', { brand: record.brandName })
        : translate(DEFAULT_LOCALE, 'inv.emptyIssueReceivedSubject', { brand: record.brandName });
      const content = discrepancy
        ? translate(DEFAULT_LOCALE, 'inv.emptyIssueDiscrepancyContent', {
            brand: record.brandName,
            issued: issuedQty,
            received: input.receivedQuantity,
            notes: notes ?? '',
          })
        : translate(DEFAULT_LOCALE, 'inv.emptyIssueReceivedContent', {
            brand: record.brandName,
            received: input.receivedQuantity,
          });
      await this.alr.notifyUsers(
        tx,
        {
          brandId: record.brandId,
          type: discrepancy ? 'EMPTY_BOTTLE_DISCREPANCY' : 'EMPTY_BOTTLE_RECEIVED',
          subject,
          content,
          referenceId: id,
          at: now,
        },
        staffIds,
      );
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: record.brandId,
          action: discrepancy ? 'inv.empty_bottle.discrepancy' : 'inv.empty_bottle.received',
          targetType: 'EmptyBottleIssue',
          targetId: id,
          severity: discrepancy ? 'WARNING' : 'INFO',
          before: { status: record.status },
          after: { status: nextStatus, receivedQuantity: input.receivedQuantity },
        },
        tx,
      );
    });
    return toEmptyBottleIssueDto((await this.queries.findById(id))!, actor);
  }

  async cancel(actor: AuthenticatedUser, scope: BrandScope, id: string): Promise<EmptyBottleIssue> {
    if (scope.kind !== 'BRAND') throw new AppError('FORBIDDEN_SCOPE', 'inv.brandAccountOnly');
    await this.queries.transaction(async (tx) => {
      const record = await this.queries.lockById(id, tx);
      if (!record || record.brandId !== scope.brandId) {
        throw new AppError('NOT_FOUND', 'inv.emptyIssueNotFound');
      }
      if (record.status !== 'REQUESTED') {
        throw new AppError('SHIPMENT_ALREADY_PROCESSED', 'inv.emptyIssueInvalidState');
      }
      const now = this.clock.now();
      await this.queries.markCancelled(id, now, tx);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: record.brandId,
          action: 'inv.empty_bottle.cancelled',
          targetType: 'EmptyBottleIssue',
          targetId: id,
          before: { status: record.status },
          after: { status: 'CANCELLED' },
        },
        tx,
      );
    });
    return toEmptyBottleIssueDto((await this.queries.findById(id))!, actor);
  }
}

/** Số chai ít nhất kho được xuất: số brand yêu cầu, hoặc số gợi ý theo ml dự kiến nếu lớn hơn. */
export function minimumIssueQuantity(
  r: Pick<EmptyBottleIssueRecord, 'requestedQuantity' | 'plannedVolumeMl'>,
): number {
  const plannedMl = r.plannedVolumeMl === null ? null : Number(r.plannedVolumeMl);
  const suggested =
    plannedMl === null ? 0 : Math.ceil(plannedMl / SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML);
  return Math.max(r.requestedQuantity, suggested);
}

export function toEmptyBottleIssueDto(
  r: EmptyBottleIssueRecord,
  actor?: AuthenticatedUser,
): EmptyBottleIssue {
  const showSeals = actor !== undefined && !isInventoryStaff(actor);
  const plannedMl = r.plannedVolumeMl === null ? null : Number(r.plannedVolumeMl);
  const suggestedQty =
    plannedMl === null
      ? r.requestedQuantity
      : Math.ceil(plannedMl / SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML);
  return {
    id: r.id,
    brandId: r.brandId,
    brandName: r.brandName,
    requestedQuantity: r.requestedQuantity,
    plannedVolumeMl: plannedMl,
    suggestedQuantity: suggestedQty,
    issuedQuantity: r.issuedQuantity,
    receivedQuantity: r.receivedQuantity,
    status: r.status,
    notes: r.notes,
    discrepancyNotes: r.discrepancyNotes,
    shippingAddress: r.shippingAddress,
    packingPhotoUrls: [...r.packingPhotoUrls],
    boxSealCode: r.boxSealCode ? formatSealCode(r.boxSealCode) : null,
    unboxingEvidence: [...r.unboxingEvidence],
    sealCodes: showSeals ? r.sealCodes.map(formatSealCode) : null,
    requestedBy: r.requestedBy,
    issuedBy: r.issuedBy,
    issuedAt: r.issuedAt ? r.issuedAt.toISOString() : null,
    receivedBy: r.receivedBy,
    receivedAt: r.receivedAt ? r.receivedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}
