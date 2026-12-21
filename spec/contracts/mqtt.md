# Giao thức MQTT giữa thiết bị và nền tảng

> **CONTRACT ĐÓNG BĂNG.** Không sửa trực tiếp. Muốn đổi: viết ADR trong `spec/decisions/`, TV1 duyệt,
> rồi mới sửa và chạy `make test-contract` (`spec/contracts/README.md`).

Đáp ứng NFR-MTN-05. Máy trải nghiệm nằm **ngoài** ranh giới hệ thống; tài liệu này là hợp đồng giao
diện giữa hai bên, không phải mô tả nội bộ backend. Mọi FR trong nhóm DSP và IOT có chủ ngữ
"Thiết bị phải…" là ràng buộc mà thiết bị phải tuân thủ.

Danh sách topic ở đây phải **khớp từng dòng** với `infra/mosquitto/config/acl.example` — ACL là thứ
broker thực sự thi hành, đặc tả lệch ACL nghĩa là thiết bị bị chặn.

---

## 1. Tổng quan

| Hạng mục | Giá trị |
|---|---|
| Broker | Eclipse Mosquitto 2 |
| Cổng dev | 1883 (không TLS), 9001 (websocket, để debug) |
| Cổng thật | 8883 (TLS bắt buộc — NFR-SEC-02) |
| Tiền tố topic | `scentstation/` |
| Định danh máy trong topic | `machines.serial_number` (vd `M001`), **không phải** `machines.id` |
| Mã hóa payload | JSON, UTF-8 |
| Giới hạn kích thước | 65536 byte (`message_size_limit` trong `mosquitto.conf`) |
| Múi giờ | Mọi mốc thời gian là ISO-8601 có offset, lưu ở UTC (NFR-DAT-01) |

Dùng `serial_number` chứ không dùng `id` vì thiết bị được nạp số sê-ri lúc sản xuất, trước khi
có bản ghi trong CSDL; và vì ACL phải đọc được bằng mắt khi vận hành.

### Bảng topic

| Topic | Chiều | QoS | Retain | FR |
|---|---|---|---|---|
| `scentstation/{serial}/heartbeat` | thiết bị → nền tảng | 0 | không | FR-IOT-01, 02, 03 |
| `scentstation/{serial}/status` | broker → nền tảng (tin di chúc của thiết bị) | 1 | không | FR-IOT-03, ADR-0062 |
| `scentstation/{serial}/telemetry` | thiết bị → nền tảng | 0 | không | FR-IOT-04, FR-INV-18 |
| `scentstation/{serial}/event` | thiết bị → nền tảng | 1 | không | FR-IOT-05, 10, 11 |
| `scentstation/{serial}/command` | nền tảng → thiết bị | 1 | **không** | FR-IOT-06, FR-DSP-03, 04 |
| `scentstation/{serial}/command/result` | thiết bị → nền tảng | 1 | không | FR-DSP-11, 16 |
| `scentstation/{serial}/config` | nền tảng → thiết bị | 1 | có | FR-IOT-06, FR-MCH-06 |
| `scentstation/{serial}/test/command` | nền tảng → thiết bị | 1 | **không** | ADR-0047 |
| `scentstation/{serial}/test/result` | thiết bị → nền tảng | 0 | không | ADR-0047 |

**Vì sao `command` không retain:** lệnh xịt có thời hạn hiệu lực `DISPENSE_CMD_TTL_SEC`. Nếu retain,
một thiết bị khởi động lại sau đó sẽ nhận lại lệnh cũ và có thể xịt nhầm — vi phạm BR-002 (một giao
dịch một lượt xịt). `config` thì ngược lại, phải retain để thiết bị lấy được cấu hình ngay khi
kết nối lại.

**Vì sao `heartbeat` và `telemetry` QoS 0:** mất một bản tin là bình thường và đã có cơ chế xử lý
(FR-IOT-02 đánh dấu UNSTABLE khi thiếu `MACHINE_UNSTABLE_MISSED` bản tin liên tiếp). Các topic còn
ở luồng giao dịch dùng QoS 1 vì mất bản tin gây hậu quả nghiệp vụ. Snapshot TEST dùng QoS 0, được thay thế mỗi keepalive; mất phản hồi có thể dừng phiên, không phát lại thao tác bơm.

### Trường chung của mọi payload

| Trường | Kiểu | Bắt buộc | Ý nghĩa |
|---|---|---|---|
| `schema_version` | integer | có | Phiên bản cấu trúc bản tin. Hiện là `1` |
| `machine_serial` | string | có | Phải khớp `{serial}` trong topic; lệch thì bản tin bị loại |
| `ts` | string (ISO-8601) | có | Thời điểm thiết bị sinh bản tin |

Lặp `machine_serial` trong payload dù topic đã có, để phát hiện thiết bị publish nhầm topic
(cùng cơ chế với `CMD_WRONG_MACHINE` ở chiều ngược lại).

---

## 2. `heartbeat` — thiết bị → nền tảng

Thiết bị gửi theo chu kỳ `HEARTBEAT_INTERVAL_SEC` (FR-IOT-01).

```json
{
  "schema_version": 1,
  "machine_serial": "M001",
  "ts": "2026-09-16T08:30:00Z",
  "firmware_version": "1.2.0",
  "configuration_version": 3,
  "operating_mode": "NORMAL",
  "uptime_sec": 86400
}
```

| Trường | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| `firmware_version` | string | có | Ghi vào `machines.firmware_version` (FR-MCH-10) |
| `configuration_version` | integer | có | Nền tảng so với `machines.configuration_version`; lệch thì đẩy lại `config` |
| `operating_mode` | enum | có | `NORMAL` \| `MAINTENANCE` \| `DISABLED` \| `TEST` |
| `uptime_sec` | integer | không | Thời gian chạy từ lần khởi động gần nhất |
| `connection_id` | string | không | Mã của kết nối MQTT đang dùng, trùng giá trị trong tin di chúc (§2.1). 8–32 ký tự `[0-9a-f]`. Firmware cũ không gửi |

**Xử lý phía nền tảng.** Cập nhật `machines.last_seen_at`, rồi suy ra `machines.status`:

