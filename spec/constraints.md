# Ngưỡng số

**Đây là nguồn duy nhất.** Mọi giá trị dưới đây phải đọc từ cấu hình, không hardcode trong code.

## Thiết bị và kết nối

| Hằng | Giá trị | FR |
|---|---|---|
| `HEARTBEAT_INTERVAL_SEC` | 5 | FR-IOT-01 |
| `MACHINE_UNSTABLE_MISSED` | 2 | FR-IOT-02 |
| `MACHINE_OFFLINE_SEC` | 20 | FR-IOT-03 |
| `MACHINE_STATUS_POLL_SEC` | 2 | FR-IOT-02, FR-IOT-03 |
| `WIFI_CONNECT_TIMEOUT_MS` | 5000 | NFR-REL-04 |
| `WIFI_CLOUD_UNREACHABLE_MS` | 10000 | NFR-REL-04 |
| `WIFI_PRIMARY_PROBE_MS` | 20000 | NFR-REL-04 |
| `DEVICE_EVENT_BUFFER_MIN` | 500 | NFR-REL-05 |

Các mốc phục vụ demo (ADR-0064): heartbeat mỗi 5 giây, thiếu 2 nhịp thì `UNSTABLE` (10 giây),
không nhận heartbeat trong 20 giây thì `OFFLINE`; thời gian tính từ heartbeat cuối máy chủ nhận.
Tin di chúc MQTT hợp lệ đưa máy về `OFFLINE` ngay khi backend nhận được, không chờ ngưỡng này.
Web lấy trạng thái máy, MQTT monitor và thông tin Wi-Fi mỗi `MACHINE_STATUS_POLL_SEC` khi tab hiển thị.
Chu kỳ telemetry vẫn bằng hai lần heartbeat (10 giây); backend gửi các chu kỳ mới qua cấu hình MQTT.
Keepalive firmware vẫn 15 giây; mốc dự phòng 20 giây không phụ thuộc việc broker có phát di chúc sớm.

Lịch chuyển Wi-Fi cho demo: thử kết nối mỗi mạng tối đa `WIFI_CONNECT_TIMEOUT_MS` (5 giây),
thử đường còn lại khi Wi-Fi đã kết nối nhưng ứng dụng thấy mất MQTT liên tục
`WIFI_CLOUD_UNREACHABLE_MS` (10 giây), quét tìm mạng chính khi đang dùng backup mỗi
`WIFI_PRIMARY_PROBE_MS` (20 giây). Hoãn chuyển/quét khi khách hoặc TEST đang giữ quyền.
Các mốc này được sinh vào `WifiTiming.generated.h` và cần nạp lại firmware; không nằm trong config MQTT.
Thời gian thực tế còn cộng nhận diện mất link, quét AP, cấp IP, NTP/TLS và các lần gọi mạng đang chặn.

## Đơn hàng và lệnh xịt

| Hằng | Giá trị | FR |
|---|---|---|
| `ORDER_PAYMENT_TTL_SEC` | 300 | FR-ORD-09 |
| `ORDER_STATUS_POLL_MAX_SEC` | 3 | FR-ORD-11 |
| `DISPENSE_CMD_TTL_SEC` | 15 | FR-DSP-06 |
| `DISPENSE_ACK_TIMEOUT_SEC` | 10 | FR-DSP-18 |
| `DISPENSE_PRESS_WINDOW_SEC` | 15 | FR-DSP-22, FR-DSP-24 |
| `DISPENSE_RESULT_TIMEOUT_SEC` | 15 | FR-DSP-18 |
| `ORDER_MONITOR_POLL_SEC` | 1 | FR-ORD-18, FR-ORD-19, FR-AUD-11 |
| `WEBHOOK_TO_ARMED_MAX_SEC` | 5 | NFR-PER-03 |
| `PRESS_TO_ACTUATION_MAX_MS` | 300 | NFR-PER-07 |
| `PAID_QUEUE_MAX_SEC` | 20 | FR-ORD-34 |
| `READY_CONFIRM_MAX_SEC` | 30 | FR-ORD-43, ADR-0062 |

