import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:scentstation_staff/core/api/api_client.dart';

Map<String, dynamic> testSession({bool owner = true}) => {
  'id': 'session-1',
  'machineId': 'm1',
  'ownerId': 'u1',
  'isOwner': owner,
  'contextKind': 'MACHINE',
  'contextId': null,
  'restrictedSlot': null,
  'status': 'ACTIVE',
  'leaseUntil': '2099-01-01T00:00:00Z',
  'lastDeviceAt': '2026-12-12T06:00:00Z',
  'commands': [],
  'failureReason': null,
  'device': {
    'testMode': true,
    'driverHealthy': true,
    'faultCode': 'NONE',
    'doorOpen': true,
    'pumpRunning': false,
    'continuousRunning': false,
    'repeatActive': false,
    'repeatCompleted': 12,
    'cycleState': 'OFF',
    'cycleSlot': 0,
    'targetMs': 0,
    'remainingMs': 0,
  },
};

class TestBackend {
  TestBackend({bool owner = true}) {
    view['session'] = testSession(owner: owner);
  }
  final Map<String, dynamic> view = {
    'session': null,
    'canStart': false,
    'canStop': true,
  };
  final List<http.Request> requests = [];
  final List<Map<String, dynamic>> slots = [
    {'id': 's1', 'slotNumber': 1, 'status': 'AVAILABLE', 'actuatorRunMs': null},
    {'id': 's2', 'slotNumber': 2, 'status': 'AVAILABLE', 'actuatorRunMs': 275},
  ];
  bool failCommands = false;
  bool failView = false;
  bool canTest = true;
  bool buttonWaits = false;

  /// Số lần tiếp nhận lô hàng trả lỗi trước khi thành công.
  int receiveFailures = 0;
  final Map<String, Object> routes = {};
  Future<http.Response>? delayedOpen;
  Map<String, dynamic> get session => view['session'] as Map<String, dynamic>;
  Map<String, dynamic> get device => session['device'] as Map<String, dynamic>;
  List<http.Request> get commands =>
      requests.where((r) => r.url.path.endsWith('/commands')).toList();
  List<http.Request> get stops =>
      requests.where((r) => r.url.path.endsWith('/stop')).toList();
  List<http.Request> get renews =>
      requests.where((r) => r.url.path.endsWith('/keepalive')).toList();
  http.Response response(Object? data, [int status = 200]) => http.Response(
    jsonEncode(data),
    status,
    headers: {'content-type': 'application/json'},
  );
  late final client = MockClient((request) async {
    requests.add(request);
    final path = request.url.path;
    if (path.endsWith('/receive') && receiveFailures > 0) {
      receiveFailures--;
      return response({'code': 'CONFLICT', 'message': 'Số lô đã có'}, 409);
    }
    for (final route in routes.entries) {
      final parts = route.key.split(' ');
      if (request.method == parts[0] && path.endsWith(parts[1])) {
        return response(route.value);
      }
    }
    if (path.endsWith('/auth/login')) {
      return response({'accessToken': 'access', 'refreshToken': 'refresh'});
    }
    if (path.endsWith('/auth/me')) {
      return response({
        'id': 'u1',
        'email': 'staff@example.test',
        'fullName': 'Nhân viên',
        'brandId': null,
        'roles': ['OPERATIONS_STAFF'],
        'permissions': ['machine.view', if (canTest) 'machine.test'],
      });
    }
    if (path.endsWith('/auth/reauth')) {
      return response({
        'reauthToken': 'reauth',
        'expiresAt': '2099-01-01T00:00:00Z',
      });
    }
    if (path.endsWith('/slots')) return response(slots);
    if (request.method == 'GET' && path.endsWith('/test-session')) {
      return failView
          ? response({'code': 'NETWORK_ERROR', 'message': 'Mất kết nối'}, 503)
          : response(view);
    }
    if (request.method == 'POST' && path.endsWith('/test-session')) {
      if (delayedOpen != null) return delayedOpen!;
      view['session'] = testSession();
      view['canStart'] = false;
      view['canStop'] = true;
      return response(session, 202);
    }
    if (path.endsWith('/commands')) {
      if (failCommands) {
        return response({
          'code': 'SERVER_ERROR',
          'message': 'Phản hồi bị mất',
        }, 503);
      }
      final body = jsonDecode(request.body) as Map;
      if (buttonWaits && body['action'] == 'BUTTON') {
        device['cycleState'] = 'WAITING';
        device['cycleSlot'] = body['slot'];
      }
      if (body['action'] == 'STOP') {
        device['pumpRunning'] = false;
        device['cycleState'] = 'FINISHED';
      }
      return response(session, 202);
    }
    if (path.endsWith('/stop')) {
      if (view['session'] != null) {
        session['status'] = 'ENDED';
        device['testMode'] = false;
      }
      view['canStop'] = false;
      view['canStart'] = true;
      return response(view['session'], 202);
    }
    if (path.endsWith('/keepalive')) {
      session['leaseUntil'] = '2099-01-01T00:00:00Z';
      return response(session);
    }
    return response({});
  });
  ApiClient api() => ApiClient(
    baseUrl: 'https://api.example.test/api/v1',
    getAccessToken: () => 'access',
    onRefreshToken: () async => false,
    httpClient: client,
  );
}
