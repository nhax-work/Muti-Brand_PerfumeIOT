import 'package:flutter/services.dart';

/// Trạng thái khóa máy (Lock Task Mode, ADR-0033 mục 6).
class KioskLockStatus {
  const KioskLockStatus({required this.deviceOwner, required this.locked});

  /// App đã được đặt làm chủ thiết bị — điều kiện để khóa được máy.
  final bool deviceOwner;

  /// Máy đang ở Lock Task Mode.
  final bool locked;

  static const unavailable = KioskLockStatus(deviceOwner: false, locked: false);
}

/// Điều khiển khóa máy từ màn cài đặt. Phần khóa chạy ở `MainActivity` (Android): app là chủ thiết bị
/// thì tự khóa mỗi khi lên màn hình; ở đây chỉ đọc trạng thái và mở khóa cho người lắp máy.
class KioskLock {
  const KioskLock([this._channel = const MethodChannel(channelName)]);

  static const channelName = 'vn.scentstation.kiosk/lock';

  final MethodChannel _channel;

  /// Không có phần native (test, nền tảng khác) thì coi như chưa khóa được.
  Future<KioskLockStatus> status() async {
    try {
      final raw = await _channel.invokeMapMethod<String, Object?>('status');
      return KioskLockStatus(
        deviceOwner: raw?['deviceOwner'] == true,
        locked: raw?['locked'] == true,
      );
    } on MissingPluginException {
      return KioskLockStatus.unavailable;
    }
  }

  /// Tạm mở khóa tới khi app rời màn hình rồi quay lại.
  Future<void> unlock() => _channel.invokeMethod<void>('unlock');

  /// Gỡ quyền chủ thiết bị: máy không tự khóa nữa cho tới khi chạy lại lệnh `dpm set-device-owner`.
  Future<void> relinquish() => _channel.invokeMethod<void>('relinquish');
}
