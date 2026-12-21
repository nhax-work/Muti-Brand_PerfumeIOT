/**
 * Cửa vào HTTP của INV. Đường dẫn và dữ liệu theo spec/contracts/openapi.yaml (tag INV, ADR-0017).
 *
 *   Đọc khai báo, lô, chai, phiếu nạp — mọi tài khoản đã đăng nhập, phạm vi qua `brand_id`.
 *   Khai báo gửi hàng, nộp giấy tờ — `inventory.declare` (Brand Admin).
 *   Duyệt/từ chối giấy tờ — `inventory.verify` (Super Admin).
 *   Tiếp nhận lô, đăng ký chai, mở/đóng phiếu nạp — `inventory.manage` (Inventory Staff).
 *   Ghi nhận chai hư hỏng — `inventory.adjust` + xác thực lại (FR-SLT-44, ADR-0018).
 *   Phiếu chiết, in tem niêm phong — `inventory.manage` (FR-INV-40, ADR-0038 mục 5).
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import { readImageFile, readImageForm } from '../../shared/http/multipart.js';
import { parseBody } from '../../shared/http/validation.js';
import type { BrandScope, MachineScope } from '../../shared/scoping/index.js';
import {
  CurrentBrandScope,
  CurrentMachineScope,
  CurrentUser,
  InMachineScope,
  RequirePermissions,
  RequireReauth,
  type AuthenticatedUser,
} from '../auth/index.js';
import { DecantService } from './decant.service.js';
import { EmptyBottleService } from './empty-bottle.service.js';
import { InvService, isInventoryStaff } from './inv.service.js';
import { ShipmentPhotoService } from './shipment-photo.service.js';
import { ShipmentEvidenceService } from './shipment-evidence.service.js';
import { RefillCompletionService } from './refill-completion.service.js';
import { AppError, invalidField } from '../../shared/errors/index.js';

const INVENTORY_DECLARE = 'inventory.declare';
const INVENTORY_VERIFY = 'inventory.verify';
const INVENTORY_MANAGE = 'inventory.manage';
const INVENTORY_ADJUST = 'inventory.adjust';

const IdParam = z.object({ id: z.string().uuid() });
/** Ngày có thật trên lịch: `2027-02-31` qua được regex nhưng CSDL từ chối. */
const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const at = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(value);
  });
const IsoDateTime = z
  .string()
  .datetime({ offset: true })
  .or(z.string().datetime())
  .transform((value) => new Date(value));

const Page = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
};

const ShipmentQuery = z.object({
  ...Page,
  status: z.enum(['DECLARED', 'RECEIVED', 'DISCREPANCY', 'CANCELLED']).optional(),
});

/** openapi `ShipmentDeclarationCreate`. */
const ShipmentCreateBody = z.object({
  fragranceProductId: z.string().uuid(),
  declaredQuantity: z.number().int().min(1),
  // ADR-0065 mục 8: một dung tích chung, hoặc dung tích từng chai — service kiểm cần ít nhất một.
  declaredBottleVolumeMl: z.number().positive().optional(),
  declaredBottleVolumesMl: z.array(z.number().positive()).max(1000).optional(),
  expectedShipDate: IsoDate.optional(),
  expiryDate: IsoDate,
  emptyBottleIssueId: z.string().uuid().optional(),
  sealCodes: z.array(z.string().trim().min(1).max(32)).optional(),
});

/** openapi `ShipmentPhotoKind` — ở query để thứ tự trường multipart không còn quan trọng (ADR-0024). */
const PhotoQuery = z.object({ kind: z.enum(['BEFORE_PACKING', 'PACKED']) });
const PhotoParams = z.object({ id: z.string().uuid(), photoId: z.string().uuid() });

