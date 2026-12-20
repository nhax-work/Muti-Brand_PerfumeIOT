/**
 * Cửa vào HTTP đọc hóa đơn thuê slot (FR-SLT-15, FR-SLT-41). Đường dẫn và tham số theo
 * spec/contracts/openapi.yaml (`listSlotRentals`, `getSlotRental`).
 *
 * Không gắn quyền riêng: Brand Admin xem hóa đơn của mình, tài khoản nền tảng xem tất cả — phân biệt
 * bằng phạm vi thương hiệu (`@CurrentBrandScope`), không bằng quyền.
 *
 * KHÔNG có `POST /slot-rentals` (FR-SLT-01 bãi bỏ, ADR-0006) hay đường kích hoạt tay: hóa đơn sinh
 * từ `POST /rental-checkouts` và kích hoạt khi lắp chai đầu tiên (FR-SLT-24) hoặc job FR-SLT-42.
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
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { z } from 'zod';
import { originOf } from '../../shared/http/request-origin.js';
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
import { SltService } from './slt.service.js';

type HttpRequest = Parameters<typeof originOf>[0];

const RENTAL_STATUSES = [
  'DRAFT',
  'ACTIVE',
  'EXPIRING',
  'GRACE',
  'RENEWED',
  'LIQUIDATED',
  'CLOSED',
  'TERMINATED',
  'CANCELLED',
] as const;

const RENTAL_STAGES = [
  'AWAITING_PAYMENT',
  'AWAITING_STOCK',
  'ACTIVE',
  'EXPIRING',
  'GRACE',
  'LIQUIDATED',
  'ENDED',
  'CANCELLED',
] as const;

const ListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  status: z.enum(RENTAL_STATUSES).optional(),
  stage: z.enum(RENTAL_STAGES).optional(),
  machineId: z.string().uuid().optional(),
});

const IdParam = z.object({ id: z.string().uuid() });

const CheckoutItem = z.object({
  slotId: z.string().uuid(),
  rentalPackageId: z.string().uuid(),
  storagePlanId: z.string().uuid(),
});

const CreateCheckoutBody = z.object({
  items: z.array(CheckoutItem).min(1),
});

const ProductAssignBody = z.object({
  fragranceProductId: z.string().uuid(),
});

const PriceUpdateBody = z.object({
  pricePerSpray: z.string().min(1),
});

const SlotSwapBody = z.object({
  targetSlotId: z.string().uuid(),
});

const NonRenewalBody = z.object({
  returnMethod: z.enum(['WAREHOUSE_PICKUP', 'SHIP_TO_BRAND'] as const),
});

const RenewRentalBody = z.object({
  rentalPackageId: z.string().uuid(),
  storagePlanId: z.string().uuid(),
});

const GracePeriodBody = z.object({
  graceEndsAt: z.string().datetime({ offset: true }).or(z.string().datetime()),
});

/** openapi.yaml: AgreementAccept. */
const AgreementAcceptBody = z.object({ contentHash: z.string().regex(/^[0-9a-f]{64}$/) });

interface StatusReply {
  status(code: number): unknown;
}

@Controller('slot-rentals')
export class SltController {
  constructor(@Inject(SltService) private readonly service: SltService) {}

  @Get()
  async list(@CurrentBrandScope() scope: BrandScope, @Query() rawQuery: unknown) {
    const query = parseBody(ListQuery, rawQuery);
    const { items, total } = await this.service.list(scope, query);
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }

  @Get(':id')
  get(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    return this.service.get(actor, scope, id);
  }

  @Get(':id/invoice')
  getInvoice(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    return this.service.getInvoice(actor, scope, id);
  }

  @Get(':id/product-periods')
  listProductPeriods(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    return this.service.listProductPeriods(actor, scope, id);
  }

  @Put(':id/product')
  assignProduct(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    const { fragranceProductId } = parseBody(ProductAssignBody, body);
    return this.service.assignProduct(actor, scope, id, fragranceProductId);
  }

