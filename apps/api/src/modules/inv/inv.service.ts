/**
 * Nghiệp vụ tồn kho: khai báo gửi hàng (FR-INV-22 ÷ 28), giấy tờ chính hãng của lô (FR-INV-33 ÷ 35),
 * đăng ký chai (FR-INV-02), phiếu nạp (FR-INV-29 ÷ 32). Hợp đồng dữ liệu theo
 * spec/contracts/openapi.yaml và ADR-0017.
 *
 * Mỗi thao tác ghi chạy trong MỘT transaction, khóa bản ghi bị đổi trước khi kiểm điều kiện — hai
 * người bấm cùng lúc thì người sau thấy trạng thái người trước để lại, không đi qua cả hai.
 *
 *   mở phiếu nạp ─tx─▶ khóa máy + slot → máy rảnh? → hóa đơn đã thanh toán? → ghi phiếu
 *   đóng phiếu   ─tx─▶ khóa phiếu + chai → chai trong kho, đúng chủ, đúng sản phẩm, lô đã duyệt
 *                      → chai cũ rời slot → chai mới INSTALLED → phiếu COMPLETED
 *
 * Phiếu nạp mở thì cả máy dừng nhận đơn — chốt chặn nằm ở ORD/DSP (`openRefillSessionOn`), module
 * này chỉ ghi phiếu.
 *
 *   chai hư hỏng ─tx─▶ khóa chai (+ máy, slot nếu đang lắp) → DAMAGED → SLT tính bồi thường cùng tx
 *                      (FR-SLT-44, ADR-0018)
 *
 * ADR-0038 mục 5: chỉ chai nền tảng (chiết từ chai gốc, xem decant.service.ts) lắp được, và mã tem nhập
 * tại máy phải khớp. Mã tem không vào AuditLog.
 */

import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Schema } from '@scentstation/contracts';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import type { Kysely } from 'kysely';
import {
  IMMUTABLE_CACHE_CONTROL,
  MEDIA_STORAGE,
  normalizeImage,
  type MediaStorage,
} from '../../adapters/media/index.js';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, SPEC_CONSTRAINTS, type AppConfig } from '../../shared/config/index.js';
import type { DB } from '../../shared/db/index.js';
import type {
  BatchAuthenticityStatus,
  BottleKind,
  BottleStatus,
  RefillStatus,
  ShipmentDeclarationStatus,
} from '../../shared/db/types.generated.js';
import { AppError, invalidField, notFoundFor } from '../../shared/errors/index.js';
import { endOfVnDay, vnDateString } from '../../shared/format/index.js';
import type { BrandScope, MachineScope } from '../../shared/scoping/index.js';
import { AlrService } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { RfqService } from '../rfq/index.js';
import { CompensationService, SltService, type StorageCompensation } from '../slt/index.js';
import {
  InvQueries,
  type BatchRecord,
  type BottleRecord,
  type InventoryAdjustmentRecord,
  type RefillSessionRecord,
  type RefillSessionView,
  type ShipmentRecord,
} from './inv.queries.js';
import { buildRefillWorklist, type RefillWorkItem } from './refill-worklist.js';
import {
  formatSealCode,
  generateSealCode,
  normalizeSealCode,
} from '../../shared/format/seal-code.js';

export function isInventoryStaff(actor?: AuthenticatedUser): boolean {
  return (
    actor !== undefined &&
    actor.roles.includes('INVENTORY_STAFF') &&
    !actor.roles.includes('PLATFORM_SUPER_ADMIN')
  );
}

export type ShipmentDeclaration = Schema<'ShipmentDeclaration'>;
export type InventoryBatch = Schema<'InventoryBatch'>;
export type Bottle = Schema<'Bottle'>;
export type RefillSession = Schema<'RefillSession'>;
export type BottleDamageResult = Schema<'BottleDamageResult'>;
export type InventoryAdjustment = Schema<'InventoryAdjustment'>;
export type BottleHistoryEntry = Schema<'AuditLogEntry'>;

/** Bỏ trống `documentType` thì coi là hóa đơn mua hàng (openapi `AuthenticityDocumentSubmit`). */
const DEFAULT_DOCUMENT_TYPE = 'PURCHASE_INVOICE';
/** Quyền duyệt giấy tờ chính hãng của lô (FR-INV-34) — người nhận thông báo lô chờ duyệt. */
const INVENTORY_VERIFY = 'inventory.verify';
/** `bottles.identifier varchar(150)`. */
const BOTTLE_IDENTIFIER_MAX_LENGTH = 150;
/** Số thứ tự chai trong mã tự sinh đệm 0 ít nhất tới 3 chữ số: `…-001` (ADR-0025). */
const BOTTLE_SEQ_MIN_WIDTH = 3;

export interface DeclareShipmentInput {
  readonly fragranceProductId: string;
  readonly declaredQuantity: number;
  /**
   * Một dung tích chung cho mọi chai, > 0 và <= PLATFORM_BOTTLE_MAX_ML (ADR-0061). Bỏ qua khi có
   * `declaredBottleVolumesMl`; thiếu cả hai là lỗi.
   */
  readonly declaredBottleVolumeMl?: number | undefined;
  /** Dung tích từng chai, đúng `declaredQuantity` phần tử, cùng thứ tự mã tem (ADR-0065 mục 8). */
  readonly declaredBottleVolumesMl?: readonly number[] | undefined;
  readonly expectedShipDate?: string | undefined;
  /** Hạn in trên chai, `YYYY-MM-DD` (ADR-0048). */
  readonly expiryDate: string;
  readonly emptyBottleIssueId?: string | undefined;
  readonly sealCodes?: readonly string[] | undefined;
}

export interface ReceiveShipmentInput {
  readonly receivedQuantity: number;
  /** Bắt buộc khi nhận ít nhất một chai (ADR-0038 mục 4.2). */
  readonly receivedBottleVolumeMl?: number | undefined;
  readonly batchNumber: string;
  readonly discrepancyNotes?: string | undefined;
  /** Mã tem đọc từ chai vật lý thực nhận (ADR-0061). */
  readonly receivedSealCodes?: readonly string[] | undefined;
  /**
   * Dung tích đọc trên nhãn từng chai, cùng thứ tự `receivedSealCodes`; `null` = đúng như khai. Chỉ dùng
   * cho khai báo có dung tích từng chai (ADR-0065 mục 8).
   */
  readonly receivedBottleVolumesMl?: readonly (number | null)[] | undefined;
}

export interface RegisterBottleInput {
  readonly batchId: string;
  readonly identifier: string;
  readonly initialVolumeMl: number;
}

export interface OpenRefillInput {
  readonly slotId: string;
  /** Yêu cầu bổ sung mà phiếu này xử lý (FR-RFQ-08). */
  readonly refillRequestId?: string | undefined;
}

export interface CloseRefillInput {
  readonly machineTestConfirmed: boolean;
  readonly newBottleId: string;
  readonly notes?: string | undefined;
  /** Mã trên tem niêm phong của chai (FR-INV-41); tem còn nguyên đã được tầng HTTP buộc. */
  readonly sealCode: string;
}

export interface CreateBatchInput {
  readonly brandId: string;
  readonly fragranceProductId: string;
  readonly batchNumber: string;
  readonly receivedAt: Date;
  readonly quantityReceived: number;
  readonly supplierInfo?: Record<string, unknown> | undefined;
}

export interface CreateAdjustmentInput {
  readonly bottleId: string;
  readonly slotId?: string | undefined;
  readonly afterQuantityMl: number;
  readonly reason?: string | null | undefined;
}

type Executor = Kysely<DB>;

type LockedDamageBottle = NonNullable<Awaited<ReturnType<InvQueries['lockBottleForDamage']>>>;

@Injectable()
export class InvService {
  private readonly logger = new Logger('Inv');

  constructor(
    @Inject(InvQueries) private readonly queries: InvQueries,
    @Inject(SltService) private readonly slt: SltService,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(CompensationService) private readonly compensation: CompensationService,
    @Inject(RfqService) private readonly refillRequests: RfqService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage,
  ) {}

  // -----------------------------------------------------------------------------------
  // Khai báo gửi hàng (FR-INV-22 ÷ 28)
  // -----------------------------------------------------------------------------------

  async listShipments(
    scope: BrandScope,
    filter: {
      readonly page: number;
      readonly pageSize: number;
      readonly machineScope?: MachineScope | undefined;
      readonly status?: ShipmentDeclarationStatus | undefined;
    },
    actor?: AuthenticatedUser,
  ): Promise<{ items: ShipmentDeclaration[]; total: number }> {
    const { items, total } = await this.queries.listShipments(scope, filter);
    return { items: items.map((r) => toShipmentDto(r, actor)), total };
  }

