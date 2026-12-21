import 'dart:async';

import 'package:flutter/foundation.dart';

import '../core/api/api_error.dart';
import '../core/api/kiosk_api.dart';
import '../core/api/models.dart';
import '../core/config.dart';
import '../core/ids.dart';
import '../core/pending_order.dart';
import 'checkout_phase.dart';
import 'session.dart';

/// Rời luồng về đâu: danh mục (khách đổi ý) hay màn chờ (lượt đã kết thúc).
enum ExitTarget { catalog, home }

/// Vòng đời một đơn kiosk (FR-ORD-08, 11, 16, 25, 33, ADR-0015) — chép từ `useKioskOrderFlow` của bản
/// web: tạo đơn khi khách bấm thanh toán, poll trạng thái, đếm theo hạn máy chủ trả, hủy đơn khi khách
/// rời màn QR hoặc mã hết hạn, tự rời màn khi đơn đã kết thúc. Chỉ đọc trạng thái máy chủ (QT5).
class OrderFlowController extends ChangeNotifier {
  OrderFlowController({
    required KioskApi api,
    required KioskSession session,
    required PendingOrderStore pendingOrders,
    required void Function(ExitTarget to) onExit,
    DateTime Function()? clock,
  }) : _api = api,
       _session = session,
       _pending = pendingOrders,
       _onExit = onExit,
       _clock = clock ?? DateTime.now {
    _now = _clock();
    _ticker = Timer.periodic(const Duration(milliseconds: 500), (_) => _tick());
  }

  final KioskApi _api;
  final KioskSession _session;
  final PendingOrderStore _pending;
  final void Function(ExitTarget to) _onExit;
  final DateTime Function() _clock;

  late final Timer _ticker;
  Timer? _pollTimer;
  Timer? _busyRetryTimer;
  Timer? _lostCreateRetryTimer;
  Timer? _settledTimer;
  bool _disposed = false;

  // --- Trạng thái ---
  KioskCatalogItem? _item;
  bool _paying = false;
  bool confirmingCancel = false;
  String _idempotencyKey = newUuid();

  /// Lời tạo đơn gần nhất không có câu trả lời (mạng rớt, quá hạn, lỗi 5xx): máy chủ có thể đã tạo đơn
  /// mà kiosk không biết. Thử lại phải dùng đúng khóa cũ — máy chủ trả lại đơn đó (không tính vào
  /// ORDER_RATE_LIMIT_PER_MIN) thay vì báo MACHINE_BUSY vì chính đơn mồ côi của mình.
  bool _createUncertain = false;

  /// Slot của lời tạo đơn chưa rõ kết quả — để rời màn vẫn tìm và hủy được đơn mồ côi.
  String? _uncertainSlotId;

  OrderCreated? created;
  bool _createPending = false;
  Object? createError;

  bool cancelPending = false;
  Object? cancelError;

  /// Đang gửi "Tôi đã sẵn sàng" (FR-ORD-43).
  bool readyPending = false;

  OrderStatusView? view;
  String? _prevStatus;

  /// Lần gần nhất máy chủ trả lời về đơn đang hiện.
  DateTime? _lastContact;
  DateTime? _paidSince;
  late DateTime _now;
  bool _timeoutCancelled = false;

  /// Đã hiện màn sự cố mất kết nối khi đơn còn chờ thanh toán: khách đã được dặn đừng chuyển khoản
  /// và có thể đã rời đi, nên mạng về thì kiosk hủy đơn rồi về màn chờ — không quay lại mã QR cũ.
  bool _abandoned = false;
  bool _abandonCancelPending = false;

  /// Máy chủ từ chối hủy vì tiền đã/đang về: không gửi hủy nữa, chờ lần hỏi kế đưa sang luồng xịt.
  bool _abandonRefused = false;
  CheckoutPhase? _settledPhase;

  /// Thế hệ của đơn đang hiện: đổi mỗi lần bỏ đơn, để kết quả trả về muộn của đơn cũ bị bỏ qua.
  int _generation = 0;

