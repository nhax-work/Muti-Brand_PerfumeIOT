import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:scentstation_kiosk/core/api/models.dart';
import 'package:scentstation_kiosk/core/config.dart';
import 'package:scentstation_kiosk/core/i18n.dart';
import 'package:scentstation_kiosk/flow/checkout_phase.dart';
import 'package:scentstation_kiosk/flow/order_flow.dart';
import 'package:scentstation_kiosk/ui/screens/catalog_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'helpers.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late I18n i18n;
  setUpAll(() async {
    i18n = await I18n.load();
    // Phông thật: phông mặc định của bộ test rộng hơn nhiều nên báo tràn sai.
    for (final (family, files) in [
      (
        'BeVietnamPro',
        [
          'BeVietnamPro-Regular.ttf',
          'BeVietnamPro-Medium.ttf',
          'BeVietnamPro-SemiBold.ttf',
        ],
      ),
      ('PlayfairDisplay', ['PlayfairDisplay-Variable.ttf']),
    ]) {
      final loader = FontLoader(family);
      for (final file in files) {
        loader.addFont(rootBundle.load('assets/fonts/$file'));
      }
      await loader.load();
    }
  });
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    i18n.locale = I18n.defaultLocale;
  });

  testWidgets(
    'demo timing — giữ 30 giây sẵn sàng, đếm bấm 15 giây theo máy chủ rồi nhận sự cố qua poll',
    (tester) async {
      final started = tester.binding.clock.now();
      final readyDeadline = started.add(const Duration(seconds: 30));
      var body = <String, Object?>{
        'status': 'PAID',
        'readyDeadline': readyDeadline.toIso8601String(),
      };
      final s = testServices(i18n, client: _server(() => body));
      final flow = OrderFlowController(
        api: s.api,
        session: s.session,
        pendingOrders: s.pendingOrders,
        onExit: (_) {},
        clock: tester.binding.clock.now,
      );
      flow.item = chanel;
      flow.startPayment();
      await tester.pump();
      await tester.pump();
      expect(flow.phase, CheckoutPhase.ready);
      await tester.pump(const Duration(seconds: 20));
      expect(flow.phase, CheckoutPhase.ready);
      expect(secondsUntil(flow.view?.readyDeadline, flow.now), 10);
      body = {'status': 'PAID', 'readyDeadline': null};
      await tester.pump(const Duration(seconds: 10));
      await tester.pump();
      expect(flow.phase, isNot(CheckoutPhase.problem));
      final pressDeadline = tester.binding.clock.now().add(
        Duration(seconds: KioskConfig.pressWindowSec),
      );
      body = {
        'status': 'DISPENSE_REQUESTED',
        'dispenseStatus': 'ACKNOWLEDGED',
        'pressDeadline': pressDeadline.toIso8601String(),
      };
      await tester.pump(KioskConfig.orderStatusPoll);
      await tester.pump();
      expect(KioskConfig.pressWindowSec, 15);
      expect(KioskConfig.resultTimeoutSec, 15);
      expect(flow.phase, CheckoutPhase.press);
      expect(secondsUntil(flow.view?.pressDeadline, flow.now), 14);
      body = {'status': 'DISPENSE_REQUESTED', 'dispenseStatus': 'UNKNOWN'};
      await tester.pump(KioskConfig.orderStatusPoll);
      await tester.pump();
      expect(flow.phase, CheckoutPhase.problem);
      flow.dispose();
    },
  );

  testWidgets(
    'test_FR_ORD_28_unknown_result_shows_problem_then_late_result — máy mất mạng sau khi trả tiền: sang màn sự cố, kết quả về muộn vẫn đổi màn, không thì tự về màn chờ',
    (tester) async {
      var body = <String, Object?>{
        'status': 'DISPENSE_REQUESTED',
        'dispenseStatus': 'ACKNOWLEDGED',
      };
      final s = testServices(i18n, client: _server(() => body));
      ExitTarget? exited;
      final flow = OrderFlowController(
        api: s.api,
        session: s.session,
        pendingOrders: s.pendingOrders,
        onExit: (to) => exited = to,
        clock: tester.binding.clock.now,
      );
      flow.item = chanel;
      flow.startPayment();
      await tester.pump();
      await tester.pump();
      expect(flow.phase, CheckoutPhase.press);

      body = {
        'status': 'DISPENSE_REQUESTED',
        'dispenseStatus': 'UNKNOWN',
        'claimToken': 'tok',
      };
      await tester.pump(KioskConfig.orderStatusPoll);
      await tester.pump();
      expect(flow.phase, CheckoutPhase.problem);
      expect(flow.view?.claimToken, 'tok');

      body = {'status': 'DISPENSED'};
      await tester.pump(KioskConfig.orderStatusPoll);
      await tester.pump();
      expect(flow.phase, CheckoutPhase.dispensed);

      expect(exited, isNull);
      await tester.pump(KioskConfig.idleTimeout);
      expect(exited, ExitTarget.home);
      flow.dispose();
    },
  );

  testWidgets(
    'test_FR_IOT_13_connection_lost_during_order — kiosk mất mạng khi có đơn: báo đang thử lại, có mạng thì tự ẩn',
    (tester) async {
      Map<String, Object?>? body = {'status': 'PAID'};
      final s = testServices(i18n, client: _server(() => body));
      final flow = OrderFlowController(
        api: s.api,
        session: s.session,
        pendingOrders: s.pendingOrders,
        onExit: (_) {},
        clock: tester.binding.clock.now,
      );
      flow.item = chanel;
      flow.startPayment();
      await tester.pump();
      await tester.pump(KioskConfig.orderStatusPoll);
      expect(flow.connectionLost, isFalse);

      body = null;
      await tester.pump(KioskConfig.connectionLostAfter);
      await tester.pump(const Duration(seconds: 1));
      expect(flow.connectionLost, isTrue);

      body = {'status': 'PAID'};
      await tester.pump(KioskConfig.orderStatusPoll);
      await tester.pump();
      expect(flow.connectionLost, isFalse);
      flow.dispose();
    },
  );

  for (final (name, reconnect, cancelReply, expectExit, expectCancels) in [
    (
      'đơn còn chờ thanh toán → hủy đơn rồi về màn chờ',
      <String, Object?>{'status': 'PENDING_PAYMENT'},
      http.Response('{}', 200),
      true,
      1,
    ),
    (
      'máy chủ đã cho hết hạn → về màn chờ ngay, không hủy lại',
      <String, Object?>{'status': 'EXPIRED'},
      http.Response('{}', 200),
      true,
      0,
    ),
    (
      'tiền đã về trong lúc mất mạng → máy chủ từ chối hủy, ở lại chờ luồng xịt',
      <String, Object?>{'status': 'PENDING_PAYMENT'},
      http.Response(
        jsonEncode({'code': 'ORDER_NOT_CANCELLABLE', 'message': 'paid'}),
        409,
      ),
      false,
      1,
    ),
  ]) {
    testWidgets('test_FR_ORD_33_offline_abandon_on_reconnect — $name', (
      tester,
    ) async {
      Map<String, Object?>? body = {'status': 'PENDING_PAYMENT'};
      var cancels = 0;
      var online = true;
      final exits = <ExitTarget>[];
      final s = testServices(
        i18n,
        client: _server(
          () => body,
          cancel: () {
            if (!online) return null;
            cancels++;
            return cancelReply;
          },
        ),
      );
      final flow = OrderFlowController(
        api: s.api,
        session: s.session,
        pendingOrders: s.pendingOrders,
        onExit: exits.add,
        clock: tester.binding.clock.now,
      );
      flow.item = chanel;
      flow.startPayment();
      await tester.pump();
      await tester.pump(KioskConfig.orderStatusPoll);

      body = null;
      online = false;
      await tester.pump(KioskConfig.connectionLostAfter);
      await tester.pump(const Duration(seconds: 1));
      expect(flow.offlineIncident, isTrue);

      body = reconnect;
      online = true;
      await tester.pump(KioskConfig.orderStatusPoll);
      await tester.pump();
      await tester.pump();
      expect(cancels, expectCancels);
      expect(exits, expectExit ? [ExitTarget.home] : isEmpty);
      if (!expectExit) {
        // Không quay lại mã QR cũ; lần hỏi kế thấy đã trả tiền thì sang luồng xịt.
        expect(flow.offlineIncident, isTrue);
        await tester.pump(KioskConfig.orderStatusPoll);
        expect(cancels, 1);
        body = {'status': 'PAID'};
        await tester.pump(KioskConfig.orderStatusPoll);
        await tester.pump();
        expect(flow.offlineIncident, isFalse);
        expect(flow.isPostPayment, isTrue);
      }
      flow.dispose();
    });
  }

  /// Máy chủ giả ghi lại từng lời tạo đơn (khóa idempotency) và lời hủy. [createReply] quyết câu trả
  /// lời cho lần tạo thứ n (đếm từ 0); trả `null` = mạng rớt sau khi máy chủ đã nhận.
  MockClient recordingServer({
    required List<String> keys,
    required List<String> cancelled,
    required http.Response? Function(int n) createReply,
  }) => MockClient((req) async {
    final path = req.url.path;
    if (req.method == 'POST' && path.endsWith('/kiosk/orders')) {
      final n = keys.length;
      keys.add(req.headers['Idempotency-Key']!);
      final res = createReply(n);
      if (res == null) throw http.ClientException('offline');
      return res;
    }
    if (path.endsWith('/cancel')) {
      cancelled.add(path.split('/').reversed.elementAt(1));
      return http.Response('{}', 200);
    }
    if (path.endsWith('/status')) {
      return http.Response(
        jsonEncode({'orderId': 'order-1', 'status': 'PENDING_PAYMENT'}),
        200,
      );
    }
    return http.Response('{}', 200);
  });

  OrderFlowController startFlow(
    WidgetTester tester,
    MockClient client,
    List<ExitTarget> exits,
  ) {
    final s = testServices(i18n, client: client);
    final flow = OrderFlowController(
      api: s.api,
      session: s.session,
      pendingOrders: s.pendingOrders,
      onExit: exits.add,
      clock: tester.binding.clock.now,
    );
    flow.item = chanel;
    flow.startPayment();
    return flow;
  }

  testWidgets(
    'test_FR_ORD_08_lost_create_response_recovers_order — mạng rớt sau khi máy chủ đã tạo đơn: tự hỏi lại bằng đúng khóa cũ và hiện mã QR, không tạo đơn mới',
    (tester) async {
      final keys = <String>[];
      final cancelled = <String>[];
      final flow = startFlow(
        tester,
        recordingServer(
          keys: keys,
          cancelled: cancelled,
          createReply: (n) =>
              n == 0 ? null : http.Response(jsonEncode(createdJson()), 200),
        ),
        [],
      );
      await tester.pump();
      await tester.pump();
      expect(flow.createFailed, isTrue);
      expect(flow.created, isNull);

      await tester.pump(KioskConfig.connectionLostAfter);
      await tester.pump();
      expect(keys, hasLength(2));
      expect(keys[1], keys[0]);
      expect(flow.created?.order.id, 'order-1');
      expect(flow.createFailed, isFalse);
      expect(cancelled, isEmpty);
      flow.dispose();
    },
  );

  testWidgets(
    'test_FR_ORD_35_rejected_create_uses_new_key — máy chủ đã trả lời từ chối thì thử lại là ý định mới, khóa mới',
    (tester) async {
      final keys = <String>[];
      final flow = startFlow(
        tester,
        recordingServer(
          keys: keys,
          cancelled: [],
          createReply: (n) => n == 0
              ? http.Response(
                  jsonEncode({'code': 'RATE_LIMITED', 'message': 'limit'}),
                  429,
                )
              : http.Response(jsonEncode(createdJson()), 201),
        ),
        [],
      );
      await tester.pump();
      await tester.pump();
      expect(flow.createFailed, isTrue);
      // Lỗi có câu trả lời thì không tự thử lại.
      await tester.pump(KioskConfig.connectionLostAfter);
      expect(keys, hasLength(1));

      flow.retryCreate();
      await tester.pump();
      expect(keys, hasLength(2));
      expect(keys[1], isNot(keys[0]));
      flow.dispose();
    },
  );

  testWidgets(
    'test_FR_ORD_33_leave_after_lost_create_cancels_orphan — rời màn khi lời tạo đơn chưa rõ kết quả: lấy lại đơn bằng khóa cũ rồi hủy, để máy không bị chặn',
    (tester) async {
      final keys = <String>[];
      final cancelled = <String>[];
      final exits = <ExitTarget>[];
      final flow = startFlow(
        tester,
        recordingServer(
          keys: keys,
          cancelled: cancelled,
          createReply: (n) =>
              n == 0 ? null : http.Response(jsonEncode(createdJson()), 200),
        ),
        exits,
      );
      await tester.pump();
      await tester.pump();
      expect(flow.createFailed, isTrue);

      flow.requestCancel();
      await tester.pump();
      await tester.pump();
      expect(exits, [ExitTarget.catalog]);
      expect(keys, hasLength(2));
      expect(keys[1], keys[0]);
      expect(cancelled, ['order-1']);
      // Rời rồi thì không tự tạo đơn nữa.
      await tester.pump(KioskConfig.connectionLostAfter * 2);
      expect(keys, hasLength(2));
      flow.dispose();
    },
  );

  testWidgets(
    'test_FR_ORD_28_offline_keeps_lit_button — mất mạng lúc đèn nút còn hạn thì giữ màn bấm; quá hạn mới hiện QR sự cố; rời màn không chờ lời hủy',
    (tester) async {
      final deadline = tester.binding.clock.now().add(
        const Duration(minutes: 1),
      );
      Map<String, Object?>? body = {
        'status': 'DISPENSE_REQUESTED',
        'dispenseStatus': 'ACKNOWLEDGED',
        'pressDeadline': deadline.toUtc().toIso8601String(),
      };
      final exits = <ExitTarget>[];
      final s = testServices(i18n, client: _server(() => body));
      final flow = OrderFlowController(
        api: s.api,
        session: s.session,
        pendingOrders: s.pendingOrders,
        onExit: exits.add,
        clock: tester.binding.clock.now,
      );
      flow.item = chanel;
      flow.startPayment();
      await tester.pump();
      await tester.pump(KioskConfig.orderStatusPoll);
      expect(flow.created?.claimToken, 'tok');

      body = null;
      await tester.pump(KioskConfig.connectionLostAfter);
      await tester.pump(const Duration(seconds: 1));
      expect(flow.connectionLost, isTrue);
      expect(flow.offlineIncident, isFalse);

      await tester.pump(const Duration(minutes: 1));
      expect(flow.offlineIncident, isTrue);

      flow.leaveOffline();
      expect(exits, [ExitTarget.home]);
      expect(flow.created, isNull);
      flow.dispose();
    },
  );

  testWidgets(
    'test_FR_ORD_28_claim_qr_on_unknown_result — màn sự cố hiện mã QR hoàn tiền và mã đơn khi máy không phản hồi',
    (tester) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final s = testServices(
        i18n,
        client: _server(
          () => {
            'status': 'DISPENSE_REQUESTED',
            'dispenseStatus': 'UNKNOWN',
            'claimToken': 'tok',
          },
        ),
        claimPageUrl: 'https://admin.scentstation.test/claim',
      );
      s.catalog.data = const KioskCatalog(
        machineSerial: 'M001',
        machineStatus: 'ONLINE',
        operatingMode: 'NORMAL',
        items: [chanel],
      );
      await tester.pumpWidget(harness(s, CatalogScreen(onHome: () {})));
      await tester.pump();
      await tester.tap(find.text('Chanel No 5').first);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 600));
      await tester.tap(find.textContaining('Thanh toán').last);
      await tester.pump();
      await tester.pump(const Duration(seconds: 3));
      await tester.pump(const Duration(milliseconds: 600));

      expect(find.text(i18n.t('kiosk.orderProblemTitle')), findsOneWidget);
      expect(find.byType(QrImageView), findsOneWidget);
      expect(find.textContaining('ORD-20261126-ABC123'), findsWidgets);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    },
  );

  for (final (size, (name, order, expected)) in [
    for (final size in const [Size(1280, 800), Size(1024, 600)])
      for (final c in [
        // Đèn đang sáng: máy có thể vẫn nhận lệnh — giữ màn bấm nút, chỉ thêm dải báo.
        (
          'màn bấm nút',
          {'status': 'DISPENSE_REQUESTED', 'dispenseStatus': 'ACKNOWLEDGED'},
          null,
        ),
      ])
        (size, c),
  ]) {
    testWidgets(
      'test_FR_IOT_13_connection_lost_banner — $name ở màn ${size.width.toInt()}×${size.height.toInt()} có dải báo mất kết nối, không tràn',
      (tester) async {
        tester.view.physicalSize = size;
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.reset);
        Map<String, Object?>? body = order;
        var now = DateTime.now();
        final s = testServices(i18n, client: _server(() => body));
        s.catalog.data = const KioskCatalog(
          machineSerial: 'M001',
          machineStatus: 'ONLINE',
          operatingMode: 'NORMAL',
          items: [chanel],
        );
        await tester.pumpWidget(
          harness(
            s,
            CatalogScreen(onHome: () {}, clock: () => now),
            size: size,
          ),
        );
        await tester.pump();
        await tester.tap(find.text('Chanel No 5').first);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 600));
        await tester.tap(find.textContaining('Thanh toán').last);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 600));
        final banner = find.text(
          i18n.t('kiosk.connectionLostOrder', {
            'reference': 'ORD-20261126-ABC123',
          }),
        );
        expect(banner, findsNothing);

        body = null;
        now = now.add(KioskConfig.connectionLostAfter * 2);
        await tester.pump(const Duration(seconds: 1));
        await tester.pump(const Duration(milliseconds: 600));
        expect(banner, findsOneWidget);
        if (expected != null) {
          expect(find.textContaining(i18n.t(expected)), findsWidgets);
        }
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }

  for (final (size, (name, order, paid)) in [
    for (final size in const [Size(1280, 800), Size(1024, 600)])
      for (final c in [
        ('màn mã QR', {'status': 'PENDING_PAYMENT'}, false),
        ('màn đã nhận thanh toán', {'status': 'PAID'}, true),
        (
          'màn đang xác nhận',
          {
            'status': 'DISPENSE_REQUESTED',
            'dispenseStatus': 'ACKNOWLEDGED',
            'pressDeadline': '2020-01-01T00:00:00Z',
          },
          true,
        ),
      ])
        (size, c),
  ]) {
    testWidgets(
      'test_FR_ORD_28_offline_claim_qr — $name ở màn ${size.width.toInt()}×${size.height.toInt()}: mất kết nối thì hiện ngay QR sự cố từ mã nhận lúc tạo đơn, mạng về thì trở lại, không tràn',
      (tester) async {
        tester.view.physicalSize = size;
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.reset);
        Map<String, Object?>? body = order;
        var now = DateTime.now();
        final s = testServices(
          i18n,
          client: _server(() => body),
          claimPageUrl: 'https://admin.scentstation.test/claim',
        );
        s.catalog.data = const KioskCatalog(
          machineSerial: 'M001',
          machineStatus: 'ONLINE',
          operatingMode: 'NORMAL',
          items: [chanel],
        );
        await tester.pumpWidget(
          harness(
            s,
            CatalogScreen(onHome: () {}, clock: () => now),
            size: size,
          ),
        );
        await tester.pump();
        await tester.tap(find.text('Chanel No 5').first);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 600));
        await tester.tap(find.textContaining('Thanh toán').last);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 600));
        final title = find.text(i18n.t('kiosk.offlineTitle'));
        expect(title, findsNothing);

        body = null;
        now = now.add(KioskConfig.connectionLostAfter * 2);
        await tester.pump(const Duration(seconds: 1));
        await tester.pump(const Duration(milliseconds: 600));
        expect(title, findsOneWidget);
        // Mã QR thanh toán đã thay bằng QR sự cố — đúng một mã, dẫn tới trang khiếu nại của đơn.
        final qr = tester.widget<QrImageView>(find.byType(QrImageView));
        expect(qr.semanticsLabel, i18n.t('kiosk.claimQrTitle'));
        expect(find.text(i18n.t('kiosk.scanToPay')), findsNothing);
        expect(
          find.text(i18n.t('kiosk.offlineUnpaidHint')),
          paid ? findsNothing : findsOneWidget,
        );
        expect(find.textContaining('ORD-20261126-ABC123'), findsOneWidget);
        expect(tester.takeException(), isNull);

        body = order;
        await tester.pump(KioskConfig.orderStatusPoll);
        await tester.pump(const Duration(milliseconds: 600));
        expect(title, findsNothing);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }

  for (final size in const [Size(1280, 800), Size(1024, 600)]) {
    testWidgets(
      'test_FR_ORD_43_ready_tap_lights_button — ${size.width.toInt()}×${size.height.toInt()}: trả tiền xong hỏi "Tôi đã sẵn sàng", chạm thì gửi máy chủ và sang đang chuẩn bị, không tràn',
      (tester) async {
        tester.view.physicalSize = size;
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.reset);
        final now = DateTime.now();
        final deadline = now.add(const Duration(seconds: 30)).toUtc();
        var confirmed = false;
        String? readyBody;
        final s = testServices(
          i18n,
          client: MockClient((req) async {
            final path = req.url.path;
            if (req.method == 'POST' && path.endsWith('/kiosk/orders')) {
              return http.Response(jsonEncode(createdJson()), 201);
            }
            if (req.method == 'POST' && path.endsWith('/order-1/ready')) {
              confirmed = true;
              readyBody = req.body;
            }
            if (path.endsWith('/status') || path.endsWith('/ready')) {
              return http.Response(
                jsonEncode({
                  'orderId': 'order-1',
                  'status': 'PAID',
                  'revenueOwner': 'BRAND',
                  'readyDeadline': confirmed
                      ? null
                      : deadline.toIso8601String(),
                }),
                200,
              );
            }
            return http.Response('{}', 200);
          }),
        );
        s.catalog.data = const KioskCatalog(
          machineSerial: 'M001',
          machineStatus: 'ONLINE',
          operatingMode: 'NORMAL',
          items: [chanel],
        );
        await tester.pumpWidget(
          harness(
            s,
            CatalogScreen(onHome: () {}, clock: () => now),
            size: size,
          ),
        );
        await tester.pump();
        await tester.tap(find.text('Chanel No 5').first);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 600));
        await tester.tap(find.textContaining('Thanh toán').last);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 600));

        expect(find.text(i18n.t('kiosk.paidTitle')), findsOneWidget);
        expect(
          find.text(i18n.t('kiosk.readyAutoStart', {'seconds': 30})),
          findsOneWidget,
        );
        final button = find.text(i18n.t('kiosk.readyConfirm'));
        expect(button, findsOneWidget);
        expect(tester.takeException(), isNull);

        await tester.tap(button);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 600));
        expect(confirmed, isTrue);
        expect(jsonDecode(readyBody!), {'machineSerial': 'M001'});
        expect(find.text(i18n.t('kiosk.readyConfirm')), findsNothing);
        expect(find.text(i18n.t('kiosk.preparingHint')), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }

  testWidgets('mạng rớt giữa phần thân phản hồi cũng hết hạn, không treo mãi', (
    tester,
  ) async {
    final s = testServices(
      i18n,
      client: MockClient.streaming(
        (_, _) async =>
            http.StreamedResponse(StreamController<List<int>>().stream, 200),
      ),
    );
    Object? error;
    unawaited(
      s.api.getCatalog().then<void>((_) {}, onError: (Object e) => error = e),
    );
    await tester.pump();
    expect(error, isNull);
    await tester.pump(KioskConfig.requestTimeout);
    await tester.pump();
    expect(error, isNotNull);
  });
}

/// Máy chủ giả: trạng thái đơn do [status] trả về lúc hỏi; `null` = mất mạng. [cancel] trả lời lệnh
/// hủy đơn (mặc định 200); trả `null` = mất mạng.
MockClient _server(
  Map<String, Object?>? Function() status, {
  http.Response? Function()? cancel,
}) => MockClient((req) async {
  final path = req.url.path;
  if (req.method == 'POST' && path.endsWith('/cancel') && cancel != null) {
    final res = cancel();
    if (res == null) throw http.ClientException('offline');
    return res;
  }
  if (req.method == 'POST' && path.endsWith('/kiosk/orders')) {
    return http.Response(jsonEncode(createdJson()), 201);
  }
  if (path.endsWith('/status')) {
    final body = status();
    if (body == null) throw http.ClientException('offline');
    return http.Response(jsonEncode({'orderId': 'order-1', ...body}), 200);
  }
  return http.Response('{}', 200);
});
