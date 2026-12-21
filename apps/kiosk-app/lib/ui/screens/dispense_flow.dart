import 'dart:async';

import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../app_scope.dart';
import '../../core/config.dart';
import '../../core/i18n.dart';
import '../../core/kiosk_audio.dart';
import '../../flow/checkout_phase.dart';
import '../../flow/order_flow.dart';
import '../theme.dart';
import '../widgets/offline_incident.dart';
import 'press_screen.dart';

/// Sau thanh toán (FR-ORD-11, 21, 26, 27, 28; ADR-0007): mỗi trạng thái máy chủ trả ứng với đúng một
/// màn, kiosk không tự suy nghiệp vụ (QT5). Chép từ `DispenseFlow` bản web.
class DispenseFlow extends StatefulWidget {
  const DispenseFlow({
    super.key,
    required this.slot,
    required this.productName,
    required this.flow,
  });

  final int slot;
  final String? productName;
  final OrderFlowController flow;

  @override
  State<DispenseFlow> createState() => _DispenseFlowState();
}

class _DispenseFlowState extends State<DispenseFlow> {
  CheckoutPhase? _lastPhase;

  /// Lúc kiosk thấy đơn đã trả tiền lần đầu (màn này chỉ dựng khi đơn đã qua thanh toán).
  DateTime? _paidSeenAt;

  /// Giọng nói theo trạng thái máy chủ trả: lần đầu thấy đã trả tiền → "thanh toán thành công" (kể cả
  /// khi máy chủ đã sang đèn sáng — xem [paidAckMin]), kèm câu "đưa cổ tay cách vòi" nếu máy chủ còn
  /// chờ khách xác nhận (FR-ORD-43); xịt xong → "cảm ơn". Đèn sáng (âm báo + ba bước) do [PressScreen]
  /// phát để hình từng bước sáng theo câu đang đọc.
  void _announce(CheckoutPhase phase, KioskAudio? audio) {
    final prev = _lastPhase;
    if (phase == prev) return;
    _lastPhase = phase;
    if (audio == null) return;
    const inProgress = {
      CheckoutPhase.preparing,
      CheckoutPhase.waitingTurn,
      CheckoutPhase.press,
      CheckoutPhase.checking,
    };
    if (prev == null && phase == CheckoutPhase.ready) {
      unawaited(
        audio.play(const [
          Voice(VoiceClip.paid),
          Voice(VoiceClip.guideApproach),
        ]),
      );
    } else if (prev == null && inProgress.contains(phase)) {
      unawaited(audio.play(const [Voice(VoiceClip.paid)]));
    } else if (phase == CheckoutPhase.dispensed) {
      unawaited(audio.play(const [Voice(VoiceClip.thanks)]));
    }
  }

  @override
  Widget build(BuildContext context) {
    final i18n = context.i18n;
    final s = AppScope.of(context);
    final flow = widget.flow;
    final view = flow.view;
    final phase = flow.phase;
    final slotNo = view?.slotNumber ?? widget.slot;
    final secondsLeft = phase == CheckoutPhase.press
        ? secondsUntil(view?.pressDeadline, flow.now)
        : null;
    final readySecondsLeft = phase == CheckoutPhase.ready
        ? secondsUntil(view?.readyDeadline, flow.now)
        : null;
    // Đèn sáng nhưng đã quá hạn máy chủ đưa mà chưa có kết quả: chờ máy chủ, không tự kết luận.
    // Hết giờ chờ khách xác nhận: máy chủ tự tạo lệnh ở nhịp kế — hiện "đang chuẩn bị".
    final paidSeenAt = _paidSeenAt ??= flow.now;
    final shown = displayPhase(
      phase == CheckoutPhase.press && secondsLeft == 0
          ? CheckoutPhase.checking
          : phase == CheckoutPhase.ready && readySecondsLeft == 0
          ? CheckoutPhase.preparing
          : phase,
      flow.now.difference(paidSeenAt),
    );

    _announce(phase, s.audio);

    void goHome() => flow.exit(ExitTarget.home);

    // Đã trả tiền mà mất kết nối: đưa đường khiếu nại ngay, không đứng ở màn chờ không có lối ra.
    if (flow.offlineIncident) {
      return OfflineIncident(flow: flow, slot: slotNo, paid: true);
    }

    switch (shown) {
      case CheckoutPhase.press:
        return PressScreen(slot: slotNo, secondsLeft: secondsLeft);

      // FR-ORD-43 (ADR-0062): đã trả tiền, nút chưa sáng — khách đứng đúng chỗ rồi tự chạm để bắt đầu.
      case CheckoutPhase.ready:
        return _Page(
          title: i18n.t('kiosk.paidTitle'),
          children: [
            const Icon(
              Icons.back_hand_outlined,
              size: K.touchMin,
              color: K.text,
            ),
            const SizedBox(height: K.sp2),
            ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 720),
              child: _hint(i18n.t('kiosk.readyHint', {'slot': slotNo})),
            ),
            const SizedBox(height: K.sp4),
            PrimaryButton(
              label: i18n.t('kiosk.readyConfirm'),
              onPressed: flow.readyPending ? null : flow.confirmReady,
            ),
            if (readySecondsLeft != null) ...[
              const SizedBox(height: K.sp2),
              Semantics(
                liveRegion: true,
                child: Text(
                  i18n.t('kiosk.readyAutoStart', {'seconds': readySecondsLeft}),
                  style: K.sansStyle(K.fsSmall, color: K.textMuted),
                ),
              ),
            ],
          ],
        );

