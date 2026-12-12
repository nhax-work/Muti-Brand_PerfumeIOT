import 'package:flutter/material.dart';

import '../../app_scope.dart';
import '../../core/i18n.dart';
import '../theme.dart';
import '../widgets/door_status_panel.dart';

/// Màn tạm ngưng phục vụ (FR-IOT-13): lịch sự, không lộ chi tiết kỹ thuật — khách chỉ cần biết quay
/// lại sau, và kênh hỗ trợ nếu đã cấu hình (BR-001). Giữ logo 5 giây vẫn mở được màn cài đặt, để
/// người lắp máy sửa serial hay địa chỉ API khi chính chúng là lý do mất liên lạc.
class OutOfServiceScreen extends StatefulWidget {
  const OutOfServiceScreen({super.key, required this.onLogoHold});
  final VoidCallback onLogoHold;

  @override
  State<OutOfServiceScreen> createState() => _OutOfServiceScreenState();
}

class _OutOfServiceScreenState extends State<OutOfServiceScreen> {
  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final i18n = context.i18n;
    final contact = s.config.supportContact;
    return Scaffold(
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(K.gutter),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              GestureDetector(
                onLongPress: widget.onLogoHold,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const LogoMark(height: 36),
                    const SizedBox(width: K.sp1),
                    Text('ScentStation', style: K.serifStyle(34)),
                  ],
                ),
              ),
              const SizedBox(height: K.sp6),
              Text(
                i18n.t('kiosk.outOfServiceTitle'),
                style: K.serifStyle(K.fsH1),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: K.sp2),
              Text(
                i18n.t('kiosk.outOfServiceHint'),
                style: K.sansStyle(K.fsBody, color: K.textMuted),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: K.sp3),
              const DoorStatusPanel(),
              if (contact != null) ...[
                const SizedBox(height: K.sp3),
                Text(
                  i18n.t('kiosk.outOfServiceContact', {'contact': contact}),
                  style: K.sansStyle(K.fsSmall),
                  textAlign: TextAlign.center,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
