/**
 * Cửa vào HTTP của phiếu khiếu nại thương hiệu (ADR-0039, FR-BND-12..14). Đường dẫn và dữ liệu theo
 * spec/contracts/openapi.yaml, nhóm tag BND.
 *
 *   Brand Admin — `report.brand`, phạm vi thương hiệu qua `c.brand_id`.
 *   Nền tảng   — `brand.manage` (Super Admin), thấy và xử lý phiếu của mọi thương hiệu.
 */

import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../shared/http/validation.js';
import type { BrandScope } from '../../shared/scoping/index.js';
import {
  CurrentBrandScope,
  CurrentUser,
  RequireAnyPermission,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/index.js';
import { BrandComplaintService, COMPLAINT_HANDLER_PERMISSION } from './complaint.service.js';

const REPORT_BRAND = 'report.brand';

const CATEGORIES = [
  'SLOT_RENTAL',
  'MACHINE',
  'INVENTORY',
  'ORDER',
  'PAYOUT',
  'ACCOUNT',
  'OTHER',
] as const;
const STATUSES = ['OPEN', 'ANSWERED', 'CLOSED'] as const;

const IdParam = z.object({ id: z.string().uuid() });

const ListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  status: z.enum(STATUSES).optional(),
  category: z.enum(CATEGORIES).optional(),
  brandId: z.string().uuid().optional(),
});

/** openapi `BrandComplaintCreate`. */
const CreateBody = z.object({
  category: z.enum(CATEGORIES),
  subject: z.string().trim().min(1).max(200),
  referenceText: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v ? v : undefined)),
  message: z.string().trim().min(1).max(4000),
});

/** openapi `BrandComplaintMessageCreate`. */
const MessageBody = z.object({ body: z.string().trim().min(1).max(4000) });

@Controller('brand-complaints')
export class BrandComplaintsController {
  constructor(@Inject(BrandComplaintService) private readonly service: BrandComplaintService) {}

  @Get()
  @RequireAnyPermission(REPORT_BRAND, COMPLAINT_HANDLER_PERMISSION)
  async list(@CurrentBrandScope() scope: BrandScope, @Query() rawQuery: unknown) {
    const query = parseBody(ListQuery, rawQuery);
    const { items, total } = await this.service.list(scope, query);
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }

  /** FR-BND-12: chỉ tài khoản thuộc thương hiệu; service trả FORBIDDEN_SCOPE cho tài khoản nền tảng. */
  @Post()
  @RequirePermissions(REPORT_BRAND)
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Body() body: unknown,
  ) {
    return this.service.create(actor, scope, parseBody(CreateBody, body));
  }

  @Get(':id')
  @RequireAnyPermission(REPORT_BRAND, COMPLAINT_HANDLER_PERMISSION)
  get(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    return this.service.get(actor, scope, parseBody(IdParam, params).id);
  }

  @Post(':id/messages')
  @HttpCode(200)
  @RequireAnyPermission(REPORT_BRAND, COMPLAINT_HANDLER_PERMISSION)
  reply(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    const { body: text } = parseBody(MessageBody, body);
    return this.service.reply(actor, scope, parseBody(IdParam, params).id, text);
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequireAnyPermission(REPORT_BRAND, COMPLAINT_HANDLER_PERMISSION)
  close(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    return this.service.close(actor, scope, parseBody(IdParam, params).id);
  }
}
