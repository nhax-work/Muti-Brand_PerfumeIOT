import 'package:flutter/foundation.dart';

/// Cấu hình cố định lúc build. Người dùng không thấy và không sửa được địa chỉ máy chủ trong app.
///
/// Đổi máy chủ: `flutter run --dart-define=STAFF_API_BASE_URL=http://<IP máy dev>:3000/api/v1`.
class AppConfig {
  static const _override = String.fromEnvironment('STAFF_API_BASE_URL');
  static const _production = 'https://api.scentstation.id.vn/api/v1';

  static String get apiBaseUrl {
    if (_override.isNotEmpty) return _override;
    if (kReleaseMode) return _production;
    // Bản chạy thử: máy ảo Android gọi máy tính qua 10.0.2.2.
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      return 'http://10.0.2.2:3000/api/v1';
    }
    return 'http://localhost:3000/api/v1';
  }
}
