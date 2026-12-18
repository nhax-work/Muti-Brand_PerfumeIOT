import 'package:flutter_test/flutter_test.dart';
import 'package:scentstation_kiosk/core/api/models.dart';
import 'package:scentstation_kiosk/flow/checkout_phase.dart';

OrderStatusView view(
  String status, {
  String? dispenseStatus,
  String? readyDeadline,
}) => OrderStatusView(
  orderId: 'order-1',
  status: status,
  dispenseStatus: dispenseStatus,
  readyDeadline: readyDeadline,
  slotNumber: 2,
);

void main() {
  test(
    'test_FR_ORD_11_phase_follows_server_status — ánh xạ trạng thái đơn + lệnh sang màn hình',
    () {
      expect(phaseOf(null), CheckoutPhase.paying);
      expect(phaseOf(view('PENDING_PAYMENT')), CheckoutPhase.paying);
      expect(phaseOf(view('PAID')), CheckoutPhase.preparing);
      expect(
        phaseOf(view('PAID'), waitingTurnAfter),
        CheckoutPhase.waitingTurn,
      );
      expect(
        phaseOf(view('DISPENSE_REQUESTED', dispenseStatus: 'SENT')),
        CheckoutPhase.preparing,
      );
      expect(phaseOf(view('DISPENSED')), CheckoutPhase.dispensed);
      expect(phaseOf(view('EXPIRED')), CheckoutPhase.expired);
      expect(phaseOf(view('REFUND_PENDING')), CheckoutPhase.problem);
      expect(phaseOf(view('FAILED')), CheckoutPhase.problem);
    },
  );

  test(
    'test_FR_ORD_26_press_phase_only_when_lamp_lit — đèn sáng = lệnh ACKNOWLEDGED',
    () {
      expect(
        phaseOf(view('DISPENSE_REQUESTED', dispenseStatus: 'ACKNOWLEDGED')),
        CheckoutPhase.press,
      );
      expect(
        phaseOf(view('DISPENSE_REQUESTED', dispenseStatus: 'UNKNOWN')),
        CheckoutPhase.problem,
      );
    },
  );

  test(
    'test_FR_ORD_43_ready_phase_while_server_waits — máy chủ còn chờ khách chạm "Tôi đã sẵn sàng"',
    () {
      const deadline = '2026-12-18T08:00:30Z';
      expect(
        phaseOf(view('PAID', readyDeadline: deadline)),
        CheckoutPhase.ready,
      );
      // Đã trả tiền lâu vẫn là chờ khách, không phải chờ lượt.
      expect(
        phaseOf(view('PAID', readyDeadline: deadline), waitingTurnAfter),
        CheckoutPhase.ready,
      );
      expect(phaseOf(view('PAID')), CheckoutPhase.preparing);
    },
  );

  test('test_FR_ORD_27_forfeited_phase — không bấm nút thì màn bỏ lượt', () {
    expect(phaseOf(view('FORFEITED')), CheckoutPhase.forfeited);
  });

  test('secondsUntil không âm và bỏ qua mốc hỏng', () {
    final epoch = DateTime.fromMillisecondsSinceEpoch(0, isUtc: true);
    expect(
      secondsUntil(
        DateTime.fromMillisecondsSinceEpoch(
          10000,
          isUtc: true,
        ).toIso8601String(),
        epoch,
      ),
      10,
    );
    expect(
      secondsUntil(
        epoch.toIso8601String(),
        epoch.add(const Duration(seconds: 5)),
      ),
      0,
    );
    expect(secondsUntil('not-a-date', epoch), isNull);
    expect(secondsUntil(null, epoch), isNull);
  });

  test(
    'test_FR_ORD_11_paid_screen_before_lamp — luôn báo đã nhận thanh toán dù poll bỏ lỡ PAID',
    () {
      const early = Duration(milliseconds: 500);
      expect(displayPhase(CheckoutPhase.press, early), CheckoutPhase.preparing);
      expect(
        displayPhase(CheckoutPhase.checking, early),
        CheckoutPhase.preparing,
      );
      expect(
        displayPhase(CheckoutPhase.press, paidAckMin),
        CheckoutPhase.press,
      );
      // Kết cục không bị giữ lại.
      for (final p in [
        CheckoutPhase.dispensed,
        CheckoutPhase.forfeited,
        CheckoutPhase.problem,
        CheckoutPhase.waitingTurn,
      ]) {
        expect(displayPhase(p, early), p);
      }
    },
  );
}
