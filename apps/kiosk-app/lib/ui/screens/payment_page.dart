import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../core/api/api_error.dart';
import '../../core/api/models.dart';
import '../../core/config.dart';
import '../../core/format.dart';
import '../../core/i18n.dart';
import '../../flow/order_flow.dart';
import '../theme.dart';
import '../widgets/offline_incident.dart';

/// Chỉ trong chừng này giây cuối khối đồng hồ mới đổi màu nhấn — trước đó để yên cho khách quét.
const _qrUrgentSec = 60;

String _countdown(int seconds) =>
    '${(seconds ~/ 60).toString().padLeft(2, '0')}:${(seconds % 60).toString().padLeft(2, '0')}';

/// Màn quét mã thanh toán (FR-ORD-08, 16, 25, 33): một cột căn giữa, ít chữ — tên · giá, mã QR, đồng
/// hồ đếm theo hạn máy chủ trả, một dòng điều khoản bấm nút, nút Hủy. Đã có mã thì hỏi lại trước khi
/// hủy. Máy đang bận với khách khác thì thay cả màn bằng [MachineBusyPage].
class PaymentPage extends StatelessWidget {
  const PaymentPage({super.key, required this.item, required this.flow});

  final KioskCatalogItem item;
  final OrderFlowController flow;

  @override
  Widget build(BuildContext context) {
    if (flow.machineBusy) return MachineBusyPage(flow: flow);
    // Mất kết nối: không để khách quét tiếp mã thanh toán mà kiosk không theo dõi được — hiện QR sự cố
    // ngay thay vì chờ hết ORDER_PAYMENT_TTL_SEC.
    if (flow.offlineIncident) {
      return OfflineIncident(flow: flow, slot: item.slotNumber, paid: false);
    }

    final i18n = context.i18n;
    final short = K.isShort(context);
    final created = flow.created;
    final amount = created != null
        ? formatPrice(created.order.amount, created.order.currency, i18n.locale)
        : formatPrice(item.pricePerSpray, item.currency, i18n.locale);
    final secondsLeft = flow.qrSecondsLeft;
    final expired = flow.qrExpired;

    // Cạnh mã QR lấy theo phần cao còn lại sau các dòng chữ — cả cột luôn vừa một màn không cuộn.
    final height = MediaQuery.sizeOf(context).height;
    final qrSide = (height - (short ? 64 : 80) - (short ? 290 : 360)).clamp(
      200.0,
      480.0,
    );

    final Widget center;
    if (expired && created != null) {
      center = _Notice(
        icon: Icons.timer_off_outlined,
        title: i18n.t('kiosk.paymentExpiredTitle'),
        lines: [
          i18n.t('kiosk.paymentExpiredHint'),
          // Tiền về sau hạn thì đơn sang REFUND_PENDING — không hứa "chưa bị trừ tiền".
          i18n.t('kiosk.paymentExpiredLatePayment', {
            'reference': created.order.paymentReference,
          }),
        ],
      );
    } else if (created != null) {
      // Khối đồng hồ cùng bề rộng với mã, nhưng không hẹp hơn chữ "Mã QR hết hạn sau" + số giờ.
      center = SizedBox(
        width: qrSide < 320 ? 320 : qrSide,
        child: Column(
          children: [
            // QR thật mã hóa đúng payload cổng trả về (FR-ORD-08); luôn đen trên trắng, viền rộng.
            Container(
              width: qrSide,
              decoration: BoxDecoration(
                color: Colors.white,
                border: Border.all(color: K.line),
                borderRadius: BorderRadius.circular(K.radius),
              ),
              padding: const EdgeInsets.all(K.sp3),
              child: QrImageView(
                data: created.qrPayload,
                errorCorrectionLevel: QrErrorCorrectLevel.M,
                padding: EdgeInsets.zero,
                semanticsLabel: i18n.t('kiosk.scanToPay'),
              ),
            ),
            if (secondsLeft != null) ...[
              const SizedBox(height: K.sp1),
              _Clock(
                label: i18n.t('kiosk.qrExpiresIn'),
                time: _countdown(secondsLeft),
                urgent: secondsLeft <= _qrUrgentSec,
              ),
            ],
          ],
        ),
      );
    } else if (flow.createFailed) {
      center = Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            errorMessage(flow.createError, i18n),
            style: K.sansStyle(K.fsBody),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: K.sp2),
          PrimaryButton(
            label: i18n.t('kiosk.retryCreateOrder'),
            onPressed: flow.retryCreate,
            height: K.touchMin,
          ),
        ],
      );
    } else {
      center = Text(
        i18n.t('kiosk.creatingOrder'),
        style: K.sansStyle(K.fsSmall, color: K.textMuted),
      );
    }

    final gap = short ? K.sp1 : K.sp2;
    final page = Padding(
      padding: EdgeInsets.symmetric(
        horizontal: K.gutter,
        vertical: short ? K.sp2 : K.sp3,
      ),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(
            i18n.t('kiosk.scanToPay'),
            style: K.serifStyle(short ? K.fsH2 : K.fsH1),
            textAlign: TextAlign.center,
          ),
          SizedBox(height: gap),
          Text.rich(
            TextSpan(
              children: [
                TextSpan(text: '${item.product?.name ?? ''} · '),
                TextSpan(
                  text: amount,
                  style: const TextStyle(
                    color: K.text,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
            style: K.sansStyle(
              short ? K.fsSmall : K.fsBody,
              color: K.textMuted,
            ),
          ),
          SizedBox(height: gap),
          center,
          // FR-ORD-25: điều khoản bấm nút cạnh mã — khách đọc trước khi quét, vẫn hủy được (FR-ORD-33).
          if (!expired) ...[
            SizedBox(height: gap),
            Text(
              i18n.t('kiosk.pressAfterPay', {
                'slot': item.slotNumber,
                'seconds': KioskConfig.pressWindowSec,
              }),
              style: K.sansStyle(short ? K.fsSmall : K.fsBody),
              textAlign: TextAlign.center,
            ),
          ],
          // Hủy không được vì tiền đã/đang về — nói rõ để khách yên tâm đứng chờ.
          if (!expired && created != null && isNotCancellable(flow.cancelError))
            Padding(
              padding: EdgeInsets.only(top: gap),
              child: Text(
                errorMessage(flow.cancelError, i18n),
                style: K.sansStyle(K.fsSmall, color: K.textMuted),
                textAlign: TextAlign.center,
              ),
            ),
          SizedBox(height: gap),
          OutlineButton(
            label: expired
                ? i18n.t('kiosk.backToHome')
                : i18n.t('kiosk.cancel'),
            onPressed: flow.requestCancel,
          ),
        ],
      ),
    );

    return Stack(
      children: [
        Positioned.fill(child: page),
        // Lệnh thanh toán giả lập cho tester — chỉ ở bản debug, khách không bao giờ thấy.
        if (kDebugMode && created != null)
          Positioned(
            right: K.sp3,
            bottom: K.sp2,
            child: SelectableText(
              'npm run pay:mock -- ${created.order.paymentReference}',
              style: K.sansStyle(14, color: K.textMuted),
            ),
          ),
        if (flow.confirmingCancel) _CancelConfirm(flow: flow),
      ],
    );
  }
}

