import 'package:flutter/material.dart';
import '../theme/app_theme.dart';
import '../utils/formatters.dart';
import 'common.dart';

class SalesStopItem {
  final String machineId;
  final String machineName;
  final String serialNumber;
  final String locationName;
  final String reason;
  final String? since;
  final int? refillSlotNumber;
  final String? refillPerformedByName;

  const SalesStopItem({
    required this.machineId,
    required this.machineName,
    required this.serialNumber,
    required this.locationName,
    required this.reason,
    this.since,
    this.refillSlotNumber,
    this.refillPerformedByName,
  });

  factory SalesStopItem.fromJson(Map<String, dynamic> json) {
    final refill = json['refillSession'] as Map<String, dynamic>?;
    return SalesStopItem(
      machineId: json['machineId'] as String,
      machineName: json['machineName'] as String? ?? '',
      serialNumber: json['serialNumber'] as String? ?? '',
      locationName: json['locationName'] as String? ?? '',
      reason: json['reason'] as String? ?? '',
      since: json['since'] as String?,
      refillSlotNumber: refill?['slotNumber'] as int?,
      refillPerformedByName: refill?['performedByName'] as String?,
    );
  }

  String get reasonText {
    final label = salesStopReasonLabel(reason);
    if (refillSlotNumber == null) return label;
    return '$label slot $refillSlotNumber${refillPerformedByName != null ? ' ($refillPerformedByName)' : ''}';
  }
}

/// Nhắc chung: máy nào đang dừng bán và vì sao (ADR-0028).
class SalesStopsBanner extends StatelessWidget {
  final List<SalesStopItem> items;

  const SalesStopsBanner({super.key, required this.items});

  @override
  Widget build(BuildContext context) {
    if (items.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: NoticeBox(
        tone: Tone.gold,
        icon: Icons.error_outline,
        children: [
          Text(
            '${items.length} máy đang dừng bán',
            style: const TextStyle(fontSize: 14, height: 1.4, fontWeight: FontWeight.w700),
          ),
          for (final e in items)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                '${e.machineName} (${e.serialNumber}): ${e.reasonText}'
                '${e.since != null ? ', từ ${formatDateTime(e.since)}' : ''}',
                style: const TextStyle(fontSize: 13, height: 1.45),
              ),
            ),
        ],
      ),
    );
  }
}
