export const mnt = {
  startRequired: 'Mở phiếu tại máy trước khi ghi kết quả xử lý.',
  ticketNotFound: 'Không tìm thấy phiếu bảo trì',
  cannotAssignClosed: 'Không thể phân công phiếu đã đóng',
  cannotResolveClosed: 'Không thể xử lý phiếu đã đóng',
  invalidStaff: 'Nhân viên vận hành được chọn không hợp lệ',
  diagnosisRequired: 'Chẩn đoán sự cố là bắt buộc',
  correctiveActionRequired: 'Biện pháp khắc phục là bắt buộc',
  checklistIncomplete: 'Checklist kiểm tra sau bảo trì chưa hoàn thành',
  postTestIncomplete:
    'Máy còn phiếu bảo trì chưa hoàn tất checklist sau bảo trì; checklist phải đạt thì máy mới bán lại bình thường',
  postTestRequired:
    'Máy đã vào bảo trì nhưng chưa có phiếu nào đạt checklist sau lần đó. Tạo phiếu, ghi kết quả xử lý và hoàn tất checklist trước khi cho máy bán lại bình thường',
  ticketClosed: 'Phiếu bảo trì đã hoàn tất hoặc đã đóng',
  cannotStartResolved: 'Phiếu đã ghi kết quả xử lý, hãy hoàn tất checklist thay vì mở lại',
  resultRequiredBeforePass: 'Cần ghi kết quả xử lý trước khi hoàn tất checklist',
  bottlesMissingAtPass:
    'Công tắc bình chưa thấy bình ở slot {slots}. Lắp lại đủ bình như lúc nạp rồi mới đạt kiểm tra.',
  evidenceFileRequired: 'Vui lòng chọn tệp ảnh bằng chứng',
  evidenceFileTooLarge: 'Kích thước ảnh bằng chứng vượt quá giới hạn cho phép',
  evidenceUnsupported: 'Định dạng ảnh bằng chứng không được hỗ trợ (chỉ nhận JPEG, PNG, WebP)',
  activityAssigned: 'Phân công cho nhân viên {staff}',
  activityStarted: 'Mở phiếu bảo trì tại máy',
  activityEvidence: 'Tải lên ảnh bằng chứng bảo trì',
  // FR-MNT-20 (ADR-0038 mục 2): phiếu bảo hành
  activityWarrantySent: 'Gửi bảo hành: {provider}, mã phiếu {reference}',
  systemCategory: 'Nhóm sự cố này chỉ hệ thống tạo, hãy chọn nhóm khác',
  warrantyProviderRequired: 'Phiếu bảo hành phải ghi nhà cung cấp nhận bảo hành',
  warrantyFieldsNotAllowed: 'Chỉ phiếu bảo hành mới có nhà cung cấp và mã phiếu bảo hành',
  notWarrantyTicket: 'Phiếu này không phải phiếu bảo hành',
  cannotWarrantyResolved: 'Phiếu đã ghi kết quả xử lý, không gửi bảo hành được nữa',
  // ADR-0037 mục 1: lý do trong lịch sử chế độ máy
  modeReasonStarted: 'Mở phiếu bảo trì {ticket}',
  modeReasonPassed: 'Phiếu bảo trì {ticket} đạt checklist',
  // FR-MNT-18, FR-MNT-19: kiểm tra định kỳ
  periodicDescription: 'Kiểm tra định kỳ: kiểm tra lỗi và vệ sinh máy',
  periodicReminderSubject: 'Sắp đến hạn kiểm tra định kỳ: {machine}',
  periodicOverdueSubject: 'Quá hạn kiểm tra định kỳ: {machine}',
  periodicReminderContent:
    'Máy {machine} đến hạn kiểm tra định kỳ lúc {deadline} (phiếu {ticket}). Vui lòng kiểm tra, vệ sinh máy và chụp ảnh bằng chứng.',
  // FR-ALR-14: phiếu quá hạn
  overdueTitle: 'Phiếu bảo trì {ticket} quá hạn',
  overdueContent:
    'Phiếu {ticket} tại máy {machine} đã quá hạn xử lý ({deadline}) mà chưa hoàn tất.',
  overdueResolved: 'Phiếu {ticket} đã đạt checklist',
  // FR-ALR-13 (ADR-0038 mục 1): phiếu tự tạo từ cảnh báo nghiêm trọng
  autoTicketDescription: 'Tự tạo từ cảnh báo: {title}',
  autoTicketSubject: 'Phiếu bảo trì {ticket} tự tạo tại máy {machine}',
  autoTicketContent:
    'Hệ thống tự tạo phiếu {ticket} tại máy {machine} từ cảnh báo "{title}". Hạn xử lý: {deadline}.',
  // ADR-0050: phiếu tự tạo khi nhân viên tự chuyển máy sang bảo trì
  operatorTicketDescription: 'Nhân viên chuyển máy sang bảo trì',
  activityCancelled: 'Máy về hoạt động trước khi vào bảo trì, phiếu không còn cần xử lý',
  // ADR-0029: phân công phiếu bảo trì
  ticketAssignedSubject: 'Bạn được giao phiếu bảo trì {ticket}',
  ticketAssignedContent:
    'Bạn được giao phiếu bảo trì {ticket} tại máy {machine}, độ ưu tiên {priority}. Hạn xử lý: {deadline}.',
} as const;

export const ticketStatus = {
  OPEN: 'Mới tạo',
  ASSIGNED: 'Đã phân công',
  IN_PROGRESS: 'Đang xử lý',
  WAITING_PART: 'Chờ linh kiện',
  POST_TEST: 'Kiểm tra sau bảo trì',
  RESOLVED: 'Đã xử lý',
  CLOSED: 'Đã đóng',
  REOPENED: 'Mở lại',
} as const;

/** Loại thao tác trong nhật ký phiếu (`maintenance_activities.activity_type`). */
export const maintenanceActivity = {
  CREATED: 'Tạo phiếu',
  ASSIGNED: 'Phân công',
  STARTED: 'Mở phiếu tại máy',
  RESOLVED: 'Ghi kết quả xử lý',
  POST_TEST: 'Kiểm tra sau bảo trì',
  EVIDENCE_UPLOADED: 'Tải ảnh bằng chứng',
  WARRANTY_SENT: 'Gửi bảo hành',
  CANCELLED: 'Hủy phiếu',
} as const;

/**
 * Nhãn nhóm phiếu (`maintenance_tickets.category`). Người dùng chọn REPAIR, WARRANTY, OTHER; các nhóm còn
 * lại chỉ hệ thống tạo (ADR-0038). Phiếu cũ nhập tự do thì hiện nguyên chuỗi.
 */
export const ticketCategory = {
  REPAIR: 'Sửa chữa',
  WARRANTY: 'Bảo hành',
  OTHER: 'Khác',
  PERIODIC_INSPECTION: 'Kiểm tra định kỳ',
  CONSECUTIVE_DISPENSE_FAILURES: 'Xịt lỗi liên tiếp',
  ACTUATOR_FAULT: 'Bơm xịt gặp sự cố',
  MACHINE_OFFLINE: 'Máy mất kết nối',
  OPERATOR_MAINTENANCE: 'Chuyển bảo trì thủ công',
} as const;

export const ticketPriority = {
  LOW: 'Thấp',
  MEDIUM: 'Trung bình',
  HIGH: 'Cao',
  CRITICAL: 'Khẩn cấp',
} as const;
