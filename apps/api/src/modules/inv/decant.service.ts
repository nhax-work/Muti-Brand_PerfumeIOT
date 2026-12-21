/**
 * Phiếu chiết (FR-INV-40, ADR-0038 mục 5.2, 5.3): kho mở nguyên chai gốc của thương hiệu, rót hết sang chai
 * nền tảng và dán tem niêm phong. Chỉ chai nền tảng lắp được vào máy (FR-INV-41).
 *
 *   ảnh ──▶ chuẩn hóa, ghi kho ảnh (ngoài transaction)
 *   tx  ──▶ khóa lô → khóa originalCount chai gốc IN_STOCK → ml vào, ml ra, hao hụt
 *           → phiếu chiết → chai gốc DECANTED → chai nền tảng IN_STOCK có mã tem → audit, thông báo
 *   lỗi ──▶ xóa ảnh vừa ghi
 *
 * Hủy phiếu nhập sai (ADR-0041): chỉ khi mọi chai nền tảng còn nguyên trong kho.
 *
 *   tx  ──▶ khóa phiếu → khóa lô → khóa chai của phiếu → kiểm chai nền tảng chưa dùng
 *           → chai gốc IN_STOCK với ml lúc chiết → xóa chai nền tảng → phiếu ghi người hủy, lý do → audit
 *
 * Mã tem không đi vào AuditLog, thông báo hay API của thương hiệu.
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
import { AppError, invalidField, notFoundFor } from '../../shared/errors/index.js';
import type { BrandScope, MachineScope } from '../../shared/scoping/index.js';
import { AlrService } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { DecantQueries, type CancelledBottle, type DecantSessionRecord } from './decant.queries.js';
import { isInventoryStaff } from './inv.service.js';
import { formatSealCode, generateSealCode } from '../../shared/format/seal-code.js';

export type DecantSession = Schema<'DecantSession'>;
export type DecantSealLabel = Schema<'DecantSealLabel'>;

/** Thông báo cho thương hiệu khi hao hụt vượt ngưỡng (ADR-0038 mục 5.2). */
export const DECANT_LOSS_HIGH = 'DECANT_LOSS_HIGH';

/** Khóa ngoại bị vi phạm: chai nền tảng đang được bảng khác tham chiếu. */
const FOREIGN_KEY_VIOLATION = '23503';

/** `bottles.identifier varchar(150)`. */
const BOTTLE_IDENTIFIER_MAX_LENGTH = 150;
/** Số thứ tự chai nền tảng đệm 0 ít nhất tới 3 chữ số: `…-P001`, như chai gốc (ADR-0025). */
const SEQ_MIN_WIDTH = 3;
/** ml lưu `numeric(14,4)` — tính trên số nguyên phần vạn ml để tổng không lệch vì số thực. */
const ML_SCALE = 10_000;

export interface CreateDecantInput {
  readonly batchId: string;
  readonly originalCount: number;
  readonly outputVolumesMl: readonly number[];
  readonly notes?: string | undefined;
}

@Injectable()
export class DecantService {
  private readonly logger = new Logger('InvDecant');

