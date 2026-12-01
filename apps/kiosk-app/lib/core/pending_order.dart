import 'package:shared_preferences/shared_preferences.dart';

import 'api/kiosk_api.dart';

/// ADR-0015 mục 3: kiosk phải hủy đơn chờ thanh toán khi phiên bị cắt ngang. Mất điện, app bị tắt
/// hay cập nhật bản mới đều xóa trạng thái trong bộ nhớ, nên id đơn đang hiện mã QR được ghi xuống
/// máy. Không có nó, đơn mồ côi chặn máy bằng MACHINE_BUSY tới khi hết ORDER_PAYMENT_TTL_SEC.
class PendingOrderStore {
  static const _key = 'kiosk.pendingOrderId';

  Future<void> remember(String orderId) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_key, orderId);
  }

  Future<void> forget() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_key);
  }

  /// Gọi một lần khi app khởi động: còn đơn của phiên trước thì hủy (FR-ORD-33). Đơn đã trả tiền thì
  /// máy chủ trả ORDER_NOT_CANCELLABLE và vẫn phục vụ đơn đó — kiosk không cần làm gì thêm.
  Future<void> cancelOrphaned(KioskApi api) async {
    final prefs = await SharedPreferences.getInstance();
    final orderId = prefs.getString(_key);
    if (orderId == null || orderId.isEmpty) return;
    try {
      await api.cancelOrder(orderId);
    } on Exception {
      // Đã hết hạn, đã trả tiền hay mất mạng — đều không còn gì để kiosk làm.
    } finally {
      await prefs.remove(_key);
    }
  }
}
