import '../i18n.dart';

/// Lỗi của mọi lời gọi API. `status = 0` nghĩa là không tới được máy chủ.
///
/// Giữ nguyên thân lỗi thay vì chuỗi đã dịch, để đổi ngôn ngữ thì thông báo đang hiện đổi theo.
class ApiRequestError implements Exception {
  const ApiRequestError(this.status, {this.code, this.message, this.details});

  final int status;

  /// Mã trong `spec/errors.md`, vd `MACHINE_BUSY`.
  final String? code;
  final String? message;
  final Map<String, dynamic>? details;

  @override
  String toString() => 'ApiRequestError($status, $code)';
}

/// FR-ORD-24, FR-ORD-35: máy đang có đơn của khách khác — chưa tạo đơn.
bool isMachineBusy(Object? error) =>
    error is ApiRequestError && error.code == 'MACHINE_BUSY';

bool isMachineInMaintenance(Object? error) =>
    error is ApiRequestError && error.code == 'MACHINE_IN_MAINTENANCE';

/// Cổng đã/đang nhận tiền nên đơn không hủy được (FR-ORD-33).
bool isNotCancellable(Object? error) =>
    error is ApiRequestError && error.code == 'ORDER_NOT_CANCELLABLE';

/// Chuỗi hiển thị cho một lỗi, cùng thứ tự với bản web (ADR-0003): `details.messageKey` tra catalog
/// đang chọn → không có khóa thì dùng `message` của máy chủ → không có gì thì lỗi chung.
String errorMessage(Object? error, I18n i18n) {
  if (error is ApiRequestError) {
    if (error.status == 0) return i18n.t('ui.networkError');
    if (error.code == 'MACHINE_BUSY') return i18n.t('ord.machineBusy');
    final key = error.details?['messageKey'];
    if (key is String && i18n.hasKey(key)) {
      final raw = error.details?['messageParams'];
      final params = raw is Map
          ? {
              for (final e in raw.entries)
                if (e.value is String || e.value is num)
                  e.key.toString(): e.value as Object,
            }
          : null;
      return i18n.t(key, params);
    }
    if (error.message != null && error.message!.isNotEmpty) {
      return error.message!;
    }
  }
  return i18n.t('common.internalError');
}
