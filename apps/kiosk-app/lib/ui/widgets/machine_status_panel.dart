import 'dart:async';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../../app_scope.dart';
import '../../core/api/models.dart';
import '../../core/i18n.dart';
import '../../generated/constraints.g.dart';
import '../theme.dart';

/// Thông số MQTT hiện tại trong màn cấu hình, dùng cùng bộ đệm đã lọc với web.
class MachineStatusPanel extends StatefulWidget {
  const MachineStatusPanel({super.key});
  @override
  State<MachineStatusPanel> createState() => _MachineStatusPanelState();
}

class _MachineStatusPanelState extends State<MachineStatusPanel> {
  late final Timer _expiry;
  @override
  void initState() {
    super.initState();
    _expiry = Timer.periodic(
      const Duration(seconds: 5),
      (_) => setState(() {}),
    );
  }

  @override
  void dispose() {
    _expiry.cancel();
    super.dispose();
  }

  static const _enums = {
    'AC': 'ui.mqttPowerAc',
    'BATTERY': 'ui.mqttPowerBattery',
    'LOW_BATTERY': 'ui.mqttPowerLow',
    'NORMAL': 'ui.mqttNormal',
    'MAINTENANCE': 'ui.mqttMaintenance',
    'DISABLED': 'ui.mqttModeDisabled',
    'TEST': 'ui.mqttModeTest',
    'PRIMARY': 'ui.machineWifiPrimary',
    'BACKUP': 'ui.machineWifiBackup',
    'UNKNOWN': 'ui.mqttBottleUnknown',
    'IDLE': 'ui.mqttIdle',
    'RUNNING': 'ui.mqttRunning',
    'FAULT': 'ui.mqttFault',
    'NONE': 'ui.mqttNoFault',
  };

  String _value(I18n i18n, Object? value, [String format = 'text']) {
    final unknown = i18n.t('ui.mqttBottleUnknown');
    if (value == null) return unknown;
    if (format == 'yes' || format == 'on' || format == 'health') {
      if (value is! bool) return unknown;
      final pair = switch (format) {
        'on' => ('ui.mqttOff', 'ui.mqttOn'),
        'health' => ('ui.mqttFault', 'ui.mqttHealthy'),
        _ => ('ui.mqttNo', 'ui.mqttYes'),
      };
      return i18n.t(value ? pair.$2 : pair.$1);
    }
    if (format == 'date') {
      final date = value is String ? DateTime.tryParse(value) : null;
      return date == null
          ? unknown
          : DateFormat('dd/MM/yyyy HH:mm:ss').format(date.toLocal());
    }
    if (format == 'hex') {
      return value is int
          ? '0x${value.toRadixString(16).toUpperCase().padLeft(4, '0')}'
          : unknown;
    }
    if (format == 'enum') {
      if (value is! String) return unknown;
      final key = _enums[value];
      return key == null ? value : i18n.t(key);
    }
    if (format == 'dbm' || format == 'ms') {
      return value is num
          ? '$value ${format == 'dbm' ? 'dBm' : 'ms'}'
          : unknown;
    }
    return value is String || value is num ? '$value' : unknown;
  }

