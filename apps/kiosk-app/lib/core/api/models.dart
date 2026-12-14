/// Model Dart viết tay theo `spec/contracts/openapi.yaml` — chỉ các schema mà endpoint `/kiosk/*`
/// trả về (ADR-0033). Đổi contract thì sửa ở đây cho khớp.
library;

/// `KioskCatalog` — danh mục của một máy (FR-ORD-01).
class KioskCatalog {
  const KioskCatalog({
    required this.machineSerial,
    required this.machineStatus,
    required this.operatingMode,
    required this.items,
    this.doors = const [],
    this.mqttSignal,
  });

  factory KioskCatalog.fromJson(Map<String, dynamic> json) => KioskCatalog(
    machineSerial: json['machineSerial'] as String,
    machineStatus: json['machineStatus'] as String,
    operatingMode: json['operatingMode'] as String,
    doors: ((json['doors'] as List<dynamic>?) ?? const [])
        .map((e) => KioskDoorState.fromJson(e as Map<String, dynamic>))
        .toList(),
    mqttSignal: json['mqttSignal'] == null
        ? null
        : KioskMqttSignal.fromJson(json['mqttSignal'] as Map<String, dynamic>),
    items: (json['items'] as List<dynamic>)
        .map((e) => KioskCatalogItem.fromJson(e as Map<String, dynamic>))
        .toList(),
  );

  final String machineSerial;

  /// `MachineConnectionStatus`: ONLINE | UNSTABLE | OFFLINE.
  final String machineStatus;

  /// `MachineOperatingMode`: NORMAL | MAINTENANCE | …
  final String operatingMode;
  final List<KioskCatalogItem> items;
  final List<KioskDoorState> doors;
  final KioskMqttSignal? mqttSignal;
}

class KioskDoorState {
  const KioskDoorState({
    required this.doorNumber,
    required this.status,
    this.measuredAt,
  });
  factory KioskDoorState.fromJson(Map<String, dynamic> json) => KioskDoorState(
    doorNumber: json['doorNumber'] as int,
    status: const {'OPEN', 'CLOSED', 'UNKNOWN'}.contains(json['status'])
        ? json['status'] as String
        : 'UNKNOWN',
    measuredAt: json['measuredAt'] as String?,
  );
  final int doorNumber;
  final String status;
  final String? measuredAt;
}

class KioskMqttSignal {
  const KioskMqttSignal({
    this.lastHeartbeatAt,
    this.powerStatus,
    this.loadPowerEnabled,
    this.driverHealthy,
    this.slots = const [],
  });

  factory KioskMqttSignal.fromJson(Map<String, dynamic> json) => KioskMqttSignal(
    lastHeartbeatAt: json['lastHeartbeatAt'] as String?,
    powerStatus: json['powerStatus'] as String?,
    loadPowerEnabled: json['loadPowerEnabled'] as bool?,
    driverHealthy: json['driverHealthy'] as bool?,
    slots: ((json['slots'] as List<dynamic>?) ?? const [])
        .map((e) => KioskMqttSlotSignal.fromJson(e as Map<String, dynamic>))
        .toList(),
  );

  final String? lastHeartbeatAt;
  final String? powerStatus;
  final bool? loadPowerEnabled;
  final bool? driverHealthy;
  final List<KioskMqttSlotSignal> slots;
}

class KioskMqttSlotSignal {
  const KioskMqttSlotSignal({
    required this.slotNumber,
    this.actuatorStatus,
    this.valveActive,
    this.pumpActive,
    this.bottlePresent,
  });

  factory KioskMqttSlotSignal.fromJson(Map<String, dynamic> json) =>
      KioskMqttSlotSignal(
        slotNumber: json['slotNumber'] as int,
        actuatorStatus: json['actuatorStatus'] as String?,
        valveActive: json['valveActive'] as bool?,
        pumpActive: json['pumpActive'] as bool?,
        bottlePresent: json['bottlePresent'] as bool?,
      );

  final int slotNumber;
  final String? actuatorStatus;
  final bool? valveActive;
  final bool? pumpActive;
  final bool? bottlePresent;
}

/// `KioskCatalogItem` — slot không khả dụng không kèm thương hiệu hay sản phẩm (BR-012).
class KioskCatalogItem {
  const KioskCatalogItem({
    required this.slotId,
    required this.slotNumber,
    required this.available,
    this.brandName,
    this.product,
    this.pricePerSpray,
    required this.currency,
  });