  /**
   * FR-INV-22, 23, 28, ADR-0061: Brand Admin khai báo lô chai nền tảng đã chiết; hệ thống sinh sẵn
   * `declaredQuantity` mã tem để brand in và dán lên chai. Thông báo cho Inventory Staff (không kèm mã tem).
   */
  async declareShipment(
    actor: AuthenticatedUser,
    scope: BrandScope,
    input: DeclareShipmentInput,
  ): Promise<ShipmentDeclaration> {
    if (scope.kind !== 'BRAND') throw new AppError('FORBIDDEN_SCOPE', 'inv.brandAccountOnly');

    const id = await this.queries.transaction(async (tx) => {
      // Sản phẩm không tồn tại và sản phẩm của thương hiệu khác trả cùng một mã — không lộ sự tồn tại.
      const product = await this.queries.findProductForShipment(input.fragranceProductId, tx);
      if (product?.brandId !== scope.brandId) {
        throw new AppError('PRODUCT_NOT_OWNED', 'inv.productNotOwned');
      }
      const maxBottleMl =
        this.config.constraint?.('PLATFORM_BOTTLE_MAX_ML') ??
        SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML;
      const validVolume = (v: number) => Number.isFinite(v) && v > 0 && v <= maxBottleMl;
      // ADR-0065 mục 8: khai từng chai thì mỗi chai tự kiểm giới hạn; cột dung tích chung giữ chai lớn nhất.
      const perBottle = input.declaredBottleVolumesMl ?? [];
      if (perBottle.length > 0) {
        if (perBottle.length !== input.declaredQuantity) {
          throw invalidField('declaredBottleVolumesMl', 'inv.bottleVolumeCountMismatch', {
            count: perBottle.length,
            quantity: input.declaredQuantity,
          });
        }
        if (!perBottle.every(validVolume)) {
          throw invalidField('declaredBottleVolumesMl', 'inv.decantBottleVolumeInvalid', {
            max: maxBottleMl,
          });
        }
      } else if (input.declaredBottleVolumeMl === undefined) {
        throw invalidField('declaredBottleVolumeMl', 'inv.decantBottleVolumeInvalid', {
          max: maxBottleMl,
        });
      } else if (!validVolume(input.declaredBottleVolumeMl)) {
        throw invalidField('declaredBottleVolumeMl', 'inv.decantBottleVolumeInvalid', {
          max: maxBottleMl,
        });
      }
      const bottleVolumeMl =
        perBottle.length > 0 ? Math.max(...perBottle) : input.declaredBottleVolumeMl!;
      const now = this.clock.now();
      if (input.expectedShipDate !== undefined && input.expectedShipDate < vnDateString(now)) {
        throw invalidField('expectedShipDate', 'inv.expectedShipDatePast');
      }
      assertExpiryInFuture(input.expiryDate, now);
      if (input.expectedShipDate !== undefined && input.expiryDate <= input.expectedShipDate) {
        throw invalidField('expiryDate', 'inv.expiryBeforeShipDate');
      }

      // ADR-0061: ưu tiên dùng danh sách mã tem đã sinh khi nhận chai rỗng (nếu truyền), không thì tự sinh.
      let sealCodes: string[];
      if (input.sealCodes && input.sealCodes.length > 0) {
        if (input.sealCodes.length !== input.declaredQuantity) {
          throw invalidField('sealCodes', 'inv.sealCodeCountMismatch', {
            count: input.sealCodes.length,
            quantity: input.declaredQuantity,
          });
        }
        const seen = new Set<string>();
        const normalized: string[] = [];
        for (const raw of input.sealCodes) {
          const norm = normalizeSealCode(raw);
          if (seen.has(norm)) throw invalidField('sealCodes', 'inv.sealCodeDuplicate');
          seen.add(norm);
          normalized.push(norm);
        }
        const existing = await this.queries.findExistingSealCodes(normalized, tx);
        if (existing.size > 0) throw invalidField('sealCodes', 'inv.sealCodeTaken');
        sealCodes = normalized;
      } else {
        const sealSet = new Set<string>();
        while (sealSet.size < input.declaredQuantity) {
          const candidates: string[] = [];
          const needed = input.declaredQuantity - sealSet.size;
          for (let i = 0; i < needed; i++) {
            const code = generateSealCode();
            if (!sealSet.has(code)) candidates.push(code);
          }
          const existing = await this.queries.findExistingSealCodes(candidates, tx);
          for (const c of candidates) {
            if (!existing.has(c) && sealSet.size < input.declaredQuantity) {
              sealSet.add(c);
            }
          }
        }
        sealCodes = [...sealSet];
      }

      const shipmentId = await this.queries.insertShipment(
        {
          brandId: scope.brandId,
          fragranceProductId: input.fragranceProductId,
          declaredQuantity: input.declaredQuantity,
          declaredBottleVolumeMl: bottleVolumeMl,
          expectedShipDate: input.expectedShipDate ?? null,
          expiryDate: input.expiryDate,
          declaredBy: actor.userId,
          sealCodes,
          declaredBottleVolumesMl: [...perBottle],
        },
        tx,
      );
      const shipment = (await this.queries.findShipment(shipmentId, tx))!;
      const params = { product: shipment.productName, quantity: shipment.declaredQuantity };
      await this.alr.notifyUsers(
        tx,
        {
          brandId: scope.brandId,
          type: 'SHIPMENT_DECLARED',
          subject: translate(DEFAULT_LOCALE, 'inv.newShipmentSubject', params),
          content: translate(DEFAULT_LOCALE, 'inv.newShipmentContent', params),
          referenceId: shipmentId,
          at: now,
        },
        await this.queries.findActiveInventoryStaff(tx, scope.brandId),
      );
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: scope.brandId,
          action: 'inv.shipment.declared',
          targetType: 'ShipmentDeclaration',
          targetId: shipmentId,
          after: {
            fragranceProductId: input.fragranceProductId,
            declaredQuantity: input.declaredQuantity,
            declaredBottleVolumeMl: bottleVolumeMl,
            ...(perBottle.length > 0 ? { declaredBottleVolumesMl: [...perBottle] } : {}),
            expiryDate: input.expiryDate,
          },
        },
        tx,
      );
      return shipmentId;
    });
    return toShipmentDto((await this.queries.findShipment(id))!, actor);
  }

  /**
   * FR-INV-24, 25, 26: tiếp nhận và đối chiếu. Cập nhật khai báo, tạo lô và tạo từng chai của lô
   * trong CÙNG transaction (FR-INV-26 AC1, AC4 — ADR-0025); nhận 0 chai thì không tạo lô (FR-INV-25 AC3).
   */
  async receiveShipment(
    actor: AuthenticatedUser,
    shipmentId: string,
    input: ReceiveShipmentInput,
  ): Promise<{ declaration: ShipmentDeclaration; batch: InventoryBatch | null }> {
    const batchId = await this.queries.transaction(async (tx) => {
      const shipment = await this.queries.lockShipment(shipmentId, tx);
      if (!shipment) throw new AppError('NOT_FOUND', 'inv.shipmentNotFound');
      if (shipment.status !== 'DECLARED') {
        throw new AppError('SHIPMENT_ALREADY_PROCESSED', 'inv.shipmentAlreadyProcessed');
      }

      // ADR-0065 mục 8: khai báo có dung tích từng chai thì mỗi chai mang dung tích của chính mã tem đó;
      // kho chỉ ghi chai nào nhãn khác khai báo. Dung tích chung `receivedBottleVolumeMl` không dùng ở đây.
      const perBottleFlow =
        shipment.declaredBottleVolumesMl.length > 0 && shipment.sealCodes.length > 0;
      // ADR-0038 mục 4.2: kho ghi dung tích trên nhãn chai thực nhận; lệch khai báo cũng là sai lệch.
      let receivedVolumeMl =
        input.receivedQuantity > 0 && !perBottleFlow
          ? (input.receivedBottleVolumeMl ?? null)
          : null;
      if (input.receivedQuantity > 0 && !perBottleFlow && receivedVolumeMl === null) {
        throw invalidField('receivedBottleVolumeMl', 'inv.receivedVolumeRequired');
      }
      let volumeMismatch =
        receivedVolumeMl !== null && !sameVolume(receivedVolumeMl, shipment.declaredBottleVolumeMl);
      const notes = input.discrepancyNotes?.trim() || null;
      if (input.receivedQuantity !== shipment.declaredQuantity && !notes) {
        throw invalidField('discrepancyNotes', 'inv.discrepancyNotesRequired');
      }
      if (
        input.receivedQuantity !== shipment.declaredQuantity &&
        shipment.discrepancyEvidence.length === 0
      ) {
        throw invalidField('discrepancyEvidence', 'inv.shipmentEvidenceRequired');
      }
      // ADR-0025: mỗi chai nhận về thành một dòng `bottles` — chặn số liệu nhập nhầm sinh hàng loạt.
      if (input.receivedQuantity > this.config.constraint('SHIPMENT_RECEIVE_MAX_BOTTLES')) {
        throw invalidField('receivedQuantity', 'inv.receivedQuantityTooLarge');
      }
      const batchNumber = input.batchNumber.trim();
      const width = Math.max(BOTTLE_SEQ_MIN_WIDTH, String(input.receivedQuantity).length);
      const identifierPrefix = `${shipment.productSku}-${batchNumber}-`;
      if (identifierPrefix.length + width > BOTTLE_IDENTIFIER_MAX_LENGTH) {
        throw invalidField('batchNumber', 'inv.bottleIdentifierTooLong');
      }

      // ADR-0061: khai báo mới (có sealCodes) đối chiếu mã tem đọc từ chai vật lý.
      // Nếu thủ kho sửa khác mã đã khai báo, cho phép ghi nhận nhưng đánh dấu sai lệch để bắt buộc ghi chú và lưu lịch sử.
      const isBrandDecantFlow = shipment.sealCodes.length > 0;
      let normalizedReceivedSeals: string[] = [];
      let sealMismatch = false;
      if (isBrandDecantFlow) {
        const rawSeals = input.receivedSealCodes ?? [];
        if (rawSeals.length !== input.receivedQuantity) {
          throw invalidField('receivedSealCodes', 'inv.sealCodeCountMismatch', {
            count: rawSeals.length,
            quantity: input.receivedQuantity,
          });
        }
        const declaredSet = new Set(shipment.sealCodes.map(normalizeSealCode));
        const seen = new Set<string>();
        normalizedReceivedSeals = rawSeals.map((raw) => {
          const norm = normalizeSealCode(raw);
          if (seen.has(norm)) {
            throw invalidField('receivedSealCodes', 'inv.sealCodeDuplicate');
          }
          if (!declaredSet.has(norm)) {
            sealMismatch = true;
          }
          seen.add(norm);
          return norm;
        });
      }

      // Dung tích từng chai sẽ tạo: theo mã tem khi khai từng chai, ngược lại cùng một dung tích thực nhận.
      let bottleVolumesMl: number[] = normalizedReceivedSeals.map(() => Number(receivedVolumeMl));
      if (perBottleFlow) {
        const declaredOf = new Map(
          shipment.sealCodes.map((code, i) => [
            normalizeSealCode(code),
            shipment.declaredBottleVolumesMl[i]!,
          ]),
        );
        const labels = input.receivedBottleVolumesMl ?? [];
        if (labels.length > 0 && labels.length !== normalizedReceivedSeals.length) {
          throw invalidField('receivedBottleVolumesMl', 'inv.bottleVolumeCountMismatch', {
            count: labels.length,
            quantity: normalizedReceivedSeals.length,
          });
        }
        bottleVolumesMl = normalizedReceivedSeals.map((code, i) => {
          const label = labels[i] ?? null;
          if (label !== null && !(Number.isFinite(label) && label > 0)) {
            throw invalidField('receivedBottleVolumesMl', 'inv.receivedVolumeRequired');
          }
          return (
            label ??
            declaredOf.get(code) ??
            shipment.declaredBottleVolumesMl[i] ??
            Number(shipment.declaredBottleVolumeMl)
          );
        });
        volumeMismatch = normalizedReceivedSeals.some((code, i) => {
          const expected =
            declaredOf.get(code) ??
            shipment.declaredBottleVolumesMl[i] ??
            Number(shipment.declaredBottleVolumeMl);
          return !sameVolume(bottleVolumesMl[i]!, expected);
        });
        // Cột dung tích chung giữ chai lớn nhất, như cột dung tích khai.
        receivedVolumeMl = bottleVolumesMl.length > 0 ? Math.max(...bottleVolumesMl) : null;
      }
      const discrepancy =
        input.receivedQuantity !== shipment.declaredQuantity || volumeMismatch || sealMismatch;
      // Lệch số lượng, dung tích hoặc mã tem đều bắt buộc ghi chú.
      if (discrepancy && !notes) {
        throw invalidField('discrepancyNotes', 'inv.discrepancyNotesRequired');
      }

      const now = this.clock.now();
      await this.queries.markShipmentReceived(
        shipment.id,
        {
          status: discrepancy ? 'DISCREPANCY' : 'RECEIVED',
          receivedQuantity: input.receivedQuantity,
          receivedBottleVolumeMl: receivedVolumeMl,
          discrepancyNotes: discrepancy ? notes : null,
          receivedBy: actor.userId,
          receivedAt: now,
        },
        tx,
      );

      let createdBatchId: string | null = null;
      let bottlesCreated = 0;
      if (input.receivedQuantity > 0) {
        try {
          createdBatchId = await this.queries.insertBatch(
            {
              brandId: shipment.brandId,
              fragranceProductId: shipment.fragranceProductId,
              sourceDeclarationId: shipment.id,
              batchNumber,
              receivedAt: now,
              // ADR-0048: hạn do thương hiệu khai. Khai báo cũ chưa có hạn thì thương hiệu bổ sung khi
              // nộp giấy tờ của lô.
              expiresAt: shipment.expiryDate === null ? null : endOfVnDay(shipment.expiryDate),
              quantityReceived: input.receivedQuantity,
              createdBy: actor.userId,
            },
            tx,
          );
          // ADR-0025 & ADR-0061: tạo chai PLATFORM trực tiếp nếu brand tự chiết, hoặc ORIGINAL cho khai báo cũ.
          bottlesCreated = isBrandDecantFlow
            ? await this.queries.insertPlatformBottlesForBatch(
                {
                  batchId: createdBatchId,
                  identifierPrefix,
                  width,
                  initialVolumesMl: bottleVolumesMl.map(String),
                  sealCodes: normalizedReceivedSeals,
                },
                tx,
              )
            : await this.queries.insertBottlesForBatch(
                {
                  batchId: createdBatchId,
                  identifierPrefix,
                  width,
                  // Chai mang dung tích thực nhận, không phải dung tích khai (ADR-0038 mục 4.2).
                  initialVolumeMl: String(receivedVolumeMl),
                },
                tx,
              );
        } catch (error) {
          const constraint = uniqueViolation(error);
          if (constraint === 'uq_batch_brand_product_number') {
            throw invalidField('batchNumber', 'inv.batchNumberTaken');
          }
          // Trùng mã với chai đăng ký tay trước đó (POST /bottles) — đổi số lô là hết trùng.
          if (constraint === 'uq_bottle_brand_identifier') {
            throw invalidField('batchNumber', 'inv.batchBottleIdentifierTaken');
          }
          if (constraint === 'uq_bottle_seal_code') {
            throw invalidField('receivedSealCodes', 'inv.sealCodeTaken');
          }
          throw error;
        }
      }

      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: shipment.brandId,
          action: discrepancy ? 'inv.shipment.discrepancy' : 'inv.shipment.received',
          targetType: 'ShipmentDeclaration',
          targetId: shipment.id,
          severity: discrepancy ? 'WARNING' : 'INFO',
          before: {
            status: shipment.status,
            ...(isBrandDecantFlow ? { sealCodes: shipment.sealCodes.map(formatSealCode) } : {}),
          },
          after: {
            status: discrepancy ? 'DISCREPANCY' : 'RECEIVED',
            receivedQuantity: input.receivedQuantity,
            receivedBottleVolumeMl: receivedVolumeMl,
            ...(isBrandDecantFlow
              ? { receivedSealCodes: normalizedReceivedSeals.map(formatSealCode), sealMismatch }
              : {}),
            batchId: createdBatchId,
            bottlesCreated,
          },
        },
        tx,
      );
      // Thương hiệu biết hàng đã tới kho, nhất là khi số nhận lệch số khai (FR-INV-28).
      const product = (await this.queries.findShipment(shipment.id, tx))!.productName;
      const params = {
        product,
        declared: shipment.declaredQuantity,
        received: input.receivedQuantity,
        declaredVolume: Number(shipment.declaredBottleVolumeMl),
        receivedVolume: receivedVolumeMl ?? '—',
        notes: notes ?? '',
      };
      const key = discrepancy ? 'Discrepancy' : 'Received';
      await this.alr.notifyBrandAdmins(
        tx,
        {
          brandId: shipment.brandId,
          type: discrepancy ? 'SHIPMENT_DISCREPANCY' : 'SHIPMENT_RECEIVED',
          subject: translate(DEFAULT_LOCALE, `inv.shipment${key}Subject`, params),
          content: translate(DEFAULT_LOCALE, `inv.shipment${key}Content`, params),
          referenceId: shipment.id,
          at: now,
        },
        ['IN_APP'],
      );
      return createdBatchId;
    });

    const declaration = toShipmentDto((await this.queries.findShipment(shipmentId))!, actor);
    const batch = batchId ? await this.queries.findBatch(batchId, { kind: 'UNRESTRICTED' }) : null;
    return { declaration, batch: batch ? toBatchDto(batch) : null };
  }

  /**
   * Nhân sự kho từ chối tiếp nhận khai báo gửi hàng kèm lý do bắt buộc (ví dụ kho vẫn còn hàng hoặc
   * quá sức chứa), chuyển sang CANCELLED và thông báo cho Brand Admin.
   */
  async rejectShipment(
    actor: AuthenticatedUser,
    shipmentId: string,
    reason: string | undefined,
  ): Promise<ShipmentDeclaration> {
    const trimmed = reason?.trim();
    if (!trimmed) throw new AppError('REASON_REQUIRED', 'inv.reasonRequired');

    await this.queries.transaction(async (tx) => {
      const shipment = await this.queries.lockShipment(shipmentId, tx);
      if (!shipment) throw new AppError('NOT_FOUND', 'inv.shipmentNotFound');
      if (shipment.status !== 'DECLARED') {
        throw new AppError('SHIPMENT_ALREADY_PROCESSED', 'inv.shipmentAlreadyProcessed');
      }

      const now = this.clock.now();
      await this.queries.markShipmentRejected(
        shipment.id,
        { reason: trimmed, rejectedBy: actor.userId, rejectedAt: now },
        tx,
      );

      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: shipment.brandId,
          action: 'inv.shipment.rejected',
          targetType: 'ShipmentDeclaration',
          targetId: shipment.id,
          severity: 'WARNING',
          before: { status: shipment.status },
          after: { status: 'CANCELLED', reason: trimmed },
        },
        tx,
      );

      const detail = (await this.queries.findShipment(shipment.id, tx))!;
      const params = {
        product: detail.productName,
        declared: shipment.declaredQuantity,
        reason: trimmed,
      };
      await this.alr.notifyBrandAdmins(
        tx,
        {
          brandId: shipment.brandId,
          type: 'SHIPMENT_REJECTED',
          subject: translate(DEFAULT_LOCALE, 'inv.shipmentRejectedSubject', params),
          content: translate(DEFAULT_LOCALE, 'inv.shipmentRejectedContent', params),
          referenceId: shipment.id,
          at: now,
        },
        ['IN_APP', 'EMAIL'],
      );
    });

    return toShipmentDto((await this.queries.findShipment(shipmentId))!);
  }

  // -----------------------------------------------------------------------------------
  // Lô và giấy tờ chính hãng (FR-INV-01, 33 ÷ 35)
  // -----------------------------------------------------------------------------------

  async listBatches(
    scope: BrandScope,
    filter: {
      readonly page: number;
      readonly pageSize: number;
      readonly machineScope?: MachineScope | undefined;
      readonly fragranceProductId?: string | undefined;
      readonly authenticityStatus?: BatchAuthenticityStatus | undefined;
    },
  ): Promise<{ items: InventoryBatch[]; total: number }> {
    const { items, total } = await this.queries.listBatches(scope, filter);
    return { items: items.map(toBatchDto), total };
  }

  /**
   * FR-INV-33: Brand Admin nộp giấy tờ cho lô của mình. Lô của thương hiệu khác trả như không tồn
   * tại (FR-AUTH-08 AC2 — `notFoundFor` cho Brand Admin là FORBIDDEN_SCOPE). Đây cũng là chỗ thương
   * hiệu khai hoặc sửa hạn sử dụng của lô, nên lô được duyệt luôn có hạn (ADR-0048).
   */
  async submitAuthenticity(
    actor: AuthenticatedUser,
    scope: BrandScope,
    batchId: string,
    input: {
      readonly documentUrl: string;
      readonly documentType?: string | undefined;
      readonly expiryDate?: string | undefined;
    },
  ): Promise<InventoryBatch> {
    if (scope.kind !== 'BRAND') throw new AppError('FORBIDDEN_SCOPE', 'inv.brandAccountOnly');

    await this.queries.transaction(async (tx) => {
      const batch = await this.queries.lockBatch(batchId, scope, tx);
      if (!batch) throw notFoundFor(actor);
      if (batch.status === 'APPROVED') {
        throw new AppError('AUTHENTICITY_NOT_PENDING', 'inv.authenticityAlreadyApproved');
      }

      const now = this.clock.now();
      const stockingDays = this.config.constraint('RENTAL_MAX_STOCKING_DAYS');
      if (!(await this.queries.brandCanStillStock(batch.brandId, now, stockingDays, tx))) {
        throw new AppError('DOCUMENT_SUBMISSION_EXPIRED', 'inv.documentSubmissionExpired', {
          days: stockingDays,
        });
      }

      if (input.expiryDate === undefined && batch.expiresAt === null) {
        throw invalidField('expiryDate', 'inv.batchExpiryRequired');
      }
      let expiresAt = batch.expiresAt;
      if (input.expiryDate !== undefined) {
        assertExpiryInFuture(input.expiryDate, now);
        // So theo ngày: lô tạo trước ADR-0048 có giờ lẻ, nộp lại đúng ngày cũ thì không phải là sửa.
        if (batch.expiresAt === null || vnDateString(batch.expiresAt) !== input.expiryDate) {
          expiresAt = endOfVnDay(input.expiryDate);
          await this.queries.setBatchExpiry(batch.id, expiresAt, tx);
        }
      }

      const documentType = input.documentType?.trim() || DEFAULT_DOCUMENT_TYPE;
      await this.queries.submitAuthenticity(
        batch.id,
        {
          documentUrl: input.documentUrl.trim(),
          documentType,
          submittedBy: actor.userId,
          submittedAt: now,
        },
        tx,
      );
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: batch.brandId,
          action: 'inv.batch.authenticity_submitted',
          targetType: 'InventoryBatch',
          targetId: batch.id,
          before: { authenticityStatus: batch.status, expiresAt: iso(batch.expiresAt) },
          after: { authenticityStatus: 'PENDING', documentType, expiresAt: iso(expiresAt) },
        },
        tx,
      );
      // Lô chưa duyệt thì chai không lắp được (FR-INV-34) — báo người duyệt ngay.
      const detail = (await this.queries.findBatch(batch.id, scope, tx))!;
      const params = { batch: detail.batchNumber, product: detail.productName };
      await this.alr.notifyPermissionHolders(
        tx,
        {
          brandId: batch.brandId,
          type: 'BATCH_AUTHENTICITY_SUBMITTED',
          subject: translate(DEFAULT_LOCALE, 'inv.authenticitySubmittedSubject', params),
          content: translate(DEFAULT_LOCALE, 'inv.authenticitySubmittedContent', params),
          referenceId: batch.id,
          at: now,
        },
        INVENTORY_VERIFY,
      );
    });
    return toBatchDto((await this.queries.findBatch(batchId, scope))!);
  }

  /** FR-INV-34 AC1: chỉ duyệt lô đang PENDING — lô chưa nộp giấy tờ thì không duyệt được. */
  approveAuthenticity(actor: AuthenticatedUser, batchId: string): Promise<InventoryBatch> {
    return this.reviewAuthenticity(actor, batchId, 'APPROVED', null);
  }

  /** FR-INV-34 AC2, AC3: lý do bắt buộc. */
  rejectAuthenticity(
    actor: AuthenticatedUser,
    batchId: string,
    reason: string | undefined,
  ): Promise<InventoryBatch> {
    const trimmed = reason?.trim();
    if (!trimmed) throw new AppError('REASON_REQUIRED', 'inv.reasonRequired');
    return this.reviewAuthenticity(actor, batchId, 'REJECTED', trimmed);
  }

  private async reviewAuthenticity(
    actor: AuthenticatedUser,
    batchId: string,
    status: 'APPROVED' | 'REJECTED',
    reason: string | null,
  ): Promise<InventoryBatch> {
    const unrestricted: BrandScope = { kind: 'UNRESTRICTED' };
    await this.queries.transaction(async (tx) => {
      const batch = await this.queries.lockBatch(batchId, unrestricted, tx);
      if (!batch) throw new AppError('NOT_FOUND', 'inv.batchNotFound');
      if (batch.status !== 'PENDING') {
        throw new AppError('AUTHENTICITY_NOT_PENDING', 'inv.authenticityNotPending');
      }

      const now = this.clock.now();
      await this.queries.reviewAuthenticity(
        batch.id,
        { status, verifiedBy: actor.userId, verifiedAt: now, rejectionReason: reason },
        tx,
      );
      const detail = (await this.queries.findBatch(batch.id, unrestricted, tx))!;
      const message =
        status === 'APPROVED'
          ? {
              type: 'BATCH_AUTHENTICITY_APPROVED',
              subject: translate(DEFAULT_LOCALE, 'inv.authenticityApprovedSubject', {
                batch: detail.batchNumber,
              }),
              content: translate(DEFAULT_LOCALE, 'inv.authenticityApprovedContent', {
                batch: detail.batchNumber,
                product: detail.productName,
              }),
            }
          : {
              type: 'BATCH_AUTHENTICITY_REJECTED',
              subject: translate(DEFAULT_LOCALE, 'inv.authenticityRejectedSubject', {
                batch: detail.batchNumber,
              }),
              content: translate(DEFAULT_LOCALE, 'inv.authenticityRejectedContent', {
                batch: detail.batchNumber,
                product: detail.productName,
                reason: reason ?? '',
              }),
            };
      // Kết quả duyệt quyết định lô có được lắp hay không — gửi cả email (FR-INV-34, FR-ALR-16).
      await this.alr.notifyBrandAdmins(tx, {
        brandId: batch.brandId,
        ...message,
        referenceId: batch.id,
        at: now,
      });
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: batch.brandId,
          action:
            status === 'APPROVED'
              ? 'inv.batch.authenticity_approved'
              : 'inv.batch.authenticity_rejected',
          targetType: 'InventoryBatch',
          targetId: batch.id,
          before: { authenticityStatus: batch.status },
          after: { authenticityStatus: status, ...(reason ? { reason } : {}) },
        },
        tx,
      );
    });
    return toBatchDto((await this.queries.findBatch(batchId, unrestricted))!);
  }

  // -----------------------------------------------------------------------------------
  // Chai (FR-INV-02, 04)
  // -----------------------------------------------------------------------------------

  async listBottles(
    scope: BrandScope,
    filter: {
      readonly page: number;
      readonly pageSize: number;
      readonly machineScope?: MachineScope | undefined;
      readonly status?: BottleStatus | undefined;
      readonly batchId?: string | undefined;
      readonly fragranceProductId?: string | undefined;
      readonly kind?: BottleKind | undefined;
    },
    actor?: AuthenticatedUser,
  ): Promise<{ items: Bottle[]; total: number }> {
    const { items, total } = await this.queries.listBottles(scope, filter);
    return { items: items.map((b) => toBottleDto(b, scope, actor)), total };
  }

  /** FR-INV-02: chai lấy thương hiệu và sản phẩm từ lô; mã định danh duy nhất trong thương hiệu. */
  async registerBottle(actor: AuthenticatedUser, input: RegisterBottleInput): Promise<Bottle> {
    const id = await this.queries.transaction(async (tx) => {
      const batch = await this.queries.findBatchForBottle(input.batchId, tx);
      if (!batch) throw invalidField('batchId', 'inv.batchNotFound');
      let bottleId: string;
      try {
        bottleId = await this.queries.insertBottle(
          {
            brandId: batch.brandId,
            batchId: input.batchId,
            fragranceProductId: batch.fragranceProductId,
            identifier: input.identifier.trim(),
            initialVolumeMl: input.initialVolumeMl,
            expiresAt: batch.expiresAt,
          },
          tx,
        );
      } catch (error) {
        if (uniqueViolation(error) === 'uq_bottle_brand_identifier') {
          throw invalidField('identifier', 'inv.bottleIdentifierTaken');
        }
        throw error;
      }
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: batch.brandId,
          action: 'inv.bottle.registered',
          targetType: 'Bottle',
          targetId: bottleId,
          after: { batchId: input.batchId, identifier: input.identifier.trim() },
        },
        tx,
      );
      return bottleId;
    });
    return toBottleDto((await this.queries.findBottle(id))!);
  }

  /**
   * FR-SLT-44, ADR-0018: Inventory Staff ghi nhận chai hư hỏng; khoản bồi thường (nếu có) sinh trong
   * cùng transaction. Xác thực lại kiểm ở controller (nhóm "điều chỉnh tồn kho", FR-AUTH-09).
   *
   * Chai đang lắp: máy phải rảnh như lúc mở phiếu nạp (MACHINE_BUSY) — gỡ chai khỏi slot đang có lượt
   * xịt chờ khách bấm là làm hỏng lượt đó. Slot được gỡ chai và về 0 lượt còn lại.
   *
   * ADR-0049: bắt buộc 1 tới `SHIPMENT_PHOTO_MAX_PER_KIND` ảnh hư hỏng. Ảnh ghi lên kho trước transaction;
   * transaction lỗi thì xóa ảnh vừa ghi.
   */
  async markBottleDamaged(
    actor: AuthenticatedUser,
    bottleId: string,
    reason: string,
    photos: readonly Buffer[],
  ): Promise<BottleDamageResult> {
    const trimmed = reason.trim();
    if (!trimmed) throw invalidField('reason', 'inv.damageReasonRequired');
    if (photos.length === 0) throw invalidField('photos', 'inv.damagePhotoRequired');
    const maxPhotos = this.config.constraint('SHIPMENT_PHOTO_MAX_PER_KIND');
    if (photos.length > maxPhotos) {
      throw invalidField('photos', 'inv.damagePhotoLimit', { max: maxPhotos });
    }
    const photoUrls = await this.storeDamagePhotos(bottleId, photos);

    let compensation: StorageCompensation | null;
    try {
      compensation = await this.queries.transaction(async (tx) => {
        // Khóa máy → slot trước, chai sau: cùng thứ tự với đóng phiếu nạp, không khóa chéo.
        const installedSlotId = await this.queries.slotHoldingBottle(bottleId, tx);
        const slot = installedSlotId
          ? await this.queries.lockSlotAndMachine(installedSlotId, tx)
          : null;
        const bottle = await this.queries.lockBottleForDamage(bottleId, tx);
        if (!bottle) throw notFoundFor(actor);
        if (bottle.status === 'DAMAGED') {
          throw new AppError('VALIDATION_ERROR', 'inv.bottleAlreadyDamaged');
        }
        if (bottle.status === 'DECANTED') {
          throw new AppError('VALIDATION_ERROR', 'inv.bottleDecanted');
        }
        if (bottle.status === 'RETURNED_TO_BRAND' && bottle.returnHandedOver) {
          throw new AppError('VALIDATION_ERROR', 'inv.bottleHandedOver');
        }
        // Chai đã rời slot giữa lúc đọc và lúc khóa: coi như không lắp.
        const stillInstalled = slot !== null && slot.activeBottleId === bottle.id;
        if (stillInstalled && (await this.queries.machineIsBusy(slot.machineId, tx))) {
          throw new AppError('MACHINE_BUSY', 'inv.machineBusy');
        }

        const now = this.clock.now();
        if (stillInstalled) await this.queries.clearSlotBottle(slot.id, tx);
        return this.recordDamage(tx, actor, bottle, {
          at: now,
          reason: trimmed,
          installedSlotId: stillInstalled ? slot.id : null,
          photoUrls,
        });
      });
    } catch (err) {
      await Promise.all(photoUrls.map((url) => this.removeMediaObject(url)));
      throw err;
    }
    return { bottle: toBottleDto((await this.queries.findBottle(bottleId))!), compensation };
  }

  /** Ảnh hư hỏng — cùng cách chuẩn hóa và giới hạn với ảnh gửi hàng (ADR-0024, ADR-0049). */
  private async storeDamagePhotos(bottleId: string, photos: readonly Buffer[]): Promise<string[]> {
    const maxEdge = this.config.constraint('SHIPMENT_PHOTO_MAX_EDGE_PX');
    const images = [];
    for (const data of photos) {
      images.push(await normalizeImage(data, maxEdge, 'inv.damagePhotoUnsupported'));
    }
    const urls: string[] = [];
    try {
      for (const image of images) {
        const url = await this.storage.put({
          key: `damages/${bottleId}-${image.hash}.webp`,
          body: image.body,
          contentType: 'image/webp',
          cacheControl: IMMUTABLE_CACHE_CONTROL,
        });
        // Cùng một ảnh gửi hai lần chỉ giữ một: khóa theo nội dung.
        if (!urls.includes(url)) urls.push(url);
      }
    } catch (err) {
      await Promise.all(urls.map((url) => this.removeMediaObject(url)));
      throw err;
    }
    return urls;
  }

  /** Lỗi xóa đối tượng chỉ ghi log — kết quả của thao tác đã định (ADR-0020 mục 2). */
  private async removeMediaObject(url: string): Promise<void> {
    const key = this.storage.keyFromUrl(url);
    if (!key) return;
    try {
      await this.storage.delete(key);
    } catch (err) {
      this.logger.warn(`Không xóa được ảnh ${key}: ${(err as Error).message}`);
    }
  }

  /**
   * FR-EXP-31: ghi chai hỏng khi vận chuyển trả hàng, trong `tx` của EXP đã khóa báo cáo. Đây là luồng duy
   * nhất nhận chai đã bàn giao. Hạn dùng của chai xét ở lúc thương hiệu báo, không phải lúc duyệt.
   *
   * @returns khoản bồi thường, hoặc `null` khi không được đền
   */
  async damageReturnedBottle(
    tx: Kysely<DB>,
    actor: AuthenticatedUser,
    input: {
      readonly bottleId: string;
      readonly bottleReturnId: string;
      readonly reason: string;
      readonly reportedAt: Date;
    },
  ): Promise<StorageCompensation | null> {
    const bottle = await this.queries.lockBottleForDamage(input.bottleId, tx);
    if (
      !bottle?.returnHandedOver ||
      bottle.bottleReturnId !== input.bottleReturnId ||
      bottle.status !== 'RETURNED_TO_BRAND'
    ) {
      throw new AppError('VALIDATION_ERROR', 'inv.bottleNotInHandedOverReturn');
    }
    return this.recordDamage(tx, actor, bottle, {
      at: this.clock.now(),
      reason: input.reason,
      installedSlotId: null,
      expiryCheckedAt: input.reportedAt,
    });
  }

  /** Chuyển chai đã khóa sang DAMAGED và tính khoản bồi thường trong cùng transaction (FR-SLT-44). */
  private async recordDamage(
    tx: Kysely<DB>,
    actor: AuthenticatedUser,
    bottle: LockedDamageBottle,
    damage: {
      readonly at: Date;
      readonly reason: string;
      readonly installedSlotId: string | null;
      readonly expiryCheckedAt?: Date;
      readonly photoUrls?: readonly string[];
    },
  ): Promise<StorageCompensation | null> {
    await this.queries.markBottleDamaged(
      bottle.id,
      {
        at: damage.at,
        reason: damage.reason,
        wasInstalled: damage.installedSlotId !== null,
        photoUrls: damage.photoUrls ?? [],
      },
      tx,
    );
    const created: StorageCompensation | null = await this.compensation.compensateDamagedBottle(
      tx,
      {
        id: bottle.id,
        brandId: bottle.brandId,
        owner: bottle.owner,
        previousStatus: bottle.status,
        currentEstimatedMl: bottle.currentEstimatedMl,
        expiresAt: bottle.expiresAt,
        fragranceProductId: bottle.fragranceProductId,
        installedSlotId: damage.installedSlotId,
        bottleReturnId: bottle.bottleReturnId,
        ...(damage.expiryCheckedAt ? { expiryCheckedAt: damage.expiryCheckedAt } : {}),
      },
      damage.at,
    );
    await this.audit.log(
      {
        actorType: 'USER',
        actorId: actor.userId,
        brandId: bottle.brandId,
        action: 'inv.bottle.damaged',
        targetType: 'Bottle',
        targetId: bottle.id,
        severity: 'WARNING',
        before: { status: bottle.status, installedSlotId: damage.installedSlotId },
        after: {
          status: 'DAMAGED',
          reason: damage.reason,
          photoCount: damage.photoUrls?.length ?? 0,
        },
        metadata: { compensationId: created?.id ?? null, amount: created?.amount ?? null },
      },
      tx,
    );
    return created;
  }

  // -----------------------------------------------------------------------------------
  // Phiếu nạp (FR-INV-29 ÷ 32)
  // -----------------------------------------------------------------------------------

  /** ADR-0026: việc cần nạp, tính từ hóa đơn, yêu cầu bổ sung và tồn kho — không có bảng riêng. */
  async refillWorklist(scope: BrandScope, machineScope?: MachineScope): Promise<RefillWorkItem[]> {
    return buildRefillWorklist(
      await this.queries.refillWorklist(scope, this.clock.now(), machineScope),
    );
  }

  async listRefillSessions(
    scope: BrandScope,
    filter: {
      readonly page: number;
      readonly pageSize: number;
      readonly machineScope?: MachineScope | undefined;
      readonly machineId?: string | undefined;
      readonly status?: RefillStatus | undefined;
    },
  ): Promise<{ items: RefillSession[]; total: number }> {
    const { items, total } = await this.queries.listRefillSessions(scope, filter);
    return { items: items.map(toRefillDto), total };
  }

  /**
   * FR-INV-29, 32: máy suy từ slot. Thứ tự kiểm: slot tồn tại → máy rảnh (MACHINE_BUSY) → slot có
   * hóa đơn đã thanh toán (RENTAL_NOT_ACTIVE) → slot chưa có phiếu mở (REFILL_SESSION_OPEN).
   */
  async openRefillSession(
    actor: AuthenticatedUser,
    input: OpenRefillInput,
  ): Promise<RefillSession> {
    const id = await this.queries
      .transaction(async (tx) => {
        const slot = await this.queries.lockSlotAndMachine(input.slotId, tx);
        if (!slot) throw invalidField('slotId', 'inv.slotNotFound');
        if (slot.machineDecommissioned) {
          throw new AppError('MACHINE_DECOMMISSIONED', 'common.machineDecommissioned');
        }
        if (await this.queries.machineIsBusy(slot.machineId, tx)) {
          throw new AppError('MACHINE_BUSY', 'inv.machineBusy');
        }
        const rental = await this.queries.findStockableRental(slot.id, tx);
        if (!rental) throw new AppError('RENTAL_NOT_ACTIVE', 'inv.rentalNotStockable');
        // FR-BND-11: phiếu nạp chỉ để lắp chai, nên chặn ngay khi mở thay vì để nhân viên mở tủ rồi mới
        // báo. Tháo chai dùng thao tác riêng, vẫn làm được.
        if (await this.queries.isBrandHeld(rental.brandId, tx)) {
          throw new AppError('BRAND_SUSPENDED', 'common.brandSuspended');
        }
        if (await this.queries.slotHasOpenRefillSession(slot.id, tx)) {
          throw new AppError('REFILL_SESSION_OPEN', 'inv.refillSessionOpen');
        }

        const now = this.clock.now();
        const sessionId = await this.queries.insertRefillSession(
          {
            brandId: rental.brandId,
            machineId: slot.machineId,
            slotId: slot.id,
            oldBottleId: slot.activeBottleId,
            performedBy: actor.userId,
            startedAt: now,
          },
          tx,
        );
        if (input.refillRequestId) {
          await this.refillRequests.linkToSession(tx, {
            requestId: input.refillRequestId,
            slotId: slot.id,
            sessionId,
          });
        }
        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            brandId: rental.brandId,
            action: 'inv.refill.opened',
            targetType: 'RefillSession',
            targetId: sessionId,
            after: {
              machineId: slot.machineId,
              slotId: slot.id,
              rentalId: rental.id,
              refillRequestId: input.refillRequestId ?? null,
            },
          },
          tx,
        );
        return sessionId;
      })
      .catch((error: unknown) => {
        // Hai người mở cùng lúc: cả hai qua bước kiểm, CSDL chỉ cho một phiếu STARTED mỗi slot.
        if (uniqueViolation(error) === 'uq_slot_open_refill_session') {
          throw new AppError('REFILL_SESSION_OPEN', 'inv.refillSessionOpen');
        }
        throw error;
      });
    return toRefillDto((await this.queries.findRefillSession(id))!);
  }

  /**
   * Thủ công nhắc Brand Admin gửi thêm nước hoa về kho cho một slot sắp hết hoặc kho đang thiếu chai.
   */
  async notifySlotRestock(
    _actor: AuthenticatedUser,
    slotId: string,
  ): Promise<{ notified: boolean }> {
    return this.queries.transaction(async (tx) => {
      const slotRow = await tx
        .selectFrom('machine_slots as ms')
        .innerJoin('machines as m', 'm.id', 'ms.machine_id')
        .innerJoin('slot_rentals as sr', (join) =>
          join.onRef('sr.slot_id', '=', 'ms.id').on('sr.status', '=', 'ACTIVE'),
        )
        .leftJoin('fragrance_products as fp', 'fp.id', 'sr.fragrance_product_id')
        .select([
          'ms.id as slotId',
          'ms.slot_number as slotNumber',
          'm.display_name as machineName',
          'sr.brand_id as brandId',
          'fp.name as productName',
        ])
        .where('ms.id', '=', slotId)
        .executeTakeFirst();

      if (!slotRow) {
        throw new AppError('NOT_FOUND', 'common.notFound');
      }

      const productLabel = slotRow.productName ? ` (${slotRow.productName})` : '';
      await this.alr.notifyBrandAdmins(tx, {
        brandId: slotRow.brandId,
        type: 'WAREHOUSE_OUT_OF_STOCK',
        subject: 'Nhắc bổ sung nước hoa về kho',
        content: `Slot ${slotRow.slotNumber} tại máy ${slotRow.machineName}${productLabel} sắp hết nước hoa hoặc kho đang thiếu chai dự trữ. Vui lòng gửi thêm nước hoa về kho.`,
        referenceId: slotRow.slotId,
        at: new Date(),
      });

      return { notified: true };
    });
  }

  /**
   * FR-INV-31, 35 (FR-INV-06, 07, 08, 13, 14): đóng phiếu, lắp chai mới. Checklist đã được tầng HTTP
   * buộc là `true` (openapi `RefillSessionClose`).
   */
  async closeRefillSession(
    actor: AuthenticatedUser,
    sessionId: string,
    input: CloseRefillInput,
    completionPhotoUrls: readonly string[] = [],
  ): Promise<RefillSession> {
    if (input.machineTestConfirmed !== true)
      throw new AppError('VALIDATION_ERROR', 'ui.serviceTestRequired');
    return this.queries.transaction(async (tx) => {
      const session = await this.queries.lockRefillSession(sessionId, tx);
      if (!session) throw new AppError('NOT_FOUND', 'inv.refillSessionNotFound');
      if (session.status !== 'STARTED') {
        throw new AppError('REFILL_SESSION_NOT_OPEN', 'inv.refillSessionNotOpen');
      }

      const slot = (await this.queries.lockSlotAndMachine(session.slotId, tx))!;
      if (await this.queries.machineInTest(session.machineId, tx))
        throw new AppError('MACHINE_BUSY', 'mch.testExitFirst');
      const rental = await this.queries.findStockableRental(slot.id, tx);
      if (!rental || rental.brandId !== session.brandId) {
        throw new AppError('RENTAL_NOT_ACTIVE', 'inv.rentalNotStockable');
      }

      if (await this.queries.isBrandHeld(rental.brandId, tx)) {
        throw new AppError('BRAND_SUSPENDED', 'common.brandSuspended');
      }
      const now = this.clock.now();
      const bottle = await this.assertInstallable(tx, input.newBottleId, rental, now);
      // FR-INV-41: mã tem sai thì không lắp. Kiểm sau mọi điều kiện khác của chai.
      if (bottle.sealCode === null || normalizeSealCode(input.sealCode) !== bottle.sealCode) {
        throw new AppError('SEAL_CODE_INVALID', 'inv.sealCodeInvalid');
      }
      // FR-INV-43 (ADR-0062 mục 2): máy báo không có bình thì chưa lắp xong. UNKNOWN (chưa đấu công tắc,
      // máy mất kết nối) vẫn cho đóng bằng mã tem và ảnh, phiếu ghi lại để người xem biết.
      const { presence: bottlePresence, swapObserved: bottleSwap } =
        await this.queries.bottleEvidence(
          slot.id,
          {
            since: session.startedAt,
            now,
            maxAgeMs: this.config.constraint('MACHINE_OFFLINE_SEC') * 1000,
          },
          tx,
        );
      if (bottlePresence === 'ABSENT')
        throw new AppError('BOTTLE_NOT_DETECTED', 'inv.bottleNotDetected');

      const oldBottleId = slot.activeBottleId;
      const oldBottle =
        oldBottleId && oldBottleId !== bottle.id
          ? await this.queries.findBottle(oldBottleId, tx)
          : null;
      if (oldBottleId && oldBottleId !== bottle.id) {
        await this.queries.removeBottle(oldBottleId, now, tx);
      }
      await this.queries.installBottle(bottle.id, now, tx);
      await this.queries.setSlotBottle(slot, bottle, tx);
      await this.queries.completeRefillSession(
        session.id,
        {
          oldBottleId,
          newBottleId: bottle.id,
          notes: input.notes?.trim() || null,
          completedAt: now,
          completionPhotoUrls,
          bottlePresenceAtClose: bottlePresence,
          bottleSwapObserved: bottleSwap,
        },
        tx,
      );
      // FR-MCH-23 (ADR-0066 mục 3): chai mới vào slot dưới phiếu nạp của người nạp.
      await this.queries.recordRefillClosedEvent(
        { slotId: slot.id, sessionId: session.id, performedBy: session.performedBy, at: now },
        tx,
      );
      // FR-RFQ-09: yêu cầu bổ sung liên kết với phiếu này hoàn tất cùng lúc.
      await this.refillRequests.completeForSession(tx, session.id, actor.userId);
      // FR-SLT-24: kích hoạt hóa đơn khi lắp chai đầu tiên trong cùng tx với việc đóng phiếu nạp.
      await this.slt.activateOnFirstBottleInstall(rental.id, now, actor, tx);
      if (oldBottle) {
        const afterOldStatus =
          oldBottle.status === 'LIQUIDATED' || oldBottle.status === 'EXPIRED'
            ? oldBottle.status
            : Number(oldBottle.currentEstimatedMl) > 0
              ? 'IN_STOCK'
              : 'EMPTY';
        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            brandId: session.brandId,
            action: 'inv.bottle.removed',
            targetType: 'Bottle',
            targetId: oldBottle.id,
            before: {
              slotId: slot.id,
              status: oldBottle.status,
              currentEstimatedMl: Number(oldBottle.currentEstimatedMl),
            },
            after: {
              slotId: null,
              status: afterOldStatus,
              currentEstimatedMl: Number(oldBottle.currentEstimatedMl),
              refillSessionId: session.id,
            },
            metadata: { machineId: slot.machineId, slotId: slot.id, reason: 'REFILL_REPLACEMENT' },
          },
          tx,
        );
      }
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: session.brandId,
          action: 'inv.bottle.installed',
          targetType: 'Bottle',
          targetId: bottle.id,
          before: {
            slotId: null,
            status: bottle.status,
            currentEstimatedMl: Number(bottle.currentEstimatedMl),
          },
          after: {
            slotId: slot.id,
            status: 'INSTALLED',
            currentEstimatedMl: Number(bottle.currentEstimatedMl),
            refillSessionId: session.id,
          },
          // ADR-0038 mục 5.4: không chặn khi cùng người chiết và lắp, chỉ ghi để kiểm tra ngẫu nhiên.
          metadata: {
            machineId: slot.machineId,
            slotId: slot.id,
            decantSessionId: bottle.decantSessionId,
            decantedBy: bottle.decantedBy,
            sameDecanterAndInstaller: bottle.decantedBy === actor.userId,
            sealIntact: true,
          },
        },
        tx,
      );
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: session.brandId,
          action: 'inv.refill.closed',
          targetType: 'RefillSession',
          targetId: session.id,
          before: { status: 'STARTED', activeBottleId: oldBottleId },
          after: {
            status: 'COMPLETED',
            activeBottleId: bottle.id,
            rentalId: rental.id,
            machineTestConfirmed: true,
            completionPhotoCount: completionPhotoUrls.length,
            bottlePresenceAtClose: bottlePresence,
            bottleSwapObserved: bottleSwap,
          },
        },
        tx,
      );
      // Đọc DTO trước khi commit: lỗi đọc không được khiến lớp lưu ảnh xóa ảnh đã gắn thành công.
      return toRefillDto((await this.queries.findRefillSession(sessionId, tx))!);
    });
  }

  /**
   * ADR-0028: hủy phiếu đang mở mà không lắp chai — mở nhầm slot, hay mở rồi mới biết không có chai
   * đúng. Slot giữ nguyên chai cũ; máy nhận đơn lại khi không còn phiếu mở (chốt chặn ở ORD đọc
   * `refill_sessions.status`). Yêu cầu bổ sung đã gắn được gỡ ra trong cùng transaction.
   */
  async cancelRefillSession(
    actor: AuthenticatedUser,
    sessionId: string,
    reason: string,
  ): Promise<RefillSession> {
    const trimmed = reason.trim();
    if (!trimmed) throw invalidField('reason', 'inv.cancelReasonRequired');
    await this.queries.transaction(async (tx) => {
      const session = await this.queries.lockRefillSession(sessionId, tx);
      if (!session) throw new AppError('NOT_FOUND', 'inv.refillSessionNotFound');
      if (session.status !== 'STARTED') {
        throw new AppError('REFILL_SESSION_NOT_OPEN', 'inv.refillSessionNotOpen');
      }
      await this.queries.lockSlotAndMachine(session.slotId, tx);
      if (await this.queries.machineInTest(session.machineId, tx))
        throw new AppError('MACHINE_BUSY', 'mch.testExitFirst');
      const now = this.clock.now();
      await this.queries.cancelRefillSession(session.id, { notes: trimmed, at: now }, tx);
      await this.refillRequests.unlinkFromSession(tx, session.id, actor.userId);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: session.brandId,
          action: 'inv.refill.cancelled',
          targetType: 'RefillSession',
          targetId: session.id,
          before: { status: 'STARTED' },
          after: { status: 'CANCELLED', reason: trimmed },
        },
        tx,
      );
    });
    return toRefillDto((await this.queries.findRefillSession(sessionId))!);
  }

  /** Chai lắp được vào slot của `rental` — thứ tự kiểm theo ADR-0017 mục 2 và FR-INV-06 ÷ 08, 35. */
  private async assertInstallable(
    tx: Executor,
    bottleId: string,
    rental: { readonly brandId: string; readonly fragranceProductId: string | null },
    now: Date,
  ) {
    const bottle = await this.queries.lockBottleForInstall(bottleId, tx);
    if (!bottle) throw invalidField('newBottleId', 'inv.bottleNotFound');
    if (bottle.brandId !== rental.brandId || bottle.owner !== 'BRAND') {
      throw new AppError('BOTTLE_NOT_OWNED', 'inv.bottleNotOwned');
    }
    // ADR-0038 mục 5.4: chai gốc phải chiết sang chai nền tảng có tem trước khi lắp.
    if (bottle.kind !== 'PLATFORM') {
      throw new AppError('BOTTLE_NOT_DECANTED', 'inv.bottleNotDecanted');
    }
    if (bottle.status !== 'IN_STOCK') {
      throw new AppError('BOTTLE_NOT_IN_STOCK', 'inv.bottleNotInStock');
    }
    if (bottle.expiresAt !== null && bottle.expiresAt <= now) {
      throw new AppError('BOTTLE_EXPIRED', 'inv.bottleExpired');
    }
    // Slot chưa cấu hình sản phẩm thì chưa biết chai nào đúng — buộc thương hiệu cấu hình trước.
    if (rental.fragranceProductId !== bottle.fragranceProductId) {
      throw new AppError('PRODUCT_MISMATCH', 'inv.productMismatch');
    }
    if (bottle.batchAuthenticity !== 'APPROVED') {
      throw new AppError('BATCH_NOT_APPROVED', 'inv.batchNotApproved');
    }
    return bottle;
  }

  /** FR-INV-01: Inventory Staff tạo lô nước hoa thủ công cho một thương hiệu. */
  async createBatch(actor: AuthenticatedUser, input: CreateBatchInput): Promise<InventoryBatch> {
    if (actor.brandId !== null && actor.brandId !== input.brandId) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const batchId = await this.queries.transaction(async (tx) => {
      if (!(await this.queries.brandExists(input.brandId, tx))) {
        throw invalidField('brandId', 'inv.brandNotFound');
      }
      const productBrand = await this.queries.findProductBrand(input.fragranceProductId, tx);
      if (!productBrand) {
        throw invalidField('fragranceProductId', 'inv.productNotFound');
      }
      if (productBrand !== input.brandId) {
        throw new AppError('PRODUCT_NOT_OWNED', 'inv.productNotOwned');
      }

      const trimmedBatchNumber = input.batchNumber.trim();
      let insertedId: string;
      try {
        insertedId = await this.queries.insertBatch(
          {
            brandId: input.brandId,
            fragranceProductId: input.fragranceProductId,
            sourceDeclarationId: null,
            batchNumber: trimmedBatchNumber,
            receivedAt: input.receivedAt,
            // Kho không khai hạn; thương hiệu khai khi nộp giấy tờ của lô (ADR-0048).
            expiresAt: null,
            quantityReceived: input.quantityReceived,
            supplierInfo: input.supplierInfo ?? null,
            createdBy: actor.userId,
          },
          tx,
        );
      } catch (error) {
        if (uniqueViolation(error) === 'uq_batch_brand_product_number') {
          throw invalidField('batchNumber', 'inv.batchNumberTaken');
        }
        throw error;
      }

      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: input.brandId,
          action: 'inv.batch.created',
          targetType: 'InventoryBatch',
          targetId: insertedId,
          after: {
            fragranceProductId: input.fragranceProductId,
            batchNumber: trimmedBatchNumber,
            quantityReceived: input.quantityReceived,
            receivedAt: input.receivedAt.toISOString(),
          },
        },
        tx,
      );

      return insertedId;
    });

    return toBatchDto((await this.queries.findBatch(batchId, { kind: 'UNRESTRICTED' }))!);
  }

  /**
   * FR-INV-15: Tháo chai khỏi slot về kho; giữ nguyên ước tính `currentEstimatedMl` (ADR-0019),
   * slot chuyển UNAVAILABLE (FR-MCH-17). Hóa đơn đã báo không gia hạn đi qua POST /bottle-returns.
   */
  async removeBottleFromSlot(
    actor: AuthenticatedUser,
    slotId: string,
    notes?: string,
  ): Promise<Bottle> {
    if (actor.brandId !== null) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const updated = await this.queries.transaction(async (tx) => {
      const slot = await this.queries.lockSlotAndMachine(slotId, tx);
      if (!slot) throw notFoundFor(actor);
      if (!slot.activeBottleId) {
        throw new AppError('SLOT_UNAVAILABLE', 'inv.slotEmpty');
      }
      if (await this.queries.machineIsBusy(slot.machineId, tx)) {
        throw new AppError('MACHINE_BUSY', 'inv.machineBusy');
      }
      if (await this.queries.slotHasOpenRefillSession(slot.id, tx)) {
        throw new AppError('REFILL_SESSION_OPEN', 'inv.refillSessionOpen');
      }
      if (await this.queries.slotHasNonRenewalRental(slot.id, tx)) {
        throw new AppError('RENTAL_NOT_ACTIVE', 'inv.rentalNonRenewalUseReturn');
      }

      const bottle = await this.queries.lockBottleForAdjustment(slot.activeBottleId, tx);
      if (!bottle) throw notFoundFor(actor);

      const now = this.clock.now();
      await this.queries.clearSlotBottle(slot.id, tx, { markUnavailableIfAvailable: true });
      await this.queries.removeBottle(bottle.id, now, tx);
      const afterBottle = (await this.queries.findBottle(bottle.id, tx))!;
      const trimmedNotes = notes?.trim() || undefined;

      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: bottle.brandId,
          action: 'inv.bottle.removed',
          targetType: 'Bottle',
          targetId: bottle.id,
          before: {
            slotId: slot.id,
            slotStatus: slot.slotStatus,
            status: bottle.status,
            currentEstimatedMl: Number(bottle.currentEstimatedMl),
          },
          after: {
            slotId: null,
            slotStatus: slot.slotStatus === 'AVAILABLE' ? 'UNAVAILABLE' : slot.slotStatus,
            status: afterBottle.status,
            currentEstimatedMl: Number(afterBottle.currentEstimatedMl),
            ...(trimmedNotes ? { notes: trimmedNotes } : {}),
          },
          metadata: { machineId: slot.machineId, slotId: slot.id },
        },
        tx,
      );

      return afterBottle;
    });

    return toBottleDto(updated);
  }

  /**
   * FR-INV-16: Ghi nhận điều chỉnh tồn kho kèm lý do bắt buộc (ADR-0019, FR-AUTH-09).
   * Đồng bộ `bottles.current_estimated_ml` và `machine_slots` nếu chai đang lắp trên slot.
   */
  async createAdjustment(
    actor: AuthenticatedUser,
    input: CreateAdjustmentInput,
  ): Promise<InventoryAdjustment> {
    const trimmedReason = input.reason?.trim() ?? '';
    if (!trimmedReason) {
      throw new AppError('ADJUSTMENT_REASON_REQUIRED', 'inv.adjustmentReasonRequired');
    }

    const record = await this.queries.transaction(async (tx) => {
      // Khóa máy → slot trước, chai sau để cùng thứ tự với tiêu thụ liều và tháo/báo hỏng.
      const installedSlotId = await this.queries.slotHoldingBottle(input.bottleId, tx);
      if (
        installedSlotId !== null &&
        input.slotId !== undefined &&
        input.slotId !== installedSlotId
      ) {
        throw invalidField('slotId', 'inv.adjustmentSlotMismatch');
      }

      const slotToLock = installedSlotId ?? input.slotId ?? null;
      const slot = slotToLock ? await this.queries.lockSlotAndMachine(slotToLock, tx) : null;
      if (slotToLock !== null && !slot) {
        throw actor.brandId !== null
          ? notFoundFor(actor)
          : invalidField('slotId', 'inv.slotNotFound');
      }

      const bottle = await this.queries.lockBottleForAdjustment(input.bottleId, tx);
      if (!bottle) {
        throw actor.brandId !== null
          ? notFoundFor(actor)
          : invalidField('bottleId', 'inv.bottleNotFound');
      }
      if (actor.brandId !== null && bottle.brandId !== actor.brandId) {
        throw notFoundFor(actor);
      }
      // Chai gốc đã chiết không còn hàng; chiết sai thì điều chỉnh chai nền tảng (ADR-0038 mục 5.2).
      if (bottle.status === 'DECANTED') {
        throw new AppError('VALIDATION_ERROR', 'inv.bottleDecanted');
      }

      const stillInstalled = slot !== null && slot.activeBottleId === bottle.id;
      const effectiveSlotId = stillInstalled ? slot.id : (input.slotId ?? null);

      const beforeUnits = toFixedUnits(Number(bottle.currentEstimatedMl));
      const afterUnits = toFixedUnits(input.afterQuantityMl);
      const diffUnits = afterUnits - beforeUnits;
      const beforeStr = fromFixedUnits(beforeUnits);
      const afterStr = fromFixedUnits(afterUnits);
      const diffStr = fromFixedUnits(diffUnits);

      let nextStatus: BottleStatus = bottle.status;
      if (stillInstalled) {
        const dosageUnits =
          slot.calibratedDosageMl !== null ? toFixedUnits(Number(slot.calibratedDosageMl)) : 0;
        const thresholdUnits =
          slot.lowStockThresholdMl !== null ? toFixedUnits(Number(slot.lowStockThresholdMl)) : null;
        const isEmpty = dosageUnits > 0 ? afterUnits < dosageUnits : afterUnits === 0;
        const isLow = thresholdUnits !== null && afterUnits < thresholdUnits;
        const mutableSlotBottle =
          bottle.status === 'INSTALLED' || bottle.status === 'LOW' || bottle.status === 'EMPTY';
        nextStatus = !mutableSlotBottle
          ? bottle.status
          : isEmpty
            ? 'EMPTY'
            : isLow
              ? 'LOW'
              : 'INSTALLED';

        await this.queries.setBottleStock(
          bottle.id,
          { remainingMl: afterStr, status: nextStatus },
          tx,
        );
        await this.queries.setSlotStock(
          slot.id,
          {
            remainingMl: afterStr,
            sprays: dosageUnits > 0 ? Math.floor(afterUnits / dosageUnits) : 0,
            status: isEmpty && slot.slotStatus === 'AVAILABLE' ? 'UNAVAILABLE' : slot.slotStatus,
          },
          tx,
        );
      } else {
        const mutableStockBottle = bottle.status === 'IN_STOCK' || bottle.status === 'EMPTY';
        nextStatus = !mutableStockBottle ? bottle.status : afterUnits > 0 ? 'IN_STOCK' : 'EMPTY';
        await this.queries.setBottleStock(
          bottle.id,
          { remainingMl: afterStr, status: nextStatus },
          tx,
        );
      }

      const inserted = await this.queries.insertAdjustment(
        {
          brandId: bottle.brandId,
          bottleId: bottle.id,
          slotId: effectiveSlotId,
          beforeQuantityMl: beforeStr,
          afterQuantityMl: afterStr,
          differenceMl: diffStr,
          reason: trimmedReason,
          adjustedBy: actor.userId,
        },
        tx,
      );

      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: bottle.brandId,
          action: 'inv.inventory.adjusted',
          targetType: 'Bottle',
          targetId: bottle.id,
          severity: 'WARNING',
          before: {
            currentEstimatedMl: Number(beforeStr),
            status: bottle.status,
            slotId: effectiveSlotId,
          },
          after: {
            currentEstimatedMl: Number(afterStr),
            differenceMl: Number(diffStr),
            status: nextStatus,
            adjustmentId: inserted.id,
          },
          metadata: {
            reason: trimmedReason,
            slotId: effectiveSlotId,
          },
        },
        tx,
      );

      return inserted;
    });

    return toAdjustmentDto(record);
  }

  /** FR-INV-17: Lịch sử vòng đời chai theo phạm vi thương hiệu. */
  async getBottleHistory(
    actor: AuthenticatedUser,
    scope: BrandScope,
    bottleId: string,
    filter: { readonly page: number; readonly pageSize: number },
  ): Promise<{ items: BottleHistoryEntry[]; total: number }> {
    const bottle = await this.queries.findBottleScoped(bottleId, scope);
    if (!bottle) throw notFoundFor(actor);
    return this.queries.listBottleHistory(bottle.id, filter);
  }
}