Theo ADR-0007 và ADR-0067 (demo đơn hàng), các mốc lệnh xịt tách bạch: `DISPENSE_CMD_TTL_SEC` đo từ lúc tạo
lệnh tới lúc thiết bị nhận và **sáng đèn**; `DISPENSE_PRESS_WINDOW_SEC` đo từ lúc sáng đèn tới lúc
khách **bấm**; `DISPENSE_ACK_TIMEOUT_SEC` đo từ gửi tới ACK (10 giây); sau ACK,
`DISPENSE_RESULT_TIMEOUT_SEC` cộng thêm vào cửa sổ bấm trước khi lệnh thành `UNKNOWN` (15 + 15 = 30 giây). `WEBHOOK_TO_ARMED_MAX_SEC`
thay cho `WEBHOOK_TO_ACTUATION_MAX_SEC` cũ.

Theo ADR-0062 mục 4, trả tiền xong máy chủ chưa tạo lệnh ngay: kiosk chờ khách chạm "Tôi đã sẵn
sàng". `READY_CONFIRM_MAX_SEC` đo từ `paid_at`; quá mốc này mà khách chưa chạm thì máy chủ tự tạo lệnh,
nên khách có tối đa `READY_CONFIRM_MAX_SEC` + `DISPENSE_PRESS_WINDOW_SEC` giây. `WEBHOOK_TO_ARMED_MAX_SEC`
đo từ lúc sẵn sàng (khách chạm, hoặc hết `READY_CONFIRM_MAX_SEC`), không đo từ lúc nhận tiền.
Theo ADR-0067, `PAID_QUEUE_MAX_SEC` đo từ mốc sẵn sàng: lấy mốc sớm hơn giữa lần xác nhận
và `paid_at + READY_CONFIRM_MAX_SEC`; chưa xác nhận thì dùng mốc tự sẵn sàng. Không xác nhận
thì tổng thời gian tới lỗi chờ lượt là 30 + 20 = 50 giây, xác nhận muộn không kéo dài hạn.

## An toàn thiết bị

| Hằng | Giá trị | FR |
|---|---|---|
| `ACTUATOR_MAX_MS` | 3500 | NFR-SAF-01; ADR-0020, cần đo trên phần cứng |
| `ACTUATOR_RUN_MS` | 100 | lượt xịt mặc định 0,1 giây, đồng bộ firmware; hiệu chuẩn theo từng slot |

`ACTUATOR_MAX_MS` là hard timeout ở firmware, nằm ngoài mọi logic nghiệp vụ.

## Xác thực

| Hằng | Giá trị | FR |
|---|---|---|
| `ACCESS_TOKEN_TTL_MIN` | 60 | FR-AUTH-02 |
| `REFRESH_TOKEN_TTL_DAYS` | 7 | FR-AUTH-02 |
| `LOGIN_LOCKOUT_ATTEMPTS` | 5 | FR-AUTH-03 |
| `LOGIN_LOCKOUT_MIN` | 15 | FR-AUTH-03 |
| `SESSION_REVOKE_MAX_SEC` | 60 | FR-AUTH-10 |
| `REAUTH_TOKEN_TTL_SEC` | 300 | FR-AUTH-09 |
| `BRAND_REGISTER_RATE_LIMIT_PER_MIN` | 5 | FR-USR-06, ADR-0013 |
| `EMAIL_VERIFICATION_TOKEN_TTL_HOURS` | 24 | FR-USR-07, ADR-0013 (legacy) |
| `EMAIL_VERIFICATION_CODE_TTL_MIN` | 15 | FR-USR-07, ADR-0040 |
| `EMAIL_VERIFICATION_CODE_MAX_ATTEMPTS` | 5 | FR-USR-07, ADR-0040 |
| `EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC` | 60 | FR-USR-07, ADR-0040 |
| `PASSWORD_RESET_TOKEN_TTL_MIN` | 30 | FR-AUTH-13, ADR-0030 |
| `PASSWORD_RESET_RATE_LIMIT_PER_MIN` | 5 | FR-AUTH-13, ADR-0030 |

## Hóa đơn thuê slot

