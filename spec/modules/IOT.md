# FR-IOT — Giao tiếp và giám sát thiết bị

> Nguồn: `docs/FR_NFR_SCENTSTATION.md` mục A13 · 16 FR
> Trạng thái AC: **một phần** — FR-IOT-04, 05, 06 (2026-10-26, lộ trình tuần 8), FR-IOT-03 (2026-12-18, ADR-0062), FR-IOT-16 (2026-12-19, ADR-0062 mục 3); các FR khác chưa viết
> Phụ trách: TV1
> Mức chi tiết: AC cho FR có điều kiện; CRUD để dạng phát biểu

Đọc kèm: `spec/glossary.md`, `spec/errors.md`, `spec/constraints.md`, `spec/contracts/mqtt.md`
Mẫu định dạng AC: xem `spec/modules/SLT.md`

---

## FR-IOT-03 — Đánh dấu máy OFFLINE
* **Statement:** Hệ thống phải đánh dấu máy là OFFLINE khi không nhận được heartbeat trong `MACHINE_OFFLINE_SEC` (20 giây cho demo, ADR-0064), hoặc ngay khi broker báo kết nối đang dùng của máy bị đứt (tin di chúc MQTT, ADR-0062).
* **Traces:** BR-006 · **Priority:** M
* **API:** không có endpoint riêng; bản tin vào qua topic `heartbeat` và `status` (`mqtt.md` §2, §2.1)
* **Acceptance criteria:**
  * **AC1 (Hết giờ heartbeat):** Given máy `M` đang `ONLINE`,  
    When không có heartbeat trong `MACHINE_OFFLINE_SEC`,  
    Then `M` chuyển `OFFLINE`, có sự kiện `CONNECTION_LOST` với `evidence = HEARTBEAT_TIMEOUT` và một cảnh báo `MACHINE_OFFLINE` (FR-ALR-01).
  * **AC2 (Tin di chúc):** Given heartbeat gần nhất của `M` mang `connection_id = C`,  
    When broker phát tin di chúc `status` của `M` mang `C`,  
    Then `M` chuyển `OFFLINE` ngay, lịch sử trạng thái nguồn `SYSTEM`, sự kiện `CONNECTION_LOST` với `evidence = BROKER_WILL`, cảnh báo như AC1. Tin di chúc lặp lại không sinh thêm sự kiện hay cảnh báo.
  * **AC3 (Di chúc cũ):** Given `M` đã nối lại và gửi heartbeat với `connection_id = C2`,  
    When di chúc của kết nối cũ `C1` tới muộn, hoặc hệ thống chưa biết mã nào của `M`,  
    Then bỏ qua, `M` giữ nguyên trạng thái; AC1 vẫn áp dụng.
  * **AC4 (Chỉ heartbeat đưa máy về ONLINE):** Given `M` vừa `OFFLINE` do di chúc,  
    When lượt quét định kỳ chạy trong lúc `last_seen_at` còn mới,  
    Then `M` vẫn `OFFLINE`; chỉ heartbeat kế tiếp mới đưa `M` về `ONLINE` (sự kiện `CONNECTION_RESTORED`).
  * **AC5 (Đúng máy):** Tin di chúc mà `machine_serial` không khớp serial trong topic, `state` khác `OFFLINE` hoặc mã sai dạng bị bỏ qua (FR-IOT-09).
* **Test:** `test_FR_IOT_02_03_marks_unstable_then_offline_and_records_alert_once`, `test_FR_IOT_03_broker_will_marks_offline_without_waiting_offline_threshold`, `test_FR_IOT_03_stale_will_of_old_connection_is_ignored`, `test_FR_IOT_03_will_ignored_when_heartbeat_has_no_connection_id`, `test_FR_IOT_03_sweep_never_restores_online_after_will`, `test_FR_IOT_09_will_on_another_machine_topic_is_rejected`, `test_FR_IOT_03_real_broker_will_marks_offline_and_stale_will_is_ignored`, `test_FR_IOT_03_each_connection_registers_will_with_its_own_connection_id`

