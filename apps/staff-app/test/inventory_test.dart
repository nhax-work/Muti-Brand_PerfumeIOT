import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:scentstation_staff/core/auth/auth_controller.dart';
import 'package:scentstation_staff/core/auth/auth_scope.dart';
import 'package:scentstation_staff/core/theme/app_theme.dart';
import 'package:scentstation_staff/core/widgets/common.dart';
import 'package:scentstation_staff/features/inventory/bottles_tab.dart';
import 'package:scentstation_staff/features/inventory/refill_worklist_tab.dart';
import 'package:scentstation_staff/features/inventory/shipments_tab.dart';

final _png = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
);

/// Máy chủ giả: trả [routes] theo `METHOD đuôi-đường-dẫn`, ghi lại các lần gửi dữ liệu lên.
class _FakeApi {
  final Map<String, Object> routes;
  final sent = <http.Request>[];

  _FakeApi(this.routes);

  Future<http.Response> handle(http.Request req) async {
    if (req.method != 'GET') sent.add(req);
    for (final e in routes.entries) {
      final [method, path] = e.key.split(' ');
      if (req.method == method && req.url.path.endsWith(path)) {
        return http.Response(
          jsonEncode(e.value),
          200,
          headers: {'content-type': 'application/json; charset=utf-8'},
        );
      }
    }
    return http.Response('{"items":[]}', 200);
  }
}

Future<void> _open(WidgetTester tester, _FakeApi api, Widget tab) async {
  tester.view.physicalSize = const Size(400, 1400);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    AuthScope(
      controller: AuthController(httpClient: MockClient(api.handle)),
      child: MaterialApp(theme: AppTheme.light, home: Scaffold(body: tab)),
    ),
  );
  await tester.pumpAndSettle();
}

Map<String, dynamic> _shipment({String? expiryDate = '2028-06-30'}) => {
      'id': 'sh1',
      'status': 'DECLARED',
      'productName': 'Hương Gỗ',
      'declaredQuantity': 10,
      'declaredBottleVolumeMl': 100,
      'expiryDate': expiryDate,
      'expectedShipDate': '2026-12-20',
      'createdAt': '2026-12-10T03:00:00Z',
      'photos': [
        {'id': 'p1', 'kind': 'BEFORE_PACKING', 'url': '/uploads/a.jpg'},
        {'id': 'p2', 'kind': 'PACKED', 'url': '/uploads/b.jpg'},
      ],
    };

