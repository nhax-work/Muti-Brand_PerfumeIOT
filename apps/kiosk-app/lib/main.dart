import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:wakelock_plus/wakelock_plus.dart';

import 'app_scope.dart';
import 'core/api/kiosk_api.dart';
import 'core/config.dart';
import 'core/i18n.dart';
import 'core/kiosk_audio.dart';
import 'core/pending_order.dart';
import 'flow/catalog_controller.dart';
import 'flow/session.dart';
import 'ui/shell.dart';
import 'ui/theme.dart';

/// Ứng dụng kiosk ScentStation cho màn hình Android gắn ở máy (ADR-0033).
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // Màn đặt ngang, luôn sáng, ẩn thanh hệ thống. Khóa hẳn máy (Lock Task Mode) do MainActivity làm khi
  // app là chủ thiết bị — đặt khi lắp máy (README, mục Cài đặt trên máy thật).
  await SystemChrome.setPreferredOrientations([
    DeviceOrientation.landscapeLeft,
    DeviceOrientation.landscapeRight,
  ]);
  await SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
  unawaited(WakelockPlus.enable());

  final config = await KioskConfig.load();
  final i18n = await I18n.load();
  final api = KioskApi(config);
  final pendingOrders = PendingOrderStore();
  final catalog = CatalogController(api);

  final services = AppServices(
    config: config,
    i18n: i18n,
    api: api,
    session: KioskSession(),
    catalog: catalog,
    pendingOrders: pendingOrders,
    audio: KioskAudio(i18n),
  );

  if (config.isConfigured) {
    // Phiên trước bị cắt ngang khi còn mã QR → hủy đơn đó trước (ADR-0015 mục 3).
    unawaited(pendingOrders.cancelOrphaned(api));
    catalog.start();
  }

  runApp(KioskApp(services: services));
}

class KioskApp extends StatelessWidget {
  const KioskApp({super.key, required this.services});
  final AppServices services;

  @override
  Widget build(BuildContext context) {
    return AppScope(
      services: services,
      child: I18nScope(
        i18n: services.i18n,
        child: MaterialApp(
          title: 'ScentStation',
          debugShowCheckedModeBanner: false,
          theme: K.theme(),
          home: const KioskShell(),
        ),
      ),
    );
  }
}