  constructor(
    @Inject(DecantQueries) private readonly queries: DecantQueries,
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
      readonly batchId?: string;
      readonly machineScope?: MachineScope | undefined;
    },
    actor?: AuthenticatedUser,
  ): Promise<{ items: DecantSession[]; total: number }> {
    const { items, total } = await this.queries.listSessions(scope, filter);
    return { items: items.map((r) => toDecantDto(r, scope, actor)), total };
  }

  /** Phiếu của thương hiệu khác trả như không tồn tại (FR-AUTH-08 AC2). */
  async get(actor: AuthenticatedUser, scope: BrandScope, id: string): Promise<DecantSession> {
    return toDecantDto(await this.own(actor, scope, id), scope, actor);
  }

  /** ADR-0038 mục 5.3 & ADR-0061: Inventory Staff không thấy mã tem trên hệ thống. */
  async sealLabels(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
  ): Promise<DecantSealLabel[]> {
    if (isInventoryStaff(actor)) {
      throw new AppError('FORBIDDEN_SCOPE', 'inv.decantDisabledForInventory');
    }
    await this.own(actor, scope, id);
    return (await this.queries.sealLabels(id)).map((l) => ({
      bottleId: l.bottleId,
      identifier: l.identifier,
      sealCode: formatSealCode(l.sealCode),
      brandName: l.brandName,
      productName: l.productName,
      volumeMl: Number(l.volumeMl),
      expiresAt: l.expiresAt?.toISOString() ?? null,
    }));
  }

  async create(
    actor: AuthenticatedUser,
    input: CreateDecantInput,
    photos: readonly Buffer[],
  ): Promise<DecantSession> {
    if (isInventoryStaff(actor)) {
      throw new AppError('FORBIDDEN_SCOPE', 'inv.decantDisabledForInventory');
    }
    const maxBottleMl = this.config.constraint('PLATFORM_BOTTLE_MAX_ML');
    if (input.outputVolumesMl.some((ml) => !(ml > 0) || ml > maxBottleMl)) {
      throw invalidField('outputVolumesMl', 'inv.decantBottleVolumeInvalid', { max: maxBottleMl });
    }
    if (photos.length === 0) throw invalidField('photos', 'inv.decantPhotoRequired');
    const maxPhotos = this.config.constraint('SHIPMENT_PHOTO_MAX_PER_KIND');
    if (photos.length > maxPhotos) {
      throw invalidField('photos', 'inv.decantPhotoLimit', { max: maxPhotos });
    }

    const urls = await this.storePhotos(input.batchId, photos);
    let id: string;
    try {
      id = await this.queries.transaction(async (tx) => {
        const batch = await this.queries.lockBatch(input.batchId, tx);
        if (!batch) throw invalidField('batchId', 'inv.batchNotFound');
        const originals = await this.queries.lockOriginals(batch.id, input.originalCount, tx);
        if (originals.length < input.originalCount) {
          throw invalidField('originalCount', 'inv.decantNotEnoughOriginals', {
            available: originals.length,
          });
        }

        const inUnits = originals.reduce((sum, b) => sum + toUnits(b.currentEstimatedMl), 0);
        const outUnits = input.outputVolumesMl.reduce((sum, ml) => sum + toUnits(ml), 0);
        if (outUnits > inUnits) {
          throw invalidField('outputVolumesMl', 'inv.decantOutExceedsIn', {
            volumeIn: fromUnits(inUnits),
            volumeOut: fromUnits(outUnits),
          });
        }
        const lossUnits = inUnits - outUnits;
        const lossPercent = (lossUnits * 100) / inUnits;
        const maxLossPercent = this.config.constraint('DECANT_LOSS_MAX_PERCENT');
        const lossHigh = lossPercent > maxLossPercent;
        const notes = input.notes?.trim() || null;
        if (lossHigh && !notes) {
          throw invalidField('notes', 'inv.decantLossNotesRequired', { max: maxLossPercent });
        }

        const start = await this.queries.countPlatformBottles(batch.id, tx);
        const width = Math.max(SEQ_MIN_WIDTH, String(start + input.outputVolumesMl.length).length);
        const prefix = `${batch.productSku}-${batch.batchNumber}-P`;
        if (prefix.length + width > BOTTLE_IDENTIFIER_MAX_LENGTH) {
          throw invalidField('batchId', 'inv.bottleIdentifierTooLong');
        }

        const now = this.clock.now();
        const sessionId = await this.queries.insertSession(
          {
            brandId: batch.brandId,
            batchId: batch.id,
            originalCount: originals.length,
            volumeInMl: fromUnits(inUnits),
            volumeOutMl: fromUnits(outUnits),
            lossMl: fromUnits(lossUnits),
            notes,
            photoUrls: urls,
            performedBy: actor.userId,
            at: now,
          },
          tx,
        );
        await this.queries.markOriginalsDecanted(
          originals.map((b) => b.id),
          sessionId,
          now,
          tx,
        );
        // Chai nền tảng kế thừa lô, sản phẩm, chủ sở hữu và hạn dùng của chai gốc (ADR-0038 mục 5.1).
        const source = originals[0]!;
        const platform = input.outputVolumesMl.map((ml, i) => ({
          brandId: batch.brandId,
          owner: source.owner,
          batchId: batch.id,
          fragranceProductId: batch.fragranceProductId,
          identifier: `${prefix}${String(start + i + 1).padStart(width, '0')}`,
          volumeMl: fromUnits(toUnits(ml)),
          expiresAt: source.expiresAt ?? batch.expiresAt,
          sessionId,
          sealCode: generateSealCode(),
        }));
        await this.queries.insertPlatformBottles(platform, tx);

        const summary = {
          batchId: batch.id,
          originalCount: originals.length,
          volumeInMl: Number(fromUnits(inUnits)),
          volumeOutMl: Number(fromUnits(outUnits)),
          lossMl: Number(fromUnits(lossUnits)),
          lossPercent: round2(lossPercent),
          originalBottles: originals.map((b) => b.identifier),
          platformBottles: platform.map((b) => b.identifier),
          photoCount: urls.length,
        };
        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            brandId: batch.brandId,
            action: 'inv.decant.created',
            targetType: 'DecantSession',
            targetId: sessionId,
            severity: lossHigh ? 'WARNING' : 'INFO',
            after: summary,
          },
          tx,
        );
        for (const b of originals) {
          await this.audit.log(
            {
              actorType: 'USER',
              actorId: actor.userId,
              brandId: batch.brandId,
              action: 'inv.bottle.decanted',
              targetType: 'Bottle',
              targetId: b.id,
              before: { status: 'IN_STOCK', currentEstimatedMl: Number(b.currentEstimatedMl) },
              after: { status: 'DECANTED', currentEstimatedMl: 0, decantSessionId: sessionId },
            },
            tx,
          );
        }

        if (lossHigh) {
          const params = {
            batch: batch.batchNumber,
            product: batch.productName,
            volumeIn: summary.volumeInMl,
            volumeOut: summary.volumeOutMl,
            loss: summary.lossMl,
            percent: summary.lossPercent,
            notes: notes ?? '',
          };
          await this.alr.notifyBrandAdmins(
            tx,
            {
              brandId: batch.brandId,
              type: DECANT_LOSS_HIGH,
              subject: translate(DEFAULT_LOCALE, 'inv.decantLossSubject', params),
              content: translate(DEFAULT_LOCALE, 'inv.decantLossContent', params),
              referenceId: sessionId,
              at: now,
            },
            ['IN_APP'],
          );
        }
        return sessionId;
      });
    } catch (err) {
      await Promise.all(urls.map((url) => this.removeObject(url)));
      throw err;
    }
    return toDecantDto((await this.queries.findSession(id))!, { kind: 'UNRESTRICTED' });
  }

  /**
   * ADR-0041, FR-INV-40 AC8: hủy phiếu chiết nhập sai. Chai gốc trở lại kho với số ml lúc chiết, chai nền
   * tảng của phiếu bị xóa nên tem đã in hết giá trị. Chai nền tảng đã lắp, đã dùng hay đã điều chỉnh thì
   * không hủy được — khi đó sửa bằng điều chỉnh tồn kho (FR-INV-16).
   */
  async cancel(actor: AuthenticatedUser, id: string, reason: string): Promise<DecantSession> {
    const trimmed = reason.trim();
    if (!trimmed) throw invalidField('reason', 'inv.decantCancelReasonRequired');
    try {
      await this.queries.transaction(async (tx) => {
        const session = await this.queries.lockSession(id, tx);
        if (!session) throw new AppError('NOT_FOUND', 'inv.decantSessionNotFound');
        if (session.cancelledAt) {
          throw new AppError('DECANT_NOT_CANCELLABLE', 'inv.decantAlreadyCancelled');
        }
        // Cùng thứ tự khóa với lúc tạo phiếu (lô trước, chai sau): phiếu đang tạo trên lô chờ phiếu này
        // hủy xong rồi mới đếm số thứ tự chai nền tảng.
        await this.queries.lockBatch(session.batchId, tx);
        const bottles = await this.queries.lockSessionBottles(session.id, tx);
        const originals = bottles.filter((b) => b.kind === 'ORIGINAL');
        const platform = bottles.filter((b) => b.kind === 'PLATFORM');
        const used = platform.find(
          (b) =>
            b.status !== 'IN_STOCK' || toUnits(b.currentEstimatedMl) !== toUnits(b.initialVolumeMl),
        );
        if (used) {
          throw new AppError('DECANT_NOT_CANCELLABLE', 'inv.decantBottleUsed', {
            identifier: used.identifier,
          });
        }
        if (originals.some((b) => b.status !== 'DECANTED' || b.preDecantMl === null)) {
          throw new Error(
            `Phiếu chiết ${session.id} có chai gốc không ở DECANTED hoặc thiếu pre_decant_ml`,
          );
        }

        const now = this.clock.now();
        await this.queries.restoreOriginals(
          originals.map((b) => b.id),
          session.createdAt,
          now,
          tx,
        );
        await this.queries.deletePlatformBottles(
          platform.map((b) => b.id),
          tx,
        );
        const changed: CancelledBottle[] = [
          ...originals.map((b) => ({
            identifier: b.identifier,
            kind: b.kind,
            volumeMl: Number(b.preDecantMl),
          })),
          ...platform.map((b) => ({
            identifier: b.identifier,
            kind: b.kind,
            volumeMl: Number(b.initialVolumeMl),
          })),
        ];
        await this.queries.markSessionCancelled(
          session.id,
          { at: now, by: actor.userId, reason: trimmed, bottles: changed },
          tx,
        );

        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            brandId: session.brandId,
            action: 'inv.decant.cancelled',
            targetType: 'DecantSession',
            targetId: session.id,
            severity: 'WARNING',
            before: {
              originalBottles: originals.map((b) => b.identifier),
              platformBottles: platform.map((b) => b.identifier),
            },
            after: { cancelled: true, reason: trimmed },
          },
          tx,
        );
        for (const b of originals) {
          await this.audit.log(
            {
              actorType: 'USER',
              actorId: actor.userId,
              brandId: session.brandId,
              action: 'inv.bottle.decant_reverted',
              targetType: 'Bottle',
              targetId: b.id,
              before: { status: 'DECANTED', currentEstimatedMl: 0, decantSessionId: session.id },
              after: { status: 'IN_STOCK', currentEstimatedMl: Number(b.preDecantMl) },
            },
            tx,
          );
        }
        for (const b of platform) {
          await this.audit.log(
            {
              actorType: 'USER',
              actorId: actor.userId,
              brandId: session.brandId,
              action: 'inv.bottle.decant_voided',
              targetType: 'Bottle',
              targetId: b.id,
              before: {
                identifier: b.identifier,
                status: b.status,
                volumeMl: Number(b.initialVolumeMl),
                decantSessionId: session.id,
              },
            },
            tx,
          );
        }
      });
    } catch (err) {
      if ((err as { code?: string }).code === FOREIGN_KEY_VIOLATION) {
        throw new AppError('DECANT_NOT_CANCELLABLE', 'inv.decantBottleReferenced');
      }
      throw err;
    }
    return toDecantDto((await this.queries.findSession(id))!, { kind: 'UNRESTRICTED' });
  }

  private async own(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
  ): Promise<DecantSessionRecord> {
    const session = await this.queries.findSession(id);
    if (!session) throw new AppError('NOT_FOUND', 'inv.decantSessionNotFound');
    if (scope.kind === 'BRAND' && session.brandId !== scope.brandId) throw notFoundFor(actor);
    return session;
  }

  /** Ảnh chai gốc còn niêm phong — cùng cách chuẩn hóa và giới hạn với ảnh gửi hàng (ADR-0024). */
  private async storePhotos(batchId: string, photos: readonly Buffer[]): Promise<string[]> {
    const maxEdge = this.config.constraint('SHIPMENT_PHOTO_MAX_EDGE_PX');
    const images = [];
    for (const data of photos) {
      images.push(await normalizeImage(data, maxEdge, 'inv.decantPhotoUnsupported'));
    }
    const urls: string[] = [];
    try {
      for (const image of images) {
        const url = await this.storage.put({
          key: `decants/${batchId}-${image.hash}.webp`,
          body: image.body,
          contentType: 'image/webp',
          cacheControl: IMMUTABLE_CACHE_CONTROL,
        });
        // Cùng một ảnh gửi hai lần chỉ giữ một: khóa theo nội dung.
        if (!urls.includes(url)) urls.push(url);
      }
    } catch (err) {
      await Promise.all(urls.map((url) => this.removeObject(url)));
      throw err;
    }
    return urls;
  }

  /** Lỗi xóa đối tượng chỉ ghi log — kết quả của thao tác đã định (ADR-0020 mục 2). */
  private async removeObject(url: string): Promise<void> {
    const key = this.storage.keyFromUrl(url);
    if (!key) return;
    try {
      await this.storage.delete(key);
    } catch (err) {
      this.logger.warn(`Không xóa được ảnh ${key}: ${(err as Error).message}`);
    }
  }
}