  DateTime get now => _now;
  KioskCatalogItem? get item => _item;

  set item(KioskCatalogItem? value) {
    _item = value;
    _notify();
  }

  // --- Giá trị suy ra ---

  CheckoutPhase get phase => phaseOf(
    view,
    _paidSince == null ? Duration.zero : _now.difference(_paidSince!),
  );

  /// Khách đã bấm thanh toán và đang ở màn mã QR (FR-ORD-25).
  bool get paymentOpen => _paying && _item != null;

  bool get isPostPayment =>
      created != null &&
      phase != CheckoutPhase.paying &&
      phase != CheckoutPhase.expired;

  /// Đếm theo hạn của chính đơn đang hiện (máy chủ trả), không đếm cục bộ.
  int? get qrSecondsLeft => secondsUntil(created?.order.expiresAt, _now);

  /// Máy chủ đã báo EXPIRED, hoặc đồng hồ về 0 mà lần poll kế chưa tới. Từ lúc này không hiện mã QR
  /// nữa — khách không được quét một mã đã (hoặc sắp) bị hủy ở cổng (FR-ORD-16, 33).
  bool get qrExpired {
    if (created == null) return false;
    final p = phase;
    final left = qrSecondsLeft;
    return p == CheckoutPhase.expired ||
        (p == CheckoutPhase.paying && left != null && left <= 0);
  }

  /// Không hỏi được trạng thái đơn (FR-IOT-13, FR-ORD-21): khách đang chờ phải biết vì sao màn đứng
  /// yên. Kiosk vẫn tự hỏi lại mỗi [KioskConfig.orderStatusPoll].
  bool get connectionLost {
    final at = _lastContact;
    return created != null &&
        !_settled &&
        at != null &&
        _now.difference(at) >= KioskConfig.connectionLostAfter;
  }

  /// Mất kết nối khi khách có thể đã trả tiền mà màn chưa có kết cục: thay mã QR thanh toán (hoặc màn
  /// chờ) bằng QR sự cố ngay, không chờ mạng về hay hết ORDER_PAYMENT_TTL_SEC (FR-ORD-28, FR-IOT-13).
  /// Trừ lúc đèn nút đang sáng và còn hạn bấm — máy có thể vẫn nhận lệnh dù kiosk mất mạng.
  bool get offlineIncident {
    // Mạng đã về nhưng đơn bỏ dở chưa hủy xong: giữ màn sự cố, không hiện lại mã QR cũ.
    if (_abandoned && created != null && phase == CheckoutPhase.paying) {
      return true;
    }
    if (!connectionLost) return false;
    if (phase != CheckoutPhase.press) return true;
    final left = secondsUntil(view?.pressDeadline, _now);
    return left != null && left <= 0;
  }

  bool get createFailed => createError != null;

  /// Máy đang bận với khách khác (FR-ORD-24, 35) — chưa tạo được đơn.
  bool get machineBusy => paymentOpen && isMachineBusy(createError);

  bool get _settled =>
      created != null &&
      const {
        CheckoutPhase.dispensed,
        CheckoutPhase.forfeited,
        CheckoutPhase.expired,
        CheckoutPhase.problem,
      }.contains(phase);

  // --- Hành động ---

  /// Khách bấm "Thanh toán" ở trang chi tiết → vào thẳng mã QR.
  void startPayment() {
    _paying = true;
    _maybeCreate();
    _notify();
  }

  void retryCreate() {
    createError = null;
    // Máy chủ đã trả lời từ chối thì lần sau là ý định mới; chưa trả lời thì giữ khóa (xem
    // [_createUncertain]).
    if (!_createUncertain) _idempotencyKey = newUuid();
    _busyRetryTimer?.cancel();
    _lostCreateRetryTimer?.cancel();
    _maybeCreate();
    _notify();
  }

