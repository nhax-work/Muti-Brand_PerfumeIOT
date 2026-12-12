import 'package:flutter/material.dart';
import '../theme/app_theme.dart';
import '../utils/formatters.dart';

/// Nhãn trạng thái. Mỗi loại đối tượng có hàm dựng riêng để cùng một mã (`LOW`, `OPEN`...) không bị
/// dùng nhầm màu của loại khác; màu khớp web quản trị.
class StatusBadge extends StatelessWidget {
  final String label;
  final Tone tone;

  const StatusBadge(this.label, {super.key, this.tone = Tone.neutral});

  StatusBadge.machineStatus(String? code, {super.key})
      : label = machineStatusLabel(code),
        tone = switch (code) {
          'ONLINE' => Tone.green,
          'UNSTABLE' => Tone.gold,
          _ => Tone.neutral,
        };

  StatusBadge.machineMode(String? code, {super.key})
      : label = machineModeLabel(code),
        tone = switch (code) {
          'NORMAL' => Tone.blue,
          'DRAINING' => Tone.gold,
          'MAINTENANCE' => Tone.orange,
          'DISABLED' => Tone.red,
          'TEST' => Tone.purple,
          _ => Tone.neutral,
        };

  StatusBadge.slot(String? code, {super.key})
      : label = slotStatusLabel(code),
        tone = switch (code) {
          'AVAILABLE' => Tone.green,
          'MAINTENANCE' => Tone.orange,
          'DISABLED' => Tone.red,
          _ => Tone.neutral,
        };

  StatusBadge.alertSeverity(String? code, {super.key})
      : label = severityLabel(code),
        tone = switch (code) {
          'CRITICAL' => Tone.red,
          'HIGH' => Tone.orange,
          'WARNING' => Tone.gold,
          'INFO' => Tone.blue,
          _ => Tone.neutral,
        };

  StatusBadge.alertStatus(String? code, {super.key})
      : label = alertStatusLabel(code),
        tone = switch (code) {
          'OPEN' => Tone.red,
          'ACKNOWLEDGED' => Tone.blue,
          'IN_PROGRESS' => Tone.gold,
          'RESOLVED' => Tone.green,
          _ => Tone.neutral,
        };

  StatusBadge.ticketStatus(String? code, {super.key})
      : label = ticketStatusLabel(code),
        tone = switch (code) {
          'ASSIGNED' => Tone.blue,
          'IN_PROGRESS' || 'REOPENED' => Tone.gold,
          'WAITING_PART' => Tone.purple,
          'POST_TEST' || 'RESOLVED' || 'CLOSED' => Tone.green,
          _ => Tone.neutral,
        };

  StatusBadge.ticketPriority(String? code, {super.key})
      : label = 'Ưu tiên: ${priorityLabel(code).toLowerCase()}',
        tone = switch (code) {
          'CRITICAL' => Tone.red,
          'HIGH' => Tone.orange,
          'MEDIUM' => Tone.blue,
          _ => Tone.neutral,
        };

  StatusBadge.bottle(String? code, {super.key})
      : label = bottleStatusLabel(code),
        tone = switch (code) {
          'IN_STOCK' => Tone.blue,
          'INSTALLED' => Tone.green,
          'LOW' => Tone.gold,
          'EMPTY' => Tone.orange,
          'DAMAGED' || 'EXPIRED' => Tone.red,
          'LIQUIDATED' => Tone.purple,
          _ => Tone.neutral,
        };

  StatusBadge.refillRequest(String? code, {super.key})
      : label = refillRequestStatusLabel(code),
        tone = switch (code) {
          'SUBMITTED' || 'ACCEPTED' => Tone.blue,
          'SCHEDULED' => Tone.purple,
          'COMPLETED' => Tone.green,
          'REJECTED' => Tone.red,
          _ => Tone.neutral,
        };

  StatusBadge.refillSession(String? code, {super.key})
      : label = refillSessionStatusLabel(code),
        tone = switch (code) {
          'STARTED' => Tone.blue,
          'COMPLETED' => Tone.green,
          _ => Tone.neutral,
        };

  StatusBadge.refillWork(String? code, {super.key})
      : label = refillWorkKindLabel(code),
        tone = switch (code) {
          'FIRST_INSTALL' => Tone.purple,
          'REFILL_REQUEST' => Tone.blue,
          'LOW_STOCK' => Tone.orange,
          _ => Tone.neutral,
        };

  StatusBadge.shipment(String? code, {super.key})
      : label = shipmentStatusLabel(code),
        tone = switch (code) {
          'DECLARED' => Tone.blue,
          'RECEIVED' => Tone.green,
          'DISCREPANCY' => Tone.gold,
          _ => Tone.neutral,
        };

  StatusBadge.authenticity(String? code, {super.key})
      : label = authenticityStatusLabel(code),
        tone = switch (code) {
          'PENDING' => Tone.gold,
          'APPROVED' => Tone.green,
          'REJECTED' => Tone.red,
          _ => Tone.neutral,
        };

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        color: tone.background,
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: tone.border),
      ),
      child: Text(
        label,
        style: TextStyle(fontSize: 12, height: 1.4, fontWeight: FontWeight.w500, color: tone.text),
      ),
    );
  }
}