function toUnits(ml: number | string): number {
  return Math.round(Number(ml) * ML_SCALE);
}

function fromUnits(units: number): string {
  return (units / ML_SCALE).toFixed(4);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Mã tem chỉ trả cho Super Admin (ADR-0061); Inventory Staff và Brand Admin không xem trên hệ thống. */
export function toDecantDto(
  r: DecantSessionRecord,
  scope: BrandScope,
  actor?: AuthenticatedUser,
): DecantSession {
  const showSeal = scope.kind === 'UNRESTRICTED' && !isInventoryStaff(actor);
  const volumeIn = Number(r.volumeInMl);
  const loss = Number(r.lossMl);
  const bottle = (b: DecantSessionRecord['bottles'][number]) => ({
    id: b.id,
    identifier: b.identifier,
    volumeMl: Number(b.initialVolumeMl),
    status: b.status,
    sealCode: showSeal && b.sealCode ? formatSealCode(b.sealCode) : null,
  });
  return {
    id: r.id,
    brandId: r.brandId,
    brandName: r.brandName,
    batchId: r.batchId,
    batchNumber: r.batchNumber,
    fragranceProductId: r.fragranceProductId,
    productName: r.productName,
    originalCount: r.originalCount,
    volumeInMl: volumeIn,
    volumeOutMl: Number(r.volumeOutMl),
    lossMl: loss,
    lossPercent: volumeIn > 0 ? round2((loss * 100) / volumeIn) : 0,
    notes: r.notes,
    photos: r.photos.map((p) => ({ url: p.url })),
    performedBy: r.performedBy,
    performedByName: r.performedByName,
    createdAt: r.createdAt.toISOString(),
    originalBottles: r.bottles.filter((b) => b.kind === 'ORIGINAL').map(bottle),
    platformBottles: r.bottles.filter((b) => b.kind === 'PLATFORM').map(bottle),
    cancelledAt: r.cancelledAt?.toISOString() ?? null,
    cancelledBy: r.cancelledBy,
    cancelledByName: r.cancelledByName,
    cancelReason: r.cancelReason,
    cancelledBottles: r.cancelledBottles.map((b) => ({
      identifier: b.identifier,
      kind: b.kind,
      volumeMl: Number(b.volumeMl),
    })),
  };
}