| Điều kiện | `machines.status` | FR |
|---|---|---|
| Vừa nhận heartbeat | `ONLINE` | FR-MCH-08 |
| Thiếu `MACHINE_UNSTABLE_MISSED` bản tin liên tiếp | `UNSTABLE` | FR-IOT-02 |
| Không nhận gì trong `MACHINE_OFFLINE_SEC` | `OFFLINE` | FR-IOT-03 |
| Nhận tin di chúc của kết nối mới nhất (§2.1) | `OFFLINE` | FR-IOT-03, ADR-0062 |

Mọi lần đổi giá trị ghi một hàng `machine_status_histories` (cặp `*_connection_status`, để trống cặp
`*_operating_mode`). Chuyển sang `OFFLINE` sinh cảnh báo (FR-ALR-01) và chặn tạo đơn mới (FR-IOT-12,
lỗi `MACHINE_OFFLINE`).

Ngưỡng lấy từ `spec/constraints.md`, đọc từ cấu hình — không hardcode.

Trạng thái chỉ đi xuống theo thời gian (`ONLINE → UNSTABLE → OFFLINE`); chỉ heartbeat mới đưa máy về
`ONLINE`.

### 2.1 `status` — tin di chúc (Last Will, ADR-0062 mục 8)

Mỗi lần mở kết nối, thiết bị đăng ký với broker một tin di chúc. Thiết bị **không bao giờ tự publish**
topic này: broker phát thay khi kết nối mất mà không có gói `DISCONNECT` — mất điện, mất Wi-Fi, treo.
Thiết bị gửi keepalive 15 giây; broker coi kết nối đã chết sau 1,5 lần keepalive, nên nền tảng biết
máy mất kết nối sau khoảng 22 giây thay vì `MACHINE_OFFLINE_SEC`.

```json
{
  "schema_version": 1,
  "machine_serial": "M001",
  "ts": "2026-12-18T08:30:00Z",
  "state": "OFFLINE",
  "connection_id": "9f3a61c2"
}
```

| Trường | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| `ts` | string (ISO-8601) | có | Lúc **mở** kết nối — nội dung tin được chốt khi kết nối, không phải lúc mất. Nền tảng dùng giờ máy chủ lúc nhận |
| `state` | enum | có | Chỉ `OFFLINE` |
| `connection_id` | string | có | Sinh ngẫu nhiên mỗi lần kết nối, 8–32 ký tự `[0-9a-f]`; heartbeat của kết nối đó mang cùng giá trị |

**Kết nối.** Client id là `machine-{serial}-{connection_id}`, khác nhau mỗi lần kết nối. Dùng chung một
client id thì khi máy khởi động lại nhanh, broker đá kết nối cũ và phát di chúc của nó ngay trước
heartbeat của kết nối mới — nền tảng sẽ báo mất kết nối giả. Tin di chúc: QoS 1, không retain.
Thiết bị chủ động ngắt (đổi Wi-Fi) thì gửi `DISCONNECT` trước, broker bỏ di chúc.

**Xử lý phía nền tảng.** Nền tảng nhớ `connection_id` của heartbeat gần nhất từng máy. Di chúc mang
đúng mã đó → máy `OFFLINE` ngay: ghi `machine_status_histories` (nguồn `SYSTEM`), sự kiện
`CONNECTION_LOST` với `evidence = BROKER_WILL`, cảnh báo FR-ALR-01 như khi quá `MACHINE_OFFLINE_SEC`.
Di chúc mang mã khác (kết nối cũ, broker phát muộn sau khi máy đã nối lại) hoặc nền tảng chưa biết mã
nào (vừa khởi động lại) → bỏ qua; mốc `MACHINE_OFFLINE_SEC` vẫn là lưới an toàn. Máy đang `OFFLINE`
thì không làm gì.

---

## 3. `telemetry` — thiết bị → nền tảng

ADR-0060 bổ sung `slots[].bottle_presence` tùy chọn: `state` (`PRESENT`, `ABSENT`, `UNKNOWN`), `sample_valid` (boolean), `sample_age_ms` (integer 0–4294967295 hoặc null). PRESENT/ABSENT yêu cầu mẫu hợp lệ không quá 100 ms; UNKNOWN dùng khi khởi động, chống dội hoặc đọc lỗi. Backend lưu BOTTLE_PRESENCE (1/0/null) theo slot; slot không kèm object được lưu UNKNOWN. Năm công tắc P11–P15 không thay tồn kho. ADR-0062: slot đang có chai mà báo ABSENT (ngoài phiếu nạp) thì backend khóa slot, cấu hình gửi thiết bị đặt slot đó `enabled = false` tới khi đóng phiếu nạp hoặc nhập lại mã tem; đóng phiếu nạp bị từ chối khi slot báo ABSENT. UNKNOWN không khóa và không gỡ khóa. Telemetry thay đổi gửi khi vòng mạng được phục vụ, giới hạn một lần/giây và không gọi mạng trong lượt xịt khách.

ADR-0053 bổ sung `wifi` tùy chọn: `connected` (boolean), `ssid` (string 1–32 ký tự khi kết nối, null khi không kết nối), `role` (`PRIMARY`, `BACKUP`, `UNKNOWN`), tùy chọn `rssi_dbm` (integer -127..0 hoặc null), `channel` (integer 1..14 hoặc null). Đây là mạng ESP thực sự kết nối, không phải mạng trình duyệt hoặc đích dự định thử. Không gửi mật khẩu. Backend lưu WIFI_STATUS; web hiển thị timestamp và trạng thái thông tin gần nhất nếu máy mất liên lạc. Thiếu object ở firmware cũ không được hiểu là đã xác nhận mất Wi-Fi.

ADR-0042 bổ sung trường `driver` tùy chọn, tương thích thiết bị cũ. Snapshot gồm `healthy` (boolean), `hard_timeout` (boolean), `fault_code` (`NONE`, `ACTUATOR_FAULT`, `HARD_TIMEOUT`, `WRITE_ERROR`, `READ_SHORT`, `READ_MISMATCH`), `pcf_expected`/`pcf_actual` (integer 0–65535), `i2c_detail` (integer 0–255). Driver chung lỗi thì mọi slot bị khóa báo FAULT; backend không ghi IDLE nếu driver báo lỗi. READ_SHORT/WRITE_ERROR có thể chưa có phép đọc hợp lệ, nên actual không chứng minh mức chân thực tế. Snapshot được lưu thành DRIVER_STATUS; REST SensorReading.payload tùy chọn cho phép xem chi tiết. Không thay đổi nguồn tồn kho hoặc khẳng định có đo lượng thực xuất.

