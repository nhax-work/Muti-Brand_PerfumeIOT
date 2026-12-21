/**
 * Nhãn màn hình kiosk. Câu hướng tới khách viết bằng ngôn ngữ thông thường và kèm hướng dẫn hành
 * động tiếp theo (NFR-USA-03). Tên và mô tả sản phẩm KHÔNG nằm ở đây — giữ nguyên như thương hiệu
 * nhập (NFR-USA-07).
 */
export const kiosk = {
  welcome: 'Chào mừng bạn đến với ScentStation',
  homeSubtitle: 'Khám phá & trải nghiệm hương thơm cao cấp chỉ với một chạm',
  featureAuthentic: 'Nước hoa chính hãng',
  featureFineMist: 'Xịt sương vi hạt cao cấp',
  featureQrPay: 'Thanh toán QR nhanh chóng',
  outOfServiceTitle: 'Máy đang tạm ngưng phục vụ',
  outOfServiceHint: 'Vui lòng quay lại sau ít phút.',
  doorStatesTitle: 'Trạng thái cửa hộp',
  bottleStatesTitle: 'Trạng thái bình · MQTT',
  machineDiagnosticsTitle: 'Thông số máy · MQTT',
  machineTelemetryReceivedAt: 'Thông số máy nhận gần nhất',
  bottleNumber: 'Bình {slot}',
  bottlePresent: 'Có bình',
  bottleAbsent: 'Không có bình',
  bottleUnknown: 'Chưa xác định',
  doorNumber: 'Cửa {door}',
  doorStateOpen: 'Đang mở',
  doorStateClosed: 'Đã đóng',
  doorStateUnknown: 'Chưa có dữ liệu mới',
  outOfServiceContact: 'Cần hỗ trợ? Liên hệ {contact}.',
  connectionLost: 'Mất kết nối với hệ thống, đang thử lại…',
  connectionLostOrder: 'Mất kết nối với hệ thống, đang thử lại… Mã đơn của bạn: {reference}',
  // Mất kết nối khi khách đang có đơn: hiện QR sự cố ngay, không chờ mạng về (FR-ORD-28).
  offlineTitle: 'Mất kết nối với hệ thống',
  offlineUnpaidHint:
    'Nếu bạn chưa chuyển khoản, vui lòng chưa chuyển lúc này. Máy sẽ tự tiếp tục khi có kết nối lại.',
  offlinePaidHint:
    'Nếu bạn đã chuyển khoản: khi đèn nút số {slot} sáng, hãy bấm để nhận hương. Nếu đèn không sáng, quét mã bên cạnh để yêu cầu hoàn tiền.',
  offlineAfterPayHint:
    'Khi đèn nút số {slot} sáng, hãy bấm để nhận hương. Nếu đèn không sáng, quét mã bên cạnh để yêu cầu hoàn tiền.',
  catalogTitle: 'Danh mục nước hoa',
  catalogSubtitle: 'Khám phá các mùi hương cao cấp và chạm để trải nghiệm',
  allBrands: 'Tất cả',
  slotNumber: 'Ngăn {slot}',
  emptyCatalog: 'Hiện chưa có sản phẩm nào khả dụng trên máy này',
  backToHome: 'Trang chủ',
  backToCatalog: 'Quay lại danh mục',
  productDetail: 'Chi tiết sản phẩm',
  sprayExperience: 'Trải nghiệm xịt ngay',
  fragranceNotes: 'Các tầng hương',
  topNotes: 'Hương đầu',
  heartNotes: 'Hương giữa',
  baseNotes: 'Hương cuối',
  priceLabel: 'Giá một lượt xịt',
  productNotFound: 'Không tìm thấy sản phẩm',
  productUnavailable: 'Mùi hương này hiện tạm thời không khả dụng',
  slotLabel: 'Vị trí ngăn',
  // Thanh toán và nhận lượt xịt (FR-ORD-08, 11, 21, 25÷27)
  checkoutTitle: 'Thanh toán lượt xịt',
  cancel: 'Hủy',
  goBack: 'Quay lại',
  leavePaymentConfirm:
    'Nếu bạn đã quét mã và chuyển khoản, xin đừng rời màn hình này. Bạn vẫn muốn quay lại?',
  stayHere: 'Ở lại',
  leaveAnyway: 'Vẫn quay lại',
  creatingOrder: 'Đang tạo đơn…',
  retryCreateOrder: 'Thử lại',
  scanToPay: 'Quét mã để thanh toán',
  paymentReference: 'Mã thanh toán',
  amountLabel: 'Số tiền',
  paymentExpiresIn: 'Mã hết hạn sau {seconds} giây',
  pressCountdown: 'Còn {seconds} giây',
  dispensedTitle: 'Cảm ơn bạn!',
  dispensedHint: 'Chúc bạn một ngày thơm tho.',
  pressTimeoutTitle: 'Đã hết thời gian bấm nút',
  paymentExpiredTitle: 'Mã thanh toán đã hết hạn',
  paymentExpiredHint: 'Nếu bạn chưa chuyển khoản, chỉ cần chọn lại mùi hương để thử lại.',
  paymentExpiredLatePayment:
    'Nếu bạn đã chuyển khoản, đừng lo: giao dịch vẫn được ghi nhận để hoàn tiền. Hãy lưu lại mã {reference}.',
  latePaymentTitle: 'Tiền về sau khi mã đã hết hạn',
  latePaymentHint:
    'Máy không xịt cho giao dịch này. Bạn sẽ được hoàn lại tiền — hãy quét mã bên dưới để gửi thông tin nhận hoàn tiền.',
  checkingResult: 'Đang xác nhận kết quả với máy…',
  checkingResultHint:
    'Nếu máy không phản hồi, mã QR yêu cầu hoàn tiền sẽ hiện trong khoảng {seconds} giây. Mã đơn của bạn: {reference}',
  // Máy chạy không có nhân viên (BR-001) — chỉ dẫn khách tới kênh hỗ trợ thật nếu có cấu hình.
  supportHint: 'Vui lòng lưu lại mã {reference} và liên hệ {contact} để được hỗ trợ.',
  claimQrTitle: 'Quét mã để yêu cầu hoàn tiền',
  claimQrHint:
    'Dùng điện thoại quét mã, điền tài khoản nhận tiền. Nhân viên sẽ chuyển khoản hoàn cho bạn trong vòng {hours} giờ.',
  supportHintNoContact:
    'Hệ thống đã ghi nhận sự cố. Vui lòng chụp lại mã {reference} để được hỗ trợ khi cần.',
  // Màn hình Thanh toán thành công & Hướng dẫn nhận lượt xịt (ADR-0007)
  guideStepHold: 'Giữ yên 2–3 giây',
  copied: 'Đã sao chép!',
  copyCommand: 'Sao chép lệnh test',
  // Băng chuyền & modal chi tiết / mã QR ở màn danh mục
  language: 'Ngôn ngữ',
  // Danh mục: ba bước dưới wordmark, nhãn thẻ (FR-ORD-01)
  introChoose: 'Chọn hương',
  introScan: 'Quét mã',
  introPress: 'Nhấn nút trên máy',
  perSpray: '/ lượt xịt',
  // Màn mã QR: điều khoản bấm nút, khách đọc trước khi quét (FR-ORD-25)
  pressAfterPay:
    'Thanh toán xong, bấm nút số {slot} trong {seconds} giây. Quá giờ không hoàn tiền.',
  // FR-ORD-40: cảnh báo dị ứng chung, hiện trước khi trả tiền vì đơn đã trả không hoàn
  allergyWarning: 'Có thể gây kích ứng nếu bạn dị ứng nước hoa. Tránh xịt vào mắt và mặt.',
  // FR-PRD-07: thương hiệu khai; chưa khai KHÔNG có nghĩa là không có chất gây dị ứng
  allergens: 'Chất dễ gây dị ứng đã khai',
  allergensUnknown: 'Chưa có thông tin',
  payAmount: 'Thanh toán {price}',
  slotUnavailable: 'Tạm ngừng',
  buttonNumber: 'Nút số {slot}',
  buttonCaption: 'Nút số',
  scrollLeft: 'Cuộn sang trái',
  scrollRight: 'Cuộn sang phải',
  productImageAlt: 'Ảnh chai nước hoa',
  cancelPaymentConfirmTitle: 'Bạn muốn hủy thanh toán?',
  cancelPaymentConfirm:
    'Nếu bạn đã quét mã và chuyển khoản, xin đừng hủy — hệ thống cần vài giây để nhận tiền. Rời đi lúc này, lượt xịt có thể bắt đầu khi bạn không còn đứng trước máy.',
  continuePayment: 'Tiếp tục thanh toán',
  cancelAnyway: 'Vẫn hủy',
  cancelling: 'Đang hủy…',
  // Màn quét mã thanh toán (FR-ORD-08)
  afterPayLookUp: 'Thanh toán xong, hãy nhìn lên máy — nút số {slot} sẽ sáng.',
  // Sau thanh toán: chuẩn bị, chờ lượt, nhấn nút, kết quả (FR-ORD-11, 21, 26, 27)
  paidTitle: 'Đã nhận thanh toán',
  preparingHint: 'Đang chuẩn bị máy…',
  pressTimeoutHint: 'Rất tiếc, đã qua {seconds} giây để nhấn nút nên máy không xịt lượt này.',
  orderProblemTitle: 'Xin lỗi, máy chưa xịt được lượt của bạn',
  // Màn chờ (NFR-USA-02)
  tapToStart: 'Chạm để bắt đầu',
  // Khối đồng hồ dưới mã QR; màn máy bận khi chưa tạo được đơn (FR-ORD-24, 35)
  qrExpiresIn: 'Mã QR hết hạn sau',
  machineBusyTitle: 'Máy đang phục vụ khách khác',
  machineBusyHint: 'Vui lòng chờ trong giây lát',
  chooseAnother: 'Chọn hương khác',
  waitingTurnHint: 'Bạn là lượt tiếp theo · Máy sẽ sẵn sàng trong giây lát',
  // Màn xác nhận sẵn sàng trước khi nút sáng (FR-ORD-43, ADR-0062)
  readyHint:
    'Đứng trước máy, đưa cổ tay cách vòi 10–15 cm. Khi đã sẵn sàng, chạm nút bên dưới — nút số {slot} trên máy sẽ sáng.',
  readyConfirm: 'Tôi đã sẵn sàng',
  readyAutoStart: 'Tự bắt đầu sau {seconds} giây',
  // Màn nhấn nút: tiêu đề và ba bước (FR-ORD-26)
  pressButtonN: 'Nhấn nút số {slot}',
  guideStepApproach: 'Đưa cổ tay cách vòi 10–15 cm',
  guideStepPress: 'Nhấn nút số {slot} đang sáng',
  // Màn cài đặt ẩn của ứng dụng kiosk Android — chỉ người lắp máy dùng (ADR-0033)
  settingsTitle: 'Cài đặt máy',
  settingsRequired: 'Máy chưa được cài đặt. Nhập số serial máy và địa chỉ máy chủ.',
  settingsMachineSerial: 'Số serial máy',
  settingsApiBaseUrl: 'Địa chỉ máy chủ (API)',
  settingsSupportContact: 'Kênh hỗ trợ khách (không bắt buộc)',
  settingsClaimPageUrl: 'Trang khiếu nại (không bắt buộc)',
  settingsSave: 'Lưu',
  settingsPinPrompt: 'Nhập mã PIN cài đặt',
  settingsPinWrong: 'Mã PIN không đúng',
  // Khóa máy bằng Lock Task Mode (ADR-0033 mục 6)
  settingsLockTitle: 'Chế độ khóa ứng dụng',
  settingsLockOn:
    'Đang khóa: khách không kéo được thanh thông báo, không dùng được nút Home và không mở được ứng dụng khác.',
  settingsLockOff: 'Đang tạm mở khóa. Máy tự khóa lại khi bạn rời ứng dụng rồi quay lại kiosk.',
  settingsLockNotOwner:
    'Chưa khóa được: ứng dụng chưa được đặt làm chủ thiết bị (xem hướng dẫn lắp máy).',
  settingsLockUnlock: 'Tạm mở khóa',
  settingsLockRemove: 'Gỡ quyền chủ thiết bị',
  settingsLockRemoveConfirm:
    'Sau khi gỡ, máy không tự khóa nữa. Muốn khóa lại phải đặt lại ứng dụng làm chủ thiết bị bằng máy tính.',
} as const;
