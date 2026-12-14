import 'dart:async';
import 'package:flutter/material.dart';
import '../../app_scope.dart';
import '../../core/api/models.dart';
import '../../core/i18n.dart';
import '../../generated/constraints.g.dart';
import '../theme.dart';

/// Chỉ dùng trong màn cấu hình; trạng thái do API tổng hợp từ MQTT, không suy ra tồn kho.
class BottleStatusPanel extends StatefulWidget {
  const BottleStatusPanel({super.key});

  @override
  State<BottleStatusPanel> createState() => _BottleStatusPanelState();
}

class _BottleStatusPanelState extends State<BottleStatusPanel> {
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
        final refreshed = catalog.lastRefreshedAt;
        final age = refreshed == null
            ? null
            : DateTime.now().difference(refreshed);
        final live =
            catalog.error == null &&
            catalog.data?.machineStatus == 'ONLINE' &&
            catalog.data?.machineSerial == services.config.machineSerial &&
            age != null &&
            !age.isNegative &&
            age <= const Duration(seconds: SpecConstraints.MACHINE_OFFLINE_SEC);
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(i18n.t('kiosk.bottleStatesTitle'), style: K.sansStyle(K.fsH2)),
            const SizedBox(height: K.sp1),
            Wrap(
              spacing: K.sp2,
              runSpacing: K.sp1,
              children: [
                for (final slot in [1, 2, 3, 4, 5])
                  Builder(
                    builder: (_) {
                      final bottle = catalog.data?.bottles.firstWhere(
                        (b) => b.slotNumber == slot,
                        orElse: () => KioskBottleState(
                          slotNumber: slot,
                          status: 'UNKNOWN',
                        ),
                      );
                      final state = live
                          ? bottle?.status ?? 'UNKNOWN'
                          : 'UNKNOWN';
                      final key = switch (state) {
                        'PRESENT' => 'kiosk.bottlePresent',
                        'ABSENT' => 'kiosk.bottleAbsent',
                        _ => 'kiosk.bottleUnknown',
                      };
                      return Chip(
                        avatar: Icon(
                          Icons.local_drink_outlined,
                          color: state == 'PRESENT'
                              ? Colors.green.shade700
                              : state == 'ABSENT'
                              ? Colors.red.shade700
                              : K.textMuted,
                        ),
                        label: Text(
                          '${i18n.t('kiosk.bottleNumber', {'slot': slot})}: ${i18n.t(key)}',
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