  /// Bỏ đơn đang hiện (nếu có). Khách chọn lại là đơn mới, khóa idempotency mới.
  void discard() {
    _releaseUncertainCreate();
    _generation++;
    _paying = false;
    confirmingCancel = false;
    cancelPending = false;
    cancelError = null;
    readyPending = false;
    created = null;
    _createPending = false;
    createError = null;
    view = null;
    _prevStatus = null;
    _lastContact = null;
    _paidSince = null;
    _timeoutCancelled = false;
    _abandoned = false;
    _abandonCancelPending = false;
    _abandonRefused = false;
    _settledPhase = null;
    _idempotencyKey = newUuid();
    _pollTimer?.cancel();
    _busyRetryTimer?.cancel();
    _lostCreateRetryTimer?.cancel();
    _settledTimer?.cancel();
    _session.activeOrder = null;
    unawaited(_pending.forget());
    _notify();
  }

  /// Rời luồng: bỏ đơn và đóng trang sản phẩm đang mở (bản web làm bằng `setSelectedDetailItem(null)`
  /// trong `onExit`) — về danh mục hoặc màn chờ.
  void exit([ExitTarget to = ExitTarget.catalog]) {
    _item = null;
    discard();
    _onExit(to);
  }

  /// Khách có thể đã chuyển khoản dù đang bấm hủy — đã có mã QR thì phải hỏi lại.
  void requestCancel() {
    if (created != null && !qrExpired) {
      confirmingCancel = true;
      _notify();
    } else {
      exit(qrExpired ? ExitTarget.home : ExitTarget.catalog);
    }
  }

  /// Khách rời màn sự cố lúc mất kết nối: không chờ lời hủy (sẽ treo tới KIOSK_REQUEST_TIMEOUT_SEC).
  /// Gửi hủy kiểu "bắn rồi quên" — mạng về kịp thì đơn chưa trả tiền được hủy, đơn đã trả tiền thì
  /// máy chủ từ chối và vẫn phục vụ; không kịp thì máy chủ tự cho đơn hết hạn.
  void leaveOffline() {
    final order = created;
    if (order != null) {
      _api.cancelOrder(order.order.id).catchError((_) {});
    }
    exit(ExitTarget.home);
  }

  void dismissCancel() {
    confirmingCancel = false;
    _notify();
  }

  /// FR-ORD-43: khách chạm "Tôi đã sẵn sàng" → máy chủ tạo lệnh, nút trên máy sáng. Phản hồi thay
  /// trạng thái đơn ngay, không chờ lần poll kế. Lỗi (mất mạng) thì để nguyên — máy chủ tự đi tiếp sau
  /// READY_CONFIRM_MAX_SEC.
  Future<void> confirmReady() async {
    final order = created;
    if (order == null || readyPending) return;
    readyPending = true;
    _notify();
    final gen = _generation;
    try {
      final v = await _api.confirmReady(order.order.id);
      if (_disposed || gen != _generation) return;
      _applyView(v);
    } catch (_) {
      // Lần poll sau vẫn đưa khách sang đúng màn.
    } finally {
      if (!_disposed && gen == _generation) {
        readyPending = false;
        _notify();
      }
    }
  }

  /// FR-ORD-33: hủy đơn ở máy chủ rồi mới đóng. Cổng báo tiền đã/đang về → ở lại màn QR; lỗi khác →
  /// vẫn đóng (khách đã quyết rời đi; tiền nếu vẫn tới sẽ vào danh sách hoàn tiền).
  Future<void> confirmCancel() async {
    final order = created;
    if (order == null) {
      exit();
      return;
    }
    cancelPending = true;
    cancelError = null;
    _notify();
    try {
      await _api.cancelOrder(order.order.id);
      if (_disposed) return;
      exit();
    } catch (e) {
      if (_disposed) return;
      cancelPending = false;
      cancelError = e;
      if (isNotCancellable(e)) {
        confirmingCancel = false;
        _notify();
      } else {
        exit();
      }
    }
  }

  // --- Bên trong ---