Số đo cảm biến (FR-IOT-04).

```json
{
  "schema_version": 1,
  "machine_serial": "M001",
  "ts": "2026-09-16T08:30:00Z",
  "door_open": false,
  "power_status": "AC",
  "slots": [
    {
      "slot_number": 1,
      "actuator_status": "IDLE",
      "estimated_remaining_ml": 48.2
    },
    { "slot_number": 2, "actuator_status": "IDLE" }
  ]
}
```

| Trường | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| `door_open` | boolean | có | Nguồn của FR-ALR-03 và của điều kiện từ chối `DOOR_OPEN` |
| `door_alarm` | object | không | ADR-0043/0044: sensor_present, authorized, buzzer_on là boolean. Bổ sung tùy chọn inputs_valid, door_1_open, door_2_open (boolean). door_open phải bằng OR hai cửa khi mẫu hợp lệ. Lưu DOOR_ALARM và DOOR_1_OPEN/DOOR_2_OPEN; thiếu mẫu/đọc lỗi thì trạng thái riêng UNKNOWN. Không xác nhận âm thanh thực tế. |
| `power_status` | enum | có | `AC` \| `BATTERY` \| `LOW_BATTERY` |
| `slots[].slot_number` | integer | có | Số hiệu slot trên máy, khớp `machine_slots.slot_number` |
| `slots[].actuator_status` | enum | có | `IDLE` \| `RUNNING` \| `FAULT` |

**Xử lý phía nền tảng.** Mỗi số đo thành một hàng `sensor_readings` (`reading_type` = `DOOR_OPEN`,
`POWER_STATUS`, `ACTUATOR_STATUS`…). Sau đó:

- `door_open = true` liên tục quá `DOOR_OPEN_ALERT_MIN` → cảnh báo FR-ALR-03, **trừ khi** máy đang ở
  chế độ `MAINTENANCE` **hoặc** đang tồn tại `refill_sessions` có `status = STARTED` cho cùng
  máy/slot (FR-INV-30). Hai ngoại lệ, không phải một.
- `door_open = true` sau bản tin báo cửa đóng (hoặc là bản tin cửa đầu tiên) mà máy không ở `MAINTENANCE`,
  không có `refill_sessions` `STARTED` và không có phiếu bảo trì `IN_PROGRESS` → cảnh báo FR-ALR-18 ngay
  (ADR-0038). Định dạng bản tin không đổi.
- `actuator_status = FAULT` → cảnh báo FR-ALR-05 (`ACTUATOR_FAULT`), kèm phiếu bảo trì tự tạo (FR-ALR-13,
  ADR-0038).

Máy không có load cell (ADR-0019). Telemetry **không** mang số đo lượng nước hoa và không bao giờ ghi
đè tồn kho. Nguồn sự thật duy nhất là `bottles.current_estimated_ml` và bản sao
`machine_slots.estimated_remaining_ml`, trừ một liều `calibrated_dosage_ml` cho mỗi `RESULT` thành
công (FR-INV-09, FR-INV-10, §4).

---

## 4. `event` — thiết bị → nền tảng

Sự kiện rời rạc (FR-IOT-05).

```json
{
  "schema_version": 1,
  "machine_serial": "M001",
  "ts": "2026-09-16T08:30:00Z",
  "device_event_id": "M001-1758012600-0042",
  "event_type": "RECONNECTED",
  "payload": { "offline_duration_sec": 120 }
}
```

| `event_type` | Khi nào |
|---|---|
| `BOOT` | Thiết bị khởi động |
| `SHUTDOWN` | Tắt máy có kiểm soát |
| `RECONNECTED` | Nối lại MQTT sau khi mất kết nối |
| `MODE_CHANGED` | Đổi chế độ hoạt động tại chỗ |
| `SENSOR_ERROR` | Lỗi cảm biến → FR-ALR-05 |
| `DISPENSE_ERROR` | Lỗi cơ cấu xịt ngoài phạm vi một lệnh cụ thể → FR-ALR-05 |
| `DOOR_OPENED` / `DOOR_CLOSED` | Cửa mở/đóng |

**Idempotency (FR-IOT-10, FR-IOT-11).** Khi mất kết nối, thiết bị lưu tạm tối thiểu
`DEVICE_EVENT_BUFFER_MIN` sự kiện vào bộ nhớ cục bộ và gửi lại sau khi nối lại. Mỗi sự kiện mang
`device_event_id` do thiết bị tự sinh và **không đổi qua các lần gửi lại**. Nền tảng khử trùng bằng
unique index `uq_device_event` trên `device_events (machine_id, device_event_id)`: bản trùng bị bỏ
qua im lặng, không phải lỗi.

Quy ước `device_event_id`: `{serial}-{epoch_giây}-{số_thứ_tự}`. Không được dùng UUID sinh lại mỗi lần
gửi — làm vậy thì khử trùng vô hiệu.

---

## 5. `command` — nền tảng → thiết bị

Lệnh xịt khách hàng, lệnh xịt chẩn đoán, yêu cầu báo cáo trạng thái (FR-IOT-06).

```json
{
  "schema_version": 1,
  "machine_serial": "M001",
  "ts": "2026-09-16T08:30:00Z",
  "command_token": "cmd_01JB8XQ2M4YB7N9K3T5V6W8Z1A",
  "command_type": "DISPENSE",
  "dispense_type": "CUSTOMER",
  "slot_number": 1,
  "dosage_ml": 0.12,
  "expires_at": "2026-09-16T08:31:00Z",
  "signature": "base64url(ed25519(canonical_payload))"
}
```