---

## FR-IOT-04 — Telemetry của thiết bị
* **Statement:** Thiết bị phải gửi dữ liệu telemetry gồm trạng thái cửa, trạng thái cơ cấu xịt của từng slot và trạng thái nguồn điện. Máy không có load cell nên telemetry không mang số đo khối lượng (ADR-0019).
* **Traces:** BR-005, BR-006 · **Priority:** M
* **API:** `GET /machines/{id}/sensor-readings` (bản tin vào qua topic `telemetry`, `spec/contracts/mqtt.md`)
* **Acceptance criteria:**
  * **AC1 (Lưu bản tin):** Given máy `M` gửi telemetry có `door_open`, `power_status` và hai slot kèm `actuator_status`,  
    When nền tảng nhận bản tin,  
    Then `sensor_readings` có một số đo `DOOR_OPEN`, một `POWER_STATUS` (mức máy) và cho từng slot một `ACTUATOR_STATUS`, cùng `measured_at` lấy từ `ts` của bản tin.
  * **AC2 (Tra cứu):** Given máy `M` có số đo trong và ngoài khoảng `[from, to)`,  
    When Operations Staff gọi `GET /machines/{M}/sensor-readings?from&to&slotId&readingType`,  
    Then hệ thống trả các số đo của `M` thỏa bộ lọc, mới nhất trước, có phân trang; `from ≥ to` trả HTTP 400 `VALIDATION_ERROR`.
  * **AC3 (Phân quyền):** Given người gọi không có quyền `machine.view` (ví dụ Brand Admin),  
    When gọi endpoint,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`. Máy không tồn tại trả HTTP 404 `NOT_FOUND`.
* **Test:** `test_FR_IOT_04_list_sensor_readings`

---

## FR-IOT-05 — Sự kiện thiết bị
* **Statement:** Thiết bị phải gửi sự kiện khởi động, tắt máy, kết nối lại, chuyển chế độ bảo trì, lỗi cảm biến và lỗi xịt.
* **Traces:** BR-006 · **Priority:** M
* **API:** `GET /machines/{id}/device-events` (bản tin vào qua topic `event`)
* **Acceptance criteria:**
  * **AC1 (Lưu và khử trùng):** Given máy `M` gửi sự kiện `deviceEventId = E`,  
    When thiết bị gửi lại đúng sự kiện `E` sau khi kết nối lại,  
    Then `device_events` chỉ có một bản ghi cho `(M, E)` (`uq_device_event`, FR-IOT-11).
  * **AC2 (Tra cứu):** Given máy `M` có các sự kiện trong khoảng `[from, to)`,  
    When Operations Staff gọi `GET /machines/{M}/device-events`,  
    Then hệ thống trả sự kiện của `M` (loại, payload, thời điểm phát sinh và nhận), mới nhất trước, có phân trang; sự kiện của máy khác không lẫn vào.
  * **AC3 (Phân quyền):** Như FR-IOT-04 AC3.
* **Test:** `test_FR_IOT_05_list_device_events`

---

## FR-IOT-06 — Gửi lệnh và cấu hình xuống thiết bị
* **Statement:** Hệ thống phải gửi lệnh xịt, lệnh chẩn đoán, yêu cầu báo cáo trạng thái và cập nhật cấu hình tới thiết bị qua MQTT.
* **Traces:** BR-004 · **Priority:** M
* **API:** `POST /machines/{id}/config/push`
* **Acceptance criteria:**
  * **AC1 (Đẩy lại cấu hình):** Given máy `M` đang `configuration_version = v`, người gọi có quyền `machine.operate` và đã xác thực lại,  
    When gọi `POST /machines/{M}/config/push`,  
    Then hệ thống tăng `configuration_version` lên `v + 1`, publish ngay bản tin `config` (retain) mang `configuration_version = v + 1` theo `spec/contracts/mqtt.md` §7 — kể cả khi nội dung cấu hình không đổi — ghi AuditLog và trả HTTP 202 cùng `Machine`.
  * **AC2 (Chưa xác thực lại):** Given người gọi chưa xác thực lại trong `REAUTH_TOKEN_TTL_SEC`,  
    When gọi endpoint,  
    Then hệ thống từ chối với HTTP 403 `REAUTH_REQUIRED` và không đổi version.
  * **AC3 (Phân quyền):** Given người gọi là Brand Admin hoặc Inventory Staff,  
    When gọi endpoint,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
  * **AC4 (Lệnh xịt):** Lệnh `CUSTOMER` và `DIAGNOSTIC` đi qua topic `command` có chữ ký và TTL — xem FR-DSP-06, FR-MNT-09.
* **Test:** `test_FR_IOT_06_push_machine_config`

---

<!-- Các FR còn lại (FR-IOT-01 ÷ 03, 07 ÷ 15): chép từ docs/ mục A13, bổ sung AC theo mẫu ở trên. -->

---

## FR-IOT-16 — Đối chiếu bình theo slot
* **Statement:** Hệ thống phải cho tài khoản nền tảng đối chiếu theo từng slot chai hệ thống ghi với trạng thái bình máy báo, kèm số lượt và số ml đã xịt của chai đang lắp, tách lượt khách và lượt thử (ADR-0062 mục 3).
* **Traces:** BR-005, BR-008 · **Priority:** M · ADR-0062, ADR-0060
* **API:** `GET /machines/{id}/slot-reconciliation` (quyền `machine.view`)
* **Acceptance criteria:**
  * **AC1 (Mỗi slot một dòng):** Given máy `M`,  
    When tài khoản nền tảng xem đối chiếu,  
    Then mỗi slot của `M` có đúng một dòng theo số slot, gồm chai hệ thống ghi (mã chai, sản phẩm, lúc lắp) hoặc "không có chai", trạng thái máy báo và thời điểm đo của bản tin gần nhất.
  * **AC2 (Tin được bản tin nào):** Trạng thái máy báo lấy từ số đo `BOTTLE_PRESENCE` mới nhất của slot. Nếu máy không `ONLINE`, bản tin nhận cách đây quá `MACHINE_OFFLINE_SEC`, chưa có bản tin, hoặc máy tự báo `UNKNOWN` thì trạng thái là `UNKNOWN`; thời điểm đo vẫn hiện nếu có. Cùng quy tắc với cấu hình kiosk (ADR-0060).
  * **AC3 (Kết quả):** `MATCH` khi hệ thống có chai và máy báo `PRESENT`, hoặc không có chai và máy báo `ABSENT`; `UNKNOWN` khi máy báo `UNKNOWN`; còn lại `MISMATCH`.
  * **AC4 (Lượt và ml):** Số lượt đếm các lệnh xịt có kết quả thành công trên slot, chạy từ lúc lắp chai đang lắp; lượt khách (`CUSTOMER`) và lượt thử của nhân viên (`DIAGNOSTIC`) tách hai số. Số ml = số lượt × liều hiệu chuẩn hiện tại, là ước tính vì máy không cân chai (ADR-0019). Lượng còn lại là lượng ước tính của chai đang lắp.
  * **AC5 (Phạm vi):** Given Brand Admin, Then hệ thống từ chối 403: bảng có mọi slot của máy (BR-012). Máy không tồn tại trả 404.
  * **AC6 (Giới hạn):** Công tắc chỉ biết có bình, không biết đúng bình. Đúng bình vẫn dựa vào mã tem và ảnh của phiếu nạp. Bảng chỉ hiển thị, không khóa slot (khóa slot là FR-MCH-21).
* **Test:** `test_FR_IOT_16_*` (`tests/integration/test_iot_slot_reconciliation.test.ts`, `tests/unit/slot-reconciliation.test.ts`, `apps/admin-web/src/routes/machines/SlotReconciliationCard.test.tsx`)
