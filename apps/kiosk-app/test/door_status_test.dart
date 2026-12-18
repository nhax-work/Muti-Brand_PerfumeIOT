import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:scentstation_kiosk/core/api/models.dart';
import 'package:scentstation_kiosk/core/api/api_error.dart';
import 'package:scentstation_kiosk/core/i18n.dart';
import 'package:scentstation_kiosk/ui/widgets/door_status_panel.dart';
import 'helpers.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late I18n i18n;
  setUpAll(() async {
    i18n = await I18n.load();
  });
  KioskCatalog data({String machine = 'ONLINE'}) => KioskCatalog(
    machineSerial: 'M001',
    machineStatus: machine,
    operatingMode: 'MAINTENANCE',
    items: const [],
    doors: const [
      KioskDoorState(doorNumber: 1, status: 'OPEN'),
      KioskDoorState(doorNumber: 2, status: 'CLOSED'),
    ],
  );
  test('model đọc hai cửa riêng và tương thích backend thiếu trường doors', () {
    final old = KioskCatalog.fromJson({
      'machineSerial': 'M001',
      'machineStatus': 'ONLINE',
      'operatingMode': 'NORMAL',
      'items': [],
    });
    expect(old.doors, isEmpty);
    final c = KioskCatalog.fromJson({
      'machineSerial': 'M001',
      'machineStatus': 'ONLINE',
      'operatingMode': 'NORMAL',
      'items': [],
      'doors': [
        {'doorNumber': 1, 'status': 'CLOSED', 'measuredAt': null},
        {'doorNumber': 2, 'status': 'OPEN', 'measuredAt': null},
      ],
    });
    expect(c.doors.map((d) => d.status), ['CLOSED', 'OPEN']);
    expect(
      KioskDoorState.fromJson({'doorNumber': 1, 'status': 'INVALID'}).status,
      'UNKNOWN',
    );
  });
  testWidgets('hiện rõ cửa 1 mở, cửa 2 đóng', (tester) async {
    final s = testServices(i18n);
    s.catalog.data = data();
    s.catalog.lastRefreshedAt = DateTime.now();
    await tester.pumpWidget(harness(s, const DoorStatusPanel()));
    expect(find.text('Cửa 1: Đang mở'), findsOneWidget);
    expect(find.text('Cửa 2: Đã đóng'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    s.catalog.dispose();
  });
  testWidgets('offline không hiển thị số đo cũ là đã đóng', (tester) async {
    final s = testServices(i18n);
    s.catalog.data = data(machine: 'OFFLINE');
    await tester.pumpWidget(harness(s, const DoorStatusPanel()));
    expect(find.textContaining('Chưa có dữ liệu mới'), findsNWidgets(2));
    expect(find.textContaining('Đã đóng'), findsNothing);
    await tester.pumpWidget(const SizedBox());
    s.catalog.dispose();
  });
  testWidgets('lỗi mạng không hiển thị trạng thái cũ là dữ liệu mới', (
    tester,
  ) async {
    final s = testServices(i18n);
    s.catalog.data = data();
    s.catalog.error = const ApiRequestError(0);
    await tester.pumpWidget(harness(s, const DoorStatusPanel()));
    expect(find.textContaining('Chưa có dữ liệu mới'), findsNWidgets(2));
    await tester.pumpWidget(const SizedBox());
    s.catalog.dispose();
  });
  for (final mode in ['stale', 'wrong-machine']) {
    testWidgets('$mode không giữ trạng thái cửa cũ', (tester) async {
      final s = testServices(i18n);
      s.catalog.data = mode == 'wrong-machine'
          ? const KioskCatalog(
              machineSerial: 'M002',
              machineStatus: 'ONLINE',
              operatingMode: 'NORMAL',
              items: [],
              doors: [
                KioskDoorState(doorNumber: 1, status: 'CLOSED'),
                KioskDoorState(doorNumber: 2, status: 'CLOSED'),
              ],
            )
          : data();
      s.catalog.lastRefreshedAt = DateTime.now().subtract(
        Duration(seconds: mode == 'stale' ? 91 : 0),
      );
      await tester.pumpWidget(harness(s, const DoorStatusPanel()));
      expect(find.textContaining('Chưa có dữ liệu mới'), findsNWidgets(2));
      expect(find.textContaining('Đã đóng'), findsNothing);
      await tester.pumpWidget(const SizedBox());
      s.catalog.dispose();
    });
  }
}
