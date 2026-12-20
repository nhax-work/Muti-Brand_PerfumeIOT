/**
 * Tồn kho, Khai báo gửi hàng, Giấy tờ chính hãng và Phiếu nạp (FR-INV-01..35).
 */
export const inv = {
  refillPhotoRequired: 'Cần ít nhất một ảnh chứng minh đã nạp trước khi hoàn tất phiếu.',
  refillPhotoLimit: 'Mỗi phiếu nạp tối đa {max} ảnh.',
  refillPhotoUnsupported: 'Ảnh hoàn tất nạp phải là JPEG, PNG hoặc WebP hợp lệ.',
  shipmentEvidenceRequired:
    'Số lượng thực nhận khác khai báo: cần ít nhất một ảnh hoặc video bằng chứng.',
  shipmentEvidenceUnsupported:
    'Chỉ nhận ảnh JPEG, PNG, WebP hoặc video MP4/MOV có track video hợp lệ.',
  shipmentEvidenceFileRequired: 'Chọn một ảnh hoặc video bằng chứng.',
  shipmentEvidenceTooLarge: 'Video bằng chứng vượt quá {maxMb} MB.',
  shipmentEvidenceLimit: 'Mỗi phiếu tối đa {max} tệp bằng chứng.',
  shipmentEvidenceNotFound: 'Không tìm thấy bằng chứng đối soát.',
  shipmentVolumeMinimum: 'Tổng dung tích lô hàng (ml/chai × số lượng) phải tối thiểu {min} ml',
  // ADR-0038 mục 4: dung tích chai theo sản phẩm
  productVolumeMissing:
    'Sản phẩm chưa có dung tích chai. Cập nhật dung tích sản phẩm trước khi khai báo gửi hàng',
  declaredVolumeMismatch: 'Dung tích chai phải bằng dung tích của sản phẩm ({volume} ml)',
  receivedVolumeRequired: 'Nhập dung tích ghi trên nhãn chai thực nhận',
  shipmentDeclared: 'Đã tạo khai báo gửi hàng đến kho',
  shipmentReceived: 'Đã xác nhận tiếp nhận hàng tại kho',
  shipmentDiscrepancy: 'Đã ghi nhận đối soát có chênh lệch số lượng',
  batchCreated: 'Đã tạo lô hàng tồn kho mới',
  batchNotApproved: 'Lô của chai này chưa được duyệt giấy tờ chính hãng — chưa lắp vào slot được',
  batchApproved: 'Đã duyệt giấy tờ chính hãng cho lô hàng',
  batchRejected: 'Đã từ chối giấy tờ chính hãng cho lô hàng',
  authenticitySubmitted: 'Đã nộp giấy tờ chính hãng để chờ duyệt',
  bottleRegistered: 'Đã đăng ký chai nước hoa vào kho',
  refillSessionOpened: 'Đã mở phiếu nạp nước hoa',
  refillSessionClosed: 'Đã hoàn tất phiếu nạp và kiểm tra an toàn',
  checklistRequired: 'Bắt buộc hoàn thành checklist an toàn trước khi đóng phiếu',

  brandAccountOnly: 'Chỉ tài khoản thuộc thương hiệu mới thực hiện được thao tác này',
  productNotOwned: 'Sản phẩm không thuộc thương hiệu của bạn',
  shipmentNotFound: 'Không tìm thấy khai báo gửi hàng',
  shipmentAlreadyProcessed: 'Khai báo này đã được tiếp nhận hoặc đã hủy',
  bottleNotInHandedOverReturn: 'Chai không thuộc phiếu trả hàng đã bàn giao này',
  shipmentPhotoFileRequired: 'Chọn một tệp ảnh để tải lên',
  shipmentPhotoTooLarge: 'Ảnh vượt quá {maxMb} MB',
  shipmentPhotoUnsupported: 'Chỉ nhận ảnh JPEG, PNG hoặc WebP hợp lệ',
  shipmentPhotoLimit: 'Mỗi loại ảnh tối đa {max} ảnh',
  shipmentPhotoNotFound: 'Không tìm thấy ảnh của khai báo',
  discrepancyNotesRequired:
    'Số chai hoặc dung tích chai thực nhận lệch khai báo — bắt buộc ghi chú lý do',
  batchNumberTaken: 'Số lô này đã tồn tại cho sản phẩm của thương hiệu',
  brandNotFound: 'Không tìm thấy thương hiệu',
  productNotFound: 'Không tìm thấy sản phẩm nước hoa',
  expiryDateNotFuture: 'Hạn sử dụng phải sau ngày hôm nay',
  expiryBeforeShipDate: 'Hạn sử dụng phải sau ngày gửi dự kiến',
  expectedShipDatePast: 'Ngày gửi dự kiến phải là hôm nay hoặc trong tương lai',
  batchExpiryRequired: 'Lô chưa có hạn sử dụng — nhập hạn in trên chai để nộp giấy tờ',
  slotEmpty: 'Slot hiện không có chai nào đang lắp',
  rentalNonRenewalUseReturn:
    'Hóa đơn đã báo không gia hạn — vui lòng tháo chai qua luồng lập phiếu trả hàng',
  adjustmentReasonRequired: 'Bắt buộc nhập lý do điều chỉnh tồn kho',
  adjustmentSlotMismatch: 'Slot được chọn không khớp với slot mà chai đang lắp',
  batchBottleIdentifierTaken:
    'Mã chai sinh từ số lô này trùng với chai đã đăng ký trước — hãy dùng số lô khác',
  bottleIdentifierTooLong: 'Mã sản phẩm và số lô quá dài để sinh mã chai — hãy rút ngắn số lô',
  receivedQuantityTooLarge: 'Số thực nhận vượt quá giới hạn cho một lần tiếp nhận',
  batchNotFound: 'Không tìm thấy lô hàng',
  authenticityAlreadyApproved: 'Lô đã được duyệt giấy tờ chính hãng, không nộp lại được',
  authenticityNotPending: 'Lô không ở trạng thái chờ duyệt giấy tờ',
  documentSubmissionExpired:
    'Đã quá hạn nộp giấy tờ chính hãng ({days} ngày kể từ khi thanh toán hóa đơn)',
  reasonRequired: 'Bắt buộc nhập lý do',
  cancelReasonRequired: 'Nhập lý do hủy phiếu nạp',
  bottleIdentifierTaken: 'Mã định danh chai đã tồn tại trong thương hiệu',
  bottleNotFound: 'Không tìm thấy chai',
  bottleNotOwned: 'Chai không thuộc thương hiệu đang thuê slot',
  bottleNotInStock: 'Chai không còn trong kho (đã lắp, hỏng, hết hoặc đã trả)',
  bottleExpired: 'Chai đã quá hạn sử dụng',
  productMismatch: 'Sản phẩm của chai khác sản phẩm thương hiệu đã cấu hình cho slot',
  slotNotFound: 'Không tìm thấy slot',
  machineBusy: 'Máy còn đơn chờ thanh toán hoặc lượt xịt đang chờ khách — thử lại sau',
  rentalNotStockable: 'Slot chưa có hóa đơn thuê đã thanh toán nên chưa nhận chai',
  refillSessionOpen: 'Slot đang có phiếu nạp mở',
  refillSessionNotOpen: 'Phiếu nạp đã đóng hoặc đã hủy',
  refillSessionNotFound: 'Không tìm thấy phiếu nạp',
  damageReasonRequired: 'Bắt buộc nhập lý do hư hỏng',
  damagePhotoRequired: 'Bắt buộc tải lên ít nhất một ảnh chai hư hỏng',
  damagePhotoLimit: 'Tối đa {max} ảnh cho một lần ghi nhận hư hỏng',
  damagePhotoUnsupported: 'Chỉ nhận ảnh JPEG, PNG hoặc WebP hợp lệ',
  bottleAlreadyDamaged: 'Chai này đã được ghi nhận hư hỏng',
  bottleHandedOver:
    'Chai đã bàn giao trả thương hiệu, nền tảng không còn giữ nên không ghi nhận hư hỏng được',

  // FR-INV-20 (ADR-0038 mục 7): lô sắp hết hạn
  batchExpiringSubject: 'Lô {batch} ({product}) sắp hết hạn ngày {date}',
  batchExpiringContent:
    'Lô {batch} ({product}) hết hạn ngày {date}. Còn {remaining} chai dùng được: {inStock} chai trong kho; đang lắp tại: {installed}.',
  batchExpiringSlot: '{machine} – ngăn {slot}',

  // FR-INV-40, 41 (ADR-0038 mục 5): phiếu chiết, tem niêm phong
  decantBottleVolumeInvalid: 'Dung tích mỗi chai nền tảng phải lớn hơn 0 và không quá {max} ml',
  decantPhotoRequired: 'Bắt buộc chụp ảnh chai gốc còn niêm phong trước khi mở',
  decantPhotoLimit: 'Tối đa {max} ảnh cho một phiếu chiết',
  decantPhotoUnsupported: 'Chỉ nhận ảnh JPEG, PNG hoặc WebP hợp lệ',
  decantNotEnoughOriginals: 'Lô chỉ còn {available} chai gốc trong kho',
  decantOutExceedsIn:
    'Tổng ml rót ra ({volumeOut} ml) lớn hơn tổng ml của các chai gốc ({volumeIn} ml)',
  decantLossNotesRequired: 'Hao hụt quá {max}% — bắt buộc ghi chú lý do',
  decantSessionNotFound: 'Không tìm thấy phiếu chiết',
  decantCancelReasonRequired: 'Nhập lý do hủy phiếu chiết',
  decantAlreadyCancelled: 'Phiếu chiết này đã hủy',
  decantBottleUsed:
    'Chai nền tảng {identifier} đã lắp, đã dùng hoặc đã điều chỉnh — không hủy được phiếu. Hãy sửa bằng điều chỉnh tồn kho',
  decantBottleReferenced:
    'Chai nền tảng của phiếu đã có trong phiếu nạp hoặc hồ sơ khác — không hủy được phiếu. Hãy sửa bằng điều chỉnh tồn kho',
  decantLossSubject: 'Hao hụt cao khi chiết lô {batch} ({product})',
  decantLossContent:
    'Kho chiết lô {batch} ({product}): {volumeIn} ml vào, {volumeOut} ml ra, hao hụt {loss} ml ({percent}%). Lý do: {notes}',
  bottleNotDecanted:
    'Đây là chai gốc của thương hiệu — phải chiết sang chai nền tảng có tem trước khi lắp',
  sealCodeInvalid: 'Mã tem không khớp chai đã chọn — không lắp chai này',
  // FR-INV-43 (ADR-0062 mục 2)
  bottleNotDetected: 'Máy báo slot không có bình. Cắm bình vào slot rồi đóng phiếu',
  sealCodeDuplicate: 'Danh sách mã tem có mã bị trùng lặp',
  sealCodeTaken: 'Mã tem đã được sử dụng cho một chai khác trong hệ thống',
  sealCodeNotDeclared: 'Mã tem {code} không nằm trong danh sách tem đã cấp cho khai báo này',
  sealCodeCountMismatch:
    'Số lượng mã tem thực nhận ({count}) phải bằng số chai thực nhận ({quantity})',
  decantDisabledForInventory:
    'Kho không còn quyền tạo phiếu chiết mới — thương hiệu tự chiết và dán tem từ hệ thống',
  emptyIssueNotFound: 'Không tìm thấy phiếu cấp chai rỗng',
  emptyIssueInvalidState: 'Trạng thái phiếu cấp chai rỗng không hợp lệ cho thao tác này',
  emptyIssueDiscrepancyNotesRequired:
    'Số chai rỗng thực nhận khác số lượng đã xuất — bắt buộc ghi chú lý do',
  emptyIssueQuantityInvalid: 'Số lượng chai rỗng phải là số nguyên dương',
  bottleVolumeCountMismatch: 'Có {count} dung tích nhưng {quantity} chai — mỗi chai một dung tích',
  emptyIssueQuantityBelowRequested: 'Phải xuất ít nhất {min} chai như thương hiệu yêu cầu',
  emptyIssueUnboxingRequired:
    'Vui lòng tải ít nhất một ảnh hoặc video khui hàng trước khi xác nhận đã nhận',
  emptyIssueProfileAddressMissing:
    'Thương hiệu chưa khai báo địa chỉ trong hồ sơ — vui lòng cập nhật hồ sơ hoặc nhập địa chỉ nhận hàng',
  emptyIssueShippingAddressRequired:
    'Vui lòng nhập địa chỉ nhận hàng hoặc chọn địa chỉ từ hồ sơ thương hiệu',
  emptyIssueRequested: 'Đã gửi yêu cầu cấp chai nền tảng rỗng',
  emptyIssueIssued: 'Đã xác nhận xuất chai nền tảng rỗng cho thương hiệu',
  emptyIssueReceived: 'Đã xác nhận nhận đủ chai nền tảng rỗng',
  emptyIssueDiscrepancy: 'Đã ghi nhận chênh lệch khi nhận chai nền tảng rỗng',
  emptyIssueCancelled: 'Đã hủy yêu cầu cấp chai rỗng',
  emptyIssueRequestedSubject: 'Yêu cầu cấp chai rỗng mới: {brand}',
  emptyIssueRequestedContent: 'Thương hiệu {brand} vừa yêu cầu cấp {quantity} chai nền tảng rỗng.',
  emptyIssueIssuedSubject: 'Kho đã xuất {quantity} chai nền tảng rỗng',
  emptyIssueIssuedContent: 'Kho nền tảng vừa xuất {quantity} chai rỗng cho thương hiệu bạn.',
  emptyIssueReceivedSubject: 'Thương hiệu {brand} đã nhận đủ chai rỗng',
  emptyIssueReceivedContent: 'Thương hiệu {brand} xác nhận đã nhận đủ {received} chai rỗng.',
  emptyIssueDiscrepancySubject: 'Chênh lệch nhận chai rỗng: {brand}',
  emptyIssueDiscrepancyContent:
    'Kho xuất {issued} chai rỗng, thương hiệu {brand} xác nhận nhận {received} chai. Ghi chú: {notes}',
  bottleDecanted: 'Chai gốc đã chiết hết sang chai nền tảng, không còn hàng',
  newShipmentSubject: 'Khai báo gửi hàng mới: {product}',
  newShipmentContent: 'Thương hiệu vừa khai báo gửi {quantity} chai {product} đến kho.',
  authenticitySubmittedSubject: 'Lô {batch} chờ duyệt giấy tờ chính hãng',
  authenticitySubmittedContent:
    'Thương hiệu vừa nộp giấy tờ chính hãng cho lô {batch} ({product}). ' +
    'Chai của lô chưa lắp được vào slot cho tới khi giấy tờ được duyệt.',
  authenticityApprovedSubject: 'Lô {batch} đã được duyệt giấy tờ chính hãng',
  authenticityApprovedContent:
    'Giấy tờ chính hãng của lô {batch} ({product}) đã được duyệt. Chai của lô này lắp được vào slot.',
  authenticityRejectedSubject: 'Lô {batch} bị từ chối giấy tờ chính hãng',
  authenticityRejectedContent:
    'Giấy tờ chính hãng của lô {batch} ({product}) bị từ chối. Lý do: {reason}. Vui lòng nộp lại.',
  lowStockAlertTitle: 'Slot {slot} sắp hết nước hoa',
  lowStockAlertContent:
    'Slot {slot} còn {remainingMl} ml (khoảng {sprays} lượt), dưới ngưỡng {thresholdMl} ml.',
  // Slot chưa hiệu chuẩn liều: không quy ra số lượt
  lowStockAlertUncalibrated: 'Slot {slot} còn {remainingMl} ml, dưới ngưỡng {thresholdMl} ml.',
  slotEmptyAlertTitle: 'Slot {slot} đã hết nước hoa',
  slotEmptyAlertContent:
    'Slot {slot} còn {remainingMl} ml, không đủ một lượt {dosageMl} ml — slot đã ngừng bán.',
  slotEmptyAlertUncalibrated: 'Chai ở slot {slot} đã hết, còn {remainingMl} ml.',
  shipmentReceivedSubject: 'Kho đã nhận hàng: {product}',
  shipmentReceivedContent:
    'Kho đã nhận đủ {received} chai {product} loại {receivedVolume} ml theo khai báo gửi hàng.',
  shipmentDiscrepancySubject: 'Hàng nhận về lệch khai báo: {product}',
  shipmentDiscrepancyContent:
    'Bạn khai gửi {declared} chai {product} loại {declaredVolume} ml, kho nhận {received} chai loại {receivedVolume} ml. Ghi chú của kho: {notes}',
  shipmentRejected: 'Đã từ chối khai báo gửi hàng',
  shipmentRejectedSubject: 'Khai báo gửi hàng bị từ chối: {product}',
  shipmentRejectedContent: 'Kho đã từ chối khai báo gửi {declared} chai {product}. Lý do: {reason}',
} as const;