| Hằng | Giá trị | FR |
|---|---|---|
| `RENTAL_EXPIRING_DAYS` | 7 | FR-EXP-05 |
| `RENTAL_NOTICE_DAYS` | [7, 3] | FR-EXP-01, FR-EXP-02 |
| `RENTAL_CHECKOUT_HOLD_MIN` | 15 | FR-SLT-35, FR-SLT-39 |
| `RENTAL_MAX_STOCKING_DAYS` | 30 | FR-SLT-42, FR-INV-33 |
| `GRACE_PERIOD_DEFAULT_DAYS` | 7 | FR-EXP-07 |
| `RETURN_PICKUP_MAX_DAYS` | 14 | FR-EXP-28 |
| `RETURN_AUTO_RECEIVE_DAYS` | 7 | FR-EXP-30 |
| `RETURN_DAMAGE_REPORT_HOURS` | 48 | FR-EXP-31 |
| `SLOT_SWAP_WINDOW_HOURS` | 48 | FR-SLT-55 |
| `BRAND_MAX_HELD_SLOTS` | 5 | FR-SLT-56 |
| `OUTAGE_COMPENSATION_MIN_HOURS` | 24 | FR-SLT-57, FR-SLT-58 |
| `RELOCATION_RESPONSE_DAYS` | 7 | FR-SLT-59, FR-SLT-60 |
| `INTEREST_MIN_RANKED_SLOTS` | 3 | FR-SLT-62 |

Phí lưu kho ân hạn **không** phải hằng ngưỡng: Platform Super Admin đặt số tiền mỗi ngày cho từng slot
(`machine_slots.grace_fee_per_day`), hóa đơn chụp lại lúc tạo (ADR-0037, FR-EXP-10).

`RENTAL_CHECKOUT_HOLD_MIN` là thời gian một phiên thanh toán chưa trả tiền giữ chỗ **mọi** slot của nó;
hết giờ thì phiên bị hủy và mọi hóa đơn `DRAFT` của phiên chuyển `CANCELLED` (ADR-0008). `RENTAL_MAX_STOCKING_DAYS` là số ngày tối đa từ lúc thanh toán tới lúc lắp chai
đầu tiên; quá mốc thì hóa đơn tự kích hoạt (ADR-0006). Thời hạn gói thuê, tỷ lệ ưu đãi và mức bồi
thường **không** phải hằng ngưỡng — chúng là dữ liệu danh mục trong `rental_packages` và
`storage_plans`, do Platform Super Admin cấu hình.

Theo ADR-0014: `GRACE_PERIOD_DEFAULT_DAYS` là độ dài ân hạn mặc định khi hóa đơn vào `GRACE`, Super Admin
vẫn sửa được cho từng hóa đơn. `RETURN_PICKUP_MAX_DAYS` tính từ lúc hàng trả về sẵn sàng; quá hạn thì hàng
chuyển sở hữu về nền tảng. `SLOT_SWAP_WINDOW_HOURS` tính từ lúc thanh toán hóa đơn. `BRAND_MAX_HELD_SLOTS`
đếm slot **chưa thanh toán**, cộng dồn trên mọi phiên thanh toán đang mở của một thương hiệu.

## Phiếu khiếu nại hoàn tiền

| Hằng | Giá trị | FR |
|---|---|---|
| `REFUND_CLAIM_SLA_HOURS` | 24 | FR-ORD-32 |
| `REFUND_CLAIM_MAX_OPEN_DAYS` | 30 | FR-ORD-32 |
| `REFUND_CLAIM_RATE_LIMIT_PER_MIN` | 5 | FR-ORD-29 |
| `REFUND_CLAIM_CONTACT_RETENTION_DAYS` | 30 | FR-ORD-31 |
| `REFUND_CLAIM_LOOKUP_RATE_LIMIT_PER_MIN` | 10 | FR-ORD-36, ADR-0031 |
| `REFUND_CLAIM_MANUAL_MAX_AGE_DAYS` | 30 | FR-ORD-41, ADR-0052 |
| `REFUND_CLAIM_MANUAL_MAX_OPEN_PER_EMAIL` | 3 | FR-ORD-41, ADR-0052 |
| `REFUND_CLAIM_MATCH_WINDOW_HOURS` | 3 | FR-ORD-42, ADR-0052 |

Theo ADR-0012. `REFUND_CLAIM_SLA_HOURS` là mục tiêu xử lý của BR-002 — quá hạn thì cảnh báo, không tự
đóng phiếu. `REFUND_CLAIM_RATE_LIMIT_PER_MIN` tính theo địa chỉ IP gửi khiếu nại trên trang công khai.
`REFUND_CLAIM_LOOKUP_RATE_LIMIT_PER_MIN` tính theo địa chỉ IP tra cứu phiếu trên trang công khai
(ADR-0031).