/** openapi `ShipmentReceive`. */
const ShipmentReceiveBody = z.object({
  receivedQuantity: z.number().int().min(0),
  receivedBottleVolumeMl: z.number().positive().max(1_000_000).optional(),
  batchNumber: z.string().trim().min(1).max(100),
  discrepancyNotes: z.string().max(2000).optional(),
  receivedSealCodes: z.array(z.string().trim().min(1).max(32)).default([]),
  receivedBottleVolumesMl: z.array(z.number().positive().max(1_000_000).nullable()).optional(),
});

const BatchQuery = z.object({
  ...Page,
  fragranceProductId: z.string().uuid().optional(),
  authenticityStatus: z.enum(['NOT_SUBMITTED', 'PENDING', 'APPROVED', 'REJECTED']).optional(),
});

/** openapi `AuthenticityDocumentSubmit`. */
const AuthenticitySubmitBody = z.object({
  documentUrl: z.string().trim().min(1).max(1000),
  documentType: z.string().trim().max(50).optional(),
  expiryDate: IsoDate.optional(),
});

/** openapi `AuthenticityReject` — thiếu lý do trả REASON_REQUIRED ở service, không phải 400 chung. */
const AuthenticityRejectBody = z.object({ reason: z.string().optional() });

const BottleQuery = z.object({
  ...Page,
  status: z
    .enum([
      'IN_STOCK',
      'INSTALLED',
      'LOW',
      'EMPTY',
      'DAMAGED',
      'EXPIRED',
      'LIQUIDATED',
      'RETURNED_TO_BRAND',
      'DECANTED',
    ])
    .optional(),
  batchId: z.string().uuid().optional(),
  fragranceProductId: z.string().uuid().optional(),
  kind: z.enum(['ORIGINAL', 'PLATFORM']).optional(),
});

/** openapi `BottleDamageReport` — gửi dạng JSON trong trường `payload` của multipart (ADR-0049). Lý do
 * rỗng sau khi cắt khoảng trắng bị service từ chối. */
const BottleDamageBody = z.object({ reason: z.string().max(2000) });

/** openapi `BottleCreate`. */
const BottleCreateBody = z.object({
  batchId: z.string().uuid(),
  identifier: z.string().trim().min(1).max(150),
  initialVolumeMl: z.number().positive(),
});

/** openapi `InventoryBatchCreate` (FR-INV-01). */
const BatchCreateBody = z.object({
  brandId: z.string().uuid(),
  fragranceProductId: z.string().uuid(),
  batchNumber: z.string().trim().min(1).max(100),
  receivedAt: IsoDateTime,
  quantityReceived: z.number().int().min(1),
  supplierInfo: z.record(z.string(), z.unknown()).optional(),
});

const BottleHistoryQuery = z.object({ ...Page });

const BottleRemovalBody = z.object({
  notes: z.string().trim().max(500).optional(),
});

/** openapi `InventoryAdjustmentCreate` — thiếu lý do trả `ADJUSTMENT_REASON_REQUIRED`. */
const AdjustmentCreateBody = z.object({
  bottleId: z.string().uuid(),
  slotId: z.string().uuid().optional(),
  afterQuantityMl: z.number().finite().min(0),
  reason: z.string().nullable().optional(),
});

const RefillQuery = z.object({
  ...Page,
  machineId: z.string().uuid().optional(),
  status: z.enum(['STARTED', 'COMPLETED', 'CANCELLED']).optional(),
});

/** openapi `RefillSessionOpen` — máy suy từ slot; yêu cầu bổ sung được xử lý, nếu có (FR-RFQ-08). */
const RefillOpenBody = z.object({
  slotId: z.string().uuid(),
  refillRequestId: z.string().uuid().optional(),
});

/** openapi `RefillSessionClose` — checklist phải hoàn tất (FR-INV-14), tem còn nguyên (FR-INV-41). */
const RefillCloseBody = z.object({
  machineTestConfirmed: z.literal(true),
  newBottleId: z.string().uuid(),
  checklistCompleted: z.literal(true),
  notes: z.string().max(2000).optional(),
  sealCode: z.string().trim().min(1).max(32),
  sealIntact: z.literal(true),
});

const DecantQuery = z.object({ ...Page, batchId: z.string().uuid().optional() });