// -------------------------------------------------------------------------------------
// DTO theo openapi
// -------------------------------------------------------------------------------------

function iso(date: Date | null): string | null {
  return date === null ? null : date.toISOString();
}

/** ADR-0048: hạn do thương hiệu khai phải sau hôm nay, tính theo ngày Việt Nam. */
function assertExpiryInFuture(expiryDate: string, now: Date): void {
  if (expiryDate <= vnDateString(now)) throw invalidField('expiryDate', 'inv.expiryDateNotFuture');
}

/** So dung tích tới 4 chữ số thập phân như cột numeric(14,4). */
function sameVolume(a: number | string, b: number | string): boolean {
  return Math.round(Number(a) * 10_000) === Math.round(Number(b) * 10_000);
}

export function toShipmentDto(r: ShipmentRecord, actor?: AuthenticatedUser): ShipmentDeclaration {
  const showSeals = actor !== undefined;
  return {
    id: r.id,
    brandId: r.brandId,
    fragranceProductId: r.fragranceProductId,
    productName: r.productName,
    declaredQuantity: r.declaredQuantity,
    declaredBottleVolumeMl: Number(r.declaredBottleVolumeMl),
    // Chỉ danh sách số, không kèm mã tem, nên kho xem được (ADR-0065 mục 8).
    declaredBottleVolumesMl: [...r.declaredBottleVolumesMl],
    expectedShipDate: r.expectedShipDate,
    expiryDate: r.expiryDate,
    status: r.status,
    receivedQuantity: r.receivedQuantity,
    receivedBottleVolumeMl:
      r.receivedBottleVolumeMl === null ? null : Number(r.receivedBottleVolumeMl),
    discrepancyNotes: r.discrepancyNotes,
    discrepancyEvidence: [...(r.discrepancyEvidence ?? [])],
    receivedBy: r.receivedBy,
    receivedAt: iso(r.receivedAt),
    resultingBatchId: r.resultingBatchId,
    createdAt: r.createdAt.toISOString(),
    sealCodes: showSeals ? r.sealCodes.map(formatSealCode) : null,
    ...(showSeals && r.receivedBottles.length > 0
      ? {
          receivedSealCodes: r.receivedBottles.map((b) =>
            b.sealCode ? formatSealCode(b.sealCode) : null,
          ),
          receivedBottleVolumesMl: r.receivedBottles.map((b) => Number(b.volumeMl)),
        }
      : {}),
    photos: r.photos.map((p) => ({
      id: p.id,
      kind: p.kind,
      url: p.url,
      createdAt: p.createdAt.toISOString(),
    })),
  };
}