| Trường | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| `command_token` | string | có | Duy nhất toàn hệ thống (FR-DSP-02). Khớp `dispense_commands.command_token` |
| `command_type` | enum | có | `DISPENSE` \| `STATUS_REPORT` |
| `dispense_type` | enum | chỉ khi `DISPENSE` | `CUSTOMER` \| `DIAGNOSTIC` (FR-DSP-20) |
| `slot_number` | integer | chỉ khi `DISPENSE` | Slot đích (FR-DSP-03) |
| `dosage_ml` | number | chỉ khi `DISPENSE` | Liều đã hiệu chuẩn cho slot (FR-MCH-06) |
| `expires_at` | string | có | `ts + DISPENSE_CMD_TTL_SEC` (FR-DSP-06). Là hạn để thiết bị **nhận lệnh và sáng đèn**, không phải hạn để khách bấm (ADR-0007) |
| `signature` | string | có | Chữ ký số (FR-DSP-04) |

Lệnh **không** mang `order_id`, giá, tên sản phẩm hay bất cứ thông tin thương hiệu nào. Thiết bị
không cần biết, và không được biết — giữ mặt tấn công nhỏ nhất, đồng thời tránh rò rỉ dữ liệu
thương hiệu qua broker (BR-012).

### 5.1 Ký lệnh (FR-DSP-04, FR-DSP-07)

Thuật toán: **Ed25519**. Khóa riêng giữ ở backend (`DISPENSE_SIGNING_KEY`); khóa công khai nạp vào
thiết bị lúc đăng ký máy và lưu ở `device_credentials.public_key_or_secret_hash`.

Chuỗi ký là **payload chuẩn hóa**: JSON của bản tin sau khi bỏ trường `signature`, khóa sắp xếp tăng
dần theo mã Unicode, không khoảng trắng thừa, mã hóa UTF-8. Kết quả ký mã hóa base64url không đệm.

Phía thiết bị kiểm theo **đúng thứ tự** sau, dừng ở lỗi đầu tiên:

| # | Kiểm | Từ chối với | FR |
|---|---|---|---|
| 1 | Chữ ký hợp lệ | `CMD_INVALID_SIGNATURE` | FR-DSP-07 |
| 2 | `machine_serial` khớp chính nó | `CMD_WRONG_MACHINE` | FR-DSP-09 |
| 3 | `expires_at` chưa qua | `CMD_EXPIRED` | FR-DSP-08 |
| 4 | `command_token` chưa từng thực hiện | `CMD_DUPLICATE` | FR-DSP-10 |
| 5 | Cửa đang đóng | `DOOR_OPEN` | FR-DSP-12 |
| 6 | Không ở chế độ `MAINTENANCE` | `MACHINE_IN_MAINTENANCE` | FR-DSP-13 |
| 7 | Slot đích không rỗng | `SLOT_EMPTY` | FR-DSP-14 |

Kiểm chữ ký **trước** mọi thứ khác: các bước sau đều dựa vào nội dung bản tin, tin vào nội dung chưa
xác thực là vô nghĩa.

Thiết bị lưu danh sách `command_token` đã thực hiện để phục vụ bước 4 (FR-DSP-10). Danh sách phải
sống qua khởi động lại; giữ tối thiểu số lượng tương đương `DEVICE_EVENT_BUFFER_MIN`.

### 5.2 Thực hiện

Mỗi slot có một **nút vật lý có đèn** (ADR-0007). Sau khi qua đủ 7 bước ở §5.1:

**Lệnh `CUSTOMER`:**

1. Thiết bị sáng đèn nút của **đúng slot đích** rồi gửi `stage = ACK` (FR-DSP-11, FR-DSP-21). **Không**
   kích hoạt cơ cấu ở bước này.
2. Thiết bị chờ khách bấm nút đó trong `press_window_sec` (= `DISPENSE_PRESS_WINDOW_SEC`, lấy từ
   `config` §7), đếm bằng timer phần cứng. Bấm nút của slot khác bị bỏ qua (FR-DSP-22). Bấm nhiều lần
   chỉ tính một (chống dội phím và FR-DSP-10).
3. Khách bấm đúng nút:
   - kiểm tra **lần hai** cửa, chế độ bảo trì, slot rỗng (FR-DSP-23). Không đạt → tắt đèn, gửi
     `stage = REJECT` với mã tương ứng (`DOOR_OPEN`, `MACHINE_IN_MAINTENANCE`, `SLOT_EMPTY`);
   - đạt → tắt đèn, kích hoạt **đúng cơ cấu của slot đích**, một chu kỳ đã hiệu chuẩn (FR-DSP-15), rồi
     gửi `RESULT` kèm `pressed_at`. Từ lúc bấm tới lúc kích hoạt ≤ `PRESS_TO_ACTUATION_MAX_MS`
     (NFR-PER-07).
4. Hết `press_window_sec` mà chưa bấm → tắt đèn, gửi `stage = REJECT` với `PRESS_TIMEOUT` (FR-DSP-24). Firmware test-11 thêm `connection_interrupted` (boolean, tùy chọn): ghi nhớ Wi-Fi/MQTT bị ngắt trong cửa sổ bấm dù đã nối lại. Backend kết hợp với heartbeat, Last Will và lịch sử trạng thái; chỉ kết luận FORFEITED khi đủ căn cứ kết nối ổn định (ADR-0068).
   Mã lệnh vẫn vào danh sách đã xử lý (FR-DSP-10) để không thể kích hoạt lại.

Trạng thái chờ bấm **chỉ nằm trong RAM**: mất điện hoặc reset thì khởi động lại không sáng đèn, lệnh
không bao giờ được thực hiện, và thiết bị không gửi gì cho lệnh đó (FR-DSP-25). Nền tảng thấy `UNKNOWN`
theo §6.

**Lệnh `DIAGNOSTIC`:** gửi `ACK` rồi kích hoạt ngay, không sáng đèn chờ bấm (FR-DSP-27).

Firmware giới hạn cứng thời gian kích hoạt ở `ACTUATOR_MAX_MS`, **độc lập với mọi logic nghiệp vụ**
(NFR-SAF-01). Vượt ngưỡng thì cắt nguồn cơ cấu và báo `HARD_TIMEOUT`. Giới hạn này không được phép bỏ
qua bởi bất kỳ trường nào trong bản tin — `dosage_ml` không thể dùng để kéo dài quá `ACTUATOR_MAX_MS`.