/** openapi `DecantSessionCreate` — gửi dạng JSON trong trường `payload` của multipart. */
const DecantCreateBody = z.object({
  batchId: z.string().uuid(),
  originalCount: z.number().int().min(1).max(2000),
  outputVolumesMl: z.array(z.number().finite()).min(1).max(200),
  notes: z.string().max(2000).optional(),
});

/** openapi `DecantSessionCancel` — lý do rỗng sau khi cắt khoảng trắng bị service từ chối. */
const DecantCancelBody = z.object({ reason: z.string().max(2000) });

@Controller('shipment-declarations')
export class ShipmentDeclarationsController {
  constructor(
    @Inject(InvService) private readonly inv: InvService,
    @Inject(ShipmentPhotoService) private readonly photos: ShipmentPhotoService,
    @Inject(ShipmentEvidenceService) private readonly evidence: ShipmentEvidenceService,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'constraint'>,
  ) {}

  /** FR-INV-27 */
  @Get()
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
    @Query() rawQuery: unknown,
  ) {
    const query = parseBody(ShipmentQuery, rawQuery);
    const { items, total } = await this.inv.listShipments(scope, { ...query, machineScope }, actor);
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }

  /** FR-INV-22, 23, 28 */
  @Post()
  @RequirePermissions(INVENTORY_DECLARE)
  declare(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Body() body: unknown,
  ) {
    return this.inv.declareShipment(actor, scope, parseBody(ShipmentCreateBody, body));
  }

  /**
   * FR-INV-22, ADR-0024: thêm ảnh lô hàng trước khi đóng gói / kiện hàng đã đóng gói (multipart,
   * trường `file`; loại ảnh ở query `kind`).
   */
  @Post(':id/photos')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_DECLARE)
  async addPhoto(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Query() rawQuery: unknown,
    @Req() request: FastifyRequest,
  ) {
    const { id } = parseBody(IdParam, params);
    const { kind } = parseBody(PhotoQuery, rawQuery);
    const data = await readImageFile(request, this.config.constraint('SHIPMENT_PHOTO_MAX_BYTES'), {
      required: 'inv.shipmentPhotoFileRequired',
      tooLarge: 'inv.shipmentPhotoTooLarge',
    });
    return this.photos.add(actor, scope, id, kind, data);
  }

  /** FR-INV-22, ADR-0024: xóa một ảnh khi khai báo còn DECLARED. */
  @Delete(':id/photos/:photoId')
  @RequirePermissions(INVENTORY_DECLARE)
  removePhoto(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    const { id, photoId } = parseBody(PhotoParams, params);
    return this.photos.remove(actor, scope, id, photoId);
  }

  /** FR-INV-24, 25, 26 */
  @Post(':id/discrepancy-evidence')
  @InMachineScope('shipmentDeclaration')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_MANAGE)
  async addDiscrepancyEvidence(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: unknown,
    @Req() request: FastifyRequest,
  ) {
    const { id } = parseBody(IdParam, params);
    const data = await readImageFile(
      request,
      this.config.constraint('SHIPMENT_EVIDENCE_VIDEO_MAX_BYTES'),
      {
        required: 'inv.shipmentEvidenceFileRequired',
        tooLarge: 'inv.shipmentEvidenceTooLarge',
      },
    );
    return this.evidence.add(actor, id, data);
  }

  @Delete(':id/discrepancy-evidence/:evidenceId')
  @InMachineScope('shipmentDeclaration')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_MANAGE)
  removeDiscrepancyEvidence(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown) {
    const { id, evidenceId } = parseBody(
      z.object({ id: z.string().uuid(), evidenceId: z.string().uuid() }),
      params,
    );
    return this.evidence.remove(actor, id, evidenceId);
  }

  @Post(':id/receive')
  @InMachineScope('shipmentDeclaration')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_MANAGE)
  receive(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    return this.inv.receiveShipment(
      actor,
      parseBody(IdParam, params).id,
      parseBody(ShipmentReceiveBody, body),
    );
  }

  /** Nhân sự kho từ chối khai báo gửi hàng kèm lý do bắt buộc. */
  @Post(':id/reject')
  @InMachineScope('shipmentDeclaration')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_MANAGE)
  reject(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown, @Body() body: unknown) {
    const { reason } = parseBody(AuthenticityRejectBody, body ?? {});
    return this.inv.rejectShipment(actor, parseBody(IdParam, params).id, reason);
  }
}

