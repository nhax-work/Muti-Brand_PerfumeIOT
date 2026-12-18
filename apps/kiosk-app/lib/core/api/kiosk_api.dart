import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import '../config.dart';
import 'api_error.dart';
import 'models.dart';

/// Client API duy nhất của kiosk. Endpoint `/kiosk/*` không dùng token người dùng
/// (`security: []` trong openapi.yaml) — máy được nhận diện bằng số serial.
class KioskApi {
  KioskApi(this._config, {http.Client? client})
    : _http = client ?? http.Client();

  final KioskConfig _config;
  final http.Client _http;

  /// Quá thời gian này thì coi như mất mạng (status 0).
  static const _timeout = KioskConfig.requestTimeout;

  Uri _uri(String path) {
    final base = _config.apiBaseUrl.endsWith('/')
        ? _config.apiBaseUrl.substring(0, _config.apiBaseUrl.length - 1)
        : _config.apiBaseUrl;
    return Uri.parse('$base$path');
  }

  Future<dynamic> _send(
    String method,
    String path, {
    Object? body,
    Map<String, String>? headers,
  }) async {
    final request = http.Request(method, _uri(path))
      ..headers.addAll({
        'Accept': 'application/json',
        if (body != null) 'Content-Type': 'application/json',
        ...?headers,
      });
    if (body != null) request.body = jsonEncode(body);

    http.Response response;
    try {
      // Hạn tính cho cả phần thân: mạng rớt giữa chừng thì phần thân không bao giờ tới, và lời gọi
      // treo sẽ chặn luôn vòng hỏi danh mục (CatalogController chỉ cho một lời gọi mỗi lúc).
      response = await _http
          .send(request)
          .then(http.Response.fromStream)
          .timeout(_timeout);
    } on Exception {
      throw const ApiRequestError(0);
    }

    final text = utf8.decode(response.bodyBytes);
    final decoded = text.isEmpty ? null : _tryDecode(text);
    if (response.statusCode < 200 || response.statusCode >= 300) {
      if (decoded is Map<String, dynamic> &&
          decoded['code'] is String &&
          decoded['message'] is String) {
        throw ApiRequestError(
          response.statusCode,
          code: decoded['code'] as String,
          message: decoded['message'] as String,
          details: decoded['details'] as Map<String, dynamic>?,
        );
      }
      throw ApiRequestError(response.statusCode);
    }
    return decoded;
  }

  static Object? _tryDecode(String text) {
    try {
      return jsonDecode(text);
    } on FormatException {
      return null;
    }
  }

  /// FR-ORD-01: danh mục của máy này.
  Future<KioskCatalog> getCatalog() async {
    final serial = Uri.encodeComponent(_config.machineSerial);
    final json = await _send('GET', '/kiosk/machines/$serial/catalog');
    return KioskCatalog.fromJson(json as Map<String, dynamic>);
  }

  /// FR-ORD-04..09: tạo đơn và nhận mã thanh toán. Cùng [idempotencyKey] thì máy chủ trả lại đơn cũ.
  Future<OrderCreated> createOrder({
    required String slotId,
    required String kioskSessionId,
    required String idempotencyKey,
  }) async {
    final json = await _send(
      'POST',
      '/kiosk/orders',
      headers: {'Idempotency-Key': idempotencyKey},
      body: {
        'machineSerial': _config.machineSerial,
        'slotId': slotId,
        'kioskSessionId': kioskSessionId,
      },
    );
    return OrderCreated.fromJson(json as Map<String, dynamic>);
  }

  /// FR-ORD-33: hủy đơn đang chờ thanh toán.
  Future<void> cancelOrder(String orderId) async {
    await _send(
      'POST',
      '/kiosk/orders/${Uri.encodeComponent(orderId)}/cancel',
      body: {'machineSerial': _config.machineSerial},
    );
  }

  /// FR-ORD-43 (ADR-0062 mục 4): khách chạm "Tôi đã sẵn sàng" — máy chủ mới tạo lệnh, nút sáng. Gọi
  /// muộn hay gọi lại đều trả trạng thái hiện tại, không lỗi.
  Future<OrderStatusView> confirmReady(String orderId) async {
    final json = await _send(
      'POST',
      '/kiosk/orders/${Uri.encodeComponent(orderId)}/ready',
      body: {'machineSerial': _config.machineSerial},
    );
    return OrderStatusView.fromJson(json as Map<String, dynamic>);
  }

  /// FR-ORD-11: trạng thái đơn.
  Future<OrderStatusView> getOrderStatus(String orderId) async {
    final json = await _send(
      'GET',
      '/kiosk/orders/${Uri.encodeComponent(orderId)}/status',
    );
    return OrderStatusView.fromJson(json as Map<String, dynamic>);
  }

  /// FR-RPT-06: ghi nhận tương tác — không chặn giao diện, lỗi thì bỏ qua.
  void recordInteraction({
    required String eventType,
    required String slotId,
    required String kioskSessionId,
    required String eventId,
  }) {
    unawaited(
      _send(
        'POST',
        '/kiosk/interactions',
        body: {
          'events': [
            {
              'eventId': eventId,
              'eventType': eventType,
              'slotId': slotId,
              'kioskSessionId': kioskSessionId,
              'occurredAt': DateTime.now().toUtc().toIso8601String(),
            },
          ],
        },
      ).catchError((_) => null),
    );
  }
}
