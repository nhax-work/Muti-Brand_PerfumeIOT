import 'package:flutter/foundation.dart';

import '../core/ids.dart';

/// Đơn khách đã tạo ở phiên này mà chưa kết thúc — kiosk không được bỏ rơi khách giữa chừng.
class ActiveOrder {
  const ActiveOrder({required this.id, required this.paymentReference});
  final String id;
  final String paymentReference;
}

/// Phiên của một khách: mã phiên (gửi kèm đơn và tương tác), đơn đang mở, và header thu gọn ở màn
/// nhấn nút. Mỗi lần về màn chờ là một phiên mới.
class KioskSession extends ChangeNotifier {
  String _id = newUuid();
  ActiveOrder? _activeOrder;
  bool _focus = false;
  bool _atCatalogList = true;

  String get kioskSessionId => _id;

  /// Khác `null` từ lúc tạo đơn tới lúc đơn kết thúc hoặc khách rời màn thanh toán.
  ActiveOrder? get activeOrder => _activeOrder;

  /// Màn nhấn nút: ẩn đổi ngôn ngữ để khách không chạm nhầm.
  bool get focus => _focus;

  /// Đang ở danh sách sản phẩm — chỉ lúc này header mới có nút về trang chủ. Ở chi tiết, mã QR hay
  /// màn nhận lượt xịt, lỡ chạm là mất màn đang làm dở.
  bool get atCatalogList => _atCatalogList;

  set atCatalogList(bool value) {
    if (value == _atCatalogList) return;
    _atCatalogList = value;
    notifyListeners();
  }

  String startNewSession() {
    _id = newUuid();
    _activeOrder = null;
    notifyListeners();
    return _id;
  }

  set activeOrder(ActiveOrder? order) {
    if (order?.id == _activeOrder?.id) return;
    _activeOrder = order;
    notifyListeners();
  }

  set focus(bool value) {
    if (value == _focus) return;
    _focus = value;
    notifyListeners();
  }
}