  factory KioskCatalogItem.fromJson(Map<String, dynamic> json) =>
      KioskCatalogItem(
        slotId: json['slotId'] as String,
        slotNumber: json['slotNumber'] as int,
        available: json['available'] as bool,
        brandName: json['brandName'] as String?,
        product: json['product'] == null
            ? null
            : KioskProduct.fromJson(json['product'] as Map<String, dynamic>),
        pricePerSpray: json['pricePerSpray'] as String?,
        currency: json['currency'] as String,
      );

  final String slotId;

  /// Cũng là số nút có đèn trên máy (ADR-0007).
  final int slotNumber;
  final bool available;
  final String? brandName;
  final KioskProduct? product;

  /// Chuỗi thập phân (`Money`, NFR-DAT-02).
  final String? pricePerSpray;
  final String currency;
}

/// `KioskProduct`.
class KioskProduct {
  const KioskProduct({
    required this.id,
    required this.name,
    this.description,
    this.imageUrl,
    this.fragranceNotes,
    this.allergenCodes = const [],
    this.otherAllergens,
  });

  factory KioskProduct.fromJson(Map<String, dynamic> json) => KioskProduct(
    id: json['id'] as String,
    name: json['name'] as String,
    description: json['description'] as String?,
    imageUrl: json['imageUrl'] as String?,
    fragranceNotes: json['fragranceNotes'] as Map<String, dynamic>?,
    allergenCodes: [
      for (final code in json['allergenCodes'] as List? ?? const [])
        code as String,
    ],
    otherAllergens: json['otherAllergens'] as String?,
  );

  final String id;
  final String name;
  final String? description;
  final String? imageUrl;

  /// Tầng hương do thương hiệu nhập: `{top, heart, base}`, mỗi tầng là mảng hoặc chuỗi.
  final Map<String, dynamic>? fragranceNotes;

  /// Mã chất dễ gây dị ứng đã khai; tên lấy ở vùng `allergen` của catalog chữ. Cùng
  /// [otherAllergens] trống nghĩa là chưa khai, không phải là không có (FR-PRD-07).
  final List<String> allergenCodes;
  final String? otherAllergens;
}

/// Phần của `Order` mà kiosk dùng.
class KioskOrder {
  const KioskOrder({
    required this.id,
    required this.paymentReference,
    required this.amount,
    required this.currency,
    required this.expiresAt,
  });

  factory KioskOrder.fromJson(Map<String, dynamic> json) => KioskOrder(
    id: json['id'] as String,
    paymentReference: json['paymentReference'] as String,
    amount: json['amount'] as String,
    currency: json['currency'] as String,
    expiresAt: json['expiresAt'] as String,
  );

  final String id;
  final String paymentReference;
  final String amount;
  final String currency;

  /// createdAt + ORDER_PAYMENT_TTL_SEC (FR-ORD-09), ISO 8601.
  final String expiresAt;
}

/// `OrderCreated` — đơn mới kèm payload mã QR (FR-ORD-08).
class OrderCreated {
  const OrderCreated({required this.order, required this.qrPayload});

  factory OrderCreated.fromJson(Map<String, dynamic> json) => OrderCreated(
    order: KioskOrder.fromJson(json['order'] as Map<String, dynamic>),
    qrPayload: json['qrPayload'] as String,
  );

  final KioskOrder order;
  final String qrPayload;
}

/// `OrderStatusView` — kiosk poll trạng thái đơn (FR-ORD-11).
class OrderStatusView {
  const OrderStatusView({
    required this.orderId,
    required this.status,
    this.dispenseStatus,
    this.failureCode,
    this.slotNumber,
    this.pressDeadline,
    this.supportReference,
    this.claimToken,
  });

  factory OrderStatusView.fromJson(Map<String, dynamic> json) =>
      OrderStatusView(
        orderId: json['orderId'] as String,
        status: json['status'] as String,
        dispenseStatus: json['dispenseStatus'] as String?,
        failureCode: json['failureCode'] as String?,
        slotNumber: json['slotNumber'] as int?,
        pressDeadline: json['pressDeadline'] as String?,
        supportReference: json['supportReference'] as String?,
        claimToken: json['claimToken'] as String?,
      );

  final String orderId;

  /// `OrderStatus` (FR-ORD-10).
  final String status;

  /// `CommandStatus` của lệnh xịt; `null` khi chưa có lệnh.
  final String? dispenseStatus;
  final String? failureCode;
  final int? slotNumber;

  /// acknowledgedAt + DISPENSE_PRESS_WINDOW_SEC (FR-ORD-26); `null` khi đèn chưa sáng.
  final String? pressDeadline;

  /// FR-ORD-21.
  final String? supportReference;

  /// FR-ORD-28: mã khiếu nại dùng một lần; `null` ở mọi trường hợp không khiếu nại được.
  final String? claimToken;
}
