/**
 * Cửa vào HTTP của các lần máy ngừng bán — `/machine-outages` (tag SLT, FR-SLT-57, 58). Chỉ Platform
 * Super Admin; service kiểm lại vai trò.
 */

import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../shared/http/validation.js';
import {
  CurrentUser,
  RequirePermissions,
  RequireReauth,
  type AuthenticatedUser,
} from '../auth/index.js';
import { CATALOG_MANAGE } from './catalog.service.js';
import { OutageService } from './outage.service.js';

const IdParam = z.object({ id: z.string().uuid() });

const ListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
  machineId: z.string().uuid().optional(),
});

/** openapi `MachineOutageApprove`, `MachineOutageReject`. */
const ApproveBody = z.object({ note: z.string().trim().min(1).max(1000).optional() });
const RejectBody = z.object({ reason: z.string().trim().min(1).max(1000) });

@Controller('machine-outages')
export class MachineOutagesController {
  constructor(@Inject(OutageService) private readonly service: OutageService) {}

  @Get()
  @RequirePermissions(CATALOG_MANAGE)
  async list(@CurrentUser() actor: AuthenticatedUser, @Query() rawQuery: unknown) {
    const query = parseBody(ListQuery, rawQuery);
    const { items, total } = await this.service.list(actor, query);
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }

  @Get(':id')
  @RequirePermissions(CATALOG_MANAGE)
  get(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown) {
    return this.service.get(actor, parseBody(IdParam, params).id);
  }

  /** Cộng ngày thuê cho thương hiệu — xác thực lại (FR-AUTH-09). */
  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermissions(CATALOG_MANAGE)
  @RequireReauth()
  approve(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    const { note } = parseBody(ApproveBody, body ?? {});
    return this.service.approve(actor, parseBody(IdParam, params).id, note ?? null);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermissions(CATALOG_MANAGE)
  reject(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown, @Body() body: unknown) {
    const { reason } = parseBody(RejectBody, body);
    return this.service.reject(actor, parseBody(IdParam, params).id, reason);
  }
}