@Controller('inventory-batches')
export class InventoryBatchesController {
  constructor(@Inject(InvService) private readonly inv: InvService) {}

  /** FR-INV-01, 21, 34 */
  @Get()
  async list(
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
    @Query() rawQuery: unknown,
  ) {
    const query = parseBody(BatchQuery, rawQuery);
    const { items, total } = await this.inv.listBatches(scope, { ...query, machineScope });
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }

  /** FR-INV-01 */
  @Post()
  @InMachineScope('brand', 'brandId', 'body')
  @RequirePermissions(INVENTORY_MANAGE)
  create(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.inv.createBatch(actor, parseBody(BatchCreateBody, body));
  }

  /** FR-INV-33 */
  @Post(':id/authenticity-documents')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_DECLARE)
  submitAuthenticity(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    return this.inv.submitAuthenticity(
      actor,
      scope,
      parseBody(IdParam, params).id,
      parseBody(AuthenticitySubmitBody, body),
    );
  }

  /** FR-INV-34 AC1 */
  @Post(':id/approve-authenticity')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_VERIFY)
  approve(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown) {
    return this.inv.approveAuthenticity(actor, parseBody(IdParam, params).id);
  }

  /** FR-INV-34 AC2, AC3 */
  @Post(':id/reject-authenticity')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_VERIFY)
  reject(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown, @Body() body: unknown) {
    const { reason } = parseBody(AuthenticityRejectBody, body ?? {});
    return this.inv.rejectAuthenticity(actor, parseBody(IdParam, params).id, reason);
  }
}

@Controller('bottles')
export class BottlesController {
  constructor(
    @Inject(InvService) private readonly inv: InvService,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'constraint'>,
  ) {}

  /** FR-INV-04, 21 */
  @Get()
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
    @Query() rawQuery: unknown,
  ) {
    const query = parseBody(BottleQuery, rawQuery);
    // Mã tem chỉ trả cho Super Admin (ADR-0061) — service ẩn đối với Inventory Staff.
    const { items, total } = await this.inv.listBottles(scope, { ...query, machineScope }, actor);
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }

  /** FR-INV-02, 03, 05 */
  @Post()
  @InMachineScope('inventoryBatch', 'batchId', 'body')
  @RequirePermissions(INVENTORY_MANAGE)
  register(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.inv.registerBottle(actor, parseBody(BottleCreateBody, body));
  }

  /**
   * FR-SLT-44, ADR-0018, ADR-0049: multipart gồm `payload` (JSON `BottleDamageReport`) và 1 tới
   * `SHIPMENT_PHOTO_MAX_PER_KIND` ảnh hư hỏng ở `photos`.
   */
  @Post(':id/mark-damaged')
  @InMachineScope('bottle')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_ADJUST)
  @RequireReauth()
  async markDamaged(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: unknown,
    @Req() request: FastifyRequest,
  ) {
    const { id } = parseBody(IdParam, params);
    const { fields, files } = await readImageForm(request, {
      fileField: 'photos',
      maxFiles: this.config.constraint('SHIPMENT_PHOTO_MAX_PER_KIND'),
      maxBytes: this.config.constraint('SHIPMENT_PHOTO_MAX_BYTES'),
      messages: {
        required: 'inv.damagePhotoRequired',
        tooLarge: 'inv.shipmentPhotoTooLarge',
        tooMany: 'inv.damagePhotoLimit',
      },
    });
    let payload: unknown;
    try {
      payload = JSON.parse(fields['payload'] ?? '');
    } catch {
      payload = undefined;
    }
    const { reason } = parseBody(BottleDamageBody, payload);
    return this.inv.markBottleDamaged(actor, id, reason, files);
  }

  /** FR-INV-17 */
  @Get(':id/history')
  @InMachineScope('bottle')
  async history(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Query() rawQuery: unknown,
  ) {
    const query = parseBody(BottleHistoryQuery, rawQuery);
    const { items, total } = await this.inv.getBottleHistory(
      actor,
      scope,
      parseBody(IdParam, params).id,
      query,
    );
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }
}

