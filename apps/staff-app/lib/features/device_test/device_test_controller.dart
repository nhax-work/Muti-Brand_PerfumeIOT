import 'dart:async';
import 'package:flutter/foundation.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_exception.dart';

typedef TestJson = Map<String, dynamic>;

/// Giây ở UI → ms; chỉ lấy chữ số thập phân đầu tiên, không làm tròn tăng thời gian.
int? testSeconds(String text, {required int maxMs, int minMs = 1}) {
  final value = text.trim().replaceAll(',', '.');
  if (!RegExp(r'^\d+(?:\.\d*)?$').hasMatch(value)) return null;
  final normalized = value.replaceFirstMapped(
    RegExp(r'(\.\d)\d+'),
    (m) => m[1]!,
  );
  final seconds = double.tryParse(normalized);
  if (seconds == null || !seconds.isFinite) return null;
  final ms = (seconds * 1000).round();
  return ms >= minMs && ms <= maxMs ? ms : null;
}

/// Chỉ dùng API phiên TEST hiện có; không giữ MQTT credential trên điện thoại.
class DeviceTestController extends ChangeNotifier {
  DeviceTestController({
    required this.api,
    required this.machineId,
    required this.hasPermission,
    this.contextKind = 'MACHINE',
    this.contextId,
    this.autoPoll = true,
    DateTime Function()? now,
  }) : _now = now ?? DateTime.now;

  final ApiClient api;
  final String machineId;
  final bool hasPermission;
  final String contextKind;
  final String? contextId;
  final bool autoPoll;
  final DateTime Function() _now;
  static const timeout = Duration(seconds: 8);
  static const liveStatuses = {'PREPARING', 'STARTING', 'ACTIVE', 'STOPPING'};
  TestJson? view;
  List<TestJson> slots = [];
  String? error;
  bool loading = true;
  bool sending = false;
  bool interrupted = false;
  bool _foreground = true;
  bool _disposed = false;
  bool _polling = false;
  bool _renewing = false;
  bool _opening = false;
  DateTime? _lastRead;
  Timer? _pollTimer;
  Timer? _renewTimer;
  Future<void>? _endRequest;
  final Set<String> _stopSent = {};
  String get path => '/machines/$machineId/test-session';
  TestJson? get session => view?['session'] as TestJson?;
  TestJson? get device => session?['device'] as TestJson?;
  String? get sessionId => session?['id'] as String?;
  bool get live => liveStatuses.contains(session?['status']);
  bool get owner => session?['isOwner'] == true;
  bool get fresh =>
      _foreground &&
      error == null &&
      _lastRead != null &&
      _now().difference(_lastRead!) < const Duration(seconds: 6);
  bool get pending => (session?['commands'] as List? ?? []).any(
    (item) => item['status'] == 'QUEUED' || item['status'] == 'SENT',
  );
  bool get busy =>
      device?['pumpRunning'] == true ||
      device?['continuousRunning'] == true ||
      device?['repeatActive'] == true ||
      device?['cycleState'] == 'WAITING' ||
      device?['cycleState'] == 'RUNNING';
  bool get canStart =>
      hasPermission &&
      fresh &&
      !sending &&
      !_opening &&
      view?['canStart'] == true;
  bool get canStop => hasPermission && live && view?['canStop'] == true;
  bool get canControl {
    final lease = DateTime.tryParse(session?['leaseUntil'] as String? ?? '');
    return hasPermission &&
        fresh &&
        !interrupted &&
        !sending &&
        !pending &&
        !busy &&
        owner &&
        session?['status'] == 'ACTIVE' &&
        device?['testMode'] == true &&
        device?['driverHealthy'] == true &&
        lease != null &&
        lease.isAfter(_now());
  }

  List<TestJson> get allowedSlots => slots
      .where(
        (slot) =>
            slot['slotNumber'] is int &&
            slot['slotNumber'] >= 1 &&
            slot['slotNumber'] <= 5 &&
            slot['status'] != 'DISABLED' &&
            (session?['restrictedSlot'] == null ||
                slot['slotNumber'] == session?['restrictedSlot']),
      )
      .toList();

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  String _message(Object e) => e is ApiException
      ? e.message
      : 'Không nhận được phản hồi. Đã ngừng gia hạn TEST; tải sẽ dừng theo lease.';

  Future<void> initialize() async {
    _pollTimer?.cancel();
    _renewTimer?.cancel();
    try {
      final data =
          await api.get('/machines/$machineId/slots').timeout(timeout) as List;
      if (_disposed) return;
      slots = data.map((item) => TestJson.from(item as Map)).toList();
      await refresh();
    } catch (e) {
      error = _message(e);
    } finally {
      loading = false;
      _notify();
    }
    if (_disposed || !autoPoll) return;
    _pollTimer = Timer.periodic(const Duration(seconds: 2), (_) {
      unawaited(refresh());
    });
    _renewTimer = Timer.periodic(const Duration(seconds: 10), (_) {
      unawaited(renew());
    });
  }

  Future<void> refresh() async {
    if (_disposed || !_foreground || _polling) return;
    _polling = true;
    try {
      final data = TestJson.from(await api.get(path).timeout(timeout) as Map);
      if (_disposed) return;
      view = data;
      _lastRead = _now();
      error = null;
    } catch (e) {
      if (_disposed) return;
      error = _message(e);
      interrupted = true;
      _stopOwner();
    } finally {
      _polling = false;
      _notify();
    }
  }