  @Put(':id/price')
  setPricePerSpray(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    const { pricePerSpray } = parseBody(PriceUpdateBody, body);
    return this.service.setPricePerSpray(actor, scope, id, pricePerSpray);
  }

  /** FR-SLT-55 (ADR-0014): Đổi hóa đơn sang slot khác cùng máy khi mua nhầm. */
  @Post(':id/swap-slot')
  @HttpCode(200)
  swapSlot(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    const { targetSlotId } = parseBody(SlotSwapBody, body);
    return this.service.swapSlot(actor, scope, id, targetSlotId);
  }

  /** FR-EXP-23, FR-EXP-25 (ADR-0014): Báo không gia hạn, lấy hàng về trước endsAt. */
  @Post(':id/non-renewal')
  @HttpCode(200)
  requestNonRenewal(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    const { returnMethod } = parseBody(NonRenewalBody, body);
    return this.service.requestNonRenewal(actor, scope, id, returnMethod);
  }

  /** FR-EXP-24 (ADR-0014): Rút lại việc báo không gia hạn trước endsAt. */
  @Delete(':id/non-renewal')
  @HttpCode(200)
  withdrawNonRenewal(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    return this.service.withdrawNonRenewal(actor, scope, id);
  }

  /** FR-SLT-12, FR-EXP-12, FR-EXP-13: Brand Admin mua gói mới gia hạn cho slot đang EXPIRING/GRACE. */
  @Post(':id/renew')
  @HttpCode(201)
  renew(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    const parsed = parseBody(RenewRentalBody, body);
    return this.service.renew(actor, scope, id, parsed);
  }

  /** FR-EXP-07: Platform Super Admin ấn định ngày kết thúc ân hạn. */
  @Put(':id/grace-period')
  @HttpCode(200)
  setGracePeriod(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Body() body: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    const { graceEndsAt } = parseBody(GracePeriodBody, body);
    return this.service.setGracePeriod(actor, scope, id, new Date(graceEndsAt));
  }

  /** FR-EXP-14, FR-EXP-15, FR-EXP-16: Platform Super Admin thanh lý hóa đơn (chuyển quyền chai sang PLATFORM). */
  @Post(':id/liquidate')
  @RequireReauth()
  @HttpCode(200)
  liquidate(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    return this.service.liquidate(actor, scope, id);
  }

  /** FR-SLT-14: Platform Super Admin đóng hóa đơn đã thanh lý và giải phóng slot. */
  @Post(':id/close')
  @HttpCode(200)
  close(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    return this.service.close(actor, scope, id);
  }
}

@Controller('rental-checkouts')
export class RentalCheckoutsController {
  constructor(@Inject(SltService) private readonly service: SltService) {}

  @Post()
  createCheckout(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Body() body: unknown,
  ) {
    const parsed = parseBody(CreateCheckoutBody, body);
    return this.service.createCheckout(actor, scope, parsed);
  }

  @Get(':id')
  getCheckout(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    return this.service.getCheckout(actor, scope, id);
  }

  // Contract trả 200 (không phải 201 mặc định của @Post): bấm lại trả về chính Payment PENDING cũ
  // (FR-SLT-37 AC2), không phải lúc nào cũng tạo mới.
  @Post(':id/payments')
  @HttpCode(200)
  payCheckout(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    return this.service.payCheckout(actor, scope, id);
  }

  @Post(':id/cancel')
  cancelCheckout(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    return this.service.cancelCheckout(actor, scope, id);
  }

  /** FR-SLT-50 (ADR-0013): Lấy phụ lục của phiên thanh toán. */
  @Get(':id/annex')
  getCheckoutAnnex(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    return this.service.getCheckoutAnnex(actor, scope, id);
  }

