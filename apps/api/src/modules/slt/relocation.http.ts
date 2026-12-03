/**
 * Cửa vào HTTP của việc gỡ máy giữa kỳ thuê (tag SLT, FR-SLT-59 ÷ 61).
 *
 *   Báo gỡ, hoàn tiền — Platform Super Admin, xác thực lại.
 *   Xem — Super Admin thấy tất cả, Brand Admin chỉ thấy của mình.
 *   Chọn — Brand Admin của hóa đơn.
 */

import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../shared/http/validation.js';
import type { BrandScope } from '../../shared/scoping/index.js';
import {
  CurrentBrandScope,
  CurrentUser,
  RequirePermissions,
  RequireReauth,
  type AuthenticatedUser,
} from '../auth/index.js';
import { CATALOG_MANAGE } from './catalog.service.js';
import { RelocationService } from './relocation.service.js';

const REVENUE_MANAGE = 'revenue.manage';

const IdParam = z.object({ id: z.string().uuid() });

const ListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  status: z.enum(['PENDING', 'RELOCATED', 'REFUND_PENDING', 'REFUNDED']).optional(),
  machineId: z.string().uuid().optional(),
  slotRentalId: z.string().uuid().optional(),
});

/** openapi `MachineDecommission`. */
const DecommissionBody = z.object({
  reason: z.enum(['MACHINE_REMOVED', 'LOCATION_CLOSED']),
  note: z.string().trim().min(1).max(1000),
  approveOngoingOutage: z.boolean().optional(),
});

/** openapi `RentalRelocationChoice`. Trường nào bắt buộc theo lựa chọn thì service kiểm. */
const ChoiceBody = z.object({
  choice: z.enum(['RELOCATE', 'REFUND']),
  toSlotId: z.string().uuid().optional(),
  returnMethod: z.enum(['WAREHOUSE_PICKUP', 'SHIP_TO_BRAND']).optional(),
  shippingAddress: z.string().trim().max(500).optional(),
});

/** openapi `RentalRelocationRefund`. */
const RefundBody = z.object({ refundReference: z.string().trim().min(1).max(100) });

@Controller('machines')
export class MachineDecommissionController {
  constructor(@Inject(RelocationService) private readonly service: RelocationService) {}

  @Post(':id/decommission')
  @HttpCode(200)
  @RequirePermissions(CATALOG_MANAGE)
  @RequireReauth()
  decommission(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    const input = parseBody(DecommissionBody, body);
    return this.service.decommission(actor, parseBody(IdParam, params).id, input);
  }
}

@Controller('rental-relocations')
export class RentalRelocationsController {
  constructor(@Inject(RelocationService) private readonly service: RelocationService) {}

  @Get()
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Query() rawQuery: unknown,
  ) {
    const query = parseBody(ListQuery, rawQuery);
    const { items, total } = await this.service.list(actor, scope, query);
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }

  @Get(':id')
  get(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    return this.service.get(actor, scope, parseBody(IdParam, params).id);
  }

  @Post(':id/choose')
  @HttpCode(200)
  choose(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    const input = parseBody(ChoiceBody, body);
    return this.service.choose(actor, scope, parseBody(IdParam, params).id, input);
  }

  /** Thao tác chuyển tiền — xác thực lại (FR-AUTH-09). */
  @Post(':id/refund')
  @HttpCode(200)
  @RequirePermissions(REVENUE_MANAGE)
  @RequireReauth()
  refund(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown, @Body() body: unknown) {
    const { refundReference } = parseBody(RefundBody, body);
    return this.service.refund(actor, parseBody(IdParam, params).id, refundReference);
  }
}
