import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:scentstation_kiosk/app_scope.dart';
import 'package:scentstation_kiosk/core/config.dart';
import 'package:scentstation_kiosk/core/i18n.dart';
import 'package:scentstation_kiosk/ui/shell.dart';

import 'helpers.dart';

void main() {
  late I18n i18n;
  setUpAll(() async => i18n = await I18n.load());
  setUp(() => i18n.locale = I18n.defaultLocale);

  /// Dựng khung kiosk rồi giữ logo đủ lâu để mở màn cài đặt (bản test không đặt PIN). Cuối test gọi
  /// `catalog.dispose()` — đóng màn cài đặt bật lại vòng hỏi danh mục.
  Future<AppServices> openSettings(WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final s = testServices(i18n);
    await tester.pumpWidget(harness(s, const KioskShell()));
    await tester.pump();

    final hold = await tester.startGesture(
      tester.getCenter(find.text('ScentStation')),
    );
    // Nhận chạm sau kPressTimeout, rồi mới bắt đầu đếm thời gian giữ.
    await tester.pump(const Duration(milliseconds: 200));
    await tester.pump(const Duration(seconds: 6));
    await hold.up();
    await tester.pumpAndSettle();
    expect(find.text(i18n.t('kiosk.settingsTitle')), findsOneWidget);
    return s;
  }

  testWidgets(
    'test_ADR_0033_settings_closes_when_app_hidden — rời app (sang Cài đặt Android) thì đóng màn cài đặt, quay lại phải nhập PIN',
    (tester) async {
      final s = await openSettings(tester);

      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pump();

      expect(find.text(i18n.t('kiosk.settingsTitle')), findsNothing);
      s.catalog.dispose();
    },
  );

  testWidgets(
    'test_NFR_USA_02_settings_closes_after_idle — để quên màn cài đặt thì tự đóng; đang thao tác thì không bị đẩy ra',
    (tester) async {
      final s = await openSettings(tester);
      const tick = Duration(seconds: 5);

      // Chạm trong màn cài đặt tính lại giờ chờ.
      await tester.pump(KioskConfig.idleTimeout - tick);
      await tester.tap(find.byType(TextField).first);
      await tester.pump(tick * 2);
      expect(find.text(i18n.t('kiosk.settingsTitle')), findsOneWidget);

      await tester.pump(KioskConfig.idleTimeout);
      await tester.pump();
      expect(find.text(i18n.t('kiosk.settingsTitle')), findsNothing);
      s.catalog.dispose();
    },
  );
}
