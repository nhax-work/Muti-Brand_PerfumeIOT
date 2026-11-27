import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:scentstation_kiosk/core/api/api_error.dart';
import 'package:scentstation_kiosk/core/api/kiosk_api.dart';
import 'package:scentstation_kiosk/core/config.dart';
import 'package:scentstation_kiosk/core/format.dart';
import 'package:scentstation_kiosk/core/i18n.dart';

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
