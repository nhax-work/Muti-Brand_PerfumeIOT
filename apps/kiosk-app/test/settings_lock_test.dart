import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:scentstation_kiosk/core/i18n.dart';
import 'package:scentstation_kiosk/core/kiosk_lock.dart';
import 'package:scentstation_kiosk/ui/screens/settings_screen.dart';

import 'helpers.dart';

/// Phần native giả của kênh khóa máy: ghi lại lệnh nhận được, trả trạng thái hiện tại.
class FakeLockPlatform {
  FakeLockPlatform({required this.deviceOwner, required this.locked});

  bool deviceOwner;
  bool locked;
  final calls = <String>[];

  Future<Object?> handle(MethodCall call) async {
    calls.add(call.method);
    switch (call.method) {
      case 'status':
        return {'deviceOwner': deviceOwner, 'locked': locked};
      case 'unlock':
        locked = false;
      case 'relinquish':
        deviceOwner = false;
        locked = false;
    }
    return null;
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late I18n i18n;
  setUpAll(() async => i18n = await I18n.load());

  const channel = MethodChannel(KioskLock.channelName);
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;

  setUp(() => i18n.locale = I18n.defaultLocale);
  tearDown(() => messenger.setMockMethodCallHandler(channel, null));

  Future<FakeLockPlatform> pumpSettings(
    WidgetTester tester, {
    required bool deviceOwner,
    required bool locked,
  }) async {
    tester.view.physicalSize = const Size(1280, 1600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final platform = FakeLockPlatform(deviceOwner: deviceOwner, locked: locked);
    messenger.setMockMethodCallHandler(channel, platform.handle);
    await tester.pumpWidget(
      harness(testServices(i18n), SettingsScreen(onDone: () {})),
    );
    await tester.pumpAndSettle();
    return platform;
  }

  testWidgets(
    'test_ADR_0033_lock_not_owner_offers_no_unlock — chưa là chủ thiết bị thì chỉ báo, không có nút mở khóa',
    (tester) async {
      await pumpSettings(tester, deviceOwner: false, locked: false);
      expect(find.text(i18n.t('kiosk.settingsLockNotOwner')), findsOneWidget);
      expect(find.text(i18n.t('kiosk.settingsLockUnlock')), findsNothing);
      expect(find.text(i18n.t('kiosk.settingsLockRemove')), findsNothing);
    },
  );

  testWidgets(
    'test_ADR_0033_lock_unlock_temporarily — đang khóa, bấm Tạm mở khóa thì gọi native và hiện đã mở',
    (tester) async {
      final platform = await pumpSettings(
        tester,
        deviceOwner: true,
        locked: true,
      );
      expect(find.text(i18n.t('kiosk.settingsLockOn')), findsOneWidget);

      await tester.ensureVisible(find.text(i18n.t('kiosk.settingsLockUnlock')));
      await tester.tap(find.text(i18n.t('kiosk.settingsLockUnlock')));
      await tester.pumpAndSettle();

      expect(platform.calls, contains('unlock'));
      expect(find.text(i18n.t('kiosk.settingsLockOff')), findsOneWidget);
      expect(find.text(i18n.t('kiosk.settingsLockUnlock')), findsNothing);
    },
  );

  testWidgets(
    'test_ADR_0033_lock_remove_owner_needs_confirmation — gỡ quyền chủ thiết bị phải xác nhận, Hủy thì không gỡ',
    (tester) async {
      final platform = await pumpSettings(
        tester,
        deviceOwner: true,
        locked: true,
      );
      final remove = find.text(i18n.t('kiosk.settingsLockRemove'));

      await tester.ensureVisible(remove);
      await tester.tap(remove);
      await tester.pumpAndSettle();
      await tester.tap(find.text(i18n.t('kiosk.cancel')));
      await tester.pumpAndSettle();
      expect(platform.calls, isNot(contains('relinquish')));
      expect(find.text(i18n.t('kiosk.settingsLockOn')), findsOneWidget);

      await tester.ensureVisible(remove);
      await tester.tap(remove);
      await tester.pumpAndSettle();
      await tester.tap(remove.last); // nút xác nhận trong hộp thoại
      await tester.pumpAndSettle();
      expect(platform.calls, contains('relinquish'));
      expect(find.text(i18n.t('kiosk.settingsLockNotOwner')), findsOneWidget);
    },
  );

  test(
    'test_ADR_0033_lock_without_native_reports_unavailable — không có phần native thì coi như chưa khóa được',
    () async {
      messenger.setMockMethodCallHandler(channel, null);
      final status = await const KioskLock().status();
      expect(status.deviceOwner, isFalse);
      expect(status.locked, isFalse);
    },
  );
}