  /// Tạo đơn một lần khi khách đã bấm thanh toán. Lỗi thì DỪNG — không tự gọi lại ngay (lỗi như
  /// MACHINE_BUSY sẽ lặp, dội 409 vào máy chủ); máy bận thì thử lại sau [KioskConfig.busyRetry].
  void _maybeCreate() {
    final it = _item;
    if (it == null ||
        !paymentOpen ||
        created != null ||
        _createPending ||
        createError != null) {
      return;
    }
    _createPending = true;
    final gen = _generation;
    _api
        .createOrder(
          slotId: it.slotId,
          kioskSessionId: _session.kioskSessionId,
          idempotencyKey: _idempotencyKey,
        )
        .then(
          (result) {
            if (_disposed || gen != _generation) return;
            _createPending = false;
            _createUncertain = false;
            _uncertainSlotId = null;
            created = result;
            _lastContact = _clock();
            _session.activeOrder = ActiveOrder(
              id: result.order.id,
              paymentReference: result.order.paymentReference,
            );
            unawaited(_pending.remember(result.order.id));
            _startPolling();
            _notify();
          },
          onError: (Object e) {
            if (_disposed || gen != _generation) return;
            _createPending = false;
            createError = e;
            _createUncertain = _isLostResponse(e);
            _uncertainSlotId = _createUncertain ? it.slotId : null;
            if (_createUncertain) {
              // Tự hỏi lại bằng đúng khóa cũ: mạng về là lấy được đơn (hoặc tạo lần đầu) mà khách
              // không phải bấm "Thử lại".
              _lostCreateRetryTimer?.cancel();
              _lostCreateRetryTimer = Timer(
                KioskConfig.connectionLostAfter,
                retryCreate,
              );
            } else if (isMachineBusy(e)) {
              _busyRetryTimer?.cancel();
              _busyRetryTimer = Timer(KioskConfig.busyRetry, retryCreate);
            }
            _notify();
          },
        );
  }

  /// Không có câu trả lời từ máy chủ — khác với máy chủ trả lời từ chối (4xx).
  static bool _isLostResponse(Object e) =>
      e is! ApiRequestError || e.status == 0 || e.status >= 500;

  /// Khách rời màn khi lời tạo đơn chưa rõ kết quả: gửi lại đúng khóa để lấy đơn (nếu máy chủ đã tạo)
  /// rồi hủy, để đơn mồ côi không giữ máy ở MACHINE_BUSY tới hết ORDER_PAYMENT_TTL_SEC. Nếu lời đầu
  /// chưa tới máy chủ thì lần gửi này tạo đơn mới và hủy ngay — đổi một đơn hủy lấy máy không bị chặn.
  void _releaseUncertainCreate() {
    final slotId = _uncertainSlotId;
    if (!_createUncertain || created != null || slotId == null) return;
    _createUncertain = false;
    _uncertainSlotId = null;
    final api = _api;
    api
        .createOrder(
          slotId: slotId,
          kioskSessionId: _session.kioskSessionId,
          idempotencyKey: _idempotencyKey,
        )
        .then((orphan) => api.cancelOrder(orphan.order.id))
        .catchError((_) {});
  }

  void _startPolling() {
    _pollTimer?.cancel();
    unawaited(_poll());
    _pollTimer = Timer.periodic(KioskConfig.orderStatusPoll, (_) => _poll());
  }

  Future<void> _poll() async {
    final order = created;
    if (order == null) return;
    // Đơn đã kết thúc thì ngừng — trừ khi màn thanh toán còn mở và đơn EXPIRED: khách có thể đã quét
    // trước khi hết hạn, tiền về sau thì đơn sang REFUND_PENDING (FR-ORD-16 AC3).
    final status = view?.status;
    final followLate = _paying && status == 'EXPIRED';
    if (status != null && _isSettledStatus(status) && !followLate) {
      _pollTimer?.cancel();
      return;
    }
    final gen = _generation;
    try {
      final v = await _api.getOrderStatus(order.order.id);
      if (_disposed || gen != _generation) return;
      _applyView(v);
    } catch (_) {
      // Lần poll sau thử lại.
    }
  }

