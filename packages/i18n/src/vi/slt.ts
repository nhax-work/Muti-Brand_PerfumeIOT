/** Hóa đơn thuê slot và bảng giá (FR-SLT, ADR-0006). */
export const slt = {
  packageNameTaken: 'Đã có gói thuê mang tên này',
  storagePlanNameTaken: 'Đã có gói bảo quản mang tên này',
  lastActiveStoragePlan:
    'Không thể ngừng mở bán gói bảo quản cuối cùng — mỗi lượt thuê bắt buộc chọn một gói bảo quản',
  slotNotForRent: 'Slot chưa được mở cho thuê hoặc không có giá niêm yết',
  emptyCart: 'Giỏ hàng không được rỗng',
  duplicateSlotInCart: 'Không thể chọn cùng một slot nhiều lần trong một phiên thanh toán',
  storagePlanRequired: 'Gói bảo quản là bắt buộc cho mỗi slot trong phiên thanh toán',
  packageNotFoundOrInactive: 'Gói thuê không tồn tại hoặc đã ngừng mở bán',
  planNotFoundOrInactive: 'Gói bảo quản không tồn tại hoặc đã ngừng mở bán',
  productDiscontinued: 'Sản phẩm đã ngừng kinh doanh, không thể gán vào slot',
  invalidPricePerSpray: 'Giá mỗi lượt xịt phải lớn hơn 0',
  slotOccupied: 'Slot đã được thuê hoặc đang bị giữ chỗ',
  rentalNotActive: 'Hóa đơn chưa thanh toán hoặc đã kết thúc',
  productNotOwned: 'Sản phẩm không thuộc thương hiệu thuê slot',
  emailNotVerified: 'Tài khoản chưa xác minh email, không thể tạo phiên thanh toán',
  agreementNotAccepted: 'Thương hiệu chưa đồng ý phiên bản hợp đồng khung hiện hành',
  agreementNotFound: 'Không tìm thấy phiên bản hợp đồng khung',
  agreementNotCurrent: 'Chỉ đồng ý được phiên bản hợp đồng khung hiện hành',
  agreementContentChanged: 'Nội dung hợp đồng khung đã thay đổi, vui lòng mở lại để xem bản mới',
  agreementVersionTaken: 'Mã phiên bản hợp đồng khung đã tồn tại',
  agreementAlreadyPublished:
    'Phiên bản hợp đồng khung này đã được công bố, nội dung và trạng thái công bố là bất biến',
  holdLimitReached:
    'Số slot giữ chỗ chưa thanh toán vượt quá giới hạn tối đa (tối đa 5 slot cho mỗi thương hiệu)',
  slotSwapNotAllowed:
    'Không thể đổi slot do quá thời hạn 48 giờ, đã lắp chai, đã đổi trước đó hoặc slot đích khác giá niêm yết',
  annexNotAccepted: 'Chưa đồng ý phụ lục điều khoản của phiên thanh toán',
  annexNotFound: 'Không tìm thấy phụ lục điều khoản cho phiên thanh toán này',
  annexContentChanged: 'Nội dung phụ lục đã thay đổi, vui lòng tải lại để xem bản mới nhất',
  slotSwapDifferentMachine: 'Chỉ có thể đổi sang slot trống trên cùng máy',
  slotSwapDifferentPrice: 'Slot đích phải có cùng giá thuê niêm yết với slot hiện tại',
  slotSwapTimeExpired: 'Đã quá thời hạn 48 giờ kể từ lúc thanh toán để đổi slot',
  slotSwapAlreadySwapped: 'Hóa đơn này đã được đổi slot một lần, không thể đổi tiếp',
  slotSwapBottleInstalled: 'Hóa đơn đã lắp chai đầu tiên, không thể đổi slot',
  slotSwapNotDraft: 'Hóa đơn không ở trạng thái chờ nạp hàng (DRAFT), không thể đổi slot',
  slotSwapUnpaid: 'Hóa đơn chưa thanh toán, không thể đổi slot',
  checkoutPaidSubject: '[ScentStation] Xác nhận thanh toán thuê slot thành công ({invoices})',
  checkoutPaidContent:
    'Phiên thanh toán thuê slot {checkout} đã được xác nhận lúc {paidAt}. Mã hóa đơn: {invoices}. ' +
    'Bước tiếp theo: khai báo lô hàng gửi kho, nộp giấy tờ chính hãng và cấu hình sản phẩm cho slot. ' +
    'Thông báo này được lưu làm bằng chứng đối soát.',
  rentalActivatedSubject: '[ScentStation] Hóa đơn thuê slot bắt đầu có hiệu lực ({invoiceNumber})',
  rentalActivatedContent:
    'Hóa đơn thuê slot {invoiceNumber} đã bắt đầu có hiệu lực từ {startsAt} đến {endsAt}. ' +
    'Thông báo này được lưu làm bằng chứng đối soát.',
  rentalExpiringT7Subject: '[ScentStation] Cảnh báo hóa đơn thuê slot sắp hết hạn trong 7 ngày',
  rentalExpiringT7Content:
    'Các hóa đơn sau sắp hết hạn vào ngày {expiryDate}: {invoices}. ' +
    'Vui lòng truy cập hệ thống để gia hạn hoặc rút lại yêu cầu không gia hạn: {actionLinks}',
  rentalExpiringT3Subject:
    '[ScentStation] Nhắc nhở lần 2: Hóa đơn thuê slot sắp hết hạn trong 3 ngày',
  rentalExpiringT3Content:
    'Các hóa đơn sau sắp hết hạn vào ngày {expiryDate}: {invoices}. ' +
    'Nếu không gia hạn trước ngày kết thúc, hóa đơn sẽ chuyển sang giai đoạn ân hạn có tính phí lưu kho và nguy cơ thanh lý hàng tồn: {actionLinks}',
  rentalGraceEnteredSubject:
    '[ScentStation] Hóa đơn thuê slot đã chuyển sang giai đoạn ân hạn ({invoiceNumber})',
  rentalGraceEnteredContent:
    'Hóa đơn {invoiceNumber} đã hết hạn và chuyển sang giai đoạn ân hạn đến ngày {graceEndsAt}. ' +
    'Phí ân hạn phát sinh hằng ngày. Quý khách vui lòng gia hạn để duy trì slot và tránh thanh lý hàng tồn.',
  rentalRenewedSubject: '[ScentStation] Gia hạn hóa đơn thuê slot thành công ({invoiceNumber})',
  rentalRenewedContent:
    'Hóa đơn gia hạn {invoiceNumber} đã được kích hoạt thành công, bắt đầu từ {startsAt} đến {endsAt}. ' +
    'Hóa đơn cũ đã chuyển sang trạng thái RENEWED và việc tính phí ân hạn (nếu có) đã dừng lại.',
  rentalNotLiquidated: 'Hóa đơn không ở trạng thái thanh lý',
  rentalBottleStillActive:
    'Không thể đóng hóa đơn do chai nước hoa trong slot vẫn còn dung lượng và chưa tháo',
  rentalLiquidatedSubject: '[ScentStation] Hóa đơn thuê slot đã được thanh lý ({invoiceNumber})',
  rentalLiquidatedContent:
    'Hóa đơn {invoiceNumber} đã quá thời hạn ân hạn và được chuyển sang thanh lý. Toàn bộ chai tồn tại slot đã chuyển quyền sở hữu sang nền tảng.',
  rentalClosedSubject: '[ScentStation] Hóa đơn thuê slot đã đóng ({invoiceNumber})',
  rentalClosedContent: 'Hóa đơn {invoiceNumber} đã được đóng và slot đã được giải phóng.',
  // Bảo hiểm hàng hóa (FR-SLT-44 ÷ 46, ADR-0018)
  compensationAlreadyPaid: 'Khoản bồi thường này đã được ghi nhận chi trả',
  compensationCreatedSubject: 'Chai {bottle} hư hỏng — đã ghi nhận khoản bồi thường {amount} đ',
  compensationCreatedContent:
    'Chai {bottle} bị hư hỏng khi nền tảng đang giữ. Khoản bồi thường {amount} đ theo gói bảo quản đã được ghi nhận và chờ chi trả.',
  compensationPaidSubject: 'Đã chi trả bồi thường chai {bottle}',
  compensationPaidContent:
    'Khoản bồi thường {amount} đ cho chai {bottle} đã được chuyển khoản. Mã giao dịch: {reference}.',
  pricePerSprayFollowsProduct:
    'Giá mỗi lượt xịt đặt theo sản phẩm. Sửa giá ở trang Sản phẩm, mọi slot bán sản phẩm đó đổi theo.',
  nonRenewalRequestedSubject: 'Thương hiệu báo không gia hạn hóa đơn {invoiceNumber}',
  nonRenewalRequestedContent:
    'Hóa đơn {invoiceNumber} sẽ không gia hạn và kết thúc ngày {endsAt}. Hình thức nhận hàng: ' +
    '{method}. Chuẩn bị tháo chai và lập phiếu trả hàng khi hóa đơn kết thúc.',
  // ADR-0035: khóa đổi sản phẩm của slot.
  productLockedInstalled:
    'Slot đã lắp chai cho hóa đơn này nên không đổi được sản phẩm. Sản phẩm giữ nguyên tới hết hóa đơn.',
  productLockedStock:
    'Kho đã có hàng của sản phẩm đang gán để lắp vào slot này nên không đổi được sản phẩm.',
  productLockedRefillSession: 'Kho đang nạp chai cho slot này nên chưa đổi được sản phẩm.',
  productLockedRefillRequest:
    'Slot còn yêu cầu bổ sung chưa hoàn tất. Hủy yêu cầu hoặc chờ kho nạp xong rồi mới đổi sản phẩm.',
  productChangedSubject: '{brand} đổi sản phẩm slot {slot} trên {machine}',
  productChangedContent:
    '{brand} đổi sản phẩm của slot {slot} trên {machine} từ {from} sang {to}. Không chuẩn bị chai ' +
    '{from} cho slot này nữa; việc cần nạp đã cập nhật theo sản phẩm mới.',
  decommissionBusy:
    'Máy còn phiên thuê chưa thanh toán hoặc phiếu nạp đang mở. Đợi xử lý xong rồi báo gỡ.',
  decommissionOutagePending:
    'Máy còn lần ngừng bán đã kết thúc nhưng chưa duyệt. Duyệt hoặc từ chối trước khi báo gỡ.',
  noOngoingOutage: 'Máy không có lần ngừng bán đang dở nên không cần chọn duyệt hay từ chối',
  ongoingOutageDecisionRequired:
    'Máy đang có lần ngừng bán chưa kết thúc. Hãy chọn đồng ý hay từ chối bù ngày.',
  machineDecommissionedSubject: 'Máy {machine} sắp được gỡ — vui lòng chọn cách xử lý',
  machineDecommissionedContent:
    'Máy {machine} sắp được gỡ. Hóa đơn bị ảnh hưởng: {invoices}. Vui lòng chọn chuyển slot hoặc hoàn tiền trước {respondBy}. Quá hạn, hệ thống sẽ chọn hoàn tiền và trả hàng tại kho.',
  terminatedByDecommission: 'Kết thúc do gỡ máy {machine}',
  relocationNotAllowed: 'Hóa đơn này không chuyển slot được, chỉ chọn được hoàn tiền',
  relocationSlotNotAllowed:
    'Slot này không chuyển tới được. Hãy chọn slot ở máy khác đang hoạt động.',
  relocationAlreadyDecided: 'Lựa chọn cho hóa đơn này đã được quyết định hoặc đã quá hạn',
  relocationAlreadyRefunded: 'Khoản hoàn tiền này đã được ghi nhận',
  relocationNotRefundable: 'Thương hiệu chưa chọn hoàn tiền cho hóa đơn này',
  rentalAwaitingRelocation: 'Hóa đơn đang chờ xử lý do gỡ máy nên chưa thực hiện được',
  relocationAutoRefundSubject: 'Đã tự chọn hoàn tiền cho hóa đơn {invoiceNumber}',
  relocationAutoRefundContent:
    'Đã quá hạn chọn cách xử lý khi gỡ máy {machine}. Hệ thống chọn hoàn tiền cho hóa đơn {invoiceNumber} và trả hàng tại kho.',
  relocationDecidedSubject: '{brand} đã có cách xử lý cho slot {slot} trên {machine}',
  relocationMovedContent:
    '{brand} chuyển sang slot khác. Tháo chai của slot {slot} trên {machine} về kho để lắp lại ở slot mới.',
  relocationRefundContent:
    'Hóa đơn của {brand} ở slot {slot} trên {machine} kết thúc và được hoàn tiền. Tháo chai rồi lập phiếu trả hàng cho mã hợp đồng thuê {rentalId}.',
  relocationResumedSubject: 'Kỳ thuê của hóa đơn {invoiceNumber} đã chạy tiếp',
  relocationResumedContent:
    'Kỳ thuê của hóa đơn {invoiceNumber} đã chạy tiếp ở slot mới. Hạn mới: {endsAt}.',
  relocationRefundedSubject: 'Đã hoàn tiền hóa đơn {invoiceNumber}',
  relocationRefundedContent:
    'Nền tảng đã chuyển {amount} {currency} cho hóa đơn {invoiceNumber}. Mã giao dịch có trong mục Gỡ máy.',
  outageAlreadyDecided: 'Lần ngừng bán này đã được duyệt hoặc từ chối',
  outageNotEnded: 'Máy chưa bán lại nên chưa quyết định được',
  outageCompensatedSubject: 'Đã cộng ngày thuê vì máy {machine} ngừng bán',
  outageCompensatedContent:
    'Máy {machine} đã ngừng bán nhiều giờ liên tục. Ngày thuê được cộng: {rentals}.',
  outageCompensatedLine: '{invoiceNumber} thêm {days} ngày, hạn mới {endsAt}',
} as const;

export const slotInterestLevel = {
  LOW: 'Thấp',
  MEDIUM: 'Trung bình',
  HIGH: 'Cao',
} as const;

export const machineDecommissionReason = {
  MACHINE_REMOVED: 'Gỡ máy',
  LOCATION_CLOSED: 'Đóng địa điểm',
} as const;

export const rentalRelocationStatus = {
  PENDING: 'Chờ chọn',
  RELOCATED: 'Đã chuyển slot',
  REFUND_PENDING: 'Chờ hoàn tiền',
  REFUNDED: 'Đã hoàn tiền',
} as const;

export const machineOutageStatus = {
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đã cộng ngày',
  REJECTED: 'Đã từ chối',
} as const;

export const storageCompensationStatus = {
  PENDING: 'Chờ chi trả',
  PAID: 'Đã chi trả',
} as const;