  /**
   * FR-SLT-50 (ADR-0013): Brand Admin đồng ý phụ lục trước khi thanh toán.
   * 201 khi ghi nhận mới, 200 khi đã đồng ý từ trước.
   */
  @Post(':id/annex/accept')
  async acceptCheckoutAnnex(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Body() body: unknown,
    @Req() request: HttpRequest,
    @Res({ passthrough: true }) reply: StatusReply,
  ) {
    const { id } = parseBody(IdParam, params);
    const { contentHash } = parseBody(AgreementAcceptBody, body);
    const { created, body: acceptance } = await this.service.acceptCheckoutAnnex(
      actor,
      scope,
      id,
      { contentHash },
      originOf(request),
    );
    reply.status(created ? 201 : 200);
    return acceptance;
  }
}

@Controller('slots')
export class SlotRentalQuoteController {
  constructor(@Inject(SltService) private readonly service: SltService) {}

  @Get(':id/rental-quote')
  getQuote(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown) {
    const { id } = parseBody(IdParam, params);
    return this.service.getQuote(actor, id);
  }
}

const AgreementVersionParam = z.object({ version: z.string().min(1).max(20) });

/** openapi.yaml: AgreementVersionCreate (FR-SLT-48, ADR-0013). */
const AgreementVersionCreateBody = z.object({
  version: z.string().trim().min(1).max(20),
  title: z.string().trim().min(1).max(200),
  content: z.string().min(1),
});

@Controller('agreements')
export class AgreementsController {
  constructor(@Inject(SltService) private readonly service: SltService) {}

  /** FR-SLT-48 (ADR-0013): Super Admin liệt kê mọi phiên bản hợp đồng khung (nháp + đã công bố). */
  @Get()
  @RequirePermissions(CATALOG_MANAGE)
  listAgreements(@CurrentUser() actor: AuthenticatedUser) {
    return this.service.listAgreementVersions(actor);
  }

  /** FR-SLT-48 (ADR-0013): Super Admin soạn phiên bản hợp đồng khung mới (trạng thái nháp). */
  @Post()
  @HttpCode(201)
  @RequirePermissions(CATALOG_MANAGE)
  createAgreement(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: unknown,
    @Req() request: HttpRequest,
  ) {
    const input = parseBody(AgreementVersionCreateBody, body);
    return this.service.createAgreementVersion(actor, input, originOf(request));
  }

  /** FR-SLT-48, FR-SLT-49 (ADR-0013) */
  @Get('current')
  getCurrentAgreement(@CurrentBrandScope() scope: BrandScope) {
    return this.service.getCurrentAgreement(scope);
  }

  /**
   * FR-SLT-48 (ADR-0013): Super Admin công bố phiên bản hợp đồng khung làm bản hiện hành duy nhất.
   * Yêu cầu xác thực lại mật khẩu (FR-AUTH-09 AC4).
   */
  @Post(':version/publish')
  @HttpCode(200)
  @RequirePermissions(CATALOG_MANAGE)
  @RequireReauth()
  publishAgreement(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: unknown,
    @Req() request: HttpRequest,
  ) {
    const { version } = parseBody(AgreementVersionParam, params);
    return this.service.publishAgreementVersion(actor, version, originOf(request));
  }

  /** FR-SLT-49 (ADR-0013): 201 khi ghi nhận mới, 200 khi thương hiệu đã đồng ý từ trước. */
  @Post(':version/accept')
  async acceptAgreement(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param() params: unknown,
    @Body() body: unknown,
    @Req() request: HttpRequest,
    @Res({ passthrough: true }) reply: StatusReply,
  ) {
    const { version } = parseBody(AgreementVersionParam, params);
    const { contentHash } = parseBody(AgreementAcceptBody, body);
    const { created, body: acceptance } = await this.service.acceptAgreement(
      actor,
      scope,
      { version, contentHash },
      originOf(request),
    );
    reply.status(created ? 201 : 200);
    return acceptance;
  }
}