export function toBatchDto(r: BatchRecord): InventoryBatch {
  return {
    id: r.id,
    brandId: r.brandId,
    fragranceProductId: r.fragranceProductId,
    productName: r.productName,
    sourceDeclarationId: r.sourceDeclarationId,
    batchNumber: r.batchNumber,
    receivedAt: r.receivedAt.toISOString(),
    expiresAt: iso(r.expiresAt),
    quantityReceived: r.quantityReceived,
    declaredVolumeMl: r.declaredVolumeMl === null ? null : Number(r.declaredVolumeMl),
    receivedVolumeMl: Number(r.receivedVolumeMl),
    consumedVolumeMl: Number(r.consumedVolumeMl),
    decantedVolumeMl: Number(r.decantedVolumeMl),
    decantLossMl: Number(r.decantLossMl),
    authenticityStatus: r.authenticityStatus,
    authenticityDocumentUrl: r.authenticityDocumentUrl,
    authenticityDocumentType: r.authenticityDocumentType,
    authenticitySubmittedAt: iso(r.authenticitySubmittedAt),
    authenticityVerifiedAt: iso(r.authenticityVerifiedAt),
    authenticityRejectionReason: r.authenticityRejectionReason,
  };
}

/** Mã tem chỉ trả cho Super Admin (ADR-0061); Inventory Staff và Brand Admin không xem trên hệ thống. */
export function toBottleDto(
  r: BottleRecord,
  scope?: BrandScope,
  actor?: AuthenticatedUser,
): Bottle {
  return {
    id: r.id,
    brandId: r.brandId,
    owner: r.owner,
    batchId: r.batchId,
    fragranceProductId: r.fragranceProductId,
    identifier: r.identifier,
    status: r.status,
    initialVolumeMl: Number(r.initialVolumeMl),
    currentEstimatedMl: Number(r.currentEstimatedMl),
    installedSlotId: r.installedSlotId,
    expiresAt: iso(r.expiresAt),
    sourceRentalId: r.sourceRentalId,
    liquidatedAt: iso(r.liquidatedAt),
    bottleReturnId: r.bottleReturnId,
    damagedAt: iso(r.damagedAt),
    damageReason: r.damageReason,
    damagePhotoUrls: [...(r.damagePhotoUrls ?? [])],
    kind: r.kind,
    decantSessionId: r.decantSessionId,
    sealCode:
      scope?.kind === 'UNRESTRICTED' && !isInventoryStaff(actor) && r.sealCode !== null
        ? formatSealCode(r.sealCode)
        : null,
  };
}

