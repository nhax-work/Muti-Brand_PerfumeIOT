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
  assignSelfOnly:
    'Việc tự giao cho người phụ trách máy; bạn chỉ tự nhận được việc chưa giao ai, không giao cho người khác',
  alreadyAssigned: 'Việc này đã có người phụ trách nhận',
  // Khung email dùng chung (apps/api/src/adapters/email/email-template.ts)
  emailTagline: 'Nền tảng trải nghiệm nước hoa',
  emailGreetingPartner: 'Kính gửi Quý đối tác,',
  emailGreetingCustomer: 'Kính gửi Quý khách,',
  emailGreetingGeneric: 'Kính gửi Quý vị,',
  emailSignOff: 'Trân trọng,',
  emailSignature: 'Đội ngũ ScentStation',
  emailLinkFallback:
    'Nếu nút trên không hoạt động, vui lòng sao chép đường dẫn sau và dán vào trình duyệt:',
  emailAutomatedNotice: 'Đây là email tự động từ ScentStation, vui lòng không trả lời email này.',
} as const;
