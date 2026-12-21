/**
 * Đơn hàng và thanh toán (FR-ORD-01..24). Câu khách đọc trên kiosk viết bằng ngôn ngữ thông thường,
 * kèm việc cần làm tiếp (NFR-USA-03).
 */
export const ord = {
  machineNotFound: 'Không tìm thấy máy',
  slotNotFound: 'Không tìm thấy ngăn này trên máy',
  machineOffline: 'Máy đang mất kết nối. Vui lòng thử lại sau ít phút.',
  machineInMaintenance: 'Máy đang bảo trì. Vui lòng quay lại sau.',
  slotUnavailable: 'Mùi hương này tạm hết. Vui lòng chọn mùi khác.',
  machineBusy: 'Máy đang phục vụ khách khác. Vui lòng chờ trong giây lát.',
  orderNotFound: 'Không tìm thấy đơn hàng',
  orderNotCancellable: 'Hệ thống đã nhận được tiền của bạn nên không hủy đơn được nữa.',
  idempotencyKeyReused: 'Mã yêu cầu đã được dùng cho một lựa chọn khác',
  paymentProviderUnknown: 'Cổng thanh toán không được hỗ trợ',
  webhookMalformed: 'Dữ liệu thông báo thanh toán không đọc được',
  webhookSignatureInvalid: 'Chữ ký thông báo thanh toán không hợp lệ',
  paymentReferenceUnknown: 'Không tìm thấy giao dịch ứng với mã tham chiếu',
  amountMismatch: 'Số tiền thanh toán không khớp với đơn',
  // Phiếu khiếu nại hoàn tiền (ADR-0012)
  claimNotFound: 'Không tìm thấy khiếu nại. Vui lòng quét lại mã QR trên máy.',
  orderNotClaimable:
    'Đơn này chưa hoặc không thuộc trường hợp được hoàn tiền. Nếu máy vừa báo sự cố, vui lòng gửi lại sau 1 phút.',
  claimAlreadyOpen: 'Đơn này đã được gửi khiếu nại. Chúng tôi sẽ liên hệ bạn sớm.',
  claimNotAssigned: 'Chỉ nhân viên được phân công cho phiếu này mới thực hiện được thao tác',
  claimClosed: 'Phiếu khiếu nại đã đóng',
  claimFeatureDisabled:
    'Chức năng khiếu nại hoàn tiền chưa được bật. Vui lòng liên hệ bộ phận kỹ thuật.',
  assigneeNotOperations: 'Người nhận xử lý phải là Operations Staff đang hoạt động',
  claimRateLimited: 'Bạn gửi quá nhiều lần. Vui lòng thử lại sau một phút.',
  orderRateLimited: 'Máy đang nhận quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.',
  // Thông báo trong ứng dụng cho nhân sự nền tảng
  claimSubmittedSubject: 'Phiếu khiếu nại hoàn tiền mới: {amount} {currency}',
  claimSubmittedContent:
    'Khách vừa gửi phiếu khiếu nại hoàn tiền {amount} {currency} cho đơn {order}. ' +
    'Hạn xử lý: {deadline}.',
  claimSubmittedUnlinkedContent:
    'Khách gửi khiếu nại hoàn tiền {amount} {currency} không có mã QR sự cố, ví dụ khi máy mất điện. ' +
    'Cần đối chiếu và chọn đơn trước khi hoàn. Hạn xử lý: {deadline}.',
  claimAssignedSubject: 'Bạn được giao phiếu khiếu nại hoàn tiền',
  claimAssignedContent:
    'Bạn được giao xử lý phiếu khiếu nại hoàn tiền {amount} {currency} của đơn {order}. ' +
    'Hạn xử lý: {deadline}.',
  claimAssignedUnlinkedContent:
    'Bạn được giao xử lý khiếu nại hoàn tiền {amount} {currency} chưa rõ đơn. ' +
    'Cần đối chiếu và chọn đơn trước khi hoàn. Hạn xử lý: {deadline}.',
  // Khiếu nại không cần mã (ADR-0052)
  claimPaidAtInFuture: 'Thời điểm thanh toán không được ở tương lai',
  claimPaidAtTooOld: 'Chỉ nhận khiếu nại cho giao dịch trong vòng {days} ngày',
  claimDescriptionRequired: 'Vui lòng mô tả sự cố bạn gặp phải',
  claimMachineUnknown: 'Không tìm thấy máy có mã này. Vui lòng xem lại mã in trên tem dán máy.',
  claimTooManyOpen:
    'Email này đang có nhiều khiếu nại chờ xử lý. Vui lòng đợi kết quả trước khi gửi thêm.',
  claimNotManual: 'Phiếu này được gửi từ mã QR trên máy nên đã có đơn',
  claimNotLinked: 'Chọn đơn của khách trước khi ghi nhận hoàn tiền',
  claimOrderNotFound: 'Không tìm thấy đơn này',
  claimOrderTaken: 'Đơn này đã có phiếu khiếu nại khác',
  claimRelinkHasEvidence:
    'Phiếu đã có bằng chứng camera của đơn đang chọn. Gỡ bằng chứng trước khi đổi đơn.',
  manualReviewSubject: 'Đơn cần kiểm tra thủ công: {amount} {currency}',
  manualReviewContent:
    'Đơn {order} đã nhận tiền nhưng chưa giao được lượt xịt bình thường. ' +
    'Kiểm tra trong mục Đơn cần kiểm tra và hoàn tiền nếu cần.',
  // Email gửi khách và tra cứu phiếu (ADR-0031) — không bao giờ chèn tài khoản ngân hàng vào đây.
  claimLookupRateLimited: 'Bạn tra cứu quá nhiều lần. Vui lòng thử lại sau một phút.',
  claimReceiptEmailSubject: 'ScentStation đã nhận khiếu nại {code}',
  claimEmailEyebrow: 'Khiếu nại hoàn tiền',
  claimEmailCodeLabel: 'Mã khiếu nại',
  claimEmailAmountLabel: 'Số tiền',
  claimEmailDeadlineLabel: 'Hạn xử lý dự kiến',
  claimEmailOutcomeLabel: 'Kết quả',
  claimReceiptEmailHeading: 'Chúng tôi đã tiếp nhận khiếu nại của Quý khách',
  claimReceiptEmailIntro:
    'ScentStation xin cảm ơn Quý khách đã phản hồi. Khiếu nại hoàn tiền của Quý khách đã được ghi nhận và sẽ được xử lý trong thời hạn dưới đây.',
  claimReceiptEmailAction: 'Theo dõi tiến độ',
  claimReceiptEmailKeepCode:
    'Vui lòng giữ lại mã khiếu nại để tra cứu hoặc trao đổi với bộ phận hỗ trợ khi cần.',
  claimClosedEmailSubject: 'Khiếu nại {code} đã có kết quả',
  claimClosedEmailHeading: 'Khiếu nại của Quý khách đã có kết quả',
  claimClosedEmailIntro:
    'ScentStation xin thông báo khiếu nại hoàn tiền {code} của Quý khách đã được xử lý với kết quả: {outcome}.',
  claimClosedEmailAction: 'Xem chi tiết',
  claimClosedEmailThanks: 'Cảm ơn Quý khách đã tin dùng ScentStation.',
  claimOutcomeRefunded: 'đã hoàn tiền',
  claimOutcomeRejected: 'không được chấp nhận',
  claimOutcomeExpired: 'đã hết hạn xử lý',
} as const;
