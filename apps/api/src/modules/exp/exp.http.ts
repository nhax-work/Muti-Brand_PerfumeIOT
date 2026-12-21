/**
 * Cửa vào HTTP cho module EXP (Trả hàng khi không gia hạn) — FR-EXP-26, FR-EXP-27, FR-EXP-28.
 */

import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import { readImageFile } from '../../shared/http/multipart.js';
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
import {
  ExpService,
  type BottleReturn,
  type BottleReturnCreate,
  type BottleReturnHandover,
} from './exp.service.js';
import { ReturnShipmentService } from './return-shipment.service.js';

const INVENTORY_MANAGE = 'inventory.manage';
const REVENUE_MANAGE = 'revenue.manage';

const IdParam = z.object({ id: z.string().uuid() });

const ListReturnsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  open: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  brandId: z.string().uuid().optional(),
});

const BottleReturnCreateBody = z.object({
  slotRentalId: z.string().uuid(),
  bottles: z
    .array(
      z.object({
        bottleId: z.string().uuid(),
      }),
    )
    .min(1),
});

const BottleReturnHandoverBody = z.object({
  recipientName: z.string().trim().min(1).max(255),
  handedOverAt: z.string().datetime().optional(),
  trackingNumber: z.string().trim().max(100).optional(),
});

/** openapi `BottleReturnDamageReportCreate`. Link được service kiểm (chỉ https, không kèm đăng nhập). */
const DamageReportBody = z.object({
  bottleId: z.string().uuid(),
  description: z.string().trim().min(1).max(2000),
  evidenceUrl: z.string().trim().min(1).max(2048),
});

/** openapi `ReturnDamageApprove`, `ReturnDamageReject`. */
const DamageApproveBody = z.object({ note: z.string().trim().min(1).max(1000).optional() });
const DamageRejectBody = z.object({ reason: z.string().trim().min(1).max(1000) });

@Controller('bottle-returns')
export class ExpHttp {
  constructor(
    @Inject(ExpService) private readonly expService: ExpService,
    @Inject(ReturnShipmentService) private readonly shipments: ReturnShipmentService,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'constraint'>,
  ) {}