Map<String, dynamic> _work({String? blocker, String? openSessionId}) => {
      'slotId': 's1',
      'slotNumber': 2,
      'machineId': 'm1',
      'machineName': 'Máy Vincom',
      'machineSerial': 'M001',
      'locationName': 'Vincom',
      'brandName': 'Maison',
      'productName': 'Hương Gỗ',
      'kind': 'REFILL_REQUEST',
      'estimatedRemainingSprays': 12,
      'refillRequestId': 'r1',
      'refillRequestStatus': 'ACCEPTED',
      'openRefillSessionId': openSessionId,
      'blocker': blocker,
      'availableBottleCount': 1,
      'suggestedBottle': blocker == null
          ? {
              'id': 'b1',
              'identifier': 'SS-001',
              'currentEstimatedMl': 500,
              'expiresAt': '2028-06-30T16:59:59.999Z',
            }
          : null,
    };

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  testWidgets('Bấm thẻ lô hàng thì thấy ảnh thương hiệu gửi và hạn đã khai', (tester) async {
    final api = _FakeApi({
      'GET /shipment-declarations': {
        'items': [_shipment()],
      },
    });
    await _open(tester, api, const ShipmentsTab());
    await tester.tap(find.text('Hương Gỗ'));
    await tester.pumpAndSettle();

    expect(find.text('Chi tiết lô hàng'), findsOneWidget);
    expect(find.text('Ảnh thương hiệu gửi'), findsOneWidget);
    expect(find.byType(Image), findsNWidgets(2));
    expect(find.text('30/06/2028'), findsOneWidget);
  });

  testWidgets('Tiếp nhận: kho chỉ xem hạn sử dụng, không gửi hạn lên', (tester) async {
    final api = _FakeApi({
      'GET /shipment-declarations': {
        'items': [_shipment()],
      },
      'POST /shipment-declarations/sh1/receive': {'id': 'sh1'},
    });
    await _open(tester, api, const ShipmentsTab());
    await tester.tap(find.text('Hương Gỗ'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Tiếp nhận'));
    await tester.pumpAndSettle();

    expect(find.text('30/06/2028'), findsOneWidget);
    expect(find.widgetWithText(TextField, 'Hạn sử dụng'), findsNothing);
    await tester.tap(find.text('Tiếp nhận'));
    await tester.pumpAndSettle();

    final body = jsonDecode(api.sent.single.body) as Map<String, dynamic>;
    expect(body['receivedQuantity'], 10);
    expect(body['receivedBottleVolumeMl'], 100);
    expect(body.keys.where((k) => k.toLowerCase().contains('expir')), isEmpty);
  });

  testWidgets('Khai báo cũ chưa có hạn thì báo thương hiệu chưa khai', (tester) async {
    final api = _FakeApi({
      'GET /shipment-declarations': {
        'items': [_shipment(expiryDate: null)],
      },
    });
    await _open(tester, api, const ShipmentsTab());
    await tester.tap(find.text('Hương Gỗ'));
    await tester.pumpAndSettle();
    expect(find.text('Thương hiệu chưa khai'), findsOneWidget);
  });

  testWidgets('Bấm việc cần nạp thì mở màn mở phiếu và gắn đúng yêu cầu', (tester) async {
    final api = _FakeApi({
      'GET /refill-worklist': {
        'items': [_work()],
      },
      'POST /refill-sessions': {'id': 'rs1'},
    });
    await _open(tester, api, const RefillWorklistTab());
    await tester.tap(find.text('Máy Vincom · Slot 2'));
    await tester.pumpAndSettle();

    expect(find.text('Mở phiếu nạp'), findsOneWidget);
    await tester.tap(find.text('Mở phiếu'));
    await tester.pumpAndSettle();
    expect(jsonDecode(api.sent.single.body), {'slotId': 's1', 'refillRequestId': 'r1'});
  });

  testWidgets('Nút Mở phiếu nạp cho chọn máy và slot', (tester) async {
    final api = _FakeApi({
      'GET /machines/m1/slots': [
        {'id': 's9', 'slotNumber': 4, 'status': 'AVAILABLE', 'estimatedRemainingMl': 20},
      ],
      'GET /machines': {
        'items': [
          {'id': 'm1', 'displayName': 'Máy Vincom', 'serialNumber': 'M001'},
        ],
      },
      'POST /refill-sessions': {'id': 'rs1'},
    });
    await _open(tester, api, const RefillWorklistTab());
    await tester.tap(find.text('Mở phiếu nạp'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Máy *'));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('Máy Vincom').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Slot *'));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('Slot 4').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Mở phiếu'));
    await tester.pumpAndSettle();
    expect(jsonDecode(api.sent.single.body), {'slotId': 's9'});
  });

  testWidgets('Việc chờ chiết chai thì không mở được phiếu, có lối sang chiết chai', (tester) async {
    final api = _FakeApi({
      'GET /refill-worklist': {
        'items': [_work(blocker: 'NEEDS_DECANT')],
      },
    });
    await _open(tester, api, const RefillWorklistTab());
    await tester.tap(find.text('Máy Vincom · Slot 2'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Mở phiếu'));
    await tester.pumpAndSettle();
    expect(api.sent, isEmpty);

    await tester.tap(find.text('Đi tới chiết chai'));
    await tester.pumpAndSettle();
    expect(find.text('Tạo phiếu chiết'), findsOneWidget);
  });

  testWidgets('Nút trên thẻ xuống hàng thì vẫn cân giữa', (tester) async {
    tester.view.physicalSize = const Size(320, 600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light,
        home: Scaffold(
          body: ButtonGroup(
            children: [
              for (final label in ['Lịch sử', 'Điều chỉnh', 'Báo hỏng'])
                OutlinedButton(onPressed: () {}, child: Text(label)),
            ],
          ),
        ),
      ),
    );
    Rect at(String label) => tester.getRect(find.widgetWithText(OutlinedButton, label));
    expect(at('Báo hỏng').top, greaterThan(at('Lịch sử').top));
    expect(at('Báo hỏng').center.dx, closeTo(160, 0.5));
    expect((at('Lịch sử').left + at('Điều chỉnh').right) / 2, closeTo(160, 0.5));
  });

  testWidgets('Tạo phiếu chiết từ Kho chai', (tester) async {
    final photo = File('${Directory.systemTemp.createTempSync('decant').path}/goc.png')
      ..writeAsBytesSync(_png);
    addTearDown(() => photo.parent.deleteSync(recursive: true));
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      const MethodChannel('plugins.flutter.io/image_picker'),
      (_) async => photo.path,
    );
    Map<String, dynamic> original(String id, String identifier) => {
          'id': id,
          'identifier': identifier,
          'kind': 'ORIGINAL',
          'owner': 'BRAND',
          'status': 'IN_STOCK',
          'batchId': 'ba1',
          'batchNumber': 'LOT-1',
          'productName': 'Hương Gỗ',
          'currentEstimatedMl': 100,
        };
    final api = _FakeApi({
      'GET /bottles': {
        'items': [original('o1', 'SS-101'), original('o2', 'SS-102')],
      },
      'GET /inventory-batches': {
        'items': [
          {
            'id': 'ba1',
            'batchNumber': 'LOT-1',
            'productName': 'Hương Gỗ',
            'receivedVolumeMl': 200,
            'decantedVolumeMl': 0,
            'decantLossMl': 0,
          },
        ],
      },
      'GET /decant-sessions/d1/seal-labels': [
        {
          'sealCode': 'ABCDE-12345',
          'identifier': 'SS-201',
          'brandName': 'Maison',
          'productName': 'Hương Gỗ',
          'volumeMl': 190,
          'expiresAt': '2028-06-30T16:59:59.999Z',
        },
      ],
      'POST /decant-sessions': {'id': 'd1'},
    });
    await _open(tester, api, const BottlesTab());
    await tester.tap(find.text('Chiết chai'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Tạo phiếu chiết'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Lô hàng *'));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('LOT-1').last);
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextField, 'Số chai gốc *'), '2');
    await tester.enterText(find.widgetWithText(TextField, 'Chai 1 (ml) *'), '190');
    await tester.pumpAndSettle();
    // Hao hụt 10/200 = 5%, vượt 2% nên bắt ghi lý do; chưa có lý do thì không gửi.
    await tester.tap(find.widgetWithText(FilledButton, 'Tạo phiếu chiết'));
    await tester.pumpAndSettle();
    expect(find.text('Hao hụt trên 2%, cần ghi lý do'), findsOneWidget);
    expect(api.sent, isEmpty);

    await tester.enterText(find.widgetWithText(TextField, 'Lý do hao hụt *'), 'Đổ rớt');
    await tester.runAsync(() async {
      await tester.tap(find.text('Thư viện'));
      await Future<void>.delayed(const Duration(milliseconds: 300));
    });
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Tạo phiếu chiết'));
    await tester.pumpAndSettle();

    final body = utf8.decode(api.sent.single.bodyBytes, allowMalformed: true);
    expect(body, contains('"batchId":"ba1","originalCount":2,"outputVolumesMl":[190.0],"notes":"Đổ rớt"'));
    expect(body, contains('name="photos"'));
    expect(find.text('ABCDE-12345'), findsOneWidget);
  });
}
