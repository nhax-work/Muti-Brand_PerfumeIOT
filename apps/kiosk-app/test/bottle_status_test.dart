import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:scentstation_kiosk/core/api/models.dart';
import 'package:scentstation_kiosk/core/api/api_error.dart';
import 'package:scentstation_kiosk/core/i18n.dart';
import 'package:scentstation_kiosk/ui/widgets/bottle_status_panel.dart';
import 'helpers.dart';

void main() {
  late I18n i18n;
  setUpAll(() async => i18n = await I18n.load());

  KioskCatalog data({String machine = 'ONLINE'}) => KioskCatalog(
    machineSerial: 'M001',
    machineStatus: machine,
    operatingMode: 'NORMAL',
    items: const [],
    bottles: const [
      KioskBottleState(slotNumber: 1, status: 'PRESENT'),
      KioskBottleState(slotNumber: 2, status: 'ABSENT'),
    ],
  );

  test('backend cũ không có bottles và trạng thái lạ đều là chưa xác định', () {
    final old = KioskCatalog.fromJson({
      'machineSerial': 'M001',
      'machineStatus': 'ONLINE',
      'operatingMode': 'NORMAL',
      'items': [],
    });
    expect(old.bottles, isEmpty);
    final current = KioskCatalog.fromJson({
      'machineSerial': 'M001',
      'machineStatus': 'ONLINE',
      'operatingMode': 'NORMAL',
      'items': [],
      'bottles': [
        {'slotNumber': 1, 'status': 'PRESENT', 'measuredAt': null},
        {'slotNumber': 2, 'status': 'invalid'},
      ],
    });
    expect(current.bottles.map((b) => b.status), ['PRESENT', 'UNKNOWN']);
  });

  testWidgets(
    'hiện năm bình độc lập, không suy ra bình có dữ liệu từ vị trí khác',
    (tester) async {
      final s = testServices(i18n);
      s.catalog.data = data();
      s.catalog.lastRefreshedAt = DateTime.now();
      await tester.pumpWidget(harness(s, const BottleStatusPanel()));
      expect(find.text('Bình 1: Có bình'), findsOneWidget);
      expect(find.text('Bình 2: Không có bình'), findsOneWidget);
      expect(find.textContaining('Chưa xác định'), findsNWidgets(3));
      await tester.pumpWidget(const SizedBox());
      s.catalog.dispose();
    },
  );

  for (final mode in ['offline', 'error', 'stale']) {
    testWidgets('$mode không hiển thị trạng thái bình cũ như tín hiệu mới', (
      tester,
    ) async {
      final s = testServices(i18n);
      s.catalog.data = data(machine: mode == 'offline' ? 'OFFLINE' : 'ONLINE');
      s.catalog.lastRefreshedAt = DateTime.now().subtract(
        Duration(seconds: mode == 'stale' ? 91 : 0),
      );
      if (mode == 'error') s.catalog.error = const ApiRequestError(0);
      await tester.pumpWidget(harness(s, const BottleStatusPanel()));
      expect(find.textContaining('Chưa xác định'), findsNWidgets(5));
      await tester.pumpWidget(const SizedBox());
      s.catalog.dispose();
    });
  }
}
