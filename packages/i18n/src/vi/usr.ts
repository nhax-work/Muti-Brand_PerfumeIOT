/** Tài khoản và vai trò (FR-USR-01..05). */
export const usr = {
  brandAdminNeedsBrand: 'Brand Admin phải gắn với một thương hiệu',
  platformRoleNoBrand: 'Vai trò nền tảng không được gắn với thương hiệu',
  brandNotFound: 'Thương hiệu không tồn tại',
  emailTaken: 'Email đã được dùng cho một tài khoản khác',
  cannotDisableSelf: 'Không thể tự vô hiệu hóa tài khoản của chính mình',
  cannotResetDisabledAccount: 'Tài khoản đã bị vô hiệu hóa, không đặt lại mật khẩu được',
  identityRequired:
    'Tạo nhân viên vận hành hoặc nhân viên kho phải kèm ảnh hai mặt CCCD, số CCCD và họ tên trên CCCD',
  identityNotForRole: 'Chỉ nhân viên vận hành và nhân viên kho lưu CCCD',
  identityDisabledAccount: 'Tài khoản đã vô hiệu hóa, không cập nhật CCCD được',
  identityNumberInvalid: 'Số CCCD phải đủ 12 chữ số',
  identityNameRequired: 'Nhập họ tên đúng như trên CCCD',
  identityConsentRequired: 'Cần xác nhận nhân viên đã đồng ý cho nền tảng lưu CCCD',
  identityImagesRequired: 'Cần đủ ảnh mặt trước và mặt sau CCCD',
  identityImageTooLarge: 'Ảnh CCCD vượt {maxMb} MB',
  identityImageUnsupported: 'Ảnh CCCD phải là JPEG, PNG hoặc WebP',
  identityNotFound: 'Nhân viên chưa có CCCD, hoặc CCCD đã bị xóa theo hạn lưu',
} as const;
