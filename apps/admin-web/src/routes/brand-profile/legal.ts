import type { Brand } from './api';

/** Id của khối hồ sơ pháp nhân trên trang hồ sơ — đích của nút "Khai báo ngay". */
export const LEGAL_PROFILE_ANCHOR = 'legal-profile';

/** Đã khai đủ những gì Super Admin cần để xác minh: mã số thuế, giấy phép, tài khoản nhận tiền. */
export function legalDeclared(brand: Brand): boolean {
  return !!brand.taxCode && !!brand.businessLicenseNumber && !!brand.payoutAccountMasked;
}