export const shipmentStatus = {
  DECLARED: 'Đã khai báo',
  RECEIVED: 'Đã nhận khớp',
  DISCREPANCY: 'Lệch số lượng',
  CANCELLED: 'Đã hủy',
} as const;

export const emptyBottleIssueStatus = {
  REQUESTED: 'Đã yêu cầu',
  ISSUED: 'Đã xuất gửi',
  RECEIVED: 'Đã nhận đủ',
  DISCREPANCY: 'Lệch số lượng',
  CANCELLED: 'Đã hủy',
} as const;

export const authenticityStatus = {
  NOT_SUBMITTED: 'Chưa nộp giấy tờ',
  PENDING: 'Chờ duyệt',
  APPROVED: 'Chính hãng (Đã duyệt)',
  REJECTED: 'Từ chối duyệt',
} as const;

export const bottleStatus = {
  IN_STOCK: 'Trong kho',
  INSTALLED: 'Đang lắp',
  LOW: 'Sắp hết',
  EMPTY: 'Đã hết',
  DAMAGED: 'Hư hỏng',
  EXPIRED: 'Hết hạn',
  LIQUIDATED: 'Đã thanh lý',
  RETURNED_TO_BRAND: 'Chờ trả thương hiệu',
  DECANTED: 'Đã chiết',
} as const;

export const refillSessionStatus = {
  STARTED: 'Đang thao tác',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
} as const;

/** Loại việc cần nạp (ADR-0026). */
export const refillWorkKind = {
  FIRST_INSTALL: 'Lắp chai đầu tiên',
  REFILL_REQUEST: 'Theo yêu cầu bổ sung',
  LOW_STOCK: 'Sắp hết',
} as const;

/** Lý do việc cần nạp chưa làm được (ADR-0026). */
export const refillWorkBlocker = {
  PRODUCT_NOT_ASSIGNED: 'Thương hiệu chưa gán sản phẩm cho slot',
  REQUEST_NOT_APPROVED: 'Yêu cầu bổ sung chờ Super Admin duyệt',
  NO_STOCK: 'Kho chưa có chai của sản phẩm này',
  DOCS_NOT_APPROVED: 'Lô hàng chưa được duyệt giấy tờ chính hãng',
  NEEDS_DECANT: 'Kho chỉ còn chai gốc — chiết sang chai nền tảng trước',
} as const;