@Controller('refill-sessions')
export class RefillSessionsController {
  constructor(
    @Inject(InvService) private readonly inv: InvService,
    @Inject(RefillCompletionService) private readonly completion: RefillCompletionService,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'constraint'>,
  ) {}

  /** FR-INV-13: Brand Admin chỉ thấy phiếu trên slot mình thuê. */
  @Get()
  async list(
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
    @Query() rawQuery: unknown,
  ) {
    const query = parseBody(RefillQuery, rawQuery);
    const { items, total } = await this.inv.listRefillSessions(scope, { ...query, machineScope });
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }

  /** FR-INV-29, 30, 32 */
  @Post()
  @InMachineScope('slot', 'slotId', 'body')
  @RequirePermissions(INVENTORY_MANAGE)
  open(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.inv.openRefillSession(actor, parseBody(RefillOpenBody, body));
  }

  /** FR-INV-31, 35 */
  @Post(':id/close')
  @InMachineScope('refillSession')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_MANAGE)
  async close(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: unknown,
    @Req() request: FastifyRequest,
  ) {
    const id = parseBody(IdParam, params).id;
    const { fields, files } = await readImageForm(request, {
      fileField: 'photos',
      maxFiles: this.config.constraint('SHIPMENT_PHOTO_MAX_PER_KIND'),
      maxBytes: this.config.constraint('SHIPMENT_PHOTO_MAX_BYTES'),
      messages: {
        required: 'inv.refillPhotoRequired',
        tooLarge: 'inv.shipmentPhotoTooLarge',
        tooMany: 'inv.refillPhotoLimit',
      },
    });
    let payload: unknown;
    try {
      payload = JSON.parse(fields['payload'] ?? '');
    } catch {
      throw invalidField('payload', 'validation.required');
    }
    return this.completion.close(actor, id, parseBody(RefillCloseBody, payload), files);
  }

  /** ADR-0028 */
  @Post(':id/cancel')
  @InMachineScope('refillSession')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_MANAGE)
  cancel(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown, @Body() body: unknown) {
    return this.inv.cancelRefillSession(
      actor,
      parseBody(IdParam, params).id,
      parseBody(RefillCancelBody, body).reason,
    );
  }
}

@Controller('decant-sessions')
export class DecantSessionsController {
  constructor(
    @Inject(DecantService) private readonly decants: DecantService,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'constraint'>,
  ) {}

