import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../app_scope.dart';
import '../../core/config.dart';
import '../../core/i18n.dart';
import '../../flow/order_flow.dart';
import '../theme.dart';

/// Mất kết nối khi khách đang có đơn (FR-IOT-13, FR-ORD-28): thay mã QR thanh toán hoặc màn chờ bằng
/// QR sự cố dựng từ mã đơn và mã khiếu nại kiosk nhận lúc tạo đơn — không cần hỏi máy chủ. Kiosk vẫn
/// tự hỏi lại; mạng về thì màn trở lại đúng trạng thái máy chủ trả.
///
/// [paid]: kiosk đã thấy đơn trả tiền — bỏ câu "nếu chưa chuyển khoản".
class OfflineIncident extends StatelessWidget {
  const OfflineIncident({
    super.key,
    required this.flow,
    required this.slot,
    required this.paid,
  });

  final OrderFlowController flow;
  final int slot;
  final bool paid;

  @override
  Widget build(BuildContext context) {
    final i18n = context.i18n;
    final config = AppScope.of(context).config;
    final created = flow.created!;
    final order = created.order;
    final token = created.claimToken;
    final claimUrl = token == null
        ? null
        : claimUrlFor(config.claimPageUrl, order.id, token);
    final contact = config.supportContact;
    final reference = order.paymentReference;
    // Màn thấp (1024×600) bỏ biểu tượng và thu khoảng cách để cả cột vừa một màn.
    final short = K.isShort(context);
    final gap = SizedBox(height: short ? K.sp1 : K.sp2);

    return Padding(
      padding: const EdgeInsets.all(K.gutter),
      child: Row(
        children: [
          Expanded(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (!short) ...[
                  const Icon(Icons.wifi_off_rounded, size: 40, color: K.text),
                  gap,
                ],
                Text(i18n.t('kiosk.offlineTitle'), style: K.serifStyle(K.fsH1)),
                if (!paid) ...[
                  gap,
                  Text(
                    i18n.t('kiosk.offlineUnpaidHint'),
                    style: K.sansStyle(K.fsBody, color: K.textMuted),
                  ),
                ],
                gap,
                Text(
                  i18n.t(
                    paid
                        ? 'kiosk.offlineAfterPayHint'
                        : 'kiosk.offlinePaidHint',
                    {'slot': slot},
                  ),
                  style: K.sansStyle(K.fsBody),
                ),
                if (claimUrl == null) ...[
                  gap,
                  Text(
                    contact != null
                        ? i18n.t('kiosk.supportHint', {
                            'reference': reference,
                            'contact': contact,
                          })
                        : i18n.t('kiosk.supportHintNoContact', {
                            'reference': reference,
                          }),
                    style: K.sansStyle(K.fsBody, color: K.textMuted),
                  ),
                ],
                gap,
                Text(
                  '${i18n.t('kiosk.paymentReference')}: $reference',
                  style: K.sansStyle(K.fsSmall),
                ),
                SizedBox(height: short ? K.sp2 : K.sp4),
                OutlineButton(
                  label: i18n.t('kiosk.backToHome'),
                  onPressed: flow.leaveOffline,
                ),
              ],
            ),
          ),
          if (claimUrl != null) ...[
            const SizedBox(width: K.sp6),
            SizedBox(
              width: short ? 240 : 320,
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Container(
                    color: Colors.white,
                    padding: const EdgeInsets.all(K.sp2),
                    child: QrImageView(
                      data: claimUrl,
                      errorCorrectionLevel: QrErrorCorrectLevel.M,
                      padding: EdgeInsets.zero,
                      semanticsLabel: i18n.t('kiosk.claimQrTitle'),
                    ),
                  ),
                  const SizedBox(height: K.sp2),
                  Text(
                    i18n.t('kiosk.claimQrTitle'),
                    style: K.sansStyle(K.fsBody, weight: FontWeight.w600),
                    textAlign: TextAlign.center,
                  ),
                  Text(
                    i18n.t('kiosk.claimQrHint', {
                      'hours': KioskConfig.refundClaimSlaHours,
                    }),
                    style: K.sansStyle(K.fsSmall, color: K.textMuted),
                    textAlign: TextAlign.center,
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}
