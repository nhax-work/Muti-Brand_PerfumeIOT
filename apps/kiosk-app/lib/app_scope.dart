import 'package:flutter/widgets.dart';

import 'core/api/kiosk_api.dart';
import 'core/config.dart';
import 'core/i18n.dart';
import 'core/kiosk_audio.dart';
import 'core/pending_order.dart';
import 'flow/catalog_controller.dart';
import 'flow/session.dart';

/// Các dịch vụ dùng chung của app, tạo một lần lúc khởi động.
class AppServices {
  AppServices({
    required this.config,
    required this.i18n,
    required this.api,
    required this.session,
    required this.catalog,
    required this.pendingOrders,
    this.audio,
  });

  final KioskConfig config;
  final I18n i18n;
  final KioskApi api;
  final KioskSession session;
  final CatalogController catalog;
  final PendingOrderStore pendingOrders;

  /// Loa: âm báo đèn sáng và giọng nói thu sẵn; `null` trong test.
  final KioskAudio? audio;
}

class AppScope extends InheritedWidget {
  const AppScope({super.key, required this.services, required super.child});

  final AppServices services;

  static AppServices of(BuildContext context) =>
      context.getInheritedWidgetOfExactType<AppScope>()!.services;

  @override
  bool updateShouldNotify(AppScope oldWidget) => oldWidget.services != services;
}
