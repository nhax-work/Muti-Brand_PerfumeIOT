import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:scentstation_staff/core/auth/auth_controller.dart';
import 'package:scentstation_staff/core/auth/auth_scope.dart';
import 'package:scentstation_staff/core/theme/app_theme.dart';
import 'package:scentstation_staff/features/device_test/device_test_screen.dart';
import 'package:scentstation_staff/features/operations/machine_detail_screen.dart';
import 'package:scentstation_staff/features/operations/ticket_detail_screen.dart';
import 'package:scentstation_staff/features/inventory/refill_worklist_tab.dart';
import 'support/device_test_backend.dart';

const captureKey = ValueKey('test-screen-capture');
Future<void> mountTest(
  WidgetTester tester,
  TestBackend backend, {
  Widget? home,
}) async {
  SharedPreferences.setMockInitialValues({});
  final auth = AuthController(httpClient: backend.client);
  await auth.init();
  await auth.login('staff@example.test', 'Test-password');
  await tester.pumpWidget(
    RepaintBoundary(
      key: captureKey,
      child: AuthScope(
        controller: auth,
        child: MaterialApp(
          debugShowCheckedModeBanner: false,
          theme: Platform.environment['STAFF_SCREENSHOTS'] == null
              ? AppTheme.light
              : AppTheme.light.copyWith(
                  textTheme: AppTheme.light.textTheme.apply(
                    fontFamilyFallback: ['PreviewSymbols'],
                  ),
                  primaryTextTheme: AppTheme.light.primaryTextTheme.apply(
                    fontFamilyFallback: ['PreviewSymbols'],
                  ),
                ),
          home: home ?? const DeviceTestScreen(machineId: 'm1', title: 'M001'),
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> reveal(WidgetTester tester, String label) async {
  final scrollable = find
      .descendant(
        of: find.byType(ListView).first,
        matching: find.byType(Scrollable),
      )
      .first;
  await tester.scrollUntilVisible(
    find.text(label),
    180,
    scrollable: scrollable,
  );
  await tester.pumpAndSettle();
}

Future<void> unmount(WidgetTester tester) async {
  await tester.pumpWidget(const SizedBox());
  await tester.pumpAndSettle();
}

void main() {
  testWidgets(
    'REPEAT nhận tổng dưới một giây và dấu phẩy; để trống chỉ cho chạy đến Dừng',
    (tester) async {
      final b = TestBackend();
      await mountTest(tester, b);
      await reveal(tester, 'Thời gian một lượt REPEAT (giây)');
      await tester.enterText(
        find.widgetWithText(TextField, 'Thời gian một lượt REPEAT (giây)'),
        '0,1',
      );
      await reveal(tester, 'Tổng thời gian REPEAT (giây)');
      final total = find.widgetWithText(
        TextField,
        'Tổng thời gian REPEAT (giây)',
      );
      await tester.enterText(total, '0,1');
      await reveal(tester, 'Lặp xịt và đếm lượt');
      await tester.tap(find.text('Lặp xịt và đếm lượt'));
      await tester.pumpAndSettle();
      expect(jsonDecode(b.commands.last.body), {
        'action': 'REPEAT',
        'slot': 1,
        'durationMs': 100,
        'runForMs': 100,
      });
      await reveal(tester, 'Tổng thời gian REPEAT (giây)');
      await tester.enterText(total, '0.001');
      await reveal(tester, 'Lặp xịt và đếm lượt');
      await tester.tap(find.text('Lặp xịt và đếm lượt'));
      await tester.pumpAndSettle();
      expect(b.commands, hasLength(1));
      expect(
        tester
            .widget<OutlinedButton>(
              find.widgetWithText(OutlinedButton, 'Lặp xịt và đếm lượt'),
            )
            .onPressed,
        isNull,
      );
      await reveal(tester, 'Tổng thời gian REPEAT (giây)');
      await tester.enterText(total, '');
      await reveal(tester, 'Lặp xịt và đếm lượt');
      expect(
        tester
            .widget<OutlinedButton>(
              find.widgetWithText(OutlinedButton, 'Lặp xịt và đếm lượt'),
            )
            .onPressed,
        isNull,
      );
      await tester.tap(find.text('Lặp xịt đến khi bấm Dừng'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Lặp xịt và đếm lượt'));
      await tester.pumpAndSettle();
      expect(jsonDecode(b.commands.last.body)['runForMs'], 0);
      await unmount(tester);
    },
  );
  testWidgets(
    'xịt một lượt: mặc định 0, tự nhập một chữ số thập phân và chỉ chạy một lượt',
    (tester) async {
      final b = TestBackend();
      await mountTest(tester, b);
      FilledButton button() => tester.widget<FilledButton>(
        find.widgetWithText(FilledButton, 'Xịt một lượt'),
      );
      Future<void> enter(String value) async {
        await reveal(tester, 'Thời gian xịt một lượt (giây)');
        await tester.enterText(
          find.widgetWithText(TextField, 'Thời gian xịt một lượt (giây)'),
          value,
        );
        await reveal(tester, 'Xịt một lượt');
      }

      await reveal(tester, 'Xịt một lượt');
      expect(button().onPressed, isNull);
      expect(b.commands, isEmpty);
      for (final (value, ms) in [
        ('0,3', 300),
        ('1.19', 1100),
        ('1.000', 1000),
        ('3,499', 3400),
      ]) {
        await enter(value);
        await tester.tap(find.text('Xịt một lượt'));
        await tester.pumpAndSettle();
        final body = jsonDecode(b.commands.last.body) as Map;
        expect(body, {
          'action': 'REPEAT',
          'slot': 1,
          'durationMs': ms,
          'runForMs': ms + 250,
        });
        // Hết lượt đầu, trước khi qua khoảng nghỉ 500 ms của firmware: không có lượt thứ hai.
        expect(body['runForMs'], greaterThan(ms));
        expect(body['runForMs'], lessThan(ms + 500));
      }
      for (final value in ['0', '0.001', '3,5', 'abc']) {
        await enter(value);
        expect(button().onPressed, isNull);
      }
      expect(b.commands, hasLength(4));
      await enter('');
      expect(button().onPressed, isNull);
      await unmount(tester);
    },
  );
  testWidgets('TEST còn mở sau hết lease, nút tiếp tục không tự chạy bơm', (
    tester,
  ) async {
    final b = TestBackend();
    b.session['leaseUntil'] = '2000-01-01T00:00:00Z';
    await mountTest(tester, b);
    expect(find.text('Phiên TEST đang mở'), findsOneWidget);
    await tester.tap(find.text('Tiếp tục điều khiển TEST'));
    await tester.pumpAndSettle();
    expect(b.renews, hasLength(1));
    expect(b.commands, isEmpty);
    expect(b.stops, isEmpty);
    expect(find.text('Tiếp tục điều khiển TEST'), findsNothing);
    await unmount(tester);
  });
  testWidgets(
    'thử nút → bơm/van, chờ nút khóa thao tác khác nhưng STOP luôn dùng được',
    (tester) async {
      final b = TestBackend()..buttonWaits = true;
      await mountTest(tester, b);
      await reveal(tester, 'Thử trọn luồng: nút → van → bơm');
      await tester.tap(find.text('Thử trọn luồng: nút → van → bơm'));
      await tester.pumpAndSettle();
      expect(jsonDecode(b.commands.single.body), {
        'action': 'BUTTON',
        'slot': 1,
      });
      expect(find.text('Nhả rồi nhấn nút 1 trong 60 giây.'), findsOneWidget);
      await tester.tap(find.text('DỪNG TẢI'));
      await tester.pumpAndSettle();
      expect(jsonDecode(b.commands.last.body), {'action': 'STOP'});
      await unmount(tester);
    },
  );
  testWidgets(
    'REPEAT có thời gian từng lượt và bộ đếm, PRIME chạy không nghỉ, liên tục cần xác nhận',
    (tester) async {
      final b = TestBackend();
      await mountTest(tester, b);
      await reveal(tester, 'Thời gian một lượt REPEAT (giây)');
      await tester.enterText(
        find.widgetWithText(TextField, 'Thời gian một lượt REPEAT (giây)'),
        '0,25',
      );
      await reveal(tester, 'Lặp xịt đến khi bấm Dừng');
      await tester.tap(find.text('Lặp xịt đến khi bấm Dừng'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Lặp xịt và đếm lượt'));
      await tester.pumpAndSettle();
      expect(jsonDecode(b.commands.last.body), {
        'action': 'REPEAT',
        'slot': 1,
        'durationMs': 200,
        'runForMs': 0,
      });
      expect(find.text('Số lượt REPEAT: 12'), findsOneWidget);
      await reveal(tester, 'Thời gian PRIME liên tục (giây)');
      await tester.enterText(
        find.widgetWithText(TextField, 'Thời gian PRIME liên tục (giây)'),
        '10',
      );
      await reveal(tester, 'PRIME liên tục theo thời gian');
      await tester.tap(find.text('PRIME liên tục theo thời gian'));
      await tester.pumpAndSettle();
      expect(jsonDecode(b.commands.last.body), {
        'action': 'PRIME',
        'slot': 1,
        'durationMs': 10000,
      });
      await reveal(tester, 'Giữ bơm chạy đến Dừng');
      await tester.tap(find.text('Giữ bơm chạy đến Dừng'));
      await tester.pumpAndSettle();
      expect(b.commands, hasLength(2));
      await tester.tap(find.text('Xác nhận'));
      await tester.pumpAndSettle();
      expect(jsonDecode(b.commands.last.body), {
        'action': 'CONTINUOUS',
        'slot': 1,
      });
      await unmount(tester);
    },
  );
  testWidgets('không có quyền thì không cho thao tác tải', (tester) async {
    final b = TestBackend()..canTest = false;
    await mountTest(tester, b);
    expect(
      find.text(
        'Tài khoản chưa được cấp quyền TEST thiết bị. Liên hệ quản trị viên.',
      ),
      findsOneWidget,
    );
    await reveal(tester, 'Xịt một lượt');
    expect(
      tester
          .widget<FilledButton>(
            find.widgetWithText(FilledButton, 'Xịt một lượt'),
          )
          .onPressed,
      isNull,
    );
    expect(b.commands, isEmpty);
    await unmount(tester);
  });
  testWidgets(
    'bắt đầu phiên từ app yêu cầu xác thực lại và gửi token tới backend',
    (tester) async {
      final b = TestBackend();
      b.view['session'] = null;
      b.view['canStart'] = true;
      await mountTest(tester, b);
      await tester.tap(find.text('Bắt đầu phiên TEST'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextField, 'Mật khẩu'),
        'Test-password',
      );
      await tester.tap(find.text('Xác nhận'));
      await tester.pumpAndSettle();
      final request = b.requests.firstWhere(
        (r) => r.method == 'POST' && r.url.path.endsWith('/test-session'),
      );
      expect(request.headers['X-Reauth-Token'], 'reauth');
      expect(find.text('Phiên TEST đang mở'), findsOneWidget);
      await unmount(tester);
    },
  );
  testWidgets('giao diện máy mới mở đúng bảng TEST của máy', (tester) async {
    final b = TestBackend();
    b.routes['GET /machines/m1'] = {
      'id': 'm1',
      'serialNumber': 'M001',
      'displayName': 'Máy thử',
      'operatingMode': 'NORMAL',
      'status': 'ONLINE',
    };
    await mountTest(
      tester,
      b,
      home: const MachineDetailScreen(machineId: 'm1', initialTitle: 'Máy thử'),
    );
    await reveal(tester, 'TEST thiết bị');
    await tester.tap(find.text('TEST thiết bị'));
    await tester.pumpAndSettle();
    final screen = tester.widget<DeviceTestScreen>(
      find.byType(DeviceTestScreen),
    );
    expect(screen.machineId, 'm1');
    expect(screen.contextKind, 'MACHINE');
    await unmount(tester);
  });
  testWidgets(
    'ô TEST mặc định 0, chỉ giữ chữ số thập phân đầu tiên và bỏ đuôi .0',
    (tester) async {
      final b = TestBackend();
      await mountTest(tester, b);
      for (final label in [
        'Thời gian xịt một lượt (giây)',
        'Thời gian một lượt REPEAT (giây)',
        'Tổng thời gian REPEAT (giây)',
        'Thời gian PRIME liên tục (giây)',
      ]) {
        await reveal(tester, label);
        expect(
          tester
              .widget<TextField>(find.widgetWithText(TextField, label))
              .controller!
              .text,
          '0',
        );
      }
      final prime = find.widgetWithText(
        TextField,
        'Thời gian PRIME liên tục (giây)',
      );
      await tester.enterText(prime, '1.000');
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(prime).controller!.text, '1');
      await tester.enterText(prime, '1.19');
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(prime).controller!.text, '1.1');
      await reveal(tester, 'PRIME liên tục theo thời gian');
      await tester.tap(find.text('PRIME liên tục theo thời gian'));
      await tester.pumpAndSettle();
      expect(jsonDecode(b.commands.last.body)['durationMs'], 1100);
      await unmount(tester);
    },
  );
  testWidgets('nút TEST trên phiếu bảo trì mới giữ context của phiếu', (
    tester,
  ) async {
    final b = TestBackend();
    b.routes['GET /maintenance-tickets/t1'] = {
      'id': 't1',
      'machineId': 'm1',
      'ticketNumber': 'BT-001',
      'status': 'IN_PROGRESS',
      'assignedTo': 'u1',
    };
    b.routes['GET /maintenance-tickets/t1/activities'] = <Object>[];
    await mountTest(
      tester,
      b,
      home: const TicketDetailScreen(ticketId: 't1', machineName: 'Máy thử'),
    );
    await reveal(tester, 'TEST thiết bị');
    await tester.tap(find.text('TEST thiết bị'));
    await tester.pumpAndSettle();
    final screen = tester.widget<DeviceTestScreen>(
      find.byType(DeviceTestScreen),
    );
    expect(screen.contextKind, 'MAINTENANCE');
    expect(screen.contextId, 't1');
    await unmount(tester);
  });
  testWidgets('nút TEST trên thẻ phiếu nạp mới giữ đúng máy, phiếu và slot', (
    tester,
  ) async {
    final b = TestBackend();
    b.routes['GET /refill-worklist'] = {'items': <Object>[]};
    b.routes['GET /refill-sessions'] = {
      'items': [
        {'id': 'r1', 'machineId': 'm1', 'slotNumber': 2, 'status': 'STARTED'},
      ],
    };
    b.routes['GET /machine-sales-stops'] = {'items': <Object>[]};
    b.routes['GET /machines'] = {
      'items': [
        {'id': 'm1', 'serialNumber': 'M001', 'displayName': 'Máy thử'},
      ],
    };
    await mountTest(tester, b, home: const Scaffold(body: RefillWorklistTab()));
    await reveal(tester, 'TEST thiết bị');
    await tester.tap(find.text('TEST thiết bị'));
    await tester.pumpAndSettle();
    final screen = tester.widget<DeviceTestScreen>(
      find.byType(DeviceTestScreen),
    );
    expect(screen.machineId, 'm1');
    expect(screen.contextKind, 'REFILL');
    expect(screen.contextId, 'r1');
    expect(screen.initialSlot, 2);
    await unmount(tester);
  });
  for (final active in [false, true]) {
    testWidgets('phiếu nạp khóa slot trước và sau khi mở TEST ($active)', (
      tester,
    ) async {
      final b = TestBackend();
      if (active) {
        b.session['contextKind'] = 'REFILL';
        b.session['contextId'] = 'r1';
        b.session['restrictedSlot'] = 2;
      } else {
        b.view['session'] = null;
        b.view['canStart'] = true;
      }
      await mountTest(
        tester,
        b,
        home: const DeviceTestScreen(
          machineId: 'm1',
          title: 'Máy thử',
          contextKind: 'REFILL',
          contextId: 'r1',
          initialSlot: 2,
        ),
      );
      final picker = tester.widget<DropdownButtonFormField<int>>(
        find.byType(DropdownButtonFormField<int>),
      );
      expect(picker.onChanged, isNull);
      expect(find.text('Slot 2'), findsWidgets);
      expect(find.text('Slot 1'), findsNothing);
      await unmount(tester);
    });
  }
  testWidgets(
    'xuất ảnh giao diện thật, dữ liệu kiểm thử, không gửi lệnh tới ESP',
    (tester) async {
      final dir = Directory(Platform.environment['STAFF_SCREENSHOTS']!);
      dir.createSync(recursive: true);
      final fontPath = Platform.environment['STAFF_SCREENSHOT_FONT'];
      if (fontPath != null) {
        final loader = FontLoader(AppTheme.fontSans)
          ..addFont(
            Future.value(
              ByteData.sublistView(File(fontPath).readAsBytesSync()),
            ),
          );
        await tester.runAsync(loader.load);
        final icons = FontLoader('MaterialIcons')
          ..addFont(
            Future.value(
              ByteData.sublistView(
                File(
                  Platform.environment['STAFF_SCREENSHOT_ICONS'] ??
                      '${File(fontPath).parent.path}/materialicons-regular.otf',
                ).readAsBytesSync(),
              ),
            ),
          );
        await tester.runAsync(icons.load);
        final symbolPath = Platform.environment['STAFF_SCREENSHOT_SYMBOLS'];
        if (symbolPath != null) {
          final symbols = FontLoader('PreviewSymbols')
            ..addFont(
              Future.value(
                ByteData.sublistView(File(symbolPath).readAsBytesSync()),
              ),
            );
          await tester.runAsync(symbols.load);
        }
      }
      tester.view.physicalSize = const Size(430, 932);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      Future<void> capture(String file) async {
        await tester.pumpAndSettle();
        final boundary = tester.renderObject<RenderRepaintBoundary>(
          find.byKey(captureKey),
        );
        boundary.markNeedsPaint();
        await tester.pump();
        await tester.runAsync(() async {
          final image = await boundary.toImage(pixelRatio: 2);
          final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
          await File(
            '${dir.path}/$file.png',
          ).writeAsBytes(bytes!.buffer.asUint8List());
          image.dispose();
        });
      }

      final b = TestBackend();
      await mountTest(tester, b);
      await capture('01-test-nut-bom-van');
      await reveal(tester, 'Thời gian một lượt REPEAT (giây)');
      await capture('02-repeat');
      await reveal(tester, 'Thời gian PRIME liên tục (giây)');
      await capture('03-prime-lien-tuc');
      await tester.tap(find.text('Giữ bơm chạy đến Dừng'));
      await tester.pumpAndSettle();
      await capture('04-xac-nhan-chay-lien-tuc');
      await tester.tap(find.text('Hủy'));
      await tester.pumpAndSettle();
      await unmount(tester);
      final start = TestBackend();
      start.view['session'] = null;
      start.view['canStart'] = true;
      await mountTest(tester, start);
      await capture('05-bat-dau-test');
      await unmount(tester);
    },
    skip: Platform.environment['STAFF_SCREENSHOTS'] == null,
  );
}