  static bool _isSettledStatus(String s) => const {
    'DISPENSED',
    'FORFEITED',
    'EXPIRED',
    'FAILED',
    'REFUND_PENDING',
    'REFUNDED',
  }.contains(s);

  void _applyView(OrderStatusView v) {
    view = v;
    _lastContact = _clock();
    // Đếm lại cả khi đơn PAID thôi chờ khách xác nhận (FR-ORD-43): khách vừa chạm "Tôi đã sẵn sàng"
    // thì thấy "đang chuẩn bị", không phải "chờ lượt".
    final key = '${v.status}${v.readyDeadline != null ? ':ready' : ''}';
    if (key != _prevStatus) {
      _prevStatus = key;
      _paidSince = v.status == 'PAID' ? _now : null;
    }
    // Ghi nhớ đơn chỉ trong lúc còn chờ thanh toán — đã trả tiền hay đã kết thúc thì không hủy nữa.
    if (phase != CheckoutPhase.paying) unawaited(_pending.forget());
    _afterStateChange();
    _notify();
    _resolveAbandoned();
  }

  /// Mạng về sau màn sự cố (xem [_abandoned]): đơn còn chờ thanh toán thì hủy rồi về màn chờ; máy chủ
  /// đã cho hết hạn thì về ngay; khách đã trả tiền trong lúc mất mạng thì đi tiếp luồng xịt.
  void _resolveAbandoned() {
    final order = created;
    if (!_abandoned || order == null) return;
    final p = phase;
    if (p == CheckoutPhase.expired) {
      exit(ExitTarget.home);
      return;
    }
    if (p != CheckoutPhase.paying) {
      _abandoned = false;
      _notify();
      return;
    }
    if (_abandonCancelPending || _abandonRefused) return;
    _abandonCancelPending = true;
    final gen = _generation;
    _api
        .cancelOrder(order.order.id)
        .then(
          (_) {
            if (_disposed || gen != _generation) return;
            exit(ExitTarget.home);
          },
          onError: (Object e) {
            if (_disposed || gen != _generation) return;
            _abandonCancelPending = false;
            // Lỗi mạng thì lần hỏi kế thử hủy lại.
            if (isNotCancellable(e)) _abandonRefused = true;
          },
        );
  }

  void _tick() {
    _now = _clock();
    _afterStateChange();
    _notify();
  }

  void _afterStateChange() {
    final order = created;
    if (order != null && connectionLost && phase == CheckoutPhase.paying) {
      _abandoned = true;
    }
    // Mã hết hạn mà máy chủ chưa báo: hủy đơn một lần (FR-ORD-16, 33).
    if (order != null &&
        paymentOpen &&
        phase == CheckoutPhase.paying &&
        (qrSecondsLeft ?? 1) <= 0 &&
        !_timeoutCancelled) {
      _timeoutCancelled = true;
      _api.cancelOrder(order.order.id).catchError((_) {});
    }
    // FR-ORD-26 AC3: hiện kết quả rồi về màn chờ sau KIOSK_IDLE_TIMEOUT_SEC; đổi pha thì đếm lại
    // (tiền về muộn đưa màn "hết hạn" sang màn hoàn tiền — khách cần đủ thời gian quét QR khiếu nại).
    final p = phase;
    if (_settled) {
      if (_settledPhase != p) {
        _settledPhase = p;
        _settledTimer?.cancel();
        _settledTimer = Timer(
          KioskConfig.idleTimeout,
          () => exit(ExitTarget.home),
        );
      }
    } else if (_settledPhase != null) {
      _settledPhase = null;
      _settledTimer?.cancel();
    }
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _ticker.cancel();
    _pollTimer?.cancel();
    _busyRetryTimer?.cancel();
    _lostCreateRetryTimer?.cancel();
    _settledTimer?.cancel();
    super.dispose();
  }
}