  /** FR-INV-40: Brand Admin chỉ thấy phiếu chiết hàng của mình, Inventory Staff không thấy mã tem. */
  @Get()
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
    @Query() rawQuery: unknown,
  ) {
    const query = parseBody(DecantQuery, rawQuery);
    const { items, total } = await this.decants.list(scope, { ...query, machineScope }, actor);
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }

  /**
   * FR-INV-40, ADR-0038 mục 5.2: multipart gồm `payload` (JSON) và 1 tới `SHIPMENT_PHOTO_MAX_PER_KIND`
   * ảnh ở `photos`.
   */
  @Post()
  @RequirePermissions(INVENTORY_MANAGE)
  async create(@CurrentUser() actor: AuthenticatedUser, @Req() request: FastifyRequest) {
    if (isInventoryStaff(actor)) {
      throw new AppError('FORBIDDEN_SCOPE', 'inv.decantDisabledForInventory');
    }
    const { fields, files } = await readImageForm(request, {
      fileField: 'photos',
      maxFiles: this.config.constraint('SHIPMENT_PHOTO_MAX_PER_KIND'),
      maxBytes: this.config.constraint('SHIPMENT_PHOTO_MAX_BYTES'),
      messages: {
        required: 'inv.decantPhotoRequired',
        tooLarge: 'inv.shipmentPhotoTooLarge',
        tooMany: 'inv.decantPhotoLimit',
      },
    });
    let payload: unknown;
    try {
      payload = JSON.parse(fields['payload'] ?? '');
    } catch {
      payload = undefined;
    }
    return this.decants.create(actor, parseBody(DecantCreateBody, payload), files);
  }

  @Get(':id')
  @InMachineScope('decantSession')
  get(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    return this.decants.get(actor, scope, parseBody(IdParam, params).id);
  }

  /** FR-INV-40 AC8, ADR-0041: hủy phiếu chiết nhập sai — xác thực lại như điều chỉnh tồn kho. */
  @Post(':id/cancel')
  @InMachineScope('decantSession')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_MANAGE)
  @RequireReauth()
  cancel(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown, @Body() body: unknown) {
    return this.decants.cancel(
      actor,
      parseBody(IdParam, params).id,
      parseBody(DecantCancelBody, body).reason,
    );
  }

  /** ADR-0038 mục 5.3: in hoặc in lại tem niêm phong. */
  @Get(':id/seal-labels')
  @InMachineScope('decantSession')
  @RequirePermissions(INVENTORY_MANAGE)
  sealLabels(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    return this.decants.sealLabels(actor, scope, parseBody(IdParam, params).id);
  }
}

const EmptyIssueQuery = z.object({
  ...Page,
  status: z.enum(['REQUESTED', 'ISSUED', 'RECEIVED', 'DISCREPANCY', 'CANCELLED']).optional(),
});

const EmptyIssueCreateBody = z.object({
  brandId: z.string().uuid().optional(),
  plannedVolumeMl: z.number().positive().max(1_000_000).optional(),
  quantity: z.number().int().min(1).optional(),
  shippingAddress: z.string().trim().max(500).optional(),
  useProfileAddress: z.boolean().optional(),
  notes: z.string().max(2000).optional(),
});

const EmptyIssueConfirmBody = z.object({
  issuedQuantity: z.number().int().min(1).optional(),
  notes: z.string().max(2000).optional(),
});

const EmptyIssueReceiptBody = z.object({
  receivedQuantity: z.number().int().min(0),
  discrepancyNotes: z.string().max(2000).optional(),
});

/** ADR-0061: quy trình cấp chai nền tảng rỗng cho thương hiệu tự chiết. */
@Controller('empty-bottle-issues')
export class EmptyBottleIssuesController {
  constructor(
    @Inject(EmptyBottleService) private readonly emptyBottles: EmptyBottleService,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'constraint'>,
  ) {}

