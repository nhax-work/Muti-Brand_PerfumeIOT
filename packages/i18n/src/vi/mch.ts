/** Máy, slot và địa điểm (FR-MCH-01..17). */
export const mch = {
  testForbidden: 'Bạn không có quyền thử thiết bị trong ngữ cảnh này.',
  testContextRequired:
    'Inventory cần phiếu nạp đang mở của mình hoặc phiếu bảo trì đang được giao để thử máy.',
  testContextClosed: 'Phiếu nạp hoặc phiếu bảo trì không còn ở trạng thái cho phép TEST.',
  testBusy:
    'Máy đang có phiên TEST hoặc còn đơn/lệnh chưa hoàn tất. Dừng phiên hoặc xử lý hết công việc trước.',
  testOffline: 'Máy hoặc kết nối MQTT chưa sẵn sàng để thử thiết bị.',
  testSigningRequired: 'Backend cần khóa ký lệnh thật trước khi mở TEST có giám sát.',
  testInvalidAction: 'Thao tác TEST không hợp lệ. PRIME tối đa 60 giây; thử đèn tối đa 3 giây.',
  testSessionExpired: 'Phiên TEST đã kết thúc hoặc hết hạn. Mở phiên mới để tiếp tục.',
  testOwnerRequired:
    'Chỉ người mở phiên TEST được điều khiển hoặc gia hạn. Nhân sự khác vẫn có thể dừng khẩn phiên.',
  testExitFirst: 'Dừng và thoát phiên TEST trước khi đổi chế độ hoặc đóng phiếu.',
  testUnavailableMode:
    'Chỉ bắt đầu TEST khi máy ở NORMAL hoặc MAINTENANCE, chưa bị gỡ và không dùng mô phỏng.',
  invalidPumpDuration: 'Thời gian bơm phải là số nguyên từ 1 đến 3499 mili giây.',
  coordinatesTogether: 'Nhập đủ cả vĩ độ và kinh độ, hoặc để trống cả hai',
  locationNotFound: 'Không tìm thấy địa điểm',
  locationCodeTaken: 'Mã địa điểm "{code}" đã được sử dụng',
  locationInactive: 'Địa điểm không tồn tại hoặc không còn hoạt động',
  newLocationInactive: 'Địa điểm mới không tồn tại hoặc không còn hoạt động',

  machineNotFound: 'Không tìm thấy máy',
  serialTaken: 'Số sê-ri "{serialNumber}" đã tồn tại',
  slotCountPositive: 'Số lượng slot phải lớn hơn 0',
  credentialNotIssued: 'Máy chưa được cấp thông tin xác thực',

  slotNotFound: 'Không tìm thấy slot',
  dosagePositive: 'Định lượng xịt phải lớn hơn 0',
  thresholdNonNegative: 'Ngưỡng cảnh báo không được âm',
  // {status} nhận nhãn đã dịch từ `slotStatus`, KHÔNG nhận thẳng giá trị enum tiếng Anh.
  slotNotDirectlyEnableable: 'Slot đang {status}, không bật trực tiếp được',
  machineDisabledCannotEnableSlot: 'Máy chứa slot đã bị vô hiệu hóa, không bật slot được',
  slotOccupied: 'Slot đang có hóa đơn thuê, không xóa được',
  slotChangedConcurrently: 'Slot vừa được thay đổi bởi thao tác khác, vui lòng tải lại và thử lại',
  // FR-MCH-21 (ADR-0062 mục 1): mở khóa slot bị rút bình bằng mã tem
  bottleCheckAbsent: 'Máy vẫn báo slot không có bình. Cắm lại bình rồi thử lại',
  bottleCheckNoBottle: 'Slot không có chai đang lắp — mở phiếu nạp để lắp chai',
  bottleCheckSealInvalid: 'Mã tem không khớp chai đang lắp ở slot này',
  drainingDirectSetForbidden:
    'Không đặt thẳng chế độ "đang dừng bán chờ bảo trì" được. Hãy chọn Bảo trì để hệ thống tự chuyển',
  reasonRequired: 'Lý do là bắt buộc khi ép bảo trì khẩn cấp',
  disableReasonRequired: 'Lý do là bắt buộc khi vô hiệu hóa máy',
  forcedMaintenanceAlertTitle: 'Máy {machine} bị ép bảo trì khẩn cấp',
} as const;

/** Nhãn hiển thị của `slot_status`. Khóa trùng đúng giá trị enum trong CSDL. */
export const slotStatus = {
  AVAILABLE: 'khả dụng',
  UNAVAILABLE: 'tạm ngưng',
  MAINTENANCE: 'bảo trì',
  DISABLED: 'đã vô hiệu hóa',
} as const;

/** Nhãn hiển thị của `machine_connection_status`. */
export const machineStatus = {
  ONLINE: 'trực tuyến',
  UNSTABLE: 'chập chờn',
  OFFLINE: 'ngoại tuyến',
} as const;

/** Nhãn hiển thị của `machine_operating_mode`. */
export const machineOperatingMode = {
  TEST: 'thử thiết bị',
  NORMAL: 'bình thường',
  DRAINING: 'đang dừng bán chờ bảo trì',
  MAINTENANCE: 'bảo trì',
  DISABLED: 'vô hiệu hóa',
} as const;

/** Vì sao máy dừng nhận đơn — banner đầu trang (ADR-0028). */
export const salesStopReason = {
  TEST: 'đang thử thiết bị',
  OFFLINE: 'mất kết nối',
  DRAINING: 'đang dừng bán chờ bảo trì',
  MAINTENANCE: 'đang bảo trì',
  DISABLED: 'đã vô hiệu hóa',
  REFILL_SESSION: 'đang nạp hàng',
} as const;

/** Nhãn hiển thị của `slot_rental_status`. */
export const slotRentalStatus = {
  DRAFT: 'bản nháp',
  ACTIVE: 'đang hoạt động',
  EXPIRING: 'sắp hết hạn',
  GRACE: 'ân hạn',
  RENEWED: 'đã gia hạn',
  TERMINATED: 'đã chấm dứt',
  CLOSED: 'đã đóng',
  LIQUIDATED: 'đã thanh lý',
  CANCELLED: 'đã hủy',
} as const;
