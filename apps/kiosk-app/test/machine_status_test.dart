import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:scentstation_kiosk/core/api/models.dart';
import 'package:scentstation_kiosk/core/api/api_error.dart';
import 'package:scentstation_kiosk/core/i18n.dart';
import 'package:scentstation_kiosk/ui/widgets/machine_status_panel.dart';
import 'package:scentstation_kiosk/ui/widgets/door_status_panel.dart';
import 'package:scentstation_kiosk/ui/widgets/bottle_status_panel.dart';
import 'helpers.dart';

const at = '2026-12-18T00:00:00Z';
KioskCatalog machineData({
  String broker = 'CONNECTED',
  String machine = 'ONLINE',
  String serial = 'M001',
  String telemetryAt = at,
  String heartbeatAt = at,
}) => KioskCatalog(
  machineSerial: serial,
  machineStatus: machine,
  operatingMode: 'NORMAL',
  items: const [],
  doors: const [
    KioskDoorState(doorNumber: 1, status: 'OPEN'),
    KioskDoorState(doorNumber: 2, status: 'CLOSED'),
  ],
  bottles: const [KioskBottleState(slotNumber: 1, status: 'PRESENT')],
  diagnostics: KioskMachineDiagnostics(
    observedAt: at,
    brokerState: broker,
    heartbeat: KioskDeviceReport(
      receivedAt: heartbeatAt,
      fields: const {
        'firmware_version': 'esp-test',
        'configuration_version': 12,
        'uptime_sec': 0,
        'operating_mode': 'NORMAL',
      },
    ),
    telemetry: KioskDeviceReport(
      receivedAt: telemetryAt,
      fields: const {
        'power_status': 'AC',
        'wifi_connected': true,
        'wifi_ssid': 'Demo',
        'wifi_role': 'PRIMARY',
        'wifi_rssi_dbm': -48,
        'wifi_channel': 6,
        'driver_healthy': true,
        'fault_code': 'NONE',
        'buzzer_on': false,
        'authorized': false,
        'slot_1_actuator_status': 'IDLE',
        'slot_2_actuator_status': 'RUNNING',
        'pcf_expected': 65535,
        'pcf_actual': 65535,
        'i2c_detail': 0,
        'hard_timeout': false,
      },
    ),
  ),
);

void main() {
  late I18n i18n;
  setUpAll(() async => i18n = await I18n.load());
  setUp(() => i18n.locale = KioskLocale.vi);
  test(
    'backend cũ thiếu diagnostics vẫn đọc được; báo cáo chỉ giữ giá trị đơn',
    () {
      final old = KioskCatalog.fromJson({
        'machineSerial': 'M001',
        'machineStatus': 'ONLINE',
        'operatingMode': 'NORMAL',
        'items': [],
      });
      expect(old.diagnostics, isNull);
      final report = KioskDeviceReport.fromJson({
        'receivedAt': at,
        'fields': {
          'uptime_sec': 0,
          'driver_healthy': false,
          'nested': {'password': 'secret'},
        },
      });
      expect(report.fields['uptime_sec'], 0);
      expect(report.fields['driver_healthy'], false);
      expect(report.fields.containsKey('nested'), isFalse);
    },
  );
  test('tuổi MQTT dựa trên giờ server và thời gian đã chờ trên kiosk', () {
    final diag = machineData().diagnostics!;
    expect(
      diag.isFresh(
        diag.telemetry,
        const Duration(seconds: 90),
        const Duration(seconds: 90),
      ),
      isTrue,
    );
    expect(
      diag.isFresh(
        diag.telemetry,
        const Duration(seconds: 91),
        const Duration(seconds: 90),
      ),
      isFalse,
    );
    expect(
      diag.isFresh(
        const KioskDeviceReport(receivedAt: '2026-12-18T00:00:01Z', fields: {}),
        Duration.zero,
        const Duration(seconds: 90),
      ),
      isFalse,
    );
  });
  testWidgets('hiển thị thông số có nhãn như web và hai cửa độc lập', (
    tester,
  ) async {
    final s = testServices(i18n);
    s.catalog.data = machineData();
    s.catalog.lastRefreshedAt = DateTime.now();
    await tester.pumpWidget(
      harness(
        s,
        const SingleChildScrollView(
          child: Column(
            children: [
              DoorStatusPanel(),
              BottleStatusPanel(),
              MachineStatusPanel(),
            ],
          ),
        ),
      ),
    );
    expect(find.text('Cửa 1: Đang mở'), findsOneWidget);
    expect(find.text('Cửa 2: Đã đóng'), findsOneWidget);
    expect(find.text('Bình 1: Có bình'), findsOneWidget);
    for (final text in [
      'Nguồn điện chính',
      'Demo',
      '-48 dBm',
      'esp-test',
      'Đang tắt',
      'Đang nghỉ',
      'Đang chạy',
      '0',
      '12',
    ]) {
      expect(find.text(text), findsWidgets);
    }
    expect(find.textContaining('power_status'), findsNothing);
    i18n.locale = KioskLocale.en;
    await tester.pump();
    expect(find.text('Machine details · MQTT'), findsOneWidget);
    expect(find.text('Main power supply'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    s.catalog.dispose();
  });
  for (final mode in [
    'offline',
    'error',
    'stale',
    'stale-mqtt',
    'broker-disconnected',
    'wrong-machine',
    'missing',
  ]) {
    testWidgets('$mode không hiển thị thông số cũ như tín hiệu mới', (
      tester,
    ) async {
      final s = testServices(i18n);
      s.catalog.data = mode == 'missing'
          ? const KioskCatalog(
              machineSerial: 'M001',
              machineStatus: 'ONLINE',
              operatingMode: 'NORMAL',
              items: [],
            )
          : machineData(
              machine: mode == 'offline' ? 'OFFLINE' : 'ONLINE',
              broker: mode == 'broker-disconnected'
                  ? 'DISCONNECTED'
                  : 'CONNECTED',
              serial: mode == 'wrong-machine' ? 'M002' : 'M001',
              telemetryAt: mode == 'stale-mqtt' ? '2026-12-17T23:58:29Z' : at,
            );
      s.catalog.lastRefreshedAt = DateTime.now().subtract(
        Duration(seconds: mode == 'stale' ? 91 : 0),
      );
      if (mode == 'error') s.catalog.error = const ApiRequestError(0);
      await tester.pumpWidget(
        harness(
          s,
          const SingleChildScrollView(
            child: Column(
              children: [
                DoorStatusPanel(),
                BottleStatusPanel(),
                MachineStatusPanel(),
              ],
            ),
          ),
        ),
      );
      expect(find.text('Nguồn điện chính'), findsNothing);
      expect(find.text('Demo'), findsNothing);
      expect(find.text('Đang nghỉ'), findsNothing);
      expect(find.textContaining('Đã đóng'), findsNothing);
      expect(find.text('Bình 1: Có bình'), findsNothing);
      await tester.pumpWidget(const SizedBox());
      s.catalog.dispose();
    });
  }
  testWidgets('heartbeat cũ không che thông số telemetry mới', (tester) async {
    final s = testServices(i18n);
    s.catalog.data = machineData(heartbeatAt: '2026-12-17T23:58:29Z');
    s.catalog.lastRefreshedAt = DateTime.now();
    await tester.pumpWidget(
      harness(s, const SingleChildScrollView(child: MachineStatusPanel())),
    );
    expect(find.text('esp-test'), findsNothing);
    expect(find.text('Nguồn điện chính'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    s.catalog.dispose();
  });
}
