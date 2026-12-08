/** Thương hiệu (FR-BND-01..08). */
export const bnd = {
  codeTaken: 'Mã thương hiệu đã tồn tại',
  brandAccountOnly: 'Chỉ tài khoản thuộc thương hiệu mới có thương hiệu riêng',
  taxCodeRequiredForVerification: 'Thương hiệu chưa khai mã số thuế, không thể xác minh pháp nhân',
  legalProfileSaved: 'Đã lưu hồ sơ pháp nhân và tài khoản nhận doanh thu',
  legalVerifiedSuccess: 'Đã ghi nhận xác minh pháp nhân',
  logoFileRequired: 'Chọn một tệp ảnh làm logo',
  logoTooLarge: 'Logo vượt quá {maxMb} MB',
  logoUnsupported: 'Logo chỉ nhận ảnh JPEG, PNG hoặc WebP hợp lệ',
  // Thông báo trong ứng dụng
  newBrandRegisteredSubject: 'Thương hiệu mới đăng ký: {brand}',
  newBrandRegisteredContent:
    'Thương hiệu {brand} ({email}) vừa tự đăng ký và xác minh email. Thương hiệu thuê slot được ' +
    'ngay; cần xác minh pháp nhân trước lần chi trả doanh thu đầu tiên.',
  legalProfileSubmittedSubject: '{brand} chờ xác minh pháp nhân',
  legalProfileSubmittedContent:
    'Thương hiệu {brand} vừa khai hồ sơ pháp nhân (mã số thuế {taxCode}). ' +
    'Kiểm tra và ghi nhận xác minh để thương hiệu nhận được chi trả doanh thu.',
  legalVerifiedSubject: 'Đã xác minh pháp nhân của {brand}',
  legalVerifiedContent:
    'Nền tảng đã xác minh hồ sơ pháp nhân của {brand}. Các kỳ chi trả doanh thu đã chốt sẽ được ' +
    'chuyển khoản vào tài khoản nhận tiền thương hiệu đã khai.',
  // Khiếu nại của thương hiệu (ADR-0039)
  complaintBrandOnly: 'Chỉ tài khoản thuộc thương hiệu mới mở được phiếu khiếu nại',
  complaintClosed: 'Phiếu khiếu nại đã đóng, không nhắn thêm hay đóng lại được',
  complaintOpenedSubject: 'Khiếu nại mới #{number} từ {brand}',
  complaintOpenedContent: '{brand} vừa gửi khiếu nại #{number}: "{subject}". Mở phiếu để trả lời.',
  complaintRepliedSubject: '{brand} nhắn thêm ở khiếu nại #{number}',
  complaintRepliedContent:
    '{brand} vừa nhắn thêm ở khiếu nại #{number}: "{subject}". Phiếu đang chờ nền tảng trả lời.',
  complaintAnsweredSubject: 'Nền tảng đã trả lời khiếu nại #{number}',
  complaintAnsweredContent:
    'ScentStation đã trả lời khiếu nại #{number}: "{subject}". Đăng nhập trang quản trị, mục Khiếu nại ' +
    '& hỗ trợ, để xem và nhắn tiếp nếu cần.',
  complaintClosedNoticeSubject: 'Khiếu nại #{number} đã đóng',
  complaintClosedNoticeContent:
    'ScentStation đã đóng khiếu nại #{number}: "{subject}". Nếu vấn đề chưa được giải quyết, bạn có thể ' +
    'mở phiếu mới và ghi số phiếu #{number} vào mã tham chiếu.',
} as const;

/** `brand_complaints.status` (ADR-0039) — nhãn theo góc nhìn ai đang phải làm gì. */
export const brandComplaintStatus = {
  OPEN: 'Chờ nền tảng trả lời',
  ANSWERED: 'Nền tảng đã trả lời',
  CLOSED: 'Đã đóng',
} as const;

/** `brand_complaints.category` (ADR-0039). */
export const brandComplaintCategory = {
  SLOT_RENTAL: 'Thuê slot, hóa đơn',
  MACHINE: 'Máy, slot hoạt động',
  INVENTORY: 'Kho, hàng gửi',
  ORDER: 'Đơn hàng của khách',
  PAYOUT: 'Chi trả doanh thu',
  ACCOUNT: 'Tài khoản, hợp đồng',
  OTHER: 'Khác',
} as const;