  /**
   * GET /bottle-returns: Danh sách phiếu trả hàng (hỗ trợ Brand Admin lọc theo brandId).
   */
  @Get()
  async listBottleReturns(
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
    @Query() rawQuery: unknown,
  ): Promise<{ items: BottleReturn[]; meta: { page: number; pageSize: number; total: number } }> {
    const query = ListReturnsQuery.parse(rawQuery);
    const { items, total } = await this.expService.listBottleReturns(scope, {
      ...query,
      machineScope,
    });
    return {
      items,
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
      },
    };
  }

  /**
   * POST /bottle-returns: Tháo chai & Lập phiếu trả hàng (FR-EXP-26).
   */
  @Post()
  @RequirePermissions(INVENTORY_MANAGE)
  @InMachineScope('slotRental', 'slotRentalId', 'body')
  async createBottleReturn(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() rawBody: unknown,
  ): Promise<BottleReturn> {
    const input = parseBody(BottleReturnCreateBody, rawBody) as BottleReturnCreate;
    return this.expService.createBottleReturn(actor, input);
  }

  @Get('candidates')
  @RequirePermissions(INVENTORY_MANAGE)
  async listReturnCandidates(
    @CurrentMachineScope() machineScope: MachineScope,
    @Query() rawQuery: unknown,
  ) {
    const query = parseBody(
      z.object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(20),
        q: z.string().trim().max(100).optional(),
      }),
      rawQuery,
    );
    const { items, total } = await this.expService.listReturnCandidates({ ...query, machineScope });
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }

  /**
   * GET /bottle-returns/:id: Chi tiết phiếu trả hàng.
   */
  @Get(':id')
  @InMachineScope('bottleReturn')
  async getBottleReturn(
    @CurrentBrandScope() scope: BrandScope,
    @Param() rawParam: unknown,
  ): Promise<BottleReturn> {
    const { id } = IdParam.parse(rawParam);
    return this.expService.getBottleReturn(scope, id);
  }

  /**
   * POST /bottle-returns/:id/handover: Bàn giao hàng trả về (FR-EXP-27).
   */
  @Post(':id/handover')
  @InMachineScope('bottleReturn')
  // openapi.yaml trả 200 — NestJS mặc định 201 cho POST.
  @HttpCode(200)
  @RequirePermissions(INVENTORY_MANAGE)
  async handOverBottleReturn(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() rawParam: unknown,
    @Body() rawBody: unknown,
  ): Promise<BottleReturn> {
    const { id } = IdParam.parse(rawParam);
    const input = parseBody(BottleReturnHandoverBody, rawBody) as BottleReturnHandover;
    return this.expService.handOverBottleReturn(actor, id, input);
  }

  /** FR-EXP-29: ảnh đóng gói trước khi bàn giao (multipart, trường `file`). */
  @Post(':id/packing-photos')
  @InMachineScope('bottleReturn')
  @HttpCode(200)
  @RequirePermissions(INVENTORY_MANAGE)
  async addPackingPhoto(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() rawParam: unknown,
    @Req() request: FastifyRequest,
  ): Promise<BottleReturn> {
    const { id } = parseBody(IdParam, rawParam);
    const data = await readImageFile(request, this.config.constraint('SHIPMENT_PHOTO_MAX_BYTES'), {
      required: 'exp.packingPhotoFileRequired',
      tooLarge: 'exp.packingPhotoTooLarge',
    });
    return this.shipments.addPackingPhoto(actor, id, data);
  }

  /** FR-EXP-30: Brand Admin xác nhận đã nhận hàng. */
  @Post(':id/receive')
  @InMachineScope('bottleReturn')
  @HttpCode(200)
  receive(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() rawParam: unknown,
  ): Promise<BottleReturn> {
    return this.shipments.confirmReceived(actor, scope, parseBody(IdParam, rawParam).id);
  }

  /** FR-EXP-31: báo cáo hỏng của phiếu. */
  @Get(':id/damage-reports')
  @InMachineScope('bottleReturn')
  async listDamageReports(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() rawParam: unknown,
  ) {
    const { id } = parseBody(IdParam, rawParam);
    return { items: await this.shipments.listReports(actor, scope, id) };
  }

  /** FR-EXP-31: Brand Admin báo một chai hỏng khi vận chuyển. */
  @Post(':id/damage-reports')
  @InMachineScope('bottleReturn')
  @HttpCode(201)
  createDamageReport(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() rawParam: unknown,
    @Body() rawBody: unknown,
  ) {
    const { id } = parseBody(IdParam, rawParam);
    return this.shipments.report(actor, scope, id, parseBody(DamageReportBody, rawBody));
  }
}

/** FR-EXP-31: Super Admin duyệt hoặc từ chối — nhóm thao tác tiền, xác thực lại (FR-AUTH-09). */
@Controller('bottle-return-damage-reports')
export class ReturnDamageReportsController {
  constructor(@Inject(ReturnShipmentService) private readonly shipments: ReturnShipmentService) {}

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermissions(REVENUE_MANAGE)
  @RequireReauth()
  approve(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() rawParam: unknown,
    @Body() rawBody: unknown,
  ) {
    const { note } = parseBody(DamageApproveBody, rawBody ?? {});
    return this.shipments.approve(actor, parseBody(IdParam, rawParam).id, note ?? null);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermissions(REVENUE_MANAGE)
  @RequireReauth()
  reject(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() rawParam: unknown,
    @Body() rawBody: unknown,
  ) {
    const { reason } = parseBody(DamageRejectBody, rawBody);
    return this.shipments.reject(actor, parseBody(IdParam, rawParam).id, reason);
  }
}
