import 'package:flutter/material.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import 'device_test_screen.dart';

/// Xác nhận do người thực hiện; không tự đánh giá PASS dựa trên ACK của ESP.
Future<bool> confirmMachineTest(
  BuildContext context, {
  required String machineId,
  required String contextKind,
  required String contextId,
  required String title,
  int? initialSlot,
}) async {
  bool tested = false;
  bool testing = false;
  final canTest =
      AuthScope.of(context).user?.hasPermission('machine.test') ?? false;
  return await showDialog<bool>(
        context: context,
        barrierDismissible: false,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, update) => AlertDialog(
            title: const Text('Test máy trước checklist'),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Xử lý / nạp xong → Test máy → Checklist & hoàn tất',
                    style: AppTheme.secondary,
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'Chạy thử và quan sát bơm, van, tia xịt. Dừng tải và thoát TEST rồi xác nhận để mở checklist. Có thể test trên app hoặc trực tiếp tại máy.',
                  ),
                  if (canTest)
                    OutlinedButton(
                      onPressed: testing
                          ? null
                          : () async {
                              update(() {
                                testing = true;
                                tested = false;
                              });
                              await openDeviceTest(
                                context,
                                machineId: machineId,
                                title: title,
                                contextKind: contextKind,
                                contextId: contextId,
                                initialSlot: initialSlot ?? 1,
                              );
                              if (ctx.mounted) update(() => testing = false);
                            },
                      child: const Text('TEST thiết bị'),
                    ),
                  CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    controlAffinity: ListTileControlAffinity.leading,
                    value: tested,
                    onChanged: testing
                        ? null
                        : (value) => update(() => tested = value ?? false),
                    title: const Text(
                      'Tôi xác nhận đã test máy thực tế và đã dừng tải, thoát TEST.',
                    ),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: testing ? null : () => Navigator.pop(ctx, false),
                child: const Text('Hủy'),
              ),
              FilledButton(
                onPressed: tested && !testing
                    ? () => Navigator.pop(ctx, true)
                    : null,
                child: const Text('Đã test — Tiếp tục checklist'),
              ),
            ],
          ),
        ),
      ) ??
      false;
}