---

## 6. `command/result` — thiết bị → nền tảng

Dùng cho cả xác nhận tiếp nhận (FR-DSP-11) lẫn kết quả thực hiện (FR-DSP-16), phân biệt bằng `stage`.

Với lệnh `CUSTOMER`, `ACK` nghĩa là **đèn nút đã sáng, đang chờ khách bấm** (ADR-0007). `REJECT` có thể
đến **trước** `ACK` (từ chối ngay khi nhận lệnh) hoặc **sau** `ACK` (hết giờ chờ bấm, hoặc kiểm tra an
toàn lúc bấm không đạt).

**Xác nhận tiếp nhận:**

```json
{
  "schema_version": 1,
  "machine_serial": "M001",
  "ts": "2026-09-16T08:30:01Z",
  "command_token": "cmd_01JB8XQ2M4YB7N9K3T5V6W8Z1A",
  "stage": "ACK"
}
```

**Kết quả thực hiện:**

```json
{
  "schema_version": 1,
  "machine_serial": "M001",
  "ts": "2026-09-16T08:30:03Z",
  "command_token": "cmd_01JB8XQ2M4YB7N9K3T5V6W8Z1A",
  "stage": "RESULT",
  "device_event_id": "M001-1758012603-0043",
  "success": true,
  "executed_at": "2026-09-16T08:30:02Z",
  "result_code": "OK",
  "failure_code": null,
  "sensor_snapshot": { "slot_number": 1, "actuator_run_ms": 412, "delivery_sensor_present": false }
}
```

| Trường | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| `stage` | enum | có | `ACK` \| `REJECT` \| `RESULT` |
| `success` | boolean | chỉ khi `RESULT` | |
| `failure_code` | string \| null | khi không thành công | **Chỉ dùng mã trong `spec/errors.md`** |
| `executed_at` | string | chỉ khi `RESULT` | Thời điểm kích hoạt cơ cấu |
| `pressed_at` | string | khi `RESULT` của lệnh `CUSTOMER` | Thời điểm khách bấm nút (ADR-0007). `executed_at - pressed_at` ≤ `PRESS_TO_ACTUATION_MAX_MS` |
| `device_event_id` | string | chỉ khi `RESULT` | Để khử trùng khi gửi lại |

### Ánh xạ sang `dispense_commands.status`

| Nhận được | Trạng thái lệnh | Trạng thái đơn |
|---|---|---|
| `stage = ACK` | `ACKNOWLEDGED` (đèn sáng, chờ bấm) | giữ nguyên `DISPENSE_REQUESTED`; kiosk hiện "Mời bấm nút số N" (FR-ORD-26) |
| `stage = REJECT`, `failure_code = PRESS_TIMEOUT`, đã ACK và MQTT không gián đoạn | `REJECTED` | **`FORFEITED`** — không hoàn tiền, **không** đặt `needs_manual_review` (FR-ORD-27, ADR-0068) |
| `PRESS_TIMEOUT` có `connection_interrupted = true`, heartbeat cũ, MQTT UNSTABLE/OFFLINE hoặc có lịch sử gián đoạn | `UNKNOWN` | Giữ đơn cần kiểm tra thủ công, không quy lỗi khách |
| `PRESS_TIMEOUT` gửi bù khi lệnh đã `UNKNOWN` | Giữ `UNKNOWN` | Bỏ qua, không gỡ cờ kiểm tra |
| `stage = REJECT`, `failure_code = CMD_DUPLICATE` | giữ nguyên | giữ nguyên — thiết bị từ chối một **bản sao** broker gửi lại, không phải lệnh gốc; kết quả gốc bị mất thì mốc `UNKNOWN` bên dưới xử lý (ADR-0011) |
| `stage = REJECT`, mã khác, **sau** `ACK` | `REJECTED` | `FAILED`, đặt `needs_manual_review` (FR-ORD-19) — khách đã trả tiền và đã bấm |
| `stage = REJECT`, mã khác, **trước** `ACK` | `REJECTED` | `FAILED`, đặt `needs_manual_review` (FR-ORD-19, ADR-0015) — khách đã trả tiền dù đèn chưa sáng; lệnh **không** được gửi lại tự động (FR-DSP-19) |
| `stage = RESULT`, `success = true` | `SUCCEEDED` | `DISPENSED` (FR-DSP-17) |
| `stage = RESULT`, `success = false` | `FAILED` | `FAILED`, đặt `needs_manual_review` nếu đã thanh toán (FR-ORD-19) |
| Không nhận `ACK`/`REJECT` trong `DISPENSE_ACK_TIMEOUT_SEC` kể từ lúc gửi | `UNKNOWN` (FR-DSP-18) | đặt `needs_manual_review` |
| Đã có `ACK`, không nhận `RESULT`/`REJECT` trong `DISPENSE_PRESS_WINDOW_SEC + DISPENSE_RESULT_TIMEOUT_SEC` kể từ `ACK` | `UNKNOWN` (FR-DSP-18) | đặt `needs_manual_review` — gồm cả trường hợp mất điện khi đèn đang sáng (FR-DSP-25) |

Hai điều tuyệt đối không được làm:

1. **Không** chuyển đơn sang `DISPENSED` khi chưa có `success = true` từ thiết bị (FR-DSP-17). Không
   suy ra từ `ACK`, không suy ra từ hết timeout.
2. **Không** tự sinh lệnh mới cho đơn có lệnh đang ở `UNKNOWN` (FR-DSP-19). Nếu thiết bị thực ra đã
   xịt mà kết quả bị mất trên đường về, lệnh thứ hai sẽ xịt lần hai — vi phạm BR-002. Trường hợp này
   đi qua luồng kiểm tra thủ công và hoàn tiền (FR-ORD-20).

`REJECTED` khác `FAILED`: `REJECTED` là thiết bị từ chối **trước khi** kích hoạt cơ cấu nên cơ cấu
chưa chạy; `FAILED` là đã kích hoạt mà hỏng (xem `spec/decisions/0002-chuan-dat-ten-va-kieu-du-lieu-csdl.md`).
Với khách thì cả hai đều là đã trả tiền mà không nhận lượt xịt, nên đều đặt `needs_manual_review`.

