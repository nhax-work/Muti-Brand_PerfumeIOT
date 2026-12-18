import 'dart:async';
import 'package:flutter/material.dart';
import '../../app_scope.dart';
import '../../core/api/models.dart';
import '../../core/i18n.dart';
import '../theme.dart';

/// Hai cửa độc lập; mất mạng hoặc chưa có dữ liệu không được hiển thị là cửa đóng.
class DoorStatusPanel extends StatefulWidget {
  const DoorStatusPanel({super.key});
  @override
  State<DoorStatusPanel> createState() => _DoorStatusPanelState();
}

class _DoorStatusPanelState extends State<DoorStatusPanel> {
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

  @override
  Widget build(BuildContext context) {
    final services = AppScope.of(context);
    final catalog = services.catalog;
    return ListenableBuilder(
      listenable: catalog,
      builder: (context, _) {
        final i18n = context.i18n;
        final live = catalog.isTelemetryFreshFor(services.config.machineSerial);
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              i18n.t('kiosk.doorStatesTitle'),
              style: K.sansStyle(K.fsSmall),
            ),
            const SizedBox(height: K.sp1),
            Wrap(
              spacing: K.sp3,
              runSpacing: K.sp1,
              children: [
                for (final door in [1, 2])
                  Builder(
                    builder: (_) {
                      final data = catalog.data?.doors.firstWhere(
                        (d) => d.doorNumber == door,
                        orElse: () =>
                            KioskDoorState(doorNumber: door, status: 'UNKNOWN'),
                      );
                      final status = live
                          ? data?.status ?? 'UNKNOWN'
                          : 'UNKNOWN';
                      final label = switch (status) {
                        'OPEN' => 'kiosk.doorStateOpen',
                        'CLOSED' => 'kiosk.doorStateClosed',
                        _ => 'kiosk.doorStateUnknown',
                      };
                      return Text(
                        '${i18n.t('kiosk.doorNumber', {'door': door})}: ${i18n.t(label)}',
                        style: K.sansStyle(
                          K.fsSmall,
                          color: status == 'OPEN'
                              ? Colors.red.shade700
                              : K.textMuted,
                        ),
                      );
                    },
                  ),
              ],
            ),
          ],
        );
      },
    );
  }
}