  Future<void> open(String reauthToken, {String reason = ''}) async {
    if (!canStart) return;
    _opening = true;
    sending = true;
    interrupted = false;
    _notify();
    try {
      final result = TestJson.from(
        await api
                .post(
                  path,
                  body: {
                    'contextKind': contextKind,
                    if (contextId != null) 'contextId': contextId,
                    if (reason.trim().isNotEmpty) 'reason': reason.trim(),
                  },
                  reauthToken: reauthToken,
                )
                .timeout(timeout)
            as Map,
      );
      // Phản hồi đến sau khi rời màn hình không được để phiên mới chạy nền.
      if (_disposed || !_foreground || interrupted) {
        await _endId(result['id'] as String);
        return;
      }
      view = {...?view, 'session': result, 'canStart': false, 'canStop': true};
      await refresh();
    } catch (e) {
      error = _message(e);
      interrupted = true;
      _stopOwner();
    } finally {
      _opening = false;
      sending = false;
      _notify();
    }
  }

  Future<void> command(
    String action, {
    int? slot,
    int? durationMs,
    int? runForMs,
  }) async {
    final stopping = action == 'STOP';
    if (stopping ? !canStop : !canControl) return;
    if (!stopping && !allowedSlots.any((s) => s['slotNumber'] == slot)) return;
    final id = sessionId!;
    sending = true;
    _notify();
    try {
      final result = TestJson.from(
        await api
                .post(
                  '$path/$id/commands',
                  body: {
                    'action': action,
                    if (!stopping && slot != null) 'slot': slot,
                    'durationMs': ?durationMs,
                    'runForMs': ?runForMs,
                  },
                )
                .timeout(timeout)
            as Map,
      );
      if (_disposed) return;
      view = {...?view, 'session': result};
      error = null;
      // Không tự phát lại lệnh tải nếu phản hồi bị mất.
      await refresh();
    } catch (e) {
      if (_disposed) return;
      error = _message(e);
      if (e is! ApiException ||
          e.statusCode == 0 ||
          e.statusCode >= 500 ||
          e.statusCode == 408) {
        interrupted = true;
        _stopOwner();
      }
    } finally {
      sending = false;
      _notify();
    }
  }

  /// Xịt đúng một lượt. [durationMs] null: ESP dùng thời gian đã cấu hình của slot.
  ///
  /// Lệnh SPRAY không mang thời gian, nên lượt có thời gian riêng đi qua REPEAT: giới hạn tổng dài hơn
  /// lượt xịt nhưng ngắn hơn khoảng nghỉ 500 ms của firmware, ESP dừng trước khi tới lượt thứ hai.
  static const singleSprayMarginMs = 250;
  Future<void> spray({required int slot, int? durationMs}) => durationMs == null
      ? command('SPRAY', slot: slot)
      : command(
          'REPEAT',
          slot: slot,
          durationMs: durationMs,
          runForMs: durationMs + singleSprayMarginMs,
        );

  Future<void> renew() async {
    if (_disposed ||
        !_foreground ||
        interrupted ||
        _renewing ||
        !owner ||
        !live ||
        !fresh ||
        !hasPermission) {
      return;
    }
    _renewing = true;
    try {
      await api.post('$path/$sessionId/keepalive').timeout(timeout);
    } catch (e) {
      error = _message(e);
      interrupted = true;
      _stopOwner();
      _notify();
    } finally {
      _renewing = false;
    }
  }

  Future<void> _endId(String id) async {
    if (!_stopSent.add(id)) return;
    try {
      await api.post('$path/$id/stop').timeout(timeout);
    } catch (_) {
      _stopSent.remove(id);
      rethrow;
    }
  }

  Future<void> _stopLoads(String id) async {
    await api
        .post('$path/$id/commands', body: {'action': 'STOP'})
        .timeout(timeout);
  }

  void _stopOwner() {
    if (owner && live && hasPermission && sessionId != null) {
      unawaited(_stopLoads(sessionId!).catchError((Object _) {}));
    }
  }

  bool get paused =>
      session?['status'] == 'ACTIVE' &&
      (interrupted ||
          !(DateTime.tryParse(
                session?['leaseUntil'] as String? ?? '',
              )?.isAfter(_now()) ??
              false));

  Future<void> resume() async {
    if (!owner || !live || !hasPermission || !fresh || !_foreground) return;
    try {
      await api.post('$path/$sessionId/keepalive').timeout(timeout);
      interrupted = false;
      await refresh();
    } catch (e) {
      error = _message(e);
      interrupted = true;
      _notify();
    }
  }

  Future<void> end() async {
    interrupted = true;
    _notify();
    if (!canStop || sessionId == null) return;
    try {
      _endRequest ??= _endId(sessionId!);
      await _endRequest;
      await refresh();
    } catch (e) {
      error = _message(e);
      _notify();
    } finally {
      _endRequest = null;
    }
  }

  void setForeground(bool active) {
    if (_disposed || _foreground == active) return;
    _foreground = active;
    if (!active) {
      interrupted = true;
      _stopOwner();
    } else {
      unawaited(refresh());
    }
    _notify();
  }

  @override
  void dispose() {
    _disposed = true;
    interrupted = true;
    _pollTimer?.cancel();
    _renewTimer?.cancel();
    _stopOwner();
    super.dispose();
  }
}
