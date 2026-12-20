import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../generated/constraints.g.dart';

/// Cấu hình của một máy kiosk (ADR-0033).
///
/// Bốn giá trị riêng từng máy nhập ở màn cài đặt ẩn và lưu trong bộ nhớ máy; bản build có thể đặt
/// sẵn bằng `--dart-define` (KIOSK_API_BASE_URL, KIOSK_MACHINE_SERIAL, KIOSK_SUPPORT_CONTACT,
/// KIOSK_CLAIM_PAGE_URL). Ngưỡng thời gian luôn lấy từ [SpecConstraints] — không viết số thẳng.
class KioskConfig extends ChangeNotifier {
  KioskConfig({
    required String apiBaseUrl,
    required String machineSerial,
    String? supportContact,
    String? claimPageUrl,
  }) : _apiBaseUrl = apiBaseUrl,
       _machineSerial = machineSerial,
       _supportContact = _blankToNull(supportContact),
       _claimPageUrl = _blankToNull(claimPageUrl);

  static const _kApi = 'kiosk.apiBaseUrl';
  static const _kSerial = 'kiosk.machineSerial';
  static const _kSupport = 'kiosk.supportContact';
  static const _kClaim = 'kiosk.claimPageUrl';

  /// Mã PIN mở màn cài đặt. Rỗng (bản dev) thì không hỏi PIN.
  static const settingsPin = String.fromEnvironment('KIOSK_SETTINGS_PIN');

  /// Đọc cấu hình đã lưu; chưa lưu thì dùng giá trị đặt lúc build.
  static Future<KioskConfig> load() async {
    final prefs = await SharedPreferences.getInstance();
    return KioskConfig(
      apiBaseUrl:
          prefs.getString(_kApi) ??
          const String.fromEnvironment('KIOSK_API_BASE_URL'),
      machineSerial:
          prefs.getString(_kSerial) ??
          const String.fromEnvironment('KIOSK_MACHINE_SERIAL'),
      supportContact:
          prefs.getString(_kSupport) ??
          const String.fromEnvironment('KIOSK_SUPPORT_CONTACT'),
      claimPageUrl:
          prefs.getString(_kClaim) ??
          const String.fromEnvironment('KIOSK_CLAIM_PAGE_URL'),
    );
  }

  String _apiBaseUrl;
  String _machineSerial;
  String? _supportContact;
  String? _claimPageUrl;

  /// Gốc API, ví dụ `https://api.scentstation.vn/api/v1`.
  String get apiBaseUrl => _apiBaseUrl;
  String get machineSerial => _machineSerial;

  /// FR-ORD-21: kênh hỗ trợ hiện cho khách khi gặp sự cố; `null` khi chưa cấu hình.
  String? get supportContact => _supportContact;

  /// FR-ORD-28: trang khiếu nại mà QR sự cố dẫn tới; `null` thì không hiện QR.
  String? get claimPageUrl => _claimPageUrl;

  /// Máy đã đủ thông tin để gọi API chưa.
  bool get isConfigured =>
      _apiBaseUrl.trim().isNotEmpty && _machineSerial.trim().isNotEmpty;

  Future<void> save({
    required String apiBaseUrl,
    required String machineSerial,
    String? supportContact,
    String? claimPageUrl,
  }) async {
    _apiBaseUrl = apiBaseUrl.trim();
    _machineSerial = machineSerial.trim();
    _supportContact = _blankToNull(supportContact);
    _claimPageUrl = _blankToNull(claimPageUrl);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kApi, _apiBaseUrl);
    await prefs.setString(_kSerial, _machineSerial);
    await prefs.setString(_kSupport, _supportContact ?? '');
    await prefs.setString(_kClaim, _claimPageUrl ?? '');
    notifyListeners();
  }

  // --- Ngưỡng (spec/constraints.md) ---

  /// NFR-USA-02: không thao tác quá chừng này thì về màn chờ.
  static const idleTimeout = Duration(
    seconds: SpecConstraints.KIOSK_IDLE_TIMEOUT_SEC,
  );

  /// Chu kỳ hỏi lại danh mục — cũng là cách kiosk phát hiện mất liên lạc (FR-IOT-13) và biết máy vừa
  /// ngừng bán để hiện màn tạm ngưng trước khi khách chọn hàng (FR-INV-30, FR-MNT-06).
  static const catalogPoll = Duration(
    seconds: SpecConstraints.KIOSK_CATALOG_POLL_SEC,
  );

  /// Không chờ một lời gọi API lâu hơn chừng này; quá thì coi như mất mạng. Tách khỏi [catalogPoll]:
  /// tạo đơn phải đợi cổng thanh toán nên cần lâu hơn một chu kỳ hỏi danh mục.
  static const requestTimeout = Duration(
    seconds: SpecConstraints.KIOSK_REQUEST_TIMEOUT_SEC,
  );

  /// Máy bận với khách khác thì tự thử tạo đơn lại sau chừng này (FR-ORD-35) — thưa hơn hẳn
  /// ORDER_RATE_LIMIT_PER_MIN.
  static const busyRetry = Duration(
    seconds: SpecConstraints.KIOSK_BUSY_RETRY_SEC,
  );

  /// FR-ORD-11: trạng thái đơn phải hiện trong ORDER_STATUS_POLL_MAX_SEC; poll dày gấp ba.
  static const orderStatusPoll = Duration(
    milliseconds: SpecConstraints.ORDER_STATUS_POLL_MAX_SEC * 1000 ~/ 3,
  );

  /// Không hỏi được trạng thái đơn lâu hơn chừng này thì báo khách mất kết nối (FR-IOT-13): hai lần
  /// hạn FR-ORD-11, để một lần hỏi trượt không làm màn nhấp nháy.
  static const connectionLostAfter = Duration(
    seconds: SpecConstraints.ORDER_STATUS_POLL_MAX_SEC * 2,
  );

  /// Quá hạn bấm nút, máy chủ chờ kết quả của máy thêm tối đa chừng này rồi báo sự cố (FR-DSP-18).
  static const resultTimeoutSec = SpecConstraints.DISPENSE_RESULT_TIMEOUT_SEC;

  /// FR-ORD-25: thời gian khách có để bấm nút.
  static const pressWindowSec = SpecConstraints.DISPENSE_PRESS_WINDOW_SEC;

  /// NFR-USA-04: cỡ chữ tối thiểu.
  static const double minFontPx = SpecConstraints.KIOSK_MIN_FONT_PX * 1.0;

  /// Mục tiêu xử lý khiếu nại hiện cho khách (BR-002, ADR-0012).
  static const refundClaimSlaHours = SpecConstraints.REFUND_CLAIM_SLA_HOURS;
}

/// Đường dẫn QR sự cố cho đơn [orderId] (FR-ORD-28); `null` khi chưa cấu hình trang khiếu nại.
String? claimUrlFor(String? claimPageUrl, String orderId, String claimToken) {
  if (claimPageUrl == null) return null;
  final base = Uri.tryParse(claimPageUrl);
  if (base == null) return null;
  return base
      .replace(
        queryParameters: {
          ...base.queryParameters,
          'o': orderId,
          't': claimToken,
        },
      )
      .toString();
}

String? _blankToNull(String? v) =>
    (v == null || v.trim().isEmpty) ? null : v.trim();
