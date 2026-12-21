import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:scentstation_kiosk/app_scope.dart';
import 'package:scentstation_kiosk/core/api/kiosk_api.dart';
import 'package:scentstation_kiosk/core/api/models.dart';
import 'package:scentstation_kiosk/core/config.dart';
import 'package:scentstation_kiosk/core/i18n.dart';
import 'package:scentstation_kiosk/core/pending_order.dart';
import 'package:scentstation_kiosk/flow/catalog_controller.dart';
import 'package:scentstation_kiosk/flow/session.dart';
import 'package:scentstation_kiosk/ui/theme.dart';

KioskConfig testConfig({String? claimPageUrl}) => KioskConfig(
  apiBaseUrl: 'http://api.test/api/v1',
  machineSerial: 'M001',
  claimPageUrl: claimPageUrl,
);

const chanel = KioskCatalogItem(
  slotId: 'slot-1',
  slotNumber: 1,
  available: true,
  brandName: 'Maison Aurore',
  product: KioskProduct(
    id: 'p1',
    name: 'Chanel No 5',
    description: 'Hương hoa nhẹ.',
  ),
  pricePerSpray: '35000.0000',
  currency: 'VND',
);

Map<String, dynamic> createdJson({int expiresInSec = 300}) => {
  'order': {
    'id': 'order-1',
    'paymentReference': 'ORD-20261126-ABC123',
    'amount': '35000.0000',
    'currency': 'VND',
    'expiresAt': DateTime.now()
        .add(Duration(seconds: expiresInSec))
        .toUtc()
        .toIso8601String(),
  },
  'qrPayload': '00020101021238570010A000000727',
  'claimToken': 'tok',
};

/// Máy chủ giả: tạo đơn trả [createdJson], trạng thái đơn trả [status].
MockClient fakeServer({String status = 'PENDING_PAYMENT'}) =>
    MockClient((req) async {
      final path = req.url.path;
      if (req.method == 'POST' && path.endsWith('/kiosk/orders')) {
        return http.Response(jsonEncode(createdJson()), 201);
      }
      if (path.endsWith('/status')) {
        return http.Response(
          jsonEncode({
            'orderId': 'order-1',
            'status': status,
            'revenueOwner': 'BRAND',
          }),
          200,
        );
      }
      return http.Response('{}', 200);
    });

/// [i18n] nạp sẵn ở `setUpAll` — đọc asset trong vùng thời gian giả của `testWidgets` sẽ treo.
AppServices testServices(
  I18n i18n, {
  http.Client? client,
  String? claimPageUrl,
}) {
  final config = testConfig(claimPageUrl: claimPageUrl);
  final api = KioskApi(config, client: client ?? fakeServer());
  return AppServices(
    config: config,
    i18n: i18n,
    api: api,
    session: KioskSession(),
    catalog: CatalogController(api),
    pendingOrders: PendingOrderStore(),
  );
}

/// Bọc [child] đủ AppScope, I18nScope, theme, ở màn [size].
Widget harness(
  AppServices s,
  Widget child, {
  Size size = const Size(1280, 800),
}) => AppScope(
  services: s,
  child: I18nScope(
    i18n: s.i18n,
    child: MaterialApp(
      theme: K.theme(),
      home: MediaQuery(
        data: MediaQueryData(size: size),
        child: Scaffold(body: child),
      ),
    ),
  ),
);
