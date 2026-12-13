import 'dart:async';
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:scentstation_staff/features/device_test/device_test_controller.dart';
import 'support/device_test_backend.dart';

void main() {
  DeviceTestController make(
    TestBackend backend, {
    bool permission = true,
    String context = 'MACHINE',
    String? contextId,
  }) => DeviceTestController(
    api: backend.api(),
    machineId: 'm1',
    hasPermission: permission,
    autoPoll: false,
    contextKind: context,
    contextId: contextId,
  );
  test('đổi giây sang ms đúng giới hạn, dấu phẩy và NULL theo slot', () {
    for (final text in ['', '0', '-1', 'NaN', 'Infinity', '0.0001', '3.5']) {
      expect(testSeconds(text, maxMs: 3499), isNull);
    }
    expect(testSeconds('0,1', maxMs: 3499), 100);
    expect(testSeconds('3.499', maxMs: 3499), 3400);
    expect(testSeconds('60', maxMs: 60000), 60000);
    expect(testSeconds('60.001', maxMs: 60000), 60000);
    expect(testSeconds('1.19', maxMs: 60000), 1100);
    expect(testSeconds('1.000', maxMs: 60000), 1000);
  });
  test(
    'lease hết vẫn giữ phiên TEST, tiếp tục điều khiển không tự gửi lệnh bơm',
    () async {
      final b = TestBackend();
      b.session['leaseUntil'] = '2000-01-01T00:00:00Z';
      final c = make(b);
      await c.initialize();
      expect(c.live, isTrue);
      expect(c.paused, isTrue);
      expect(c.canControl, isFalse);
      await c.resume();
      expect(c.canControl, isTrue);
      expect(c.paused, isFalse);
      expect(b.commands, isEmpty);
      expect(b.stops, isEmpty);
      await c.end();
      expect(b.stops, hasLength(1));
      expect(c.live, isFalse);
      c.dispose();
    },
  );
  test(
    'gửi đủ các thao tác qua API, cửa mở vẫn TEST được và STOP không mang slot',
    () async {
      final b = TestBackend();
      final c = make(b);
      await c.initialize();
      expect(c.canControl, isTrue);
      for (final action in [
        'SPRAY',
        'BUTTON',
        'LIGHT',
        'REPEAT',
        'PRIME',
        'CONTINUOUS',
      ]) {
        await c.command(
          action,
          slot: 2,
          durationMs: action == 'PRIME'
              ? 60000
              : action == 'LIGHT'
              ? 1000
              : action == 'REPEAT'
              ? 250
              : null,
          runForMs: action == 'REPEAT' ? 0 : null,
        );
      }
      await c.command('STOP');
      expect(
        b.commands.map((r) => (jsonDecode(r.body) as Map)['action']).toList(),
        ['SPRAY', 'BUTTON', 'LIGHT', 'REPEAT', 'PRIME', 'CONTINUOUS', 'STOP'],
      );
      expect(jsonDecode(b.commands[3].body), {
        'action': 'REPEAT',
        'slot': 2,
        'durationMs': 250,
        'runForMs': 0,
      });
      expect(jsonDecode(b.commands.last.body), {'action': 'STOP'});
      c.dispose();
    },
  );
  test('phiếu nạp gửi đúng context, có reauth, giới hạn đúng slot', () async {
    final b = TestBackend();
    b.view['session'] = null;
    b.view['canStart'] = true;
    final c = make(b, context: 'REFILL', contextId: 'r1');
    await c.initialize();
    await c.open('reauth', reason: 'Thử sau nạp');
    final request = b.requests.firstWhere(
      (r) => r.method == 'POST' && r.url.path.endsWith('/test-session'),
    );
    expect(request.headers['X-Reauth-Token'], 'reauth');
    expect(jsonDecode(request.body), {
      'contextKind': 'REFILL',
      'contextId': 'r1',
      'reason': 'Thử sau nạp',
    });
    b.session['restrictedSlot'] = 2;
    await c.refresh();
    expect(c.allowedSlots.map((s) => s['slotNumber']).toList(), [2]);
    await c.command('SPRAY', slot: 1);
    expect(b.commands, isEmpty);
    c.dispose();
  });
  test(
    'không điều khiển phiên người khác nhưng vẫn được dừng, không tự kết thúc khi chỉ xem',
    () async {
      final b = TestBackend(owner: false);
      final c = make(b);
      await c.initialize();
      await c.command('SPRAY', slot: 1);
      expect(b.commands, isEmpty);
      await c.command('STOP');
      expect(b.commands, hasLength(1));
      c.dispose();
      await Future<void>.delayed(Duration.zero);
      expect(b.stops, isEmpty);
    },
  );
  test(
    'thiếu quyền, driver lỗi, chờ nút, đang chạy hoặc lệnh chờ đều chặn thao tác mới',
    () async {
      final b = TestBackend();
      final noPermission = make(b, permission: false);
      await noPermission.initialize();
      await noPermission.command('SPRAY', slot: 1);
      expect(b.commands, isEmpty);
      noPermission.dispose();
      final c = make(b);
      await c.initialize();
      for (final state in ['WAITING', 'RUNNING']) {
        b.device['cycleState'] = state;
        await c.refresh();
        expect(c.canControl, isFalse);
      }
      b.device['cycleState'] = 'OFF';
      b.device['driverHealthy'] = false;
      await c.refresh();
      expect(c.canControl, isFalse);
      b.device['driverHealthy'] = true;
      b.session['commands'] = [
        {'status': 'SENT'},
      ];
      await c.refresh();
      expect(c.canControl, isFalse);
      await c.command('STOP');
      expect(b.commands, hasLength(1));
      c.dispose();
    },
  );
  test(
    'chuyển nền yêu cầu dừng, ngừng gia hạn và không tự tiếp tục sau resume',
    () async {
      final b = TestBackend();
      final c = make(b);
      await c.initialize();
      await c.renew();
      expect(b.renews, hasLength(1));
      c.setForeground(false);
      await Future<void>.delayed(Duration.zero);
      await c.renew();
      expect(b.stops, isEmpty);
      expect(jsonDecode(b.commands.last.body), {'action': 'STOP'});
      expect(b.renews, hasLength(1));
      c.setForeground(true);
      await c.refresh();
      expect(c.canControl, isFalse);
      c.dispose();
    },
  );
  test(
    'phản hồi lỗi không phát lại lệnh tải; chỉ dừng tải, giữ phiên TEST',
    () async {
      final b = TestBackend();
      final c = make(b);
      await c.initialize();
      b.failCommands = true;
      await c.command('CONTINUOUS', slot: 1);
      await Future<void>.delayed(Duration.zero);
      await c.renew();
      expect(b.commands, hasLength(2));
      expect(jsonDecode(b.commands.last.body), {'action': 'STOP'});
      expect(b.stops, isEmpty);
      expect(b.renews, isEmpty);
      expect(c.interrupted, isTrue);
      c.dispose();
    },
  );
  test(
    'mất phản hồi giám sát cũng yêu cầu dừng và không tiếp tục khi mạng trở lại',
    () async {
      final b = TestBackend();
      final c = make(b);
      await c.initialize();
      b.failView = true;
      await c.refresh();
      await Future<void>.delayed(Duration.zero);
      expect(b.stops, isEmpty);
      expect(jsonDecode(b.commands.last.body), {'action': 'STOP'});
      b.failView = false;
      await c.refresh();
      expect(c.canControl, isFalse);
      await c.resume();
      expect(c.canControl, isTrue);
      expect(b.stops, isEmpty);
      c.dispose();
    },
  );
  test(
    'rời trang khi yêu cầu mở đang chờ: phản hồi mở tới muộn vẫn phải kết thúc phiên',
    () async {
      final b = TestBackend();
      b.view['session'] = null;
      b.view['canStart'] = true;
      final gate = Completer<dynamic>();
      b.delayedOpen = gate.future.then((value) => b.response(value, 202));
      final c = make(b);
      await c.initialize();
      final pending = c.open('reauth');
      c.dispose();
      gate.complete(testSession());
      await pending;
      expect(b.stops, hasLength(1));
    },
  );
}