      // Đã trả tiền, máy còn phục vụ khách trước (FR-DSP-26): trấn an, không có nút thử lại.
      case CheckoutPhase.waitingTurn:
        return _Page(
          title: i18n.t('kiosk.paidTitle'),
          children: [
            _hint(i18n.t('kiosk.waitingTurnHint')),
            const SizedBox(height: K.sp3),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Semantics(
                  label: i18n.t('kiosk.buttonNumber', {'slot': slotNo}),
                  child: ButtonNumber(number: slotNo),
                ),
                if (widget.productName != null) ...[
                  const SizedBox(width: K.sp2),
                  Text(widget.productName!, style: K.serifStyle(K.fsH2)),
                ],
              ],
            ),
          ],
        );

      case CheckoutPhase.preparing:
      case CheckoutPhase.checking:
        final checking = shown == CheckoutPhase.checking;
        return _Page(
          title: checking
              ? i18n.t('kiosk.checkingResult')
              : i18n.t('kiosk.paidTitle'),
          children: [
            if (!checking) ...[
              _hint(i18n.t('kiosk.preparingHint')),
              const SizedBox(height: K.sp1),
              Text(
                i18n.t('kiosk.afterPayLookUp', {'slot': slotNo}),
                style: K.sansStyle(K.fsSmall, color: K.textMuted),
                textAlign: TextAlign.center,
              ),
            ] else if (!flow.connectionLost)
              _hint(
                i18n.t('kiosk.checkingResultHint', {
                  'seconds': KioskConfig.resultTimeoutSec,
                  'reference': flow.created!.order.paymentReference,
                }),
              ),
          ],
        );

      case CheckoutPhase.dispensed:
        return _Page(
          title: i18n.t('kiosk.dispensedTitle'),
          children: [
            if (widget.productName != null)
              Text(widget.productName!, style: K.serifStyle(K.fsH2)),
            const SizedBox(height: K.sp2),
            _hint(i18n.t('kiosk.dispensedHint')),
            const SizedBox(height: K.sp4),
            PrimaryButton(
              label: i18n.t('kiosk.backToHome'),
              onPressed: goHome,
              height: K.touchMin,
            ),
          ],
        );

      case CheckoutPhase.forfeited:
        return _Page(
          title: i18n.t('kiosk.pressTimeoutTitle'),
          children: [
            _hint(
              i18n.t('kiosk.pressTimeoutHint', {
                'seconds': KioskConfig.pressWindowSec,
              }),
            ),
            const SizedBox(height: K.sp4),
            PrimaryButton(
              label: i18n.t('kiosk.backToHome'),
              onPressed: goHome,
              height: K.touchMin,
            ),
          ],
        );

      case CheckoutPhase.paying:
      case CheckoutPhase.expired:
      case CheckoutPhase.problem:
        return _Problem(flow: flow, onHome: goHome);
    }
  }

  Widget _hint(String text) => Text(
    text,
    style: K.sansStyle(K.fsBody, color: K.textMuted),
    textAlign: TextAlign.center,
  );
}

class _Page extends StatelessWidget {
  const _Page({required this.title, required this.children});
  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(K.gutter),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            title,
            style: K.serifStyle(K.fsDisplay),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: K.sp3),
          ...children,
        ],
      ),
    ),
  );
}

/// Sự cố sau thanh toán (FAILED, REFUND_PENDING, máy không phản hồi…): lịch sự, không đổ lỗi, đưa đường khiếu nại.
class _Problem extends StatelessWidget {
  const _Problem({required this.flow, required this.onHome});
  final OrderFlowController flow;
  final VoidCallback onHome;

  @override
  Widget build(BuildContext context) {
    final i18n = context.i18n;
    final config = AppScope.of(context).config;
    final view = flow.view;
    final order = flow.created!.order;
    final reference = view?.supportReference ?? order.paymentReference;
    // Tiền về sau khi mã hết hạn/bị hủy: REFUND_PENDING mà chưa từng có lệnh xịt (FR-ORD-16 AC3).
    final latePayment =
        view?.status == 'REFUND_PENDING' && view?.dispenseStatus == null;
    // FR-ORD-28: máy chủ chỉ trả claimToken khi đơn đủ điều kiện khiếu nại và chưa có phiếu.
    final token = view?.claimToken;
    final claimUrl = token == null
        ? null
        : claimUrlFor(config.claimPageUrl, order.id, token);
    final contact = config.supportContact;

    return Padding(
      padding: const EdgeInsets.all(K.gutter),
      child: Row(
        children: [
          Expanded(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  latePayment
                      ? i18n.t('kiosk.latePaymentTitle')
                      : i18n.t('kiosk.orderProblemTitle'),
                  style: K.serifStyle(K.fsH1),
                ),
                if (latePayment) ...[
                  const SizedBox(height: K.sp2),
                  Text(
                    i18n.t('kiosk.latePaymentHint'),
                    style: K.sansStyle(K.fsBody, color: K.textMuted),
                  ),
                ],
                const SizedBox(height: K.sp2),
                // FR-ORD-21: chỉ dẫn tới kênh hỗ trợ thật; máy không có nhân viên (BR-001).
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
                const SizedBox(height: K.sp2),
                Text(
                  '${i18n.t('kiosk.paymentReference')}: $reference',
                  style: K.sansStyle(K.fsSmall),
                ),
                const SizedBox(height: K.sp4),
                PrimaryButton(
                  label: i18n.t('kiosk.backToHome'),
                  onPressed: onHome,
                  height: K.touchMin,
                ),
              ],
            ),
          ),
          if (claimUrl != null) ...[
            const SizedBox(width: K.sp6),
            SizedBox(
              width: 320,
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