FR-ALR-04 và FR-MCH-18 (ADR-0015) đếm `CONSECUTIVE_FAIL_ALERT` lệnh `CUSTOMER` **liên tiếp** trên cùng
slot kết thúc bằng `FAILED`, `UNKNOWN`, hoặc `REJECTED` với mã khác `PRESS_TIMEOUT` (khách không bấm —
không phải lỗi máy). `CMD_DUPLICATE` không khép lệnh nên không bao giờ được đếm. Đủ ngưỡng thì nền tảng
sinh cảnh báo và chuyển slot sang `MAINTENANCE`; slot chỉ bán lại khi Operations Staff bật lại.

Mỗi bản tin `RESULT` ghi một hàng `dispense_results`, liên kết 1-1 với `dispense_commands` qua
`command_id` (FR-IOT-07, cưỡng chế bằng `UNIQUE` trên `dispense_results.command_id`).

Ràng buộc thời gian (ADR-0007):
- từ lúc nền tảng nhận webhook thanh toán đến lúc đèn nút sáng tối đa `WEBHOOK_TO_ARMED_MAX_SEC`
  (NFR-PER-03) — đo tới lúc nhận `ACK`;
- từ lúc khách bấm nút đến lúc kích hoạt cơ cấu tối đa `PRESS_TO_ACTUATION_MAX_MS` (NFR-PER-07) — đo
  bằng `pressed_at` và `executed_at` trong `RESULT`.

Mỗi máy tối đa **một** lệnh `CUSTOMER` ở `CREATED`/`SENT`/`ACKNOWLEDGED` (`uq_machine_active_customer_command`,
FR-DSP-26): nền tảng không gửi lệnh `CUSTOMER` thứ hai khi đèn của lệnh trước còn sáng. Thiết bị vì thế
không bao giờ phải chờ hai nút cùng lúc.

---

## 7. `config` — nền tảng → thiết bị

Cấu hình đẩy xuống, retain để thiết bị lấy được ngay khi kết nối lại.

```json
{
  "schema_version": 1,
  "machine_serial": "M001",
  "ts": "2026-09-16T08:00:00Z",
  "configuration_version": 3,
  "heartbeat_interval_sec": 30,
  "telemetry_interval_sec": 60,
  "operating_mode": "NORMAL",
  "press_window_sec": 60,
  "slot_timing_version": 1,
  "slots": [
    { "slot_number": 1, "enabled": true, "calibrated_dosage_ml": 0.12, "actuator_run_ms": 500 },
    { "slot_number": 2, "enabled": false, "calibrated_dosage_ml": 0.12, "actuator_run_ms": null }
  ]
}
```

| Trường | FR |
|---|---|
| `operating_mode` | Bật/tắt máy từ xa (FR-MCH-11), chuyển chế độ bảo trì (FR-MNT-05). Máy `DRAINING` ở backend (ADR-0015) vẫn gửi `NORMAL` — thiết bị phải tiếp tục xử lý lệnh của đơn đã trả tiền; chỉ gửi `MAINTENANCE` khi máy thật sự vào bảo trì |
| `press_window_sec` | Thời gian chờ khách bấm nút = `DISPENSE_PRESS_WINDOW_SEC` (FR-DSP-22, FR-DSP-24, ADR-0007) |
| `slots[].enabled` | Bật/tắt từng slot từ xa (FR-MCH-12) |
| `slots[].diagnostic_enabled` | Tùy chọn (ADR-0042): quyền thử slot độc lập quyền bán. Slot có liều dương, chưa DISABLED có thể được chẩn đoán trong NORMAL/MAINTENANCE. Nếu thiếu, firmware mới dùng enabled để tương thích config cũ. DIAGNOSTIC luôn cần chữ ký thật, không nhận development signature. |
| `slots[].calibrated_dosage_ml`, `actuator_run_ms` | Hiệu chuẩn liều lượng theo slot (FR-MCH-06) |
| `slot_timing_version` | Tùy chọn, ADR-0045: số nguyên 1 để firmware áp dụng actuator_run_ms riêng từng slot (1–3499 ms). DB/MQTT lưu NULL khi kế thừa mặc định 100 ms trên bo; thiếu trường cũng dùng mặc định. Số 0 không hợp lệ. Firmware mới dùng 100 ms khi marker vắng mặt để tương thích backend cũ. Marker không hỗ trợ hoặc thời gian sai làm từ chối nguyên config. |
| `door_access` | Tùy chọn, ADR-0043: lease ký Ed25519 thật gồm schema_version=1, command_type=DOOR_ACCESS, machine_serial, configuration_version (khớp config bao ngoài), allowed, expires_at (ISO UTC khi allowed, null khi thu hồi), signature. Chỉ được phép khi còn hạn, tối đa 120 giây. Lease không điều khiển chốt, không cho chạy bơm khi cửa mở. |

`configuration_version` tăng đơn điệu. Thiết bị áp cấu hình có version **lớn hơn** version đang giữ,
và bỏ qua bản tin có version nhỏ hơn hoặc bằng — bảo vệ khỏi bản tin retain cũ đến sau khi tái kết nối.
Thiết bị báo version đang chạy trong mỗi `heartbeat` để nền tảng phát hiện lệch.

`slots[].enabled = false` chỉ tắt slot ở mức thiết bị. Trạng thái `machine_slots.status` ở nền tảng
là kết quả tổng hợp nhiều điều kiện (FR-MCH-16/17), không phải bản sao của cờ này.

`actuator_run_ms` và tổng lead + pump + tail luôn phải nhỏ hơn `ACTUATOR_MAX_MS`; thiết bị từ chối cấu hình vi phạm điều này và
giữ nguyên cấu hình cũ.

---

## 7.1. Phiên TEST nhân sự (`test/command`, `test/result`, ADR-0047)