class _Clock extends StatelessWidget {
  const _Clock({required this.label, required this.time, required this.urgent});
  final String label;
  final String time;
  final bool urgent;

  @override
  Widget build(BuildContext context) => AnimatedContainer(
    duration: K.motion,
    padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
    decoration: BoxDecoration(
      color: urgent ? K.accent : K.action,
      borderRadius: BorderRadius.circular(K.radius),
    ),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.baseline,
      textBaseline: TextBaseline.alphabetic,
      children: [
        Expanded(
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: K.sansStyle(
              K.fsSmall,
              color: (urgent ? K.onAccent : K.onAction).withValues(alpha: 0.75),
            ),
          ),
        ),
        Text(
          time,
          style: K
              .sansStyle(
                32,
                color: urgent ? K.onAccent : K.onAction,
                weight: FontWeight.w500,
                height: 1.2,
              )
              .copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
        ),
      ],
    ),
  );
}

class _Notice extends StatelessWidget {
  const _Notice({required this.icon, required this.title, required this.lines});
  final IconData icon;
  final String title;
  final List<String> lines;

  @override
  Widget build(BuildContext context) => ConstrainedBox(
    constraints: const BoxConstraints(maxWidth: 620),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 40, color: K.text),
        const SizedBox(height: K.sp2),
        Text(title, style: K.serifStyle(K.fsH2), textAlign: TextAlign.center),
        for (final (i, line) in lines.indexed) ...[
          const SizedBox(height: K.sp2),
          Text(
            line,
            style: K.sansStyle(
              i == 0 ? K.fsBody : K.fsSmall,
              color: i == 0 ? K.text : K.textMuted,
            ),
            textAlign: TextAlign.center,
          ),
        ],
      ],
    ),
  );
}

