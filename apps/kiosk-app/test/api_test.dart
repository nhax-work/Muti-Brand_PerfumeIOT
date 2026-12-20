import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:scentstation_kiosk/core/api/api_error.dart';
import 'package:scentstation_kiosk/core/api/kiosk_api.dart';
import 'package:scentstation_kiosk/core/config.dart';
import 'package:scentstation_kiosk/core/format.dart';
import 'package:scentstation_kiosk/core/i18n.dart';
import 'package:scentstation_kiosk/flow/catalog_controller.dart';

import 'helpers.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test(
    'test_FR_ORD_08_create_order_sends_serial_and_idempotency_key — tạo đơn gửi serial máy và khóa idempotency',
    () async {
      late http.Request sent;
      final api = KioskApi(
        testConfig(),
        client: MockClient((req) async {
          sent = req;
          return http.Response(jsonEncode(createdJson()), 201);
        }),
      );
      final created = await api.createOrder(
        slotId: 'slot-1',
        kioskSessionId: 'session-1',
        idempotencyKey: 'key-1',
      );

      expect(sent.url.toString(), 'http://api.test/api/v1/kiosk/orders');
      expect(sent.headers['Idempotency-Key'], 'key-1');
      expect(jsonDecode(sent.body), {
        'machineSerial': 'M001',
        'slotId': 'slot-1',
        'kioskSessionId': 'session-1',
      });
      expect(created.order.paymentReference, 'ORD-20261126-ABC123');
    },
  );

  testWidgets(
    'test_FR_INV_30_catalog_poll_shows_out_of_service — máy vừa ngừng bán thì lần hỏi danh mục kế tiếp chuyển sang màn tạm ngưng, bán lại thì trở về',
    (tester) async {
      var mode = 'NORMAL';
      final catalog = CatalogController(
        KioskApi(
          testConfig(),
          client: MockClient(
            (req) async => http.Response(
              jsonEncode({
                'machineSerial': 'M001',
                'machineStatus': 'ONLINE',
                'operatingMode': mode,
                'items': <Object>[],
              }),
              200,
            ),
          ),
        ),
      )..start();
      await tester.pump();
      expect(catalog.error, isNull);
      expect(catalog.outOfService, isFalse);

      mode = 'MAINTENANCE';
      await tester.pump(const Duration(seconds: 2));
      await tester.pump();
      expect(catalog.outOfService, isTrue);

      mode = 'NORMAL';
      await tester.pump(const Duration(seconds: 2));
      await tester.pump();
      expect(catalog.outOfService, isFalse);
      catalog.dispose();
    },
  );

  test('tạo đơn vẫn được chờ lâu hơn một chu kỳ hỏi danh mục', () {
    expect(KioskConfig.catalogPoll, const Duration(seconds: 2));
    expect(KioskConfig.requestTimeout, const Duration(seconds: 30));
    expect(KioskConfig.busyRetry, const Duration(seconds: 30));
  });

  testWidgets(
    'test_FR_IOT_13_catalog_receives_connection_changes_every_two_seconds',
    (tester) async {
      var status = 'ONLINE';
      var requests = 0;
      final catalog = CatalogController(
        KioskApi(
          testConfig(),
          client: MockClient((_) async {
            requests++;
            return http.Response(
              jsonEncode({
                'machineSerial': 'M001',
                'machineStatus': status,
                'operatingMode': 'NORMAL',
                'items': <Object>[],
              }),
              200,
            );
          }),
        ),
      )..start();
      await tester.pump();
      expect(requests, 1);
      status = 'UNSTABLE';
      await tester.pump(const Duration(milliseconds: 1999));
      expect(requests, 1);
      expect(catalog.data!.machineStatus, 'ONLINE');
      await tester.pump(const Duration(milliseconds: 1));
      await tester.pump();
      expect(requests, 2);
      expect(catalog.data!.machineStatus, 'UNSTABLE');
      status = 'OFFLINE';
      await tester.pump(const Duration(seconds: 2));
      await tester.pump();
      expect(catalog.outOfService, isTrue);
      expect(catalog.isFreshFor('M001'), isFalse);
      status = 'ONLINE';
      await tester.pump(const Duration(seconds: 2));
      await tester.pump();
      expect(catalog.outOfService, isFalse);
      expect(catalog.data!.machineStatus, 'ONLINE');
      catalog.dispose();
    },
  );

  testWidgets('test_FR_ORD_08_slow_payment_response_outlives_demo_heartbeat', (
    tester,
  ) async {
    final api = KioskApi(
      testConfig(),
      client: MockClient((_) async {
        await Future<void>.delayed(const Duration(seconds: 8));
        return http.Response(jsonEncode(createdJson()), 201);
      }),
    );
    Object? error;
    var completed = false;
    final pending = api
        .createOrder(
          slotId: 'slot-1',
          kioskSessionId: 'session-1',
          idempotencyKey: 'slow-payment',
        )
        .then<void>(
          (_) {
            completed = true;
          },
          onError: (Object e) {
            error = e;
          },
        );
    await tester.pump();
    await tester.pump(const Duration(seconds: 6));
    expect(error, isNull);
    expect(completed, isFalse);
    await tester.pump(const Duration(seconds: 2));
    await pending;
    expect(error, isNull);
    expect(completed, isTrue);
  });

  test(
    'test_FR_ORD_35_machine_busy_error — 409 MACHINE_BUSY đọc thành lỗi máy bận',
    () async {
      final api = KioskApi(
        testConfig(),
        client: MockClient(
          (_) async => http.Response(
            jsonEncode({'code': 'MACHINE_BUSY', 'message': 'busy'}),
            409,
          ),
        ),
      );
      Object? error;
      try {
        await api.createOrder(
          slotId: 's',
          kioskSessionId: 'k',
          idempotencyKey: 'i',
        );
      } catch (e) {
        error = e;
      }
      expect(isMachineBusy(error), isTrue);
    },
  );

  test('mất mạng là lỗi status 0, hiện câu lỗi mạng', () async {
    final api = KioskApi(
      testConfig(),
      client: MockClient((_) async => throw http.ClientException('offline')),
    );
    final i18n = await I18n.load();
    Object? error;
    try {
      await api.getCatalog();
    } catch (e) {
      error = e;
    }
    expect((error as ApiRequestError).status, 0);
    expect(errorMessage(error, i18n), i18n.t('ui.networkError'));
  });

  test('errorMessage tra details.messageKey theo ngôn ngữ đang chọn', () async {
    final i18n = await I18n.load();
    const error = ApiRequestError(
      409,
      code: 'ORDER_NOT_CANCELLABLE',
      message: 'raw',
      details: {'messageKey': 'ord.machineBusy'},
    );
    expect(errorMessage(error, i18n), i18n.t('ord.machineBusy'));
    i18n.locale = KioskLocale.en;
    expect(errorMessage(error, i18n), i18n.t('ord.machineBusy'));
    expect(errorMessage(error, i18n), isNot(contains('Máy')));
  });

  test('formatPrice theo ngôn ngữ', () {
    expect(formatPrice('35000.0000', 'VND', KioskLocale.vi), '35.000 ₫');
    expect(formatPrice('35000.0000', 'VND', KioskLocale.en), '₫35,000');
    expect(formatPrice('abc', 'VND', KioskLocale.vi), 'abc VND');
    expect(formatPrice(null, 'VND', KioskLocale.vi), '');
  });

  test('claimUrlFor ghép mã đơn và mã khiếu nại (FR-ORD-28)', () {
    expect(
      claimUrlFor('https://scentstation.vn/claim', 'o1', 't1'),
      'https://scentstation.vn/claim?o=o1&t=t1',
    );
    expect(claimUrlFor(null, 'o1', 't1'), isNull);
  });
}
