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
    this.bottles = const [],
    this.diagnostics,
  });

  factory KioskCatalog.fromJson(Map<String, dynamic> json) => KioskCatalog(
    machineSerial: json['machineSerial'] as String,
    machineStatus: json['machineStatus'] as String,
    operatingMode: json['operatingMode'] as String,
    diagnostics: json['diagnostics'] is Map<String, dynamic>
        ? KioskMachineDiagnostics.fromJson(
            json['diagnostics'] as Map<String, dynamic>,
          )
        : null,
    doors: ((json['doors'] as List<dynamic>?) ?? const [])
        .map((e) => KioskDoorState.fromJson(e as Map<String, dynamic>))
        .toList(),
    bottles: ((json['bottles'] as List<dynamic>?) ?? const [])
        .map((e) => KioskBottleState.fromJson(e as Map<String, dynamic>))
        .toList(),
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
  final List<KioskBottleState> bottles;
  final KioskMachineDiagnostics? diagnostics;
}

/// Cùng thông số đã lọc với web; không mang lệnh hoặc thông tin xác thực.
class KioskMachineDiagnostics {
  const KioskMachineDiagnostics({
    required this.observedAt,
    required this.brokerState,
    this.heartbeat,
    this.telemetry,
  });
  factory KioskMachineDiagnostics.fromJson(
    Map<String, dynamic> json,
  ) => KioskMachineDiagnostics(
    observedAt: json['observedAt'] as String? ?? '',
    brokerState: json['brokerState'] as String? ?? 'DISABLED',
    heartbeat: json['heartbeat'] is Map<String, dynamic>
        ? KioskDeviceReport.fromJson(json['heartbeat'] as Map<String, dynamic>)
        : null,
    telemetry: json['telemetry'] is Map<String, dynamic>
        ? KioskDeviceReport.fromJson(json['telemetry'] as Map<String, dynamic>)
        : null,
  );
  final String observedAt;
  final String brokerState;
  final KioskDeviceReport? heartbeat;
  final KioskDeviceReport? telemetry;

  /// Tuổi bản tin dùng đồng hồ server, cộng thời gian chờ trên kiosk; không tin giờ ESP.
  bool isFresh(KioskDeviceReport? report, Duration elapsed, Duration maxAge) {
    final observed = DateTime.tryParse(observedAt);
    final received = DateTime.tryParse(report?.receivedAt ?? '');
    if (brokerState != 'CONNECTED' ||
        observed == null ||
        received == null ||
        elapsed.isNegative) {
      return false;
    }
    final initialAge = observed.difference(received);
    return !initialAge.isNegative && initialAge + elapsed <= maxAge;
  }
}

class KioskDeviceReport {
  const KioskDeviceReport({required this.receivedAt, required this.fields});
  factory KioskDeviceReport.fromJson(Map<String, dynamic> json) {
    final raw = json['fields'] as Map<String, dynamic>? ?? const {};
    return KioskDeviceReport(
      receivedAt: json['receivedAt'] as String? ?? '',
      fields: Map.unmodifiable(
        Map.fromEntries(
          raw.entries.where(
            (e) =>
                e.value == null ||
                e.value is String ||
                e.value is num ||
                e.value is bool,
          ),
        ),
      ),
    );
  }
  final String receivedAt;
  final Map<String, Object?> fields;
}

class KioskBottleState {
  const KioskBottleState({
    required this.slotNumber,
    required this.status,
    this.measuredAt,
  });
  factory KioskBottleState.fromJson(Map<String, dynamic> json) =>
      KioskBottleState(
        slotNumber: json['slotNumber'] as int,
        status: const {'PRESENT', 'ABSENT', 'UNKNOWN'}.contains(json['status'])
            ? json['status'] as String
            : 'UNKNOWN',
        measuredAt: json['measuredAt'] as String?,
      );
  final int slotNumber;
  final String status;
  final String? measuredAt;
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
  const OrderCreated({
    required this.order,
    required this.qrPayload,
    this.claimToken,
  });

  factory OrderCreated.fromJson(Map<String, dynamic> json) => OrderCreated(
    order: KioskOrder.fromJson(json['order'] as Map<String, dynamic>),
    qrPayload: json['qrPayload'] as String,
    claimToken: json['claimToken'] as String?,
  );

  final KioskOrder order;
  final String qrPayload;

  /// Mã khiếu nại máy chủ trả sẵn lúc tạo đơn (FR-ORD-28). Kiosk giữ lại để mất kết nối vẫn hiện
  /// được QR sự cố ngay; máy chủ kiểm điều kiện hoàn tiền lúc khách gửi phiếu. `null` khi máy chủ
  /// chưa cấu hình khiếu nại hoặc là bản cũ.
  final String? claimToken;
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
    this.readyDeadline,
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
        readyDeadline: json['readyDeadline'] as String?,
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

  /// paidAt + READY_CONFIRM_MAX_SEC khi đơn PAID và khách chưa chạm "Tôi đã sẵn sàng" (FR-ORD-43,
  /// ADR-0062); `null` khi đã chạm, đã quá mốc hoặc đơn không ở PAID.
  final String? readyDeadline;

  /// FR-ORD-21.
  final String? supportReference;

  /// FR-ORD-28: mã khiếu nại dùng một lần; `null` ở mọi trường hợp không khiếu nại được.
  final String? claimToken;
}