Đây là kênh service riêng, không tạo `dispense_results` hoặc xác nhận thanh toán. Backend sở hữu phiên TEST lưu DB, kiểm quyền/ngữ cảnh công việc và không gửi lệnh actuation trước khi SHOW xác nhận `managed_test_version=1`, sau đó TEST ON được chấp nhận. TEST là operating_mode hợp lệ, chặn đơn khách. Xem [hướng dẫn sử dụng](../../docs/HUONG_DAN_TEST_WEB_VA_GIAM_SAT_MQTT.md).

`test/command`: QoS 1, **retain=false**. Payload phẳng được ký Ed25519 theo §5.1:

| Trường | Ý nghĩa |
| --- | --- |
| `schema_version`, `machine_serial`, `command_type` | 1, serial đích, `TEST` |
| `command_token` | Mã đối chiếu duy nhất; không dùng lại để retry thao tác bơm |
| `session_id` | UUID phiên do backend quản lý |
| `sequence` | Số nguyên dương tăng dần trong phiên, chống replay trong RAM ESP |
| `expires_at` | Hạn nhận 5 giây; ESP không nhận managed frame có hạn vượt 10 giây. Backend chờ phản hồi cũng 5 giây, riêng TEST ON chờ 15 giây |
| `action` | SHOW, TEST ON, KEEPALIVE, SPRAY n, CYCLE n ms, LIGHT n ms, REPEAT n [ms], PRIME n ms, CONTINUOUS n, STOP, TEST OFF. REPEAT có ms thì dùng riêng 1–3499 ms/lượt cho phiên, thiếu thì dùng thời gian slot |
| `run_for_ms` | REPEAT: 0 đến STOP hoặc 1–3600000 ms tổng thời gian lặp; các action khác dùng 0 |
| `signature` | Chữ ký thật; managed TEST từ chối `dev-unsigned` kể cả development build |

SPRAY dùng thời gian cấu hình slot/100 ms nếu NULL; CYCLE chờ một nút đúng trong 60 giây; REPEAT nghỉ 500 ms giữa lượt và đếm lượt hoàn tất. PRIME giữ ON liên tục tối đa 60000 ms; CONTINUOUS giữ ON tới STOP, không dùng FLOW chia nhịp. Lượt khách/xịt lẻ giữ cutoff 3500 ms. Service liên tục có ISR lease 8000 ms, backend gửi KEEPALIVE mỗi 2000 ms. Web gia hạn phiên 40000 ms mỗi 10000 ms khi tab hiển thị; mất quyền/ngữ cảnh hoặc hết hạn yêu cầu dừng. Các ngưỡng service được định nghĩa trong `service-test-policy.ts` và `ServiceTestPolicy.h` theo ADR-0047; không thay `ACTUATOR_MAX_MS` của bán hàng.

`test/result`: QoS 0, retain=false, gồm trường chung + `command_token`, `accepted`, `managed_test_version=1`, echo `session_id/sequence`, `test_mode`, `pump_running`, `continuous_running`, `repeat_active`, `repeat_completed`, `test_slot`, `target_ms`, `remaining_ms`, `cycle_state`, `cycle_slot`, `door_open` và `driver`. KEEPALIVE trả snapshot để web tự cập nhật, không cần SHOW thủ công. Backend chỉ áp dụng phản hồi đúng token/session/sequence, không tự phát lại thao tác khi mất phản hồi. `accepted` là kết quả xử lý phần mềm, không phải tín hiệu đo lưu lượng.

Trong phiên TEST đã bật, `door_open=true` vẫn cho bắt đầu/tiếp tục thao tác thử, bao gồm REPEAT và ON liên tục. Cảm biến và trường `door_open` vẫn báo thật. Điều kiện cửa của lệnh CUSTOMER/DIAGNOSTIC ở §5 không thay đổi; lỗi driver, timer/watchdog và lease TEST vẫn được kiểm tra.

STOP tắt tải/hủy lệnh chờ nhưng giữ phiên; TEST OFF kết thúc phiên. Thoát TEST chờ OFF hoặc timeout fail-safe trước khi đổi mode; chưa xác nhận tắt/lỗi/cửa mở thì giữ MAINTENANCE. Lease hết trên ESP tắt tất cả tải nhưng giữ TEST và mã phiên, không tự chạy lại khi mạng phục hồi. KEEPALIVE ký hợp lệ với sequence mới khôi phục quyền điều khiển sau khi đã dừng tải; không khởi động lại tải. Backend hết lease 40 giây chỉ STOP, vẫn giữ ACTIVE/TEST cho tới TEST OFF hoặc yêu cầu thoát (ngoại lệ: thu hồi quyền/ngữ cảnh). Các lệnh USB cũ giữ tương thích riêng, không được web gửi chuỗi tùy ý.

## 8. Bảo mật

### Xác thực

Mỗi máy có một bộ thông tin xác thực **riêng, không dùng chung** (FR-MCH-02, NFR-SEC-07), lưu ở bảng
`device_credentials` (một hàng một máy, `machine_id` UNIQUE). Broker từ chối kết nối từ thiết bị chưa
đăng ký hoặc có thông tin xác thực không hợp lệ (FR-IOT-08).

Thu hồi: đặt `device_credentials.status = REVOKED` và `revoked_at`, rồi gỡ khỏi `passwd`/`acl` của
broker (FR-AUTH-11).

### ACL (FR-IOT-09)

Mỗi thiết bị chỉ được publish/subscribe trên topic thuộc số sê-ri của chính nó. File ACL được sinh
tự động khi đăng ký máy mới, theo mẫu `infra/mosquitto/config/acl.example`:

```
user machine-M001
topic write scentstation/M001/heartbeat
topic write scentstation/M001/status
topic write scentstation/M001/telemetry
topic write scentstation/M001/event
topic write scentstation/M001/command/result
topic read  scentstation/M001/command
topic read  scentstation/M001/config
```

Broker kiểm quyền ghi topic di chúc ngay lúc kết nối: thiếu dòng `status` thì firmware mới bị từ chối
kết nối. Thêm quyền trên broker **trước** khi nạp firmware có di chúc (ADR-0062 mục 8).

Đây là tuyến phòng thủ cuối của BR-012 ở tầng hạ tầng: kể cả khi firmware bị chiếm, thiết bị vẫn
không đọc được topic của máy khác.

### TLS

