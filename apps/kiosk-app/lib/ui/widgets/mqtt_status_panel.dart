import 'package:flutter/material.dart';
import '../../app_scope.dart';
import '../theme.dart';

/// Hiển thị tín hiệu MQTT (kết nối, nguồn/tải, 5 công tắc chai P11–P15, van & bơm)
/// trong màn cài đặt mở khóa bằng PIN trên Kiosk App.
class MqttStatusPanel extends StatelessWidget {
  const MqttStatusPanel({super.key});

  @override
  Widget build(BuildContext context) {
    final catalog = AppScope.of(context).catalog;
    return ListenableBuilder(
      listenable: catalog,
      builder: (context, _) {
        final data = catalog.data;
        final live = catalog.error == null && data?.machineStatus == 'ONLINE';
        final sig = data?.mqttSignal;
        final statusLabel = data == null
            ? 'UNKNOWN'
            : data.machineStatus;
        final powerLabel = !live || sig?.powerStatus == null
            ? '—'
            : sig!.powerStatus!;
        final loadLabel = !live || sig?.loadPowerEnabled == null
            ? '—'
            : (sig!.loadPowerEnabled! ? 'ON' : 'OFF');
        final driverLabel = !live || sig?.driverHealthy == null
            ? '—'
            : (sig!.driverHealthy! ? 'OK' : 'FAULT');

        return Container(
          padding: const EdgeInsets.all(K.sp2),
          decoration: BoxDecoration(
            border: Border.all(color: Colors.grey.shade300),
            borderRadius: BorderRadius.circular(8),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                'Tín hiệu MQTT & Phần cứng',
                style: K.sansStyle(K.fsSmall),
              ),
              const SizedBox(height: K.sp1),
              Wrap(
                spacing: K.sp3,
                runSpacing: K.sp1,
                children: [
                  Text(
                    'MQTT: $statusLabel',
                    style: K.sansStyle(
                      K.fsSmall,
                      color: statusLabel == 'ONLINE'
                          ? Colors.green.shade700
                          : Colors.red.shade700,
                    ),
                  ),
                  Text(
                    'Nguồn: $powerLabel · Tải: $loadLabel · Driver: $driverLabel',
                    style: K.sansStyle(K.fsSmall, color: K.textMuted),
                  ),
                ],
              ),
              if (sig != null && sig.slots.isNotEmpty) ...[
                const SizedBox(height: K.sp1),
                Wrap(
                  spacing: K.sp2,
                  runSpacing: K.sp1,
                  children: [
                    for (final s in sig.slots)
                      Text(
                        '#${s.slotNumber}: '
                        '${!live || s.bottlePresent == null ? "Chai:—" : (s.bottlePresent! ? "Có chai" : "Trống")} '
                        '· V:${!live || s.valveActive == null ? "—" : (s.valveActive! ? "ON" : "OFF")} '
                        '· B:${!live || s.pumpActive == null ? "—" : (s.pumpActive! ? "ON" : "OFF")}',
                        style: K.sansStyle(
                          K.fsSmall,
                          color: live && s.bottlePresent == false
                              ? Colors.orange.shade800
                              : K.textMuted,
                        ),
                      ),
                  ],
                ),
              ],
            ],
          ),
        );
      },
    );
  }
}
