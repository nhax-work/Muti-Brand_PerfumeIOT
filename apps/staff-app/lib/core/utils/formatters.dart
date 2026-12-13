import 'package:intl/intl.dart';

/// Định dạng và nhãn tiếng Việt, khớp web quản trị (`shared/format.ts`, `packages/i18n/src/vi`).
/// Mã chưa có nhãn hiện câu chung, không đưa mã tiếng Anh ra màn hình.

const _unknown = 'Không rõ';

/// Chấm hàng nghìn, phẩy thập phân.
String formatNumber(dynamic value, {int maxDigits = 0}) {
  final n = value is num ? value : num.tryParse('${value ?? ''}');
  if (n == null) return '—';
  return NumberFormat(maxDigits > 0 ? '#,##0.${'#' * maxDigits}' : '#,##0', 'vi').format(n);
}

String formatMl(dynamic value) {
  final text = formatNumber(value, maxDigits: 2);
  return text == '—' ? text : '$text ml';
}

String formatDateTime(String? iso) => _format(iso, 'dd/MM/yyyy HH:mm');

String formatDate(String? iso) => _format(iso, 'dd/MM/yyyy');

/// Hạn sử dụng của lô do thương hiệu khai, kho chỉ xem (ADR-0048).
String expiryText(String? value) => value == null ? 'Thương hiệu chưa khai' : formatDate(value);

/// Số thập phân người dùng gõ, chấp nhận cả dấu phẩy.
double? parseDecimal(String text) => double.tryParse(text.trim().replaceAll(',', '.'));

String _format(String? iso, String pattern) {
  final dt = DateTime.tryParse(iso ?? '')?.toLocal();
  return dt == null ? '—' : DateFormat(pattern).format(dt);
}

/// Tên máy kèm số serial.
String machineName(Map<String, dynamic> machine) =>
    '${machine['displayName'] ?? 'Máy'} (${machine['serialNumber'] ?? '—'})';

String roleLabel(String role) {
  return switch (role) {
    'OPERATIONS_STAFF' => 'Nhân viên vận hành',
    'INVENTORY_STAFF' => 'Nhân viên kho',
    'PLATFORM_SUPER_ADMIN' => 'Quản trị nền tảng',
    'BRAND_ADMIN' => 'Quản trị thương hiệu',
    _ => _unknown,
  };
}

String machineStatusLabel(String? status) {
  return switch (status) {
    'ONLINE' => 'Trực tuyến',
    'UNSTABLE' => 'Chập chờn',
    'OFFLINE' => 'Ngoại tuyến',
    _ => _unknown,
  };
}

String machineModeLabel(String? mode) {
  return switch (mode) {
    'NORMAL' => 'Bình thường',
    'DRAINING' => 'Dừng bán chờ bảo trì',
    'MAINTENANCE' => 'Bảo trì',
    'DISABLED' => 'Vô hiệu hóa',
    'TEST' => 'Thử thiết bị',
    _ => _unknown,
  };
}

String slotStatusLabel(String? status) {
  return switch (status) {
    'AVAILABLE' => 'Khả dụng',
    'UNAVAILABLE' => 'Tạm ngưng',
    'MAINTENANCE' => 'Bảo trì',
    'DISABLED' => 'Đã vô hiệu hóa',
    _ => _unknown,
  };
}

/// Vì sao máy dừng nhận đơn (ADR-0028).
String salesStopReasonLabel(String? reason) {
  return switch (reason) {
    'TEST' => 'đang thử thiết bị',
    'OFFLINE' => 'mất kết nối',
    'DRAINING' => 'đang dừng bán chờ bảo trì',
    'MAINTENANCE' => 'đang bảo trì',
    'DISABLED' => 'đã vô hiệu hóa',
    'REFILL_SESSION' => 'đang nạp hàng',
    _ => 'đang dừng bán',
  };
}

/// Sự kiện thiết bị gửi lên (`spec/contracts/mqtt.md` mục 4).
String deviceEventLabel(String? type) {
  return switch (type) {
    'BOOT' => 'Máy khởi động',
    'SHUTDOWN' => 'Máy tắt',
    'RECONNECTED' => 'Máy kết nối lại',
    'MODE_CHANGED' => 'Đổi chế độ tại máy',
    'SENSOR_ERROR' => 'Lỗi cảm biến',
    'DISPENSE_ERROR' => 'Lỗi cơ cấu xịt',
    'DOOR_OPENED' => 'Mở cửa máy',
    'DOOR_CLOSED' => 'Đóng cửa máy',
    _ => 'Sự kiện khác',
  };
}

/// Nhãn và giá trị đọc được của một số đo; `null` khi loại số đo không có ý nghĩa với nhân viên.
(String, String)? sensorReadingText(Map<String, dynamic> reading) {
  final type = reading['readingType'] as String? ?? '';
  final value = reading['numericValue'] as num?;
  final payload = reading['payload'] as Map<String, dynamic>?;
  final door = switch (value) { 1 => 'Đang mở', 0 => 'Đã đóng', _ => 'Chưa rõ' };
  return switch (type) {
    'ESTIMATED_REMAINING_ML' => ('Dung tích còn lại', formatMl(value)),
    'DOOR_OPEN' => ('Cửa máy', door),
    'DOOR_1_OPEN' => ('Cửa 1', door),
    'DOOR_2_OPEN' => ('Cửa 2', door),
    'DOOR_ALARM' => ('Còi báo cửa', value == 1 ? 'Đang kêu' : 'Tắt'),
    'ACTUATOR_STATUS' => (
        'Bơm xịt',
        switch (payload?['actuator_status']) {
          'FAULT' => 'Có lỗi',
          'RUNNING' => 'Đang chạy',
          'IDLE' => 'Bình thường',
          _ => 'Chưa rõ',
        },
      ),
    'DRIVER_STATUS' when payload != null => (
        'Mạch điều khiển bơm',
        payload['healthy'] == true && payload['hard_timeout'] != true ? 'Bình thường' : 'Có lỗi',
      ),
    _ => null,
  };
}

String maintenanceActivityLabel(String? type) {
  return switch (type) {
    'CREATED' => 'Tạo phiếu',
    'ASSIGNED' => 'Phân công',
    'STARTED' => 'Mở phiếu tại máy',
    'RESOLVED' => 'Ghi kết quả xử lý',
    'POST_TEST' => 'Kiểm tra sau bảo trì',
    'EVIDENCE_UPLOADED' => 'Tải ảnh bằng chứng',
    'WARRANTY_SENT' => 'Gửi bảo hành',
    'CANCELLED' => 'Hủy phiếu',
    _ => 'Cập nhật phiếu',
  };
}

String ticketStatusLabel(String? status) {
  return switch (status) {
    'OPEN' => 'Mới tạo',
    'ASSIGNED' => 'Đã phân công',
    'IN_PROGRESS' => 'Đang xử lý',
    'WAITING_PART' => 'Chờ linh kiện',
    'POST_TEST' => 'Kiểm tra sau bảo trì',
    'RESOLVED' => 'Đã xử lý',
    'CLOSED' => 'Đã đóng',
    'REOPENED' => 'Mở lại',
    _ => _unknown,
  };
}

/// Nhóm phiếu. Phiếu cũ có thể mang nhóm nhập tự do thì hiện nguyên chuỗi đã nhập.
String ticketCategoryLabel(String? category) {
  return switch (category) {
    'REPAIR' => 'Sửa chữa',
    'WARRANTY' => 'Bảo hành',
    'OTHER' => 'Khác',
    'PERIODIC_INSPECTION' => 'Kiểm tra định kỳ',
    'CONSECUTIVE_DISPENSE_FAILURES' => 'Xịt lỗi liên tiếp',
    'ACTUATOR_FAULT' => 'Bơm xịt gặp sự cố',
    'MACHINE_OFFLINE' => 'Máy mất kết nối',
    'OPERATOR_MAINTENANCE' => 'Chuyển bảo trì thủ công',
    // Các nhóm app bản cũ từng gửi lên.
    'DISPENSER' => 'Bộ xịt',
    'HARDWARE' => 'Phần cứng',
    'SENSOR' => 'Cảm biến',
    'NETWORK' => 'Mạng',
    'POWER' => 'Nguồn điện',
    _ => category ?? '—',
  };
}

String postTestResultLabel(String? result) => result == 'PASS' ? 'Đạt' : 'Không đạt';

String alertStatusLabel(String? status) {
  return switch (status) {
    'OPEN' => 'Đang mở',
    'ACKNOWLEDGED' => 'Đã tiếp nhận',
    'IN_PROGRESS' => 'Đang xử lý',
    'RESOLVED' => 'Đã xử lý',
    'CLOSED' => 'Đã đóng',
    _ => _unknown,
  };
}

String severityLabel(String? severity) {
  return switch (severity) {
    'CRITICAL' => 'Nghiêm trọng',
    'HIGH' => 'Cao',
    'WARNING' => 'Cảnh báo',
    'INFO' => 'Thông tin',
    _ => _unknown,
  };
}

String priorityLabel(String? priority) {
  return switch (priority) {
    'CRITICAL' => 'Khẩn cấp',
    'HIGH' => 'Cao',
    'MEDIUM' => 'Trung bình',
    'LOW' => 'Thấp',
    _ => _unknown,
  };
}

String refillWorkKindLabel(String? kind) {
  return switch (kind) {
    'FIRST_INSTALL' => 'Lắp chai đầu tiên',
    'REFILL_REQUEST' => 'Theo yêu cầu bổ sung',
    'LOW_STOCK' => 'Sắp hết',
    _ => _unknown,
  };
}

String refillBlockerLabel(String? blocker) {
  return switch (blocker) {
    'PRODUCT_NOT_ASSIGNED' => 'Thương hiệu chưa gán sản phẩm cho slot',
    'REQUEST_NOT_APPROVED' => 'Yêu cầu bổ sung chưa được duyệt',
    'NO_STOCK' => 'Kho chưa có chai của sản phẩm này',
    'DOCS_NOT_APPROVED' => 'Lô hàng chưa được duyệt giấy tờ chính hãng',
    // ADR-0038 mục 5: chỉ chai nền tảng mới lắp được.
    'NEEDS_DECANT' => 'Kho chỉ còn chai gốc — chiết sang chai nền tảng trước',
    _ => 'Chưa nạp được',
  };
}

String refillSessionStatusLabel(String? status) {
  return switch (status) {
    'STARTED' => 'Đang thao tác',
    'COMPLETED' => 'Hoàn tất',
    'CANCELLED' => 'Đã hủy',
    _ => _unknown,
  };
}

String refillRequestStatusLabel(String? status) {
  return switch (status) {
    'SUBMITTED' => 'Chờ duyệt',
    'ACCEPTED' => 'Đã chấp nhận',
    'SCHEDULED' => 'Đã lên lịch',
    'COMPLETED' => 'Hoàn tất',
    'REJECTED' => 'Bị từ chối',
    'CANCELLED' => 'Đã hủy',
    _ => _unknown,
  };
}

String refillRequestReasonLabel(String? reason) {
  return switch (reason) {
    'LOW_STOCK' => 'Sắp hết hàng',
    'EXPIRING' => 'Hàng sắp hết hạn',
    'PRODUCT_CHANGE' => 'Đổi sản phẩm',
    _ => _unknown,
  };
}

String shipmentStatusLabel(String? status) {
  return switch (status) {
    'DECLARED' => 'Chờ tiếp nhận',
    'RECEIVED' => 'Đã nhận khớp',
    'DISCREPANCY' => 'Lệch số lượng',
    'CANCELLED' => 'Đã hủy',
    _ => _unknown,
  };
}

String authenticityStatusLabel(String? status) {
  return switch (status) {
    'NOT_SUBMITTED' => 'Chưa nộp giấy tờ',
    'PENDING' => 'Chờ duyệt',
    'APPROVED' => 'Chính hãng',
    'REJECTED' => 'Từ chối duyệt',
    _ => _unknown,
  };
}

String bottleStatusLabel(String? status) {
  return switch (status) {
    'IN_STOCK' => 'Trong kho',
    'INSTALLED' => 'Đang lắp',
    'LOW' => 'Sắp hết',
    'EMPTY' => 'Đã hết',
    'DAMAGED' => 'Hư hỏng',
    'EXPIRED' => 'Hết hạn',
    'LIQUIDATED' => 'Đã thanh lý',
    'RETURNED_TO_BRAND' => 'Chờ trả thương hiệu',
    'DECANTED' => 'Đã chiết',
    _ => _unknown,
  };
}

/// Sự kiện trong lịch sử một chai (`GET /bottles/:id/history` trả bản ghi nhật ký).
String bottleHistoryLabel(String? action) {
  return switch (action) {
    'inv.bottle.registered' => 'Đăng ký chai vào kho',
    'inv.bottle.installed' => 'Lắp chai lên slot',
    'inv.bottle.removed' => 'Tháo chai khỏi slot',
    'inv.inventory.adjusted' => 'Điều chỉnh tồn kho',
    'inv.bottle.damaged' => 'Ghi nhận chai hư hỏng',
    'inv.bottle.decanted' => 'Chiết rót chai',
    'inv.bottle.decant_reverted' => 'Hoàn tác chiết rót',
    'inv.bottle.decant_voided' => 'Hủy kết quả chiết rót',
    'slt.bottle.liquidated' => 'Thanh lý hàng tồn',
    _ => 'Cập nhật chai',
  };
}