Theo ADR-0052 (khiếu nại không cần mã): `REFUND_CLAIM_MANUAL_MAX_AGE_DAYS` là số ngày xa nhất khách khai được cho
thời điểm trả tiền; `REFUND_CLAIM_MANUAL_MAX_OPEN_PER_EMAIL` là số phiếu loại này đang mở tối đa của một email;
`REFUND_CLAIM_MATCH_WINDOW_HOURS` là khoảng giờ trước và sau giờ khách khai để gợi ý đơn cho nhân viên.

## Tồn kho và cảnh báo

| Hằng | Giá trị | FR |
|---|---|---|
| `DOOR_OPEN_ALERT_MIN` | 5 | FR-ALR-03 |
| `CONSECUTIVE_FAIL_ALERT` | 3 | FR-ALR-04 |
| `ALERT_ESCALATE_AFTER_HOURS` | 24 | FR-ALR-14, ADR-0037 |
| `BATCH_EXPIRY_WARN_DAYS` | 30 | FR-INV-20 |
| `INVENTORY_TOLERANCE_PCT` | 10 | BR-005 |
| `EMAIL_MAX_ATTEMPTS` | 5 | FR-ALR-16, ADR-0017 |
| `EMAIL_RETRY_INTERVAL_MIN` | 10 | FR-ALR-16, ADR-0017 |
| `SHIPMENT_PHOTO_MAX_PER_KIND` | 3 | FR-INV-22, ADR-0024 |
| `SHIPMENT_PHOTO_MAX_BYTES` | 5242880 | FR-INV-22, ADR-0024 |
| `SHIPMENT_PHOTO_MAX_EDGE_PX` | 1600 | FR-INV-22, ADR-0024 |
| `SHIPMENT_EVIDENCE_MAX_FILES` | 3 | ADR-0055 |
| `SHIPMENT_EVIDENCE_VIDEO_MAX_BYTES` | 52428800 | ADR-0055 |
| `SHIPMENT_RECEIVE_MAX_BOTTLES` | 2000 | FR-INV-26, ADR-0025 |
| `SHIPMENT_MIN_TOTAL_VOLUME_ML` | 500 | FR-INV-22 |
| `PLATFORM_BOTTLE_MAX_ML` | 500 | FR-INV-22, FR-INV-40, ADR-0038, ADR-0061 |
| `DECANT_LOSS_MAX_PERCENT` | 2 | FR-INV-40, ADR-0038 |

## Bảo trì

| Hằng | Giá trị | FR |
|---|---|---|
| `PERIODIC_MAINTENANCE_DEFAULT_DAYS` | 30 | FR-MNT-18, ADR-0037 |
| `PERIODIC_MAINTENANCE_REMIND_DAYS` | 3 | FR-MNT-19, ADR-0037 |
| `MAINTENANCE_OVERDUE_REMIND_HOURS` | 24 | FR-ALR-14, ADR-0037 |
| `AUTO_TICKET_DUE_HOURS` | 24 | FR-ALR-13, ADR-0038 |
| `OFFLINE_TICKET_AFTER_MIN` | 30 | FR-ALR-13, ADR-0038 |

`PERIODIC_MAINTENANCE_DEFAULT_DAYS` phải bằng giá trị mặc định của `periodic_maintenance_interval_days` và
`next_periodic_maintenance_at` trong `schema.sql`.

## Bằng chứng camera an ninh

| Hằng | Giá trị | FR |
|---|---|---|
| `CAMERA_WINDOW_PADDING_SEC` | 60 | FR-ORD-38, FR-INV-38, ADR-0032 |
| `CAMERA_CLIP_MAX_BYTES` | 20971520 | FR-ORD-38, FR-INV-38, ADR-0032 |
| `CAMERA_IMAGE_MAX_BYTES` | 5242880 | FR-ORD-38, FR-INV-38, ADR-0032 |
| `CAMERA_IMAGE_MAX_EDGE_PX` | 1920 | FR-ORD-38, FR-INV-38, ADR-0032 |
| `CAMERA_EVIDENCE_MAX_PER_TARGET` | 5 | FR-ORD-38, FR-INV-38, ADR-0032 |
| `CAMERA_EVIDENCE_URL_TTL_SEC` | 300 | FR-ORD-39, FR-INV-38, ADR-0032 |
| `CAMERA_FOOTAGE_REQUEST_MAX_DAYS` | 14 | FR-INV-39, ADR-0032 |
| `CAMERA_REFILL_EVIDENCE_RETENTION_DAYS` | 90 | FR-INV-38, ADR-0032 |
| `BOTTLE_EVENT_PHOTO_MAX_BYTES` | 5242880 | FR-MCH-21, FR-MCH-23, ADR-0066 |