/// Chạm ra ngoài = ở lại (lựa chọn an toàn cho khách có thể đã chuyển khoản), không phải hủy.
class _CancelConfirm extends StatelessWidget {
  const _CancelConfirm({required this.flow});
  final OrderFlowController flow;

  @override
  Widget build(BuildContext context) {
    final i18n = context.i18n;
    return Positioned.fill(
      child: GestureDetector(
        onTap: flow.cancelPending ? null : flow.dismissCancel,
        child: ColoredBox(
          color: K.scrim,
          child: Center(
            child: GestureDetector(
              onTap: () {},
              child: Container(
                width: 560,
                padding: const EdgeInsets.all(K.sp5),
                decoration: BoxDecoration(
                  color: K.bg,
                  borderRadius: BorderRadius.circular(K.radius),
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      i18n.t('kiosk.cancelPaymentConfirmTitle'),
                      style: K.serifStyle(K.fsH2),
                    ),
                    const SizedBox(height: K.sp2),
                    Text(
                      i18n.t('kiosk.cancelPaymentConfirm'),
                      style: K.sansStyle(K.fsBody),
                    ),
                    const SizedBox(height: K.sp4),
                    Wrap(
                      alignment: WrapAlignment.end,
                      spacing: K.sp2,
                      runSpacing: K.sp2,
                      children: [
                        OutlineButton(
                          label: flow.cancelPending
                              ? i18n.t('kiosk.cancelling')
                              : i18n.t('kiosk.cancelAnyway'),
                          onPressed: flow.cancelPending
                              ? null
                              : flow.confirmCancel,
                        ),
                        PrimaryButton(
                          label: i18n.t('kiosk.continuePayment'),
                          onPressed: flow.cancelPending
                              ? null
                              : flow.dismissCancel,
                          height: K.touchMin,
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Chưa tạo được đơn vì máy đang phục vụ khách khác (FR-ORD-24, 35). Khách CHƯA trả tiền. Kiosk tự
/// thử lại theo chu kỳ; khách cũng có thể thử ngay hoặc quay lại chọn mùi khác.
class MachineBusyPage extends StatelessWidget {
  const MachineBusyPage({super.key, required this.flow});
  final OrderFlowController flow;

  @override
  Widget build(BuildContext context) {
    final i18n = context.i18n;
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            i18n.t('kiosk.machineBusyTitle'),
            style: K.serifStyle(K.fsDisplay),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: K.sp2),
          Text(
            i18n.t('kiosk.machineBusyHint'),
            style: K.sansStyle(K.fsBody, color: K.textMuted),
          ),
          const SizedBox(height: K.sp5),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              OutlineButton(
                label: i18n.t('kiosk.chooseAnother'),
                onPressed: () => flow.exit(ExitTarget.catalog),
              ),
              const SizedBox(width: K.sp2),
              PrimaryButton(
                label: i18n.t('kiosk.retryCreateOrder'),
                onPressed: flow.retryCreate,
                height: K.touchMin,
              ),
            ],
          ),
        ],
      ),
    );
  }
}
