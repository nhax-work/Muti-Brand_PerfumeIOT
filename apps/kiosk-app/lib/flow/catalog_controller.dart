import 'dart:async';

import 'package:flutter/foundation.dart';

import '../core/api/kiosk_api.dart';
import '../core/api/models.dart';
import '../core/config.dart';
import '../generated/constraints.g.dart';

/// Danh mục của máy, hỏi lại theo chu kỳ [KioskConfig.catalogPoll] — cũng là cách kiosk phát hiện mất
/// liên lạc với hệ thống (FR-IOT-13).
class CatalogController extends ChangeNotifier {
  CatalogController(this._api);

  final KioskApi _api;
  Timer? _timer;
  bool _loading = false;

  KioskCatalog? data;
  Object? error;
  DateTime? lastRefreshedAt;

  List<KioskCatalogItem> get items => data?.items ?? const [];

  bool hasFreshResponseFor(String serial) {
    final refreshed = lastRefreshedAt;
    if (refreshed == null || error != null || data?.machineSerial != serial) {
      return false;
    }
    final age = DateTime.now().difference(refreshed);
    return !age.isNegative &&
        age <= const Duration(seconds: SpecConstraints.MACHINE_OFFLINE_SEC);
  }

  bool isFreshFor(String serial) =>
      data?.machineStatus == 'ONLINE' && hasFreshResponseFor(serial);

  bool isTelemetryFreshFor(String serial) {
    if (!isFreshFor(serial)) return false;
    final diagnostics = data?.diagnostics;
    return diagnostics == null ||
        diagnostics.isFresh(
          diagnostics.telemetry,
          DateTime.now().difference(lastRefreshedAt!),
          const Duration(seconds: SpecConstraints.MACHINE_OFFLINE_SEC),
        );
  }

  /// Màn tạm ngưng (FR-IOT-13). Chỉ đọc lại những gì máy chủ trả (QT5): không lấy được danh mục,
  /// người vận hành đặt máy ngoài chế độ NORMAL (FR-MCH-09), hoặc máy OFFLINE (FR-MCH-08).
  bool get outOfService {
    if (error != null) return true;
    final d = data;
    if (d == null) return false;
    return d.operatingMode != 'NORMAL' || d.machineStatus == 'OFFLINE';
  }

  void start() {
    _timer?.cancel();
    unawaited(refresh());
    _timer = Timer.periodic(KioskConfig.catalogPoll, (_) => refresh());
  }

  Future<void> refresh() async {
    if (_loading) return;
    _loading = true;
    try {
      data = await _api.getCatalog();
      lastRefreshedAt = DateTime.now();
      error = null;
    } catch (e) {
      // Cả lỗi mạng lẫn dữ liệu hỏng (sai kiểu JSON) đều coi là không lấy được danh mục.
      error = e;
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }
}
