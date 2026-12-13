/**
 * Trả hàng khi không gia hạn (FR-EXP-26..28, ADR-0014).
 */
export const exp = {
  bottleNotReturnable:
    'Chai đã thuộc phiếu trả, không còn thuộc thương hiệu hoặc đang lắp ở slot khác. Hãy tải lại danh sách chai.',
  returnNotFound: 'Không tìm thấy phiếu trả hàng',
  forbiddenBrandScope: 'Không có quyền truy cập phiếu trả hàng của thương hiệu khác',
  rentalNotFound: 'Không tìm thấy hóa đơn thuê slot',
  rentalRenewalNotDeclined: 'Chỉ lập phiếu trả hàng cho các slot đã xác nhận không gia hạn thuê',
  bottlesRequired: 'Bắt buộc chọn ít nhất một chai để lập phiếu trả hàng',
  bottleNotFound: 'Không tìm thấy chai nước hoa trong hệ thống',
  bottleNotOwnedByBrand: 'Chai nước hoa không thuộc sở hữu của thương hiệu thuê slot',
  bottleDecanted:
    'Chai gốc đã chiết sang chai nền tảng, không còn hàng để trả — chọn chai nền tảng',
  packingPhotoFileRequired: 'Chọn một tệp ảnh để tải lên',
  packingPhotoTooLarge: 'Ảnh vượt quá {maxMb} MB',
  packingPhotoUnsupported: 'Chỉ nhận ảnh JPEG, PNG hoặc WebP hợp lệ',
  packingPhotoLimit: 'Mỗi phiếu chỉ lưu tối đa {max} ảnh đóng gói',
  packingPhotoNotAllowed: 'Chỉ thêm ảnh đóng gói cho phiếu gửi hàng chưa bàn giao',
  packingPhotoRequired:
    'Cần ít nhất một ảnh đóng gói trước khi bàn giao hàng cho đơn vị vận chuyển',
  returnNotAwaitingReceipt: 'Phiếu này không chờ xác nhận đã nhận hàng',
  returnNotReceived: 'Hãy xác nhận đã nhận hàng trước khi báo hỏng',
  returnAutoReceivedSubject: 'Đã tự xác nhận nhận hàng trả ({invoiceNumber})',
  returnAutoReceivedContent:
    'Hàng trả của hóa đơn {invoiceNumber} đã quá hạn xác nhận nên hệ thống ghi là đã nhận. Nếu có chai hỏng, hãy báo trước {reportUntil}.',
  damageWindowClosed: 'Đã quá {hours} giờ kể từ lúc nhận hàng nên không báo hỏng được nữa',
  damageBottleNotReturned: 'Chai này đã được ghi nhận hỏng hoặc không còn ở trạng thái hàng trả',
  damageAlreadyReported: 'Chai này đã được báo hỏng',
  damageAlreadyDecided: 'Báo cáo này đã được duyệt hoặc từ chối',
  damageSelfReview: 'Người bàn giao hàng không được xử lý báo cáo hỏng của chính phiếu đó',
  damageEvidenceUrlInvalid:
    'Link bằng chứng phải bắt đầu bằng https:// và không chứa tên đăng nhập hay mật khẩu',
  damageReportedSubject: 'Thương hiệu báo chai hỏng khi vận chuyển ({invoiceNumber})',
  damageReportedContent:
    'Có báo cáo chai hỏng trong phiếu trả hàng của hóa đơn {invoiceNumber}. Xem bằng chứng và ảnh đóng gói rồi duyệt hoặc từ chối.',
  damageApprovedSubject: 'Đã duyệt báo cáo chai hỏng {bottle}',
  damageApprovedContent:
    'Báo cáo hỏng khi vận chuyển của chai {bottle} đã được duyệt. Khoản bồi thường hoặc lý do không được đền có trong phiếu trả hàng.',
  damageRejectedSubject: 'Đã từ chối báo cáo chai hỏng {bottle}',
  damageRejectedContent:
    'Báo cáo hỏng khi vận chuyển của chai {bottle} bị từ chối. Lý do có trong phiếu trả hàng.',
  rentalAwaitingRelocation:
    'Thương hiệu chưa chọn cách xử lý khi gỡ máy nên chưa lập phiếu trả hàng được',
  returnAlreadyClosed: 'Phiếu trả hàng đã được bàn giao hoặc đã thanh lý',
  trackingNumberRequiredForShipping: 'Bắt buộc nhập mã vận đơn khi trả hàng qua đường vận chuyển',
  // Thông báo cho Brand Admin — trong ứng dụng và email (FR-ALR-16 sự kiện 5, 6, 7)
  bottleReturnReadySubject: '[ScentStation] Hàng trả về đã sẵn sàng ({invoiceNumber})',
  bottleReturnReadyContent:
    'Hóa đơn {invoiceNumber} đã kết thúc và {count} chai đã được tháo khỏi slot. ' +
    'Hình thức nhận: {method}. Hạn bàn giao: {deadline}. ' +
    'Quá hạn mà hàng chưa được bàn giao, số chai này sẽ chuyển quyền sở hữu sang nền tảng.',
  bottleReturnReminderSubject: '[ScentStation] Sắp hết hạn nhận lại hàng ({invoiceNumber})',
  bottleReturnReminderContent:
    'Hạn bàn giao hàng trả về của hóa đơn {invoiceNumber} là {deadline}. ' +
    'Sau hạn này, các chai chưa được bàn giao sẽ bị thanh lý và chuyển quyền sở hữu sang nền tảng.',
  bottleReturnForfeitedSubject:
    '[ScentStation] Hàng trả về quá hạn đã được thanh lý ({invoiceNumber})',
  bottleReturnForfeitedContent:
    'Hàng trả về của hóa đơn {invoiceNumber} đã quá hạn bàn giao ({deadline}). ' +
    'Các chai trong phiếu trả hàng đã chuyển quyền sở hữu sang nền tảng.',
} as const;

export const returnDamageReportStatus = {
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Đã từ chối',
} as const;

export const returnDamageNoCompensationReason = {
  BOTTLE_EXPIRED: 'chai đã hết hạn lúc báo',
  NO_COVERAGE: 'hóa đơn không có gói bảo quản',
  NO_RETAIL_PRICE: 'sản phẩm chưa có giá bán lẻ',
  COVERAGE_USED_UP: 'đã hết hạn mức bồi thường của hóa đơn',
} as const;

export const bottleReturnMethod = {
  WAREHOUSE_PICKUP: 'Nhận tại kho',
  SHIP_TO_BRAND: 'Giao tận nơi cho thương hiệu',
} as const;
