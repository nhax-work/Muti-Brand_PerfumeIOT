/** Chuỗi dùng chung, không thuộc module nghiệp vụ nào. */
export const common = {
  internalError: 'Lỗi hệ thống. Vui lòng thử lại sau.',
  notFound: 'Không tìm thấy tài nguyên',
  machineDecommissioned:
    'Máy đã được báo gỡ nên slot của máy không cho thuê, gia hạn hay lắp chai nữa',
  brandSuspended:
    'Thương hiệu đang bị đình chỉ hoặc vô hiệu hóa nên thao tác này tạm giữ, chưa thực hiện được',
  outOfScope: 'Tài nguyên ngoài phạm vi slot của thương hiệu',
  routeNotFound: 'Không tìm thấy đường dẫn yêu cầu',
  unauthenticated: 'Cần đăng nhập để thực hiện thao tác này',
  forbidden: 'Không có quyền thực hiện thao tác này',
} as const;
