/**
 * Nhãn dễ hiểu cho các mã máy chủ trả về mà màn hình quản trị phải hiển thị — mã thất bại và lý do
 * chuyển trạng thái của đơn, chủ thể thực hiện, chủ doanh thu, trạng thái khóa kết nối, nguồn đổi
 * trạng thái máy. Mã mới chưa có nhãn thì màn hình hiện nguyên mã (xem `codeLabel` ở web quản trị).
 */

/** `orders.failure_code` và `order_status_histories.reason`. */
export const orderCode = {
  ORDER_CREATED: 'Tạo đơn',
  PAYMENT_REQUESTED: 'Hiện mã QR thanh toán',
  PAYMENT_CONFIRMED: 'Đã nhận tiền',
  DISPENSE_REQUESTED: 'Đã gửi lệnh xịt tới máy',
  DISPENSE_CONFIRMED: 'Máy xác nhận đã xịt',
  ORDER_PAYMENT_TTL: 'Quá hạn thanh toán',
  CUSTOMER_CANCELLED: 'Khách hủy trên kiosk',
  PAID_AFTER_EXPIRY: 'Tiền về sau khi đơn đã hết hạn',
  PAID_AFTER_CANCEL: 'Tiền về sau khi khách đã hủy',
  REFUND_CLAIM_ACCEPTED: 'Chấp nhận phiếu khiếu nại',
  MANUAL_REFUND_RECORDED: 'Đã ghi nhận hoàn tiền',
  QUEUE_TIMEOUT: 'Chờ lượt quá lâu, máy chưa phục vụ được',
  FORCED_MAINTENANCE: 'Máy bị ép bảo trì khi đơn đang chờ lượt',
  MACHINE_FORCED_MAINTENANCE: 'Máy bị ép bảo trì, đơn chờ thanh toán bị hủy',
  PRESS_TIMEOUT: 'Khách không bấm nút kịp',
  ACTUATOR_FAULT: 'Bơm xịt gặp sự cố',
  NO_CURRENT: 'Bơm không chạy',
  HARD_TIMEOUT: 'Bơm chạy quá lâu, đã tự ngắt',
  DOOR_OPEN: 'Cửa máy đang mở',
  SLOT_EMPTY: 'Ngăn đã hết nước hoa',
  SLOT_UNAVAILABLE: 'Ngăn chưa sẵn sàng',
  MACHINE_IN_MAINTENANCE: 'Máy đang bảo trì',
  CMD_EXPIRED: 'Lệnh xịt tới máy quá muộn',
  CMD_INVALID_SIGNATURE: 'Máy từ chối lệnh không hợp lệ',
  CMD_WRONG_MACHINE: 'Lệnh gửi nhầm máy',
  CMD_DUPLICATE: 'Lệnh bị gửi trùng',
  UNKNOWN: 'Không xác định được kết quả',
} as const;

export const actorType = {
  SYSTEM: 'Hệ thống',
  USER: 'Nhân viên',
  DEVICE: 'Máy',
  PAYMENT_PROVIDER: 'Cổng thanh toán',
  ANONYMOUS: 'Khách chưa đăng nhập',
} as const;

export const revenueOwner = {
  BRAND: 'Thương hiệu',
  PLATFORM: 'Nền tảng',
} as const;

export const credentialStatus = {
  ACTIVE: 'Đang dùng',
  REVOKED: 'Đã thu hồi',
  EXPIRED: 'Hết hạn',
} as const;

/** Trạng thái lệnh xịt (spec/glossary.md — DispenseCommand). */
export const commandStatus = {
  CREATED: 'Chờ gửi',
  SENT: 'Đã gửi',
  ACKNOWLEDGED: 'Máy đã nhận',
  SUCCEEDED: 'Thành công',
  FAILED: 'Thất bại',
  REJECTED: 'Máy từ chối',
  EXPIRED: 'Quá hạn chưa gửi',
  UNKNOWN: 'Không rõ kết quả',
} as const;

export const dispenseType = {
  CUSTOMER: 'Khách hàng',
  DIAGNOSTIC: 'Chẩn đoán',
} as const;

export const brandPayoutStatus = {
  DRAFT: 'Đang cộng dồn',
  CONFIRMED: 'Đã chốt số liệu',
  PAID: 'Đã chuyển khoản',
} as const;

/** `machine_status_histories.source`. */
export const statusSource = {
  HEARTBEAT: 'Máy tự báo',
  OPERATOR: 'Nhân viên',
  SYSTEM: 'Hệ thống',
} as const;

/** `payments.status`. */
export const paymentStatus = {
  PENDING: 'Chờ thanh toán',
  SUCCEEDED: 'Đã thanh toán',
  FAILED: 'Thất bại',
  CANCELLED: 'Đã hủy',
  EXPIRED: 'Hết hạn',
  REFUND_PENDING: 'Chờ hoàn tiền',
  PARTIALLY_REFUNDED: 'Hoàn một phần',
  REFUNDED: 'Đã hoàn tiền',
} as const;

/** `audit_logs.severity`. */
export const auditSeverity = {
  INFO: 'Thông tin',
  WARNING: 'Cảnh báo',
  CRITICAL: 'Nghiêm trọng',
} as const;

/** `audit_logs.target_type`, viết thường kiểu `machine_slot` (màn hình tự chuẩn hóa `MachineSlot`). */
export const auditTarget = {
  alert: 'Cảnh báo',
  agreement_acceptance: 'Chấp nhận điều khoản',
  agreement_version: 'Phiên bản điều khoản',
  bottle: 'Chai nước hoa',
  bottle_return: 'Trả chai',
  bottle_return_damage_report: 'Biên bản hư hỏng chai trả',
  brand: 'Thương hiệu',
  brand_complaint: 'Khiếu nại của thương hiệu',
  brand_payout: 'Chi trả thương hiệu',
  camera_evidence: 'Bằng chứng camera',
  decant_session: 'Phiên chiết',
  dispense_command: 'Lệnh xịt',
  footage_request: 'Yêu cầu trích camera',
  inventory_batch: 'Lô hàng',
  machine: 'Máy',
  machine_outage: 'Sự cố dừng máy',
  machine_slot: 'Slot máy',
  maintenance_ticket: 'Phiếu bảo trì',
  notification: 'Thông báo',
  payment: 'Thanh toán',
  payment_webhook: 'Phản hồi cổng thanh toán',
  product: 'Sản phẩm',
  refill_request: 'Yêu cầu nạp',
  refill_session: 'Phiên nạp',
  refund_claim: 'Khiếu nại hoàn tiền',
  rental_checkout: 'Phiên thanh toán thuê slot',
  rental_package: 'Gói thuê',
  rental_relocation: 'Chuyển slot thuê',
  shipment_declaration: 'Khai báo gửi hàng',
  slot_rental: 'Hợp đồng thuê slot',
  storage_compensation: 'Bồi thường lưu kho',
  storage_plan: 'Gói lưu kho',
  user: 'Tài khoản',
} as const;
