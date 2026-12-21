/**
 * Cửa vào HTTP của phiếu khiếu nại hoàn tiền (ADR-0012). Đường dẫn và dữ liệu theo
 * spec/contracts/openapi.yaml, tag ORD.
 *
 *   /public/refund-claims — @Public: khách mở từ QR sự cố, không đăng nhập; tra cứu bằng mã
 *                            khiếu nại (ADR-0031).
 *   /public/manual-refund-claims — @Public: form không cần mã, khi máy mất điện (ADR-0052).
 *   /refund-claims/*       — quyền `order.refund` (Operations Staff, Super Admin). Xem tài khoản và
 *                            ghi nhận hoàn tiền cần xác thực lại (FR-AUTH-09).
 */

import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { originOf } from '../../../shared/http/request-origin.js';
import { parseBody } from '../../../shared/http/validation.js';
import {
  CurrentUser,
  InMachineScope,
  Public,
  RequirePermissions,
  RequireReauth,
  type AuthenticatedUser,
} from '../../auth/index.js';
import { RefundClaimsService } from './refund-claims.service.js';

type HttpRequest = Parameters<typeof originOf>[0];

/** Phần chung của hai cách gửi phiếu: khách là ai, nhận tiền vào đâu. */
const ClaimantFields = {
  // ADR-0031: email bắt buộc — mã khiếu nại và kết quả gửi về đây (FR-ORD-37).
  contact: z.string().trim().min(5).max(200).email(),
  locale: z.enum(['vi', 'en']).optional(),
  refundAccount: z.object({
    bankBin: z.string().regex(/^[0-9]{6}$/),
    accountNumber: z.string().regex(/^[0-9]{6,19}$/),
    accountName: z.string().trim().min(1).max(100),
  }),
  consent: z.literal(true),
};

/** openapi `RefundClaimCreate`. */
const ClaimCreateBody = z.object({
  orderId: z.string().uuid(),
  claimToken: z.string().min(1).max(200),
  ...ClaimantFields,
});

/** openapi `ManualRefundClaimCreate` (ADR-0052). */
const ManualClaimBody = z.object({
  machineSerial: z.string().trim().min(1).max(100),
  incident: z.enum(['POWER_LOSS', 'SCREEN_FROZEN', 'NO_SPRAY', 'OTHER']),
  paidAt: z.string().datetime({ offset: true }),
  amount: z.string().regex(/^[1-9][0-9]{0,8}$/),
  transferContent: z.string().trim().min(1).max(200),
  product: z.string().trim().max(150).optional(),
  description: z.string().trim().max(1000).optional(),
  ...ClaimantFields,
});

const ListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  status: z.enum(['OPEN', 'REFUNDED', 'REJECTED', 'EXPIRED']).optional(),
  assignedToMe: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  code: z.string().max(20).optional(),
});

const IdParam = z.object({ id: z.string().uuid() });
const CodeParam = z.object({ code: z.string().min(1).max(20) });
const LinkOrderBody = z.object({ orderId: z.string().uuid() });
const AssignBody = z.object({ assigneeId: z.string().uuid() });
const PayoutBody = z.object({
  payoutReference: z.string().trim().min(1).max(100),
  note: z.string().max(1000).optional(),
});
const RejectBody = z.object({ reason: z.string().trim().min(1).max(1000) });

@Controller('public/refund-claims')
@Public()
export class PublicRefundClaimsController {
  constructor(@Inject(RefundClaimsService) private readonly claims: RefundClaimsService) {}

  /** FR-ORD-29 — 201 mặc định của @Post. */
  @Post()
  submit(@Body() body: unknown, @Req() request: HttpRequest) {
    const { consent: _consent, ...input } = parseBody(ClaimCreateBody, body);
    return this.claims.submit(input, originOf(request));
  }

  /** FR-ORD-36. */
  @Get(':code')
  track(@Param() params: unknown, @Req() request: HttpRequest) {
    return this.claims.track(parseBody(CodeParam, params).code, originOf(request));
  }
}

@Controller('public/manual-refund-claims')
@Public()
export class PublicManualRefundClaimsController {
  constructor(@Inject(RefundClaimsService) private readonly claims: RefundClaimsService) {}

  /** FR-ORD-41. */
  @Post()
  submit(@Body() body: unknown, @Req() request: HttpRequest) {
    const { consent: _consent, paidAt, ...input } = parseBody(ManualClaimBody, body);
    return this.claims.submitManual({ ...input, paidAt: new Date(paidAt) }, originOf(request));
  }
}

@Controller('refund-claims')
@RequirePermissions('order.refund')
export class RefundClaimsController {
  constructor(@Inject(RefundClaimsService) private readonly claims: RefundClaimsService) {}

  @Get()
  async list(@CurrentUser() actor: AuthenticatedUser, @Query() rawQuery: unknown) {
    const query = parseBody(ListQuery, rawQuery);
    const { items, total } = await this.claims.list(actor, query);
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }

  @Get(':id')
  @InMachineScope('refundClaim')
  get(@Param() params: unknown) {
    return this.claims.get(parseBody(IdParam, params).id);
  }

  @Post(':id/assign')
  @InMachineScope('refundClaim')
  @HttpCode(200)
  assign(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown, @Body() body: unknown) {
    const { id } = parseBody(IdParam, params);
    return this.claims.assign(actor, id, parseBody(AssignBody, body).assigneeId);
  }

  /** FR-ORD-42. */
  @Get(':id/declaration')
  @InMachineScope('refundClaim')
  declaration(@Param() params: unknown) {
    return this.claims.declaration(parseBody(IdParam, params).id);
  }

  /** FR-ORD-42. */
  @Post(':id/link-order')
  @InMachineScope('refundClaim')
  @InMachineScope('order', 'orderId', 'body')
  @HttpCode(200)
  linkOrder(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    return this.claims.linkOrder(actor, id, parseBody(LinkOrderBody, body).orderId);
  }

  /** FR-ORD-30. */
  @Get(':id/refund-account')
  @InMachineScope('refundClaim')
  @RequireReauth()
  account(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: unknown,
    @Req() request: HttpRequest,
  ) {
    return this.claims.viewAccount(actor, parseBody(IdParam, params).id, originOf(request));
  }

  /** FR-ORD-20. */
  @Post(':id/refund')
  @InMachineScope('refundClaim')
  @HttpCode(200)
  @RequireReauth()
  refund(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown, @Body() body: unknown) {
    const { id } = parseBody(IdParam, params);
    return this.claims.recordPayout(actor, id, parseBody(PayoutBody, body));
  }

  @Post(':id/reject')
  @InMachineScope('refundClaim')
  @HttpCode(200)
  reject(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown, @Body() body: unknown) {
    const { id } = parseBody(IdParam, params);
    return this.claims.reject(actor, id, parseBody(RejectBody, body).reason);
  }
}