  @override
  Widget build(BuildContext context) {
    final services = AppScope.of(context);
    final catalog = services.catalog;
    return ListenableBuilder(
      listenable: catalog,
      builder: (context, _) {
        final i18n = context.i18n;
        final diagnostics = catalog.data?.diagnostics;
        final live = catalog.isFreshFor(services.config.machineSerial);
        final elapsed = DateTime.now().difference(
          catalog.lastRefreshedAt ?? DateTime.now(),
        );
        const maxAge = Duration(seconds: SpecConstraints.MACHINE_OFFLINE_SEC);
        bool fresh(KioskDeviceReport? report) =>
            live && (diagnostics?.isFresh(report, elapsed, maxAge) ?? false);
        final heartbeat = fresh(diagnostics?.heartbeat)
            ? diagnostics!.heartbeat!.fields
            : const <String, Object?>{};
        final telemetry = fresh(diagnostics?.telemetry)
            ? diagnostics!.telemetry!.fields
            : const <String, Object?>{};
        final unknown = i18n.t('ui.mqttBottleUnknown');

        Widget row(String label, String value) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 5),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Text(
                  label,
                  style: K.sansStyle(K.fsSmall, color: K.textMuted),
                ),
              ),
              const SizedBox(width: 16),
              Expanded(child: Text(value, style: K.sansStyle(K.fsSmall))),
            ],
          ),
        );
        Widget field(
          Map<String, Object?> data,
          String name,
          String label, [
          String format = 'text',
        ]) => row(i18n.t(label), _value(i18n, data[name], format));

        return Card(
          child: Padding(
            padding: const EdgeInsets.all(K.sp3),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        i18n.t('kiosk.machineDiagnosticsTitle'),
                        style: K.sansStyle(K.fsH2),
                      ),
                    ),
                    IconButton(
                      tooltip: i18n.t('ui.refresh'),
                      onPressed: catalog.refresh,
                      icon: const Icon(Icons.refresh),
                    ),
                  ],
                ),
                row(i18n.t('ui.mqttMachine'), services.config.machineSerial),
                row(
                  i18n.t('ui.mqttBroker'),
                  !catalog.hasFreshResponseFor(services.config.machineSerial)
                      ? unknown
                      : i18n.t(switch (diagnostics?.brokerState) {
                          'CONNECTED' => 'ui.mqttConnected',
                          'DISCONNECTED' => 'ui.mqttDisconnected',
                          'DISABLED' => 'ui.mqttDisabled',
                          _ => 'ui.mqttUnknown',
                        }),
                ),
                field(heartbeat, 'firmware_version', 'ui.firmwareVersion'),
                field(
                  heartbeat,
                  'configuration_version',
                  'ui.mqttConfigVersion',
                ),
                field(heartbeat, 'operating_mode', 'ui.operatingMode', 'enum'),
                field(heartbeat, 'uptime_sec', 'ui.mqttUptime'),
                row(
                  i18n.t('kiosk.machineTelemetryReceivedAt'),
                  _value(i18n, diagnostics?.telemetry?.receivedAt, 'date'),
                ),
                const Divider(),
                for (final spec in const <(String, String, String)>[
                  ('power_status', 'ui.mqttPower', 'enum'),
                  ('wifi_connected', 'ui.mqttWifiConnected', 'yes'),
                  ('wifi_ssid', 'ui.mqttWifiSsid', 'text'),
                  ('wifi_role', 'ui.mqttWifiRole', 'enum'),
                  ('wifi_rssi_dbm', 'ui.mqttWifiRssi', 'dbm'),
                  ('wifi_channel', 'ui.mqttWifiChannel', 'text'),
                  ('driver_healthy', 'ui.mqttDriverStatus', 'health'),
                  ('fault_code', 'ui.mqttFaultCode', 'enum'),
                  ('buzzer_on', 'ui.mqttBuzzer', 'on'),
                  ('authorized', 'ui.mqttDoorAuthorized', 'yes'),
                ])
                  field(telemetry, spec.$1, spec.$2, spec.$3),
                const Divider(),
                for (final slot in [1, 2, 3, 4, 5])
                  row(
                    i18n.t('ui.mqttActuator', {'slot': slot}),
                    _value(
                      i18n,
                      telemetry['slot_${slot}_actuator_status'],
                      'enum',
                    ),
                  ),
                Text(
                  i18n.t('ui.mqttActuatorHint'),
                  style: K.sansStyle(K.fsSmall, color: K.textMuted),
                ),
                ExpansionTile(
                  tilePadding: EdgeInsets.zero,
                  title: Text(
                    i18n.t('ui.mqttSignalDetails'),
                    style: K.sansStyle(K.fsSmall),
                  ),
                  children: [
                    field(
                      telemetry,
                      'pcf_expected',
                      'ui.mqttPcfExpected',
                      'hex',
                    ),
                    field(telemetry, 'pcf_actual', 'ui.mqttPcfActual', 'hex'),
                    field(telemetry, 'i2c_detail', 'ui.mqttI2cDetail'),
                    field(
                      telemetry,
                      'hard_timeout',
                      'ui.mqttHardTimeout',
                      'yes',
                    ),
                    for (final slot in [1, 2, 3, 4, 5]) ...[
                      row(
                        i18n.t('ui.mqttSampleValid', {'slot': slot}),
                        _value(
                          i18n,
                          telemetry['slot_${slot}_bottle_valid'],
                          'yes',
                        ),
                      ),
                      row(
                        i18n.t('ui.mqttSampleAge', {'slot': slot}),
                        _value(
                          i18n,
                          telemetry['slot_${slot}_bottle_age_ms'],
                          'ms',
                        ),
                      ),
                    ],
                  ],
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