Môi trường thật bắt buộc TLS cho toàn bộ lưu lượng MQTT (NFR-SEC-02), cổng 8883.

Cấu hình dev hiện tại (`infra/mosquitto/config/mosquitto.conf`) đang để `allow_anonymous true` và
không TLS. **Chỉ hợp lệ trên máy dev.** Các dòng bật `password_file`, `acl_file` và listener 8883 đã
có sẵn dạng comment trong file đó, bật từ tuần 6.

Thiết bị phải tự kết nối lại trong tối đa 60 giây sau khi mạng phục hồi (NFR-REL-04). Thiết bị dùng
keepalive 15 giây và coi là mất kết nối khi broker im lặng 30 giây. Broker coi thiết bị mất kết nối
sau khoảng 22 giây (1,5 lần keepalive) và phát tin di chúc (§2.1).

Ngoại lệ: trong lúc chờ khách bấm nút (đã gửi ACK, tối đa `DISPENSE_PRESS_WINDOW_SEC`), thiết bị không
nối lại để không bỏ sót lượt bấm; mốc 60 giây tính từ khi khách bấm hoặc hết giờ. Kết quả được lưu trên
thiết bị và gửi sau khi nối lại, vẫn trong hạn của FR-DSP-18 nếu mạng đã có.

### Dữ liệu không được xuất hiện trên MQTT

Không bản tin nào được mang: thông tin khách hàng, dữ liệu thanh toán (NFR-DAT-04), tên hoặc định
danh thương hiệu, giá bán. Broker là hạ tầng chia sẻ giữa mọi máy và mọi thương hiệu.

---

## 9. Bảng mã lỗi thiết bị

Sao nguyên văn từ `spec/errors.md` §"Lệnh xịt". **Thiết bị không được tự đặt mã mới** — cần mã mới thì
thêm vào `spec/errors.md` trước.

| Mã | Khi nào |
|---|---|
| `CMD_INVALID_SIGNATURE` | Thiết bị từ chối: chữ ký sai |
| `CMD_EXPIRED` | Thiết bị từ chối: quá TTL |
| `CMD_WRONG_MACHINE` | Thiết bị từ chối: sai máy đích |
| `CMD_DUPLICATE` | Thiết bị từ chối: mã lệnh đã thực hiện |
| `DOOR_OPEN` | Thiết bị từ chối: cửa đang mở |
| `SLOT_EMPTY` | Thiết bị từ chối: ngăn rỗng |
| `ACTUATOR_FAULT` | Cơ cấu không phản hồi |
| `HARD_TIMEOUT` | Vượt `ACTUATOR_MAX_MS`, đã cắt nguồn |
| `NO_CURRENT` | Không phát hiện dòng qua cơ cấu |
| `PRESS_TIMEOUT` | Thiết bị từ chối: khách không bấm nút trong `DISPENSE_PRESS_WINDOW_SEC`, đã tắt đèn — chỉ chuyển `FORFEITED` khi đã ACK và MQTT ổn định; gián đoạn hoặc UNKNOWN thì giữ kiểm tra thủ công (FR-DSP-24, ADR-0068) |

`MACHINE_IN_MAINTENANCE` (bước 6 ở §5.1) nằm ở nhóm "Đơn hàng và thanh toán" trong `spec/errors.md`,
không phải nhóm lệnh xịt.

---

## 10. Ngưỡng số

Các ngưỡng giao dịch trong bảng dưới đọc từ cấu hình theo tên hằng trong
`spec/constraints.md`. Ngưỡng phiên TEST service riêng ở §7.1 được chốt bởi ADR-0047 và định nghĩa trong các policy backend/firmware tương ứng.

| Hằng | Dùng ở |
|---|---|
| `HEARTBEAT_INTERVAL_SEC` | §2 chu kỳ heartbeat, §7 `heartbeat_interval_sec` |
| `MACHINE_UNSTABLE_MISSED` | §2 ngưỡng `UNSTABLE` |
| `MACHINE_OFFLINE_SEC` | §2 ngưỡng `OFFLINE` khi không có tin di chúc (§2.1) |
| `DISPENSE_CMD_TTL_SEC` | §5 `expires_at` — hạn để nhận lệnh và sáng đèn |
| `DISPENSE_PRESS_WINDOW_SEC` | §5.2 thời gian chờ bấm, §7 `press_window_sec` |
| `DISPENSE_ACK_TIMEOUT_SEC` | §6 chờ ACK trước khi chuyển `UNKNOWN` |
| `DISPENSE_RESULT_TIMEOUT_SEC` | §6 chờ thêm kết quả sau cửa sổ bấm trước khi chuyển `UNKNOWN` |
| `ACTUATOR_MAX_MS` | §5.2 hard timeout firmware |
| `ACTUATOR_RUN_MS` | §7 `actuator_run_ms` mặc định |
| `DEVICE_EVENT_BUFFER_MIN` | §4 dung lượng bộ đệm cục bộ |
| `DOOR_OPEN_ALERT_MIN` | §3 ngưỡng cảnh báo cửa mở |
| `WEBHOOK_TO_ARMED_MAX_SEC` | §6 từ webhook tới lúc đèn sáng (NFR-PER-03) |
| `PRESS_TO_ACTUATION_MAX_MS` | §5.2, §6 từ lúc bấm tới lúc kích hoạt (NFR-PER-07) |

---

## 11. Kiểm thử thủ công

```bash
# Nghe toàn bộ lưu lượng
docker exec scent-mqtt mosquitto_sub -t 'scentstation/#' -v

# Giả lập heartbeat
docker exec scent-mqtt mosquitto_pub -t 'scentstation/M001/heartbeat' \
  -m '{"schema_version":1,"machine_serial":"M001","ts":"2026-09-16T08:30:00Z","firmware_version":"1.2.0","configuration_version":1,"operating_mode":"NORMAL"}'
```

Test tự động nằm ở `tests/contract/` (khớp đặc tả này) và `tests/e2e/` (luồng đầy đủ với Device
Simulator). `tests/e2e/test_command_ttl.test.ts` thuộc nhóm test trọng yếu "TTL lệnh xịt"
(`spec/testing.md`, ADR-0010).