`CAMERA_WINDOW_PADDING_SEC` nới hai đầu khung giờ hệ thống đề xuất (đơn: từ lúc trả tiền tới lúc có kết
quả lệnh xịt; phiếu nạp: từ lúc mở tới lúc đóng). `CAMERA_FOOTAGE_REQUEST_MAX_DAYS` không được lớn hơn số
ngày đầu ghi giữ hình. Bằng chứng phiếu khiếu nại xóa theo `REFUND_CLAIM_CONTACT_RETENTION_DAYS`.

## Sản phẩm

| Hằng | Giá trị | FR |
|---|---|---|
| `PRODUCT_IMAGE_MAX_BYTES` | 5242880 | FR-PRD-01, ADR-0020 |
| `PRODUCT_IMAGE_MAX_EDGE_PX` | 1200 | FR-PRD-01, ADR-0020 |
| `SPRAY_REFERENCE_DOSAGE_ML` | 0.12 | FR-PRD-01 |

`SPRAY_REFERENCE_DOSAGE_ML` là liều tham khảo cho một lượt xịt, chỉ dùng để form sản phẩm ước tính số
lượt mỗi chai và tiền nước hoa mỗi lượt, giúp thương hiệu chọn giá. Lượng thật bị trừ sau mỗi lượt vẫn
là `machine_slots.calibrated_dosage_ml` do kỹ thuật hiệu chuẩn theo từng slot (ADR-0019).

## Thương hiệu

| Hằng | Giá trị | FR |
|---|---|---|
| `BRAND_LOGO_MAX_BYTES` | 2097152 | FR-BND-06, ADR-0022 |
| `BRAND_LOGO_MAX_EDGE_PX` | 512 | FR-BND-06, ADR-0022 |

## Định danh nhân sự

| Hằng | Giá trị | FR |
|---|---|---|
| `STAFF_IDENTITY_IMAGE_MAX_BYTES` | 5242880 | FR-USR-08, ADR-0066 |
| `STAFF_IDENTITY_RETENTION_DAYS` | 365 | FR-USR-08, ADR-0066 |

`STAFF_IDENTITY_RETENTION_DAYS` tính từ lúc tài khoản bị vô hiệu hóa; không nhỏ hơn thời gian giữ nhật ký kiểm
toán (NFR-DAT-03) để còn truy vết sự kiện chai cũ.

## Kiosk và giới hạn

| Hằng | Giá trị | FR |
|---|---|---|
| `KIOSK_IDLE_TIMEOUT_SEC` | 60 | NFR-USA-02 |
| `KIOSK_CATALOG_POLL_SEC` | 2 | FR-IOT-13, FR-INV-30, FR-MNT-06 |
| `KIOSK_REQUEST_TIMEOUT_SEC` | 30 | FR-ORD-08, FR-IOT-13 |
| `KIOSK_BUSY_RETRY_SEC` | 30 | FR-ORD-35, NFR-SEC-06 |
| `KIOSK_MIN_FONT_PX` | 18 | NFR-USA-04 |
| `ORDER_RATE_LIMIT_PER_MIN` | 10 | NFR-SEC-06 |
| `KIOSK_SELECT_RESPONSE_MAX_MS` | 500 | NFR-PER-01 |

`KIOSK_REQUEST_TIMEOUT_SEC` và `KIOSK_BUSY_RETRY_SEC` dùng chung cho kiosk web/Flutter,
tách khỏi heartbeat ESP. Giảm heartbeat để demo không rút ngắn thời gian chờ cổng thanh toán
hoặc làm kiosk thử tạo đơn quá dày khi máy đang bận.

Kiosk web và Flutter nhận lại danh mục/trạng thái thiết bị mỗi `KIOSK_CATALOG_POLL_SEC` (2 giây),
cùng nhịp hiển thị trạng thái trên web quản trị. Các mốc chập chờn/mất kết nối vẫn do backend
quyết định theo heartbeat 5 giây, ngưỡng 10/20 giây hoặc Last Will; kiosk không tự đổi trạng thái máy.
