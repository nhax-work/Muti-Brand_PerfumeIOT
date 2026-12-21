/**
 * Decorator cho controller của MỌI module. Đây là bề mặt mà các thành viên khác dùng hằng ngày.
 *
 * Mặc định mọi endpoint đều YÊU CẦU đăng nhập — guard được đăng ký toàn cục. Muốn mở endpoint cho
 * khách (kiosk, webhook) phải đánh dấu @Public() tường minh. Quên đánh dấu thì endpoint bị khóa,
 * chứ không bị mở: sai theo hướng an toàn.
 *
 *   @Get('orders')
 *   @RequirePermissions('report.brand')
 *   list(@CurrentUser() user: AuthenticatedUser, @CurrentBrandScope() scope: BrandScope) { ... }
 *
 *   @Post('orders/:id/refund')
 *   @RequirePermissions('order.refund')
 *   @RequireReauth()                       // FR-AUTH-09
 *   refund(...) { ... }
 */

import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import {
  resolveBrandScope,
  resolveMachineScope,
  type BrandScope,
  type MachineScope,
  type MachineScopedKind,
} from '../../shared/scoping/index.js';
import type { AuthenticatedUser } from './principal.loader.js';

export const IS_PUBLIC = 'scentstation:isPublic';
export const REQUIRED_PERMISSIONS = 'scentstation:requiredPermissions';
export const ANY_PERMISSIONS = 'scentstation:anyPermissions';
export const REQUIRES_REAUTH = 'scentstation:requiresReauth';
export const ALLOWS_PENDING_PASSWORD = 'scentstation:allowsPendingPassword';
export const MACHINE_SCOPED = 'scentstation:machineScoped';

/** Endpoint không cần đăng nhập: kiosk, webhook thanh toán, đăng nhập, làm mới token. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * Yêu cầu người dùng có ĐỦ mọi quyền liệt kê. Quyền là mã trong bảng `permissions`, không phải tên
 * vai trò — vai trò là dữ liệu, có thể đổi mà không đổi code (FR-AUTH-06).
 * Thiếu quyền trả 403 FORBIDDEN_SCOPE (FR-AUTH-08 AC3).
 */
export const RequirePermissions = (...codes: string[]) => SetMetadata(REQUIRED_PERMISSIONS, codes);

/**
 * Chỉ cần MỘT trong các quyền liệt kê. Dùng cho endpoint chỉ đọc mà nhiều vai trò cùng cần, mỗi vai
 * trò đi bằng quyền của mình (vd báo cáo tồn kho: Brand Admin qua report.brand, Inventory Staff qua
 * inventory.manage). Phạm vi dữ liệu vẫn do truy vấn quyết định, không do quyền nào được dùng.
 *
 * Gắn ở hàm xử lý thì THAY cho @RequirePermissions của controller — hàm đọc dùng chung không bị quyền
 * ghi của cả lớp chặn. @RequirePermissions gắn ở chính hàm đó vẫn được kiểm thêm.
 */
export const RequireAnyPermission = (...codes: string[]) => SetMetadata(ANY_PERMISSIONS, codes);

/**
 * Thao tác nhạy cảm cần header X-Reauth-Token lấy từ POST /auth/reauth (FR-AUTH-09).
 * Thiếu, sai hoặc hết hạn trả 403 REAUTH_REQUIRED.
 */
export const RequireReauth = () => SetMetadata(REQUIRES_REAUTH, true);

/**
 * Endpoint mà tài khoản INVITED (đang phải đổi mật khẩu tạm) vẫn được gọi.
 * CHỈ dùng cho /auth/me, /auth/logout, /auth/change-password (ADR-0004). Module nghiệp vụ không
 * bao giờ cần decorator này.
 */
export const AllowPendingPasswordChange = () => SetMetadata(ALLOWS_PENDING_PASSWORD, true);

/** Người dùng đã xác thực của yêu cầu hiện tại. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    if (!request.user) {
      // Chỉ xảy ra khi dùng decorator trên endpoint @Public() — lỗi lập trình, không phải lỗi người dùng.
      throw new Error('@CurrentUser() dùng trên endpoint không yêu cầu đăng nhập');
    }
    return request.user;
  },
);

/**
 * Phạm vi thương hiệu của người dùng hiện tại, đã giải qua chốt chặn duy nhất (QT4, ADR-0003).
 *
 * Truyền thẳng giá trị này xuống service rồi xuống query, và dùng các hàm `brandScoped*` trong
 * `shared/scoping` để dựng điều kiện WHERE. Không tự viết `where brand_id = ...`.
 */
export const CurrentBrandScope = createParamDecorator(
  (_data: unknown, context: ExecutionContext): BrandScope => {
    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    if (!request.user) {
      throw new Error('@CurrentBrandScope() dùng trên endpoint không yêu cầu đăng nhập');
    }
    return resolveBrandScope(request.user);
  },
);

/**
 * Phạm vi máy của người dùng hiện tại (ADR-0070). Truyền xuống query và dùng các hàm `machineScoped*` trong
 * `shared/scoping` để lọc danh sách của nhân sự nền tảng theo máy mình phụ trách.
 */
export const CurrentMachineScope = createParamDecorator(
  (_data: unknown, context: ExecutionContext): MachineScope => {
    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    if (!request.user) {
      throw new Error('@CurrentMachineScope() dùng trên endpoint không yêu cầu đăng nhập');
    }
    return resolveMachineScope(request.user);
  },
);

export interface MachineScopedTarget {
  readonly kind: MachineScopedKind;
  /** Tên tham số chứa id của bản ghi. */
  readonly key: string;
  /** Lấy id từ đâu; mặc định tham số đường dẫn. */
  readonly from: 'param' | 'body' | 'query';
}

/**
 * Bản ghi mà endpoint đọc hoặc thao tác phải nằm trên máy người gọi phụ trách (ADR-0070, FR-AUTH-12 AC2).
 * Ngoài phạm vi trả 403 `FORBIDDEN_SCOPE`. Không có bản ghi thì để handler trả 404 như cũ.
 *
 *   @Get(':id') @InMachineScope('maintenanceTicket')
 *   @Post() @InMachineScope('machine', 'machineId', 'body')
 *
 * Gắn nhiều lần được (mỗi lần một bản ghi). Super Admin và Brand Admin không bị kiểm.
 */
export const InMachineScope = (
  kind: MachineScopedKind,
  key = 'id',
  from: MachineScopedTarget['from'] = 'param',
): MethodDecorator => {
  return (target, propertyKey, descriptor) => {
    const existing =
      (Reflect.getMetadata(MACHINE_SCOPED, descriptor.value as object) as
        MachineScopedTarget[] | undefined) ?? [];
    SetMetadata(MACHINE_SCOPED, [...existing, { kind, key, from }])(
      target,
      propertyKey,
      descriptor,
    );
  };
};
