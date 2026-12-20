export const alr = {
  // Email thông báo (FR-ALR-16) — khung chung ở adapters/email/email-template.ts
  notificationEmailEyebrow: 'Thông báo hệ thống',
  notificationEmailAction: 'Mở trang quản trị',
  notificationNotFound: 'Không tìm thấy thông báo hoặc bằng chứng gửi này.',
  retryOnlyFailed: 'Chỉ gửi lại được email đã gửi thất bại.',
  alertNotFound: 'Không tìm thấy cảnh báo này.',
  alreadyAcknowledged: 'Cảnh báo đã được tiếp nhận trước đó.',
  alreadyClosed: 'Cảnh báo đã đóng.',
  cannotCloseUnresolved: 'Cảnh báo chưa được xử lý, không thể đóng.',
  resolutionRequired: 'Cần nhập nội dung xử lý trước khi hoàn thành.',
  cannotAssignClosed: 'Không thể phân công cảnh báo đã đóng.',
  cannotResolveClosed: 'Không thể xử lý cảnh báo đã đóng.',
  machineOfflineAlertTitle: 'Máy mất kết nối',
  doorOpenAlertTitle: 'Cửa máy mở quá {minutes} phút',
  doorOpenAlertContent:
    'Thiết bị ghi nhận cửa mở liên tục quá {minutes} phút ngoài phiên nạp và bảo trì.',
  // FR-ALR-18 (ADR-0038 mục 3): cửa mở khi không có phiếu nạp, phiếu bảo trì đang xử lý hay chế độ bảo trì
  doorUnauthorizedTitle: 'Cửa máy bị mở ngoài phiếu nạp và bảo trì',
  doorUnauthorizedContent:
    'Thiết bị báo cửa mở trong khi máy không có phiếu nạp đang mở, không có phiếu bảo trì đang xử lý và không ở chế độ bảo trì. Kiểm tra camera và hàng trong máy.',
  // FR-ALR-05 (ADR-0038 mục 1.2): thiết bị báo lỗi cơ cấu
  actuatorFaultTitle: 'Lỗi cơ cấu xịt tại slot {slot}',
  actuatorFaultContent: 'Thiết bị báo cơ cấu xịt của slot {slot} đang lỗi.',
  // FR-ALR-19 (ADR-0062 mục 1): bình bị rút khỏi slot đang có chai, ngoài phiếu nạp
  bottleRemovedTitle: 'Bình bị rút khỏi slot {slot}',
  bottleRemovedContent:
    'Công tắc bình báo slot {slot} không còn bình trong khi slot đang có chai và không có phiếu nạp mở. Slot đã dừng bán tới khi đóng phiếu nạp hoặc nhập lại mã tem của chai.',
  // ADR-0029: phân công cảnh báo
  alertAssignedSubject: 'Bạn được giao xử lý cảnh báo: {title}',
  alertAssignedContent: 'Bạn được giao cảnh báo mức {severity} tại máy {machine}: {title}.',
  // FR-ALR-14: quá hạn xử lý thì nâng mức và báo Platform Super Admin
  alertEscalatedSubject: 'Cảnh báo quá hạn xử lý: {title}',
  alertEscalatedContent:
    'Cảnh báo "{title}" tại máy {machine} chưa được xử lý sau {hours} giờ. Mức hiện tại: {severity}.',
  // FR-ALR-10: báo Brand Admin cảnh báo ảnh hưởng slot của mình
  alertForBrandSubject: 'Cảnh báo tại máy {machine}: {title}',
  alertForBrandContent:
    'Hệ thống ghi nhận cảnh báo mức {severity} tại máy {machine}: {title}. ' +
    'Nền tảng đang xử lý; xem chi tiết trong mục Cảnh báo.',
} as const;

export const alertSeverity = {
  INFO: 'Thông tin',
  WARNING: 'Cảnh báo',
  HIGH: 'Cao',
  CRITICAL: 'Nghiêm trọng',
} as const;

export const alertStatus = {
  OPEN: 'Mới mở',
  ACKNOWLEDGED: 'Đã tiếp nhận',
  IN_PROGRESS: 'Đang xử lý',
  RESOLVED: 'Đã xử lý',
  CLOSED: 'Đã đóng',
} as const;

/** Loại cảnh báo máy chủ phát ra (`alerts.type`). Loại chưa có ở đây hiện nguyên mã. */
export const alertType = {
  MACHINE_OFFLINE: 'Máy mất kết nối',
  ACTUATOR_FAULT: 'Lỗi cơ cấu xịt',
  CONSECUTIVE_DISPENSE_FAILURES: 'Xịt lỗi nhiều lần liên tiếp',
  FORCED_MAINTENANCE: 'Bảo trì khẩn cấp',
  MAINTENANCE_OVERDUE: 'Phiếu bảo trì quá hạn',
  REFUND_CLAIM_SLA_BREACHED: 'Khiếu nại hoàn tiền quá hạn xử lý',
  LOW_STOCK: 'Slot sắp hết hàng',
  SLOT_EMPTY: 'Slot hết hàng',
  DOOR_OPEN_UNAUTHORIZED: 'Cửa máy mở trái phép',
  DOOR_OPEN_TOO_LONG: 'Cửa máy mở quá lâu',
  BOTTLE_REMOVED: 'Bình bị rút khỏi slot',
} as const;

export const notificationStatus = {
  PENDING: 'Đang chờ gửi',
  SENT: 'Đã gửi thành công',
  FAILED: 'Gửi thất bại',
  READ: 'Đã đọc',
} as const;

export const notificationChannel = {
  EMAIL: 'Email',
  IN_APP: 'Trong ứng dụng',
} as const;
