import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:scentstation_staff/app.dart';
import 'package:scentstation_staff/core/auth/auth_controller.dart';
import 'package:scentstation_staff/core/auth/auth_scope.dart';
import 'package:scentstation_staff/core/utils/formatters.dart';
import 'package:scentstation_staff/core/widgets/sales_stops_banner.dart';
import 'package:scentstation_staff/features/operations/machine_detail_screen.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  testWidgets('Hiển thị màn hình đăng nhập khi chưa xác thực', (tester) async {
    final controller = AuthController();
    await controller.init();

    await tester.pumpWidget(ScentStationStaffApp(controller: controller));
    await tester.pumpAndSettle();

    expect(find.text('SCENTSTATION'), findsOneWidget);
    expect(find.text('Đăng nhập nhân viên'), findsOneWidget);
    expect(find.text('Đăng nhập'), findsOneWidget);
    // Địa chỉ máy chủ chốt lúc build, không hiện cho người dùng.
    expect(find.textContaining('API'), findsNothing);
    expect(find.textContaining('http'), findsNothing);
  });

  testWidgets('Đăng nhập Operations Staff chuyển sang OpsHomeScreen', (tester) async {
    final mockHttp = MockClient((req) async {
      if (req.url.path.endsWith('/auth/login')) {
        return http.Response(
          '{"accessToken":"acc-1","refreshToken":"ref-1"}',
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      if (req.url.path.endsWith('/auth/me')) {
        return http.Response(
          '{"id":"u-ops","email":"ops@scentstation.local","fullName":"Trần Vận Hành","brandId":null,"roles":["OPERATIONS_STAFF"],"permissions":["machine.view","machine.operate","maintenance.handle","alert.handle","dispense.diagnostic"],"mustChangePassword":false,"emailVerificationPending":false}',
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      if (req.url.path.endsWith('/alerts') ||
          req.url.path.endsWith('/machine-sales-stops') ||
          req.url.path.endsWith('/machines') ||
          req.url.path.endsWith('/maintenance-tickets')) {
        return http.Response('{"items":[]}', 200, headers: {'content-type': 'application/json'});
      }
      return http.Response('{}', 200);
    });

    final controller = AuthController(httpClient: mockHttp);
    await controller.init();
    final ok = await controller.login('ops@scentstation.local', 'DevPassword123!');
    expect(ok, isTrue);

    await tester.pumpWidget(ScentStationStaffApp(controller: controller));
    await tester.pumpAndSettle();

    expect(find.text('Cảnh báo'), findsNWidgets(2));
    expect(find.text('Bảo trì'), findsOneWidget);
    expect(find.text('Máy'), findsOneWidget);

    await tester.tap(find.text('Tài khoản'));
    await tester.pumpAndSettle();
    expect(find.text('Nhân viên vận hành'), findsOneWidget);
    expect(find.textContaining('API'), findsNothing);
    expect(find.textContaining('http'), findsNothing);
  });

  testWidgets('Đăng nhập Inventory Staff chuyển sang InvHomeScreen', (tester) async {
    final mockHttp = MockClient((req) async {
      if (req.url.path.endsWith('/auth/login')) {
        return http.Response(
          '{"accessToken":"acc-2","refreshToken":"ref-2"}',
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      if (req.url.path.endsWith('/auth/me')) {
        return http.Response(
          '{"id":"u-inv","email":"inventory@scentstation.local","fullName":"Lê Thủ Kho","brandId":null,"roles":["INVENTORY_STAFF"],"permissions":["inventory.manage","inventory.adjust","refill.fulfill","machine.view"],"mustChangePassword":false,"emailVerificationPending":false}',
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      if (req.url.path.endsWith('/refill-worklist') ||
          req.url.path.endsWith('/refill-sessions') ||
          req.url.path.endsWith('/machine-sales-stops') ||
          req.url.path.endsWith('/machines') ||
          req.url.path.endsWith('/refill-requests') ||
          req.url.path.endsWith('/shipment-declarations') ||
          req.url.path.endsWith('/inventory-batches') ||
          req.url.path.endsWith('/bottles')) {
        return http.Response('{"items":[]}', 200, headers: {'content-type': 'application/json'});
      }
      return http.Response('{}', 200);
    });

    final controller = AuthController(httpClient: mockHttp);
    await controller.init();
    final ok = await controller.login('inventory@scentstation.local', 'DevPassword123!');
    expect(ok, isTrue);

    await tester.pumpWidget(ScentStationStaffApp(controller: controller));
    await tester.pumpAndSettle();

    expect(find.text('Không có slot nào cần nạp'), findsOneWidget);
    expect(find.text('Yêu cầu'), findsOneWidget);
    expect(find.text('Lô hàng'), findsOneWidget);
    expect(find.text('Kho chai'), findsOneWidget);

    // Mở lại app bằng phiên đã lưu thì nhân viên kho vẫn vào màn kho.
    final reopened = AuthController(httpClient: mockHttp);
    await reopened.init();
    expect(reopened.isAuthenticated, isTrue);
    expect(reopened.activeRoleMode, 'INVENTORY_STAFF');
  });

  test('Mất mạng lúc mở app không làm mất phiên đăng nhập', () async {
    SharedPreferences.setMockInitialValues({'scent_access_token': 'acc'});
    final offline = AuthController(
      httpClient: MockClient((_) async => throw http.ClientException('offline')),
    );
    await offline.init();
    expect(offline.isAuthenticated, isFalse);
    final prefs = await SharedPreferences.getInstance();
    expect(prefs.getString('scent_access_token'), 'acc');
  });

  testWidgets('Slot đang tạm ngưng thì bật lại được', (tester) async {
    Object? sent;
    final controller = AuthController(
      httpClient: MockClient((req) async {
        final path = req.url.path;
        Object body = {'items': []};
        if (path.endsWith('/slots/s1/enabled')) {
          sent = jsonDecode(req.body);
          body = {};
        } else if (path.endsWith('/machines/m1/slots')) {
          body = [
            {'id': 's1', 'slotNumber': 1, 'status': 'UNAVAILABLE', 'calibratedDosageMl': 0.1705},
          ];
        } else if (path.endsWith('/machines/m1')) {
          body = {
            'id': 'm1',
            'displayName': 'Máy 1',
            'serialNumber': 'M001',
            'status': 'ONLINE',
            'operatingMode': 'TEST',
          };
        }
        return http.Response.bytes(utf8.encode(jsonEncode(body)), 200);
      }),
    );
    await tester.pumpWidget(
      AuthScope(
        controller: controller,
        child: const MaterialApp(
          home: MachineDetailScreen(machineId: 'm1', initialTitle: 'Máy 1'),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Tạm ngưng'), findsOneWidget);
    await tester.tap(find.text('Bật slot'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Bật slot').last);
    await tester.pumpAndSettle();
    expect(sent, {'enabled': true});
  });

  testWidgets('SalesStopsBanner hiển thị thông tin máy dừng bán', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: SalesStopsBanner(
            items: [
              SalesStopItem(
                machineId: 'm-1',
                machineName: 'Máy Vincom #1',
                serialNumber: 'M001',
                locationName: 'Vincom',
                reason: 'REFILL_SESSION',
                refillSlotNumber: 2,
                refillPerformedByName: 'Lê Thủ Kho',
              ),
            ],
          ),
        ),
      ),
    );

    expect(find.textContaining('1 máy đang dừng bán'), findsOneWidget);
    expect(find.textContaining('đang nạp hàng slot 2'), findsOneWidget);
  });

  test('Formatters trả về nhãn tiếng Việt chuẩn', () {
    expect(formatMl(50), '50 ml');
    expect(formatMl(12.5), '12,5 ml');
    expect(formatMl('1234.567'), '1.234,57 ml');
    expect(formatMl(null), '—');
    expect(formatNumber(2933), '2.933');
    expect(roleLabel('OPERATIONS_STAFF'), 'Nhân viên vận hành');
    expect(roleLabel('INVENTORY_STAFF'), 'Nhân viên kho');
    expect(refillBlockerLabel('DOCS_NOT_APPROVED'), 'Lô hàng chưa được duyệt giấy tờ chính hãng');
    expect(slotStatusLabel('MA_MOI'), 'Không rõ');
    expect(
      sensorReadingText({'readingType': 'DOOR_1_OPEN', 'numericValue': 1}),
      ('Cửa 1', 'Đang mở'),
    );
  });
}