  @Get()
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
    @Query() rawQuery: unknown,
  ) {
    const query = parseBody(EmptyIssueQuery, rawQuery);
    const { items, total } = await this.emptyBottles.list(scope, { ...query, machineScope }, actor);
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }

  @Post()
  @InMachineScope('brand', 'brandId', 'body')
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Body() body: unknown,
  ) {
    return this.emptyBottles.create(actor, scope, parseBody(EmptyIssueCreateBody, body));
  }

  @Post(':id/packing-photos')
  @InMachineScope('emptyBottleIssue')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_MANAGE)
  async addPackingPhoto(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: unknown,
    @Req() request: FastifyRequest,
  ) {
    const { id } = parseBody(IdParam, params);
    const data = await readImageFile(request, this.config.constraint('SHIPMENT_PHOTO_MAX_BYTES'), {
      required: 'inv.shipmentPhotoFileRequired',
      tooLarge: 'inv.shipmentPhotoTooLarge',
    });
    return this.emptyBottles.addPackingPhoto(actor, id, data);
  }

  @Post(':id/prepare-box-seal')
  @InMachineScope('emptyBottleIssue')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_MANAGE)
  prepareBoxSeal(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown) {
    return this.emptyBottles.prepareBoxSeal(actor, parseBody(IdParam, params).id);
  }

  @Post(':id/issue')
  @InMachineScope('emptyBottleIssue')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_MANAGE)
  issue(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown, @Body() body: unknown) {
    return this.emptyBottles.issue(
      actor,
      parseBody(IdParam, params).id,
      parseBody(EmptyIssueConfirmBody, body ?? {}),
    );
  }

  @Post(':id/unboxing-evidence')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_DECLARE)
  async addUnboxingEvidence(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Req() request: FastifyRequest,
  ) {
    const { id } = parseBody(IdParam, params);
    const data = await readImageFile(
      request,
      this.config.constraint('SHIPMENT_EVIDENCE_VIDEO_MAX_BYTES'),
      {
        required: 'inv.shipmentEvidenceFileRequired',
        tooLarge: 'inv.shipmentEvidenceTooLarge',
      },
    );
    return this.emptyBottles.addUnboxingEvidence(actor, scope, id, data);
  }

  @Delete(':id/unboxing-evidence/:evidenceId')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_DECLARE)
  removeUnboxingEvidence(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    const { id, evidenceId } = parseBody(
      z.object({ id: z.string().uuid(), evidenceId: z.string().uuid() }),
      params,
    );
    return this.emptyBottles.removeUnboxingEvidence(actor, scope, id, evidenceId);
  }

  @Post(':id/confirm-receipt')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_DECLARE)
  confirmReceipt(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    return this.emptyBottles.confirmReceipt(
      actor,
      scope,
      parseBody(IdParam, params).id,
      parseBody(EmptyIssueReceiptBody, body),
    );
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_DECLARE)
  cancel(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    return this.emptyBottles.cancel(actor, scope, parseBody(IdParam, params).id);
  }
}

/** openapi `RefillSessionCancel` — lý do rỗng sau khi cắt khoảng trắng bị service từ chối. */
const RefillCancelBody = z.object({ reason: z.string().max(2000) });

@Controller('refill-worklist')
export class RefillWorklistController {
  constructor(@Inject(InvService) private readonly inv: InvService) {}

  /** ADR-0026: việc cần nạp của Inventory Staff. */
  @Get()
  @RequirePermissions(INVENTORY_MANAGE)
  async list(
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
  ) {
    return { items: await this.inv.refillWorklist(scope, machineScope) };
  }
}

@Controller('slots')
export class SlotBottleController {
  constructor(@Inject(InvService) private readonly inv: InvService) {}

  /** FR-INV-15: Tháo chai khỏi slot về kho (ADR-0019, FR-MCH-17). */
  @Delete(':id/bottle')
  @InMachineScope('slot')
  @RequirePermissions(INVENTORY_MANAGE)
  removeBottle(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    const { notes } = parseBody(BottleRemovalBody, body ?? {});
    return this.inv.removeBottleFromSlot(actor, parseBody(IdParam, params).id, notes);
  }

  /** Thủ công nhắc Brand Admin gửi thêm nước hoa về kho cho slot. */
  @Post(':id/notify-restock')
  @InMachineScope('slot')
  @RequirePermissions(INVENTORY_MANAGE)
  @HttpCode(200)
  notifyRestock(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown) {
    return this.inv.notifySlotRestock(actor, parseBody(IdParam, params).id);
  }
}

@Controller('inventory-adjustments')
export class InventoryAdjustmentsController {
  constructor(@Inject(InvService) private readonly inv: InvService) {}

  /** FR-INV-16: Điều chỉnh tồn kho kèm lý do bắt buộc (FR-AUTH-09). */
  @Post()
  @InMachineScope('slot', 'slotId', 'body')
  @InMachineScope('bottle', 'bottleId', 'body')
  @RequirePermissions(INVENTORY_ADJUST)
  @RequireReauth()
  create(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.inv.createAdjustment(actor, parseBody(AdjustmentCreateBody, body));
  }
}
