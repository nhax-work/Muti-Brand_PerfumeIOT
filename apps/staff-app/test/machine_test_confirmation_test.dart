import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:scentstation_staff/features/operations/ticket_detail_screen.dart';
import 'package:scentstation_staff/features/inventory/refill_worklist_tab.dart';
import 'device_test_screen_test.dart' show mountTest, reveal, unmount;
import 'support/device_test_backend.dart';

void main() {
  testWidgets(
    'Ops không phân công và chỉ ghi kết quả sau khi mở phiếu tại máy',
    (tester) async {
      for (final status in ['OPEN', 'IN_PROGRESS']) {
        final backend = TestBackend();
        backend.routes['GET /maintenance-tickets/t1'] = {
          'id': 't1',
          'machineId': 'm1',
          'ticketNumber': 'BT-001',
          'status': status,
          'assignedTo': 'someone-else',
        };
        backend.routes['GET /maintenance-tickets/t1/activities'] = <Object>[];
        await mountTest(
          tester,
          backend,
          home: const TicketDetailScreen(
            ticketId: 't1',
            machineName: 'Máy thử',
          ),
        );
        expect(find.text('Nhận xử lý phiếu này'), findsNothing);
        expect(
          find.text('Ghi kết quả xử lý'),
          status == 'IN_PROGRESS' ? findsOneWidget : findsNothing,
        );
        await unmount(tester);
      }
    },
  );
  testWidgets('bảo trì sau xử lý: xác nhận test trước, rồi mới mở checklist', (
    tester,
  ) async {
    final backend = TestBackend();
    backend.routes['GET /maintenance-tickets/t1'] = {
      'id': 't1',
      'machineId': 'm1',
      'ticketNumber': 'BT-001',
      'status': 'POST_TEST',
      'diagnosis': 'Đã kiểm tra',
      'correctiveAction': 'Thay van',
      'assignedTo': 'u1',
    };
    backend.routes['GET /maintenance-tickets/t1/activities'] = <Object>[];
    await mountTest(
      tester,
      backend,
      home: const TicketDetailScreen(ticketId: 't1', machineName: 'Máy thử'),
    );
    await reveal(tester, 'Test máy & checklist');
    await tester.tap(find.text('Test máy & checklist'));
    await tester.pumpAndSettle();
    expect(find.text('Test máy trước checklist'), findsOneWidget);
    expect(
      find.text('Làm đủ các bước này thì máy mới bán lại được.'),
      findsNothing,
    );
    final next = find.widgetWithText(
      FilledButton,
      'Đã test — Tiếp tục checklist',
    );
    expect(tester.widget<FilledButton>(next).onPressed, isNull);
    await tester.tap(
      find.text('Tôi xác nhận đã test máy thực tế và đã dừng tải, thoát TEST.'),
    );
    await tester.pumpAndSettle();
    await tester.tap(next);
    await tester.pumpAndSettle();
    expect(
      find.text('Làm đủ các bước này thì máy mới bán lại được.'),
      findsOneWidget,
    );
    await unmount(tester);
  });
  testWidgets(
    'phiếu nạp cần xác nhận test trước khi tải form checklist và chai',
    (tester) async {
      final backend = TestBackend();
      backend.routes['GET /refill-worklist'] = {'items': <Object>[]};
      backend.routes['GET /refill-sessions'] = {
        'items': [
          {'id': 'r1', 'machineId': 'm1', 'slotNumber': 2, 'status': 'STARTED'},
        ],
      };
      backend.routes['GET /machine-sales-stops'] = {'items': <Object>[]};
      backend.routes['GET /machines'] = {
        'items': [
          {'id': 'm1', 'serialNumber': 'M001', 'displayName': 'Máy thử'},
        ],
      };
      await mountTest(
        tester,
        backend,
        home: const Scaffold(body: RefillWorklistTab()),
      );
      await reveal(tester, 'Đã nạp xong — Test máy');
      await tester.tap(find.text('Đã nạp xong — Test máy'));
      await tester.pumpAndSettle();
      expect(find.text('Test máy trước checklist'), findsOneWidget);
      expect(
        backend.requests.where((r) => r.url.path.endsWith('/close')),
        isEmpty,
      );
      expect(
        tester
            .widget<FilledButton>(
              find.widgetWithText(FilledButton, 'Đã test — Tiếp tục checklist'),
            )
            .onPressed,
        isNull,
      );
      await tester.tap(find.text('Hủy'));
      await tester.pumpAndSettle();
      expect(find.text('Test máy trước checklist'), findsNothing);
      await unmount(tester);
    },
  );
}