export function toRefillDto(r: RefillSessionRecord | RefillSessionView): RefillSession {
  return {
    ...('slotNumber' in r
      ? {
          slotNumber: r.slotNumber,
          brandName: r.brandName,
          fragranceProductId: r.fragranceProductId,
          productName: r.productName,
          decantedBy: r.decantedBy,
          sameDecanterAndInstaller: r.decantedBy !== null && r.decantedBy === r.performedBy,
        }
      : {}),
    id: r.id,
    brandId: r.brandId,
    machineId: r.machineId,
    slotId: r.slotId,
    oldBottleId: r.oldBottleId,
    newBottleId: r.newBottleId,
    performedBy: r.performedBy,
    status: r.status,
    checklistCompleted: r.checklistCompleted,
    completionPhotoUrls: [...(r.completionPhotoUrls ?? [])],
    notes: r.notes,
    startedAt: r.startedAt.toISOString(),
    completedAt: iso(r.completedAt),
    bottlePresenceAtClose: r.bottlePresenceAtClose ?? null,
    bottleSwapObserved: r.bottleSwapObserved ?? null,
  };
}

function uniqueViolation(error: unknown): string | null {
  const e = error as { code?: string; constraint?: string };
  return e.code === '23505' ? (e.constraint ?? null) : null;
}

function toFixedUnits(ml: number): number {
  return Math.round(ml * 10_000);
}

function fromFixedUnits(units: number): string {
  return (units / 10_000).toFixed(4);
}

export function toAdjustmentDto(r: InventoryAdjustmentRecord): InventoryAdjustment {
  return {
    id: r.id,
    brandId: r.brandId,
    bottleId: r.bottleId,
    slotId: r.slotId,
    beforeQuantityMl: Number(r.beforeQuantityMl),
    afterQuantityMl: Number(r.afterQuantityMl),
    differenceMl: Number(r.differenceMl),
    reason: r.reason,
    adjustedBy: r.adjustedBy,
    createdAt: r.createdAt.toISOString(),
  };
}
