# ADR-0038 — Hoàn thiện hệ thống theo nhận xét Review 2

**Ngày:** 2026-12-05 · **Trạng thái:** đề xuất · **Người quyết:** TV1

Gộp mọi thay đổi contract cần cho Review 2 vào một ADR. ADR này bổ sung ADR-0017 (tồn kho, phiếu nạp),
ADR-0018 (bồi thường), ADR-0025 (chai sinh khi nhận hàng), ADR-0034 (dung tích chai) và ADR-0037 (bảo
trì, hợp đồng v2.0).

## Bối cảnh

Hội đồng Review 2 hỏi 11 câu (R2-1 … R2-11, tài liệu "Rà soát nhận xét hội đồng Review 1 và 2"). Đối
chiếu với code sau commit `fe4a93a` (Review 1):

| # | Hội đồng hỏi | Hiện trạng | Mục |
|---|---|---|---|
| R2-1 | Luồng báo cáo thống kê | Có 7 báo cáo. FR-RPT-13 (thời gian chạy/ngừng, tần suất cảnh báo theo máy) và FR-RPT-14 (xuất CSV) đã có trong đặc tả nhưng chưa có code | 6 |
| R2-2 | Bị trộm thì ai chịu, phòng ngừa ra sao | Có camera (ADR-0032), cảnh báo cửa mở quá 5 phút, nhật ký điều chỉnh tồn kho; hợp đồng v2.0 Điều 16 ghi trách nhiệm. Chưa báo **ngay** khi cửa mở mà không có phiếu | 3 |
| R2-3 | Bảo trì xong phải có ảnh/video | Xong ở ADR-0036, ADR-0037 | — |
| R2-4 | Quản lý số ml thương hiệu giao | Dung tích khai báo nhập tự do; kho không ghi dung tích thực nhận; không theo dõi được ml từ lúc nhận tới lúc lắp | 4, 5 |
| R2-5 | Nhân viên kho tráo hàng giả | Có giấy tờ chính hãng của lô (FR-INV-33 ÷ 35) và camera lúc nạp. Hệ thống chưa có bước chiết, nên không ghi được chai nào lắp vào máy lấy từ chai gốc nào, ai chiết | 5 |
| R2-6 | Biết máy đã xịt thành công | Có 3 mốc ACK/RESULT và camera. Máy không có cảm biến tia xịt | 8 |
| R2-7 | Lượt cuối không đủ liều | Đã làm; chưa ghi cách xử lý phần dư dưới một liều | 8 |
| R2-8 | Trả tiền đúng slot | Đã làm | 9 |
| R2-9 | Bảo quản theo nhiệt độ | Hợp đồng v2.0 Điều 15.1 tạm ghi "điều kiện thông thường". FR-INV-20 (lô sắp hết hạn) có đặc tả và hằng `BATCH_EXPIRY_WARN_DAYS` nhưng chưa có code | 7, 8 |
| R2-10 | Phân quyền từng slot | Đã làm | 9 |
| R2-11 | Lệnh bảo hành, bảo trì | Bảo trì định kỳ xong ở ADR-0037. FR-ALR-13 (tự tạo phiếu từ cảnh báo) chưa có code; chưa có phiếu bảo hành | 1, 2 |

**Quy trình kho thực tế khác mô hình dữ liệu.** Đặc tả hiện coi mỗi chai thương hiệu gửi tới là một dòng
`bottles` và lắp thẳng vào máy. Thực tế kho **mở chai gốc của thương hiệu và chiết sang chai của nền tảng**
có dung tích riêng, rồi mới lắp chai nền tảng vào máy. Một chai gốc có thể chiết ra nhiều chai nền tảng,
hoặc nhiều chai gốc gộp vào một chai nền tảng. Mục 5 đưa bước chiết vào hệ thống.

**Phần cứng gác lại.** Nhóm chưa lắp cảm biến cửa và cảm biến nhiệt độ (bo FP2 đang làm lại). Vì vậy:

- Mục 3 chỉ làm phía máy chủ. Firmware đã gửi `door_open` theo `mqtt.md` §3 và đã có sẵn chỗ đọc công
  tắc cửa (`DOOR_SENSOR_PIN`, hiện là `-1` nên luôn báo cửa đóng). Demo bằng Device Simulator.
- R2-9 chỉ viết quy trình (mục 8), không đo nhiệt độ.

Các việc dưới đây **đổi lược đồ và API trong giai đoạn đóng băng code**, như ADR-0037. Nhóm phải hỏi
giảng viên về phạm vi trước khi làm các mục 2, 4, 5, 6. Mục 5 là thay đổi lớn nhất.

**Không làm trong ADR này:** lắp cảm biến cửa và nhiệt độ; cảm biến xác nhận tia xịt (R2-6); kiểm tra
ngẫu nhiên trong hệ thống (chỉ là quy trình, mục 8); gắn lô hàng với slot (Q14 của ADR-0037); chiết dở dang
(mở chai gốc mà chưa rót hết, xem mục 5.2).

## Phương án đã cân nhắc

1. **Bước chiết: bảng chai nền tảng riêng, hay dùng chung `bottles`.** Lắp chai, trừ liều, cảnh báo sắp
   hết, tháo chai, trả hàng, thanh lý, hết hạn và bồi thường đều chạy trên `bottles`. Bảng riêng nghĩa là
   viết lại hết các luồng đó. Chọn dùng chung: thêm `bottles.kind` (`ORIGINAL` là chai gốc, `PLATFORM` là
   chai nền tảng) và trạng thái `DECANTED` cho chai gốc đã chiết. Các truy vấn đang lọc `IN_STOCK`,
   `INSTALLED`, … tự loại chai `DECANTED`.
2. **Tem niêm phong: thương hiệu dán, hay kho dán.** Chai gốc bị mở khi chiết nên tem của thương hiệu không
   đi tới máy. Chọn kho dán tem lên chai nền tảng ngay sau khi chiết. Tem chứng minh chai không bị tráo
   **từ lúc chiết tới lúc lắp**, và ghi được ai chiết, ai lắp. Tem **không** chặn được chính người chiết
   pha hàng giả lúc chiết; phần này dựa vào ảnh chai gốc còn niêm phong, đối chiếu ml và camera (mục 5).
3. **Tự tạo phiếu: ALR gọi thẳng MNT, hay MNT đăng ký handler.** MNT đã import ALR (`raiseAlert`), nên ALR
   gọi MNT sẽ tạo vòng phụ thuộc. Chọn handler: ALR khai báo token, MNT cung cấp, giống
   `RENTAL_CHECKOUT_PAYMENT_HANDLER` ở `slt/checkout-payment.handler.ts`.
4. **Máy mất kết nối: tạo phiếu ngay khi có cảnh báo, hay chờ một khoảng.** `MACHINE_OFFLINE` sinh sau
   `MACHINE_OFFLINE_SEC` (90 giây), nên mạng chập chờn cũng có cảnh báo. Chọn chờ
   `OFFLINE_TICKET_AFTER_MIN` phút mới tạo phiếu.
5. **Phiếu bảo hành: thêm enum loại phiếu, hay dùng `category`.** `maintenance_tickets.category` đã là
   chuỗi tự do và phiếu định kỳ đã dùng giá trị `PERIODIC_INSPECTION`. Chọn `category = 'WARRANTY'`, chỉ
   thêm hai cột thông tin bảo hành.
6. **Lô sắp hết hạn: cảnh báo (`alerts`), hay thông báo (`notifications`).** `alerts.machine_id` là
   `NOT NULL`, còn lô nằm trong kho thì không thuộc máy nào. Chọn thông báo.

## Quyết định

### 1. Tự tạo phiếu bảo trì từ cảnh báo (FR-ALR-13, R2-11)

**1.1. Loại cảnh báo tự tạo phiếu.** Danh sách cố định trong code, không cho cấu hình trên giao diện:

| Loại cảnh báo | Khi nào tạo phiếu | Ghi chú |
|---|---|---|
| `CONSECUTIVE_DISPENSE_FAILURES` | Ngay khi cảnh báo được tạo | Slot đã tự `MAINTENANCE` (FR-ALR-04, FR-MCH-18) |
| `ACTUATOR_FAULT` | Ngay khi cảnh báo được tạo | Loại mới, xem mục 1.2 |
| `MACHINE_OFFLINE` | Máy vẫn `OFFLINE` sau `OFFLINE_TICKET_AFTER_MIN` phút tính từ `last_seen_at` | Job quét, gắn với cảnh báo `MACHINE_OFFLINE` còn mở của máy |

Các loại khác (cửa mở, sắp hết hàng, quá hạn bảo trì, …) không tự tạo phiếu (FR-ALR-13 AC2).

**1.2. Hoàn thiện FR-ALR-05.** Hiện chưa có đường nào sinh cảnh báo khi thiết bị báo lỗi cơ cấu; test
`test_FR_ALR_05_device_error_alert` gọi thẳng `raiseAlert`. Làm đúng `mqtt.md` §3: telemetry có
`slots[].actuator_status = FAULT` thì IOT gọi `raiseAlert` loại `ACTUATOR_FAULT`, mức `HIGH`, gắn `slot_id`
và `brand_id` của hóa đơn đang hiệu lực (nếu có), khóa chống trùng `actuator-fault:{slotId}`. Không đổi
MQTT. Sửa test FR-ALR-05 để đi qua telemetry thật.

**1.3. Cách tạo.**

- ALR khai báo token `ALERT_RAISED_HANDLER`. `raiseAlert` gọi handler **chỉ khi tạo cảnh báo mới**, trong
  cùng transaction. Lần xảy ra lặp lại (FR-ALR-07) không gọi.
- MNT cung cấp handler. Nếu loại cảnh báo nằm trong bảng 1.1 (trừ `MACHINE_OFFLINE`), tạo phiếu:
  `source_alert_id` = cảnh báo, `category` = loại cảnh báo, `severity` lấy theo cảnh báo, `priority = HIGH`,
  `due_at` = lúc tạo + `AUTO_TICKET_DUE_HOURS`, `assigned_to` = `machines.periodic_maintenance_staff_id`.
- Phiếu do hệ thống tạo: không ghi `maintenance_activities` lúc tạo, AuditLog `actorType = SYSTEM`, như
  phiếu định kỳ. Máy chưa gán nhân viên thì phiếu `OPEN` và thông báo cho người có quyền bảo trì (như
  ADR-0037 mục 1.2).
- **Mỗi cảnh báo tối đa một phiếu**, cưỡng chế ở CSDL: `CREATE UNIQUE INDEX uq_ticket_source_alert ON
  maintenance_tickets (source_alert_id) WHERE source_alert_id IS NOT NULL`. Bắt lỗi trùng thì bỏ qua.
  Hiện không có đường nào khác ghi `source_alert_id`, nên index không ảnh hưởng dữ liệu cũ.
- Tạo phiếu **không** đổi chế độ máy. Máy chỉ vào `DRAINING` khi nhân viên bắt đầu phiếu (FR-MNT-05).
- Job `MACHINE_OFFLINE`: khóa dòng máy, bỏ qua máy `DISABLED` hoặc đã gỡ (`decommissioned_at`), tìm cảnh
  báo `MACHINE_OFFLINE` còn mở của máy; không có thì bỏ qua.

### 2. Phiếu bảo hành (R2-11)

- Phiếu bảo hành là phiếu có `category = 'WARRANTY'`: máy hoặc linh kiện gửi nhà cung cấp sửa theo bảo
  hành. Đi chung vòng đời, checklist (FR-MNT-11, 12) và ảnh minh chứng với phiếu thường; trong lúc chờ nhà
  cung cấp dùng trạng thái `WAITING_PART`.
- `maintenance_tickets` thêm `warranty_provider varchar(200) NULL` và `warranty_reference varchar(100)
  NULL`. Phiếu `WARRANTY` bắt buộc có `warranty_provider` lúc tạo; `warranty_reference` (mã phiếu bảo hành
  của nhà cung cấp) nhập sau được. Phiếu khác gửi hai trường này thì trả `VALIDATION_ERROR`.
- Web: ô "Hạng mục" trên form tạo phiếu đổi từ ô nhập tự do thành danh sách `REPAIR`, `WARRANTY`, `OTHER`.
  API vẫn nhận chuỗi để không phá dữ liệu cũ. `PERIODIC_INSPECTION` và các loại ở mục 1 chỉ hệ thống tạo.
  Danh sách và chi tiết phiếu hiện nhãn theo i18n.

### 3. Báo ngay khi cửa mở ngoài phiếu (R2-2)

- Thêm loại cảnh báo `DOOR_OPEN_UNAUTHORIZED`, mức `HIGH`. Sinh khi telemetry báo cửa mở
  (`door_open = true`) mà **không có** điều nào sau đây:
  - máy ở chế độ `MAINTENANCE`;
  - máy có phiếu nạp `STARTED` (bất kỳ slot nào trên máy);
  - máy có phiếu bảo trì `IN_PROGRESS`.
- "Ngay" nghĩa là ở bản tin telemetry đầu tiên báo cửa mở, chậm tối đa một chu kỳ
  (`telemetry_interval_sec`, 60 giây).
- Mỗi lần mở là một cảnh báo: khóa chống trùng `door-unauthorized:{machineId}:{mốc bắt đầu mở}`, dùng
  `getEffectiveDoorOpenSince` sẵn có. Cửa đóng rồi mở lại là lần mới.
- Cảnh báo `DOOR_OPEN_TOO_LONG` (FR-ALR-03) giữ nguyên. Hai cảnh báo cùng tồn tại được.
- Không báo thương hiệu (thêm vào `ALERT_TYPES_NOT_FOR_BRANDS`): đây là cảnh báo an ninh nội bộ. Khi
  kiểm hàng xác nhận mất mát thì xử lý theo Điều 16 hợp đồng và nhật ký điều chỉnh tồn kho như hiện có.
- IOT gọi hàm kiểm của ALR sau khi lưu số đo; không đổi MQTT, không đổi firmware.

### 4. Đối chiếu dung tích lúc khai báo và nhận hàng (R2-4)

Chai thương hiệu gửi tới là chai bán lẻ của sản phẩm, dung tích `fragrance_products.full_bottle_volume_ml`
(ADR-0034).

**4.1. Khai báo gửi hàng.**

- Sản phẩm chưa có `full_bottle_volume_ml` (sản phẩm cũ trước ADR-0029) thì không khai báo được, trả
  `VALIDATION_ERROR` (`inv.productVolumeMissing`). Thương hiệu sửa sản phẩm trước.
- `declaredBottleVolumeMl` thành tùy chọn. Bỏ trống thì lấy dung tích của sản phẩm; gửi số khác thì trả
  `VALIDATION_ERROR` (`inv.declaredVolumeMismatch`). Cột `declared_bottle_volume_ml` vẫn lưu ảnh chụp lúc
  khai báo, vì dung tích sản phẩm sửa được sau đó.
- Ngưỡng tổng lô `SHIPMENT_MIN_TOTAL_VOLUME_ML` giữ nguyên.

**4.2. Nhận hàng.**

- `brand_shipment_declarations` thêm `received_bottle_volume_ml numeric(14,4) NULL`,
  `CHECK (received_bottle_volume_ml IS NULL OR received_bottle_volume_ml > 0)`. NULL chỉ với phiếu nhận
  trước ADR này.
- `ShipmentReceive` thêm `receivedBottleVolumeMl` bắt buộc khi `receivedQuantity > 0`: dung tích ghi trên
  nhãn chai gốc kho thực nhận.
- Lệch số lượng **hoặc** lệch dung tích thì khai báo vào `DISCREPANCY`, bắt buộc `discrepancyNotes`, và
  thông báo cho thương hiệu như FR-INV-28 hiện có. Nội dung thông báo ghi cả hai con số.
- Chai sinh ra lúc nhận (ADR-0025) là chai gốc (`kind = ORIGINAL`), `initial_volume_ml` = dung tích thực
  nhận.

**4.3. Chuỗi ml thương hiệu xem được.** Màn khai báo và màn lô của thương hiệu hiện bốn con số: ml khai
báo, ml thực nhận, ml đã chiết sang chai nền tảng (mục 5) kèm hao hụt, và ml đã bán (tổng liều đã trừ, như
FR-INV-09). Đây là câu trả lời cho R2-4.

### 5. Chiết sang chai nền tảng và tem niêm phong (R2-4, R2-5)

**5.1. Mô hình.**

- Thêm enum `bottle_kind` (`ORIGINAL`, `PLATFORM`) và `bottles.kind bottle_kind NOT NULL DEFAULT
  'ORIGINAL'`.
- Thêm giá trị `DECANTED` vào `bottle_status` (file migration riêng, theo `docs/MIGRATIONS.md`): chai gốc đã
  mở và rót hết sang chai nền tảng. Đây là trạng thái cuối, chai không còn hàng.
- `bottles` thêm `decant_session_id uuid NULL` → `decant_sessions`: với chai gốc là phiếu đã chiết nó, với
  chai nền tảng là phiếu đã tạo ra nó.
- `bottles` thêm `seal_code varchar(16) NULL UNIQUE`.
- Ràng buộc: chai `PLATFORM` luôn có `decant_session_id` và `seal_code`. Chai `ORIGINAL` không có
  `seal_code`, và có `decant_session_id` khi và chỉ khi ở `DECANTED`.
- Chai nền tảng kế thừa từ chai gốc: `brand_id`, `owner`, `batch_id`, `fragrance_product_id`, `expires_at`.
  Vì vậy giấy tờ chính hãng của lô (`BATCH_NOT_APPROVED`) và hạn dùng (`BOTTLE_EXPIRED`) vẫn áp khi lắp.
  `identifier` của chai nền tảng là `{SKU}-{số lô}-P{số thứ tự}`.

**5.2. Phiếu chiết.** INV sở hữu bảng mới:

```sql
CREATE TABLE decant_sessions (
    id                uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id          uuid          NOT NULL REFERENCES brands (id),
    batch_id          uuid          NOT NULL REFERENCES inventory_batches (id),
    original_count    int           NOT NULL CHECK (original_count > 0),
    volume_in_ml      numeric(14,4) NOT NULL CHECK (volume_in_ml > 0),
    volume_out_ml     numeric(14,4) NOT NULL CHECK (volume_out_ml > 0),
    loss_ml           numeric(14,4) NOT NULL CHECK (loss_ml >= 0),
    notes             text,
    photos            jsonb         NOT NULL DEFAULT '[]',
    performed_by      uuid          NOT NULL REFERENCES users (id),
    created_at        timestamptz   NOT NULL DEFAULT now(),
    CHECK (volume_in_ml = volume_out_ml + loss_ml)
);
```

- `POST /decant-sessions`, Inventory Staff. Nhân viên chọn lô, số chai gốc mở (`originalCount`) và dung
  tích thực rót vào từng chai nền tảng (`outputVolumesMl`, mỗi chai lớn hơn 0 và không quá
  `PLATFORM_BOTTLE_MAX_ML`).
- Mỗi lần chiết mở **nguyên** chai gốc và rót hết. Chai nền tảng cuối có thể không đầy. Không có chai gốc
  mở dở nằm trong kho.
- Trong một transaction: khóa đủ `originalCount` chai gốc `IN_STOCK` của lô (xếp theo `identifier`); không
  đủ thì trả `VALIDATION_ERROR`. Sau đó:
  1. `volume_in_ml` = tổng `current_estimated_ml` của các chai gốc đó.
  2. `volume_out_ml` = tổng `outputVolumesMl`; lớn hơn `volume_in_ml` thì từ chối.
  3. Chai gốc chuyển `DECANTED`, `current_estimated_ml = 0`.
  4. Sinh chai nền tảng `IN_STOCK` cùng mã tem.
- Hao hụt quá `DECANT_LOSS_MAX_PERCENT` phần trăm của `volume_in_ml` thì bắt buộc `notes`, và thông báo cho
  thương hiệu.
- Bắt buộc ít nhất một ảnh **chai gốc còn niêm phong của nhà sản xuất trước khi mở**. Ảnh dùng chung cách
  kiểm, nén và giới hạn với ảnh gửi hàng (`SHIPMENT_PHOTO_*`).
- Phiếu chiết không sửa, không xóa. Chiết sai thì ghi điều chỉnh tồn kho (FR-INV-16) như hiện có. *(ADR-0041
  bổ sung: phiếu nhập sai được hủy khi chai nền tảng chưa dùng.)*
- Chiết được cả khi thương hiệu đang bị giữ (ADR-0037 mục 3), vì chỉ là việc trong kho; lắp chai vẫn bị chặn.
- Brand Admin xem phiếu chiết của hàng mình (số chai gốc, ml vào, ml ra, hao hụt, ảnh, thời điểm), không
  xem mã tem. Inventory Staff và Super Admin xem mọi phiếu.

**5.3. Tem niêm phong.**

- Mã tem gồm 10 ký tự Crockford base32 sinh bằng `crypto.randomBytes`, hiển thị dạng `XXXXX-XXXXX`. Kiểm khi
  nhập: bỏ dấu gạch và khoảng trắng, không phân biệt hoa thường.
- Sau khi tạo phiếu chiết, web mở trang in tem: mỗi chai nền tảng một ô có mã tem, `identifier`, tên sản
  phẩm, dung tích và hạn dùng. Kho dán tem chống bóc (loại để lại chữ VOID khi bóc) lên nắp chai nền tảng.
  In lại được qua `GET /decant-sessions/{id}/seal-labels` (Inventory Staff, Super Admin).
- Mã tem không xuất hiện trong AuditLog, thông báo hay API của thương hiệu.

**5.4. Lắp chai.**

- Chỉ lắp được chai `PLATFORM`. Chọn chai `ORIGINAL` thì trả `BOTTLE_NOT_DECANTED` (409). Danh sách gợi ý
  chai của phiếu nạp (`refill-worklist`) chỉ đưa chai nền tảng.
- `RefillSessionClose` thêm `sealCode` và `sealIntact` (`true`, như `checklistCompleted`). Mã phải đúng
  `seal_code` của chai được chọn; sai thì trả `SEAL_CODE_INVALID` (409) và không lắp.
- Tem rách hoặc có chữ VOID thì nhân viên không lắp; ghi chai hỏng (`POST /bottles/{id}/mark-damaged`) kèm
  lý do.
- **Không bắt buộc người chiết và người lắp khác nhau.** Hệ thống lưu cả hai: `decant_sessions.performed_by`
  và `refill_sessions.performed_by`. Khi trùng người, lịch sử chai và danh sách phiếu nạp hiện nhãn "cùng
  người chiết và lắp" để kiểm tra ngẫu nhiên ưu tiên (mục 8).
- Web (`refill-sessions`) và app nhân viên (`refill_worklist_tab.dart`) thêm ô nhập mã và ô tích "tem còn
  nguyên vẹn". Màn chiết chỉ làm trên web.

**5.5. Các luồng đang chạy trên `bottles`.**

| Luồng | Xử lý |
|---|---|
| Trừ liều, sắp hết, tháo chai, hết hạn | Không đổi; chỉ chai nền tảng được lắp nên chỉ chúng bị trừ liều |
| Tồn kho và báo cáo tồn (FR-INV-21, FR-RPT-07) | Tách chai gốc chưa chiết và chai nền tảng; tổng ml không tính chai `DECANTED` |
| Trả hàng (FR-EXP-26) | Gồm chai gốc chưa chiết và chai nền tảng còn hàng của thương hiệu. Chai nền tảng giao kèm hàng, không tính tiền vỏ |
| Thanh lý (FR-EXP-15) | Như cũ, áp cho cả hai loại; bỏ qua chai `DECANTED` |
| Bồi thường (FR-SLT-44) | Tính theo ml, xem dưới đây |

**Bồi thường theo ml.** Giá trị hàng trong chai =
`full_bottle_retail_price × current_estimated_ml / full_bottle_volume_ml` lúc ghi chai hỏng, làm tròn nửa
lên tới đồng. Với chai gốc chưa mở, con số này bằng giá bán lẻ như hiện tại. Các phần khác giữ nguyên: tỷ lệ
bồi thường, hạn mức còn lại và mỗi chai một lần. Cột `storage_compensations.bottle_retail_price` giữ tên
nhưng đổi nghĩa thành "giá trị hàng trong chai lúc hỏng"; sửa `COMMENT ON COLUMN`.

**5.6. Dữ liệu cũ.** Migration để mọi chai hiện có là `ORIGINAL` (giá trị mặc định). Chai đang lắp vẫn chạy
tới khi tháo; quy tắc "chỉ lắp chai nền tảng" chỉ áp cho lần lắp mới. Hệ thống chỉ có dữ liệu demo nên **nạp
lại dữ liệu mẫu**: seed tạo chai gốc, phiếu chiết và chai nền tảng có tem. Nếu có dữ liệu thật thì phải dừng
triển khai để lập kế hoạch chuyển đổi, như ADR-0037 mục 4.5.

### 6. Báo cáo (R2-1, FR-RPT-13, FR-RPT-14)

**6.1. Thời gian chạy/ngừng và cảnh báo theo máy (FR-RPT-13).**
`GET /reports/machine-uptime?from&to&locationId`, chỉ Platform Super Admin (FR-RPT-15). Thiếu `from`/`to`
thì lấy 30 ngày gần nhất. Mỗi máy một dòng:

| Trường | Cách tính |
|---|---|
| `sellableMinutes` | Thời gian kết nối `ONLINE` **và** chế độ `NORMAL`, dựng lại từ `machine_status_histories` (dòng kết nối và dòng chế độ tách nhau, FR-MCH-13). Trạng thái ở đầu khoảng lấy từ dòng gần nhất trước `from` |
| `offlineMinutes` | Thời gian `OFFLINE` hoặc `UNSTABLE` |
| `maintenanceMinutes` | Thời gian `DRAINING` hoặc `MAINTENANCE` |
| `disabledMinutes` | Thời gian `DISABLED` |
| `availabilityPercent` | `sellableMinutes` / thời gian máy tồn tại trong khoảng, làm tròn 1 chữ số |
| `alertCounts` | Số cảnh báo có `first_occurred_at` trong khoảng, theo từng mức độ |
| `ticketCount` | Số phiếu bảo trì tạo trong khoảng |

Máy tạo giữa khoảng chỉ tính từ lúc tạo; máy đã gỡ chỉ tính tới `decommissioned_at`. Không trả dữ liệu
thương hiệu nên không có vấn đề BR-012. Web thêm một tab trong trang báo cáo.

**6.2. Xuất CSV (FR-RPT-14).** Làm ở web, không thêm API. Mỗi bảng ở trang báo cáo, doanh thu và kỳ chi
trả có nút "Xuất CSV": xuất đúng dữ liệu đang hiện theo bộ lọc hiện tại, UTF-8 có BOM để Excel đọc đúng
tiếng Việt, tiêu đề cột lấy từ i18n theo ngôn ngữ đang dùng. Vì dữ liệu đến từ API đã lọc phạm vi, Brand
Admin chỉ xuất được dữ liệu của mình (FR-RPT-10). Ô bắt đầu bằng `=`, `+`, `-` hoặc `@` được thêm dấu `'`
phía trước để chống chèn công thức (CSV injection).

### 7. Lô sắp hết hạn (FR-INV-20, R2-9)

- Job chạy mỗi ngày: lô có `expires_at` trong `BATCH_EXPIRY_WARN_DAYS` ngày tới và còn ít nhất một chai
  `IN_STOCK`, `INSTALLED` hoặc `LOW` (gốc hoặc nền tảng) thì gửi thông báo `BATCH_EXPIRING` cho Inventory
  Staff và Brand Admin của lô, kèm số chai còn lại và nơi đang lắp.
- Mỗi lô chỉ báo một lần: kiểm thông báo cùng `type` và `reference_id` = id lô trước khi gửi, trong
  transaction có khóa dòng lô.
- Gửi qua `notifyUsers`/`notifyBrandAdmins`, không qua `alerts` (phương án 6). FR-INV-20 sửa câu chữ từ
  "sinh cảnh báo" thành "gửi thông báo".
- Không tự tháo chai hay chặn bán. Lắp chai đã hết hạn vẫn bị chặn bởi `BOTTLE_EXPIRED` như hiện có.

### 8. Tài liệu và quy trình (không cần code)

SRS và hợp đồng ghi thêm:

1. **Chọn địa điểm theo nhiệt độ (R2-9).** Viết lại Điều 15.1 hợp đồng v2.0 trong
   `scripts/lib/agreement-v2.ts`: chỉ đặt máy trong nhà có điều hòa, tránh nắng chiếu trực tiếp và nguồn
   nhiệt; nhiệt độ phòng khuyến nghị 15–25 °C. Nhân viên xem điều kiện này khi khảo sát địa điểm và mỗi lần
   kiểm tra định kỳ (bước 2 checklist "Khoang máy khô ráo, cửa đóng kín"). Hệ thống không đo nhiệt độ. Dữ
   liệu hiện là dữ liệu demo nên sửa nội dung v2.0 và nạp lại dữ liệu mẫu; nếu v2.0 đã phát hành cho người
   dùng thật thì phải ra v2.1.
2. **Chiết và niêm phong (R2-4, R2-5).** Hợp đồng ghi kho được mở chai gốc để chiết sang chai nền tảng, có
   chụp ảnh chai gốc trước khi mở, hao hụt cho phép `DECANT_LOSS_MAX_PERCENT`, và thương hiệu xem được từng
   phiếu chiết. Chai nền tảng là vật tư của nền tảng, giao kèm khi trả hàng.
3. **Giới hạn xác nhận lượt xịt (R2-6).** Máy xác nhận theo 3 mốc (ACK, nút bấm, RESULT) và thời gian chạy
   bơm, không có cảm biến tia xịt. Khiếu nại "không ra nước hoa" xử lý qua phiếu khiếu nại (ADR-0012) và
   trích camera (ADR-0032).
4. **Phần dư dưới một liều (R2-7).** Lượng còn nhỏ hơn một liều thì slot hết hàng; phần dư nằm trong chai
   nền tảng khi tháo và theo chai về kho hoặc trả thương hiệu như hiện có, không bán.
5. **Kiểm tra ngẫu nhiên (R2-5).** Mỗi tháng Operations Staff chọn ngẫu nhiên phiếu chiết và phiếu nạp, xem
   ảnh chai gốc, camera lúc nạp và tem của chai đang lắp. Ưu tiên phiếu có hao hụt cao và phiếu "cùng người
   chiết và lắp". Kết quả ghi vào biên bản ngoài hệ thống.
6. **Sơ đồ luồng báo cáo (R2-1).** Thêm sơ đồ `.drawio` vào SRS: nguồn dữ liệu (đơn, lệnh xịt, lịch sử
   trạng thái máy, cảnh báo, kho) → báo cáo → người xem và phạm vi.

### 9. Kịch bản demo

Viết kịch bản cho R2-7 (lượt cuối không đủ liều), R2-8 (trả tiền đúng slot, kể cả khi slot khác đang chờ
bấm) và R2-10 (Brand Admin không thấy slot của thương hiệu khác trên cùng máy). Demo mục 3 bằng Device
Simulator gửi `door_open = true`. Demo mục 5 đi trọn chuỗi: khai báo → nhận → chiết, in tem → lắp, nhập mã →
thương hiệu xem chuỗi ml.

## Thay đổi contract

**Ngưỡng (`spec/constraints.md`).** Thêm:

| Hằng | Giá trị | Nguồn |
|---|---|---|
| `AUTO_TICKET_DUE_HOURS` | 24 | Đề xuất |
| `OFFLINE_TICKET_AFTER_MIN` | 30 | Đề xuất |
| `PLATFORM_BOTTLE_MAX_ML` | 500 | Phần cứng (nhóm chốt 2026-12-06) |
| `DECANT_LOSS_MAX_PERCENT` | 2 | Đề xuất |

**Mã lỗi (`spec/errors.md`, mục Tồn kho), đều là 409:** `SEAL_CODE_INVALID` (mã tem không khớp chai được
chọn, FR-INV-41), `BOTTLE_NOT_DECANTED` (lắp chai gốc chưa chiết, FR-INV-41).

**Lược đồ (`schema.sql`, `erd.md`; `data-dictionary.md` sinh lại):**

| Bảng | Thay đổi | Module |
|---|---|---|
| `maintenance_tickets` | `warranty_provider`, `warranty_reference`; index `uq_ticket_source_alert` | MNT |
| `brand_shipment_declarations` | `received_bottle_volume_ml` | INV |
| `bottles` | `kind`, `decant_session_id`, `seal_code`; trạng thái `DECANTED` | INV |
| `decant_sessions` | Bảng mới | INV |
| `storage_compensations` | Đổi nghĩa `bottle_retail_price` (chỉ sửa comment) | SLT |

Enum mới `bottle_kind`; giá trị enum mới `DECANTED` ở file migration riêng. `spec/PROJECT.md` thêm
`decant_sessions` vào danh sách bảng INV sở hữu. `spec/glossary.md` thêm `DECANTED` vào state machine của
`Bottle`.

**API (`openapi.yaml`):**

| API | Thay đổi | Ai dùng |
|---|---|---|
| `MaintenanceTicket`, `MaintenanceTicketCreate`, cập nhật phiếu | Thêm `warrantyProvider`, `warrantyReference` | Theo quyền hiện có |
| `ShipmentDeclarationCreate` | `declaredBottleVolumeMl` thành tùy chọn, phải bằng dung tích sản phẩm | Brand Admin |
| `ShipmentReceive`, `ShipmentDeclaration` | Thêm `receivedBottleVolumeMl` | Inventory Staff; thương hiệu xem |
| `POST /decant-sessions` | Mới: tạo phiếu chiết kèm ảnh | Inventory Staff |
| `GET /decant-sessions`, `GET /decant-sessions/{id}` | Mới | Inventory Staff, Super Admin; Brand Admin chỉ thấy của mình |
| `GET /decant-sessions/{id}/seal-labels` | Mới: dữ liệu in tem | Inventory Staff, Super Admin |
| `Bottle`, lịch sử chai | Thêm `kind`, `decantSessionId`, nhãn "cùng người chiết và lắp"; không trả `sealCode` cho thương hiệu | Theo quyền hiện có |
| `RefillSessionClose` | Thêm `sealCode`, `sealIntact` | Inventory Staff |
| Báo cáo tồn kho, màn lô | Tách chai gốc và chai nền tảng; chuỗi ml ở mục 4.3 | Theo quyền hiện có |
| `GET /reports/machine-uptime` | Mới | Platform Super Admin |

MQTT và firmware **không đổi**. Sau khi sửa contract, chạy `npm run contracts:generate`,
`npm run spec:generate`, `npm run db:types` và `make test-contract`.

## Đặc tả

| FR | Thay đổi |
|---|---|
| FR-ALR-05 | Sinh cảnh báo từ telemetry `actuator_status = FAULT` (mục 1.2) |
| FR-ALR-13 | Viết AC theo mục 1: danh sách loại, một phiếu mỗi cảnh báo, chờ khi mất kết nối |
| FR-INV-20 | Gửi thông báo thay cho cảnh báo, mỗi lô một lần (mục 7) |
| FR-INV-21, 22, 24, 25, 26 | Dung tích theo sản phẩm; ghi dung tích thực nhận; chai sinh lúc nhận là chai gốc; tồn kho tách hai loại (mục 4, 5.5) |
| FR-INV-31 | Chỉ lắp chai nền tảng, phải kiểm tem (mục 5.4) |
| FR-SLT-44; FR-EXP-15, 26 | Bồi thường theo ml; trả hàng và thanh lý gồm hai loại chai (mục 5.5) |
| FR-RPT-13, FR-RPT-14 | Viết AC theo mục 6 |
| **FR-ALR-18** (mới) | Cảnh báo ngay khi cửa mở ngoài phiếu nạp và phiếu bảo trì |
| **FR-MNT-20** (mới) | Phiếu bảo hành ghi nhà cung cấp và mã bảo hành |
| **FR-INV-40** (mới) | Phiếu chiết: mở nguyên chai gốc, ghi ml vào, ml ra, hao hụt, ảnh; sinh chai nền tảng có tem |
| **FR-INV-41** (mới) | Lắp chai chỉ nhận chai nền tảng có mã tem khớp và tem nguyên vẹn; ghi người chiết và người lắp |

Cập nhật `docs/FR_NFR_SCENTSTATION.md`, `spec/modules/ALR.md`, `INV.md`, `MNT.md`, `RPT.md`, `SLT.md`,
`EXP.md`, `spec/glossary.md` và SRS.

## Hệ quả

**Thứ tự làm.** Mỗi bước là một PR có migration, API, màn hình và test. Contract của ADR này sửa cùng PR
dùng đến nó.

1. Mục 1 và 3 (ALR, MNT, IOT). Không đổi lược đồ trừ index ở mục 1.
2. Mục 7 (job, không đổi lược đồ).
3. Mục 2.
4. Mục 4, rồi mục 5. Cùng chạm luồng nhận hàng và chai, giao một người làm lần lượt. Mục 5 sửa INV, SLT
   (bồi thường), EXP (trả hàng, thanh lý), RPT (tồn kho), seed và app Flutter. Nhóm đã chốt
   `PLATFORM_BOTTLE_MAX_ML` = 500 ml (2026-12-06).
5. Mục 6.
6. Mục 8 và 9 làm song song với các bước trên.

**Test bắt buộc** (tên theo `test_FR_*`; test tích hợp chạy với CSDL thật):

- **Tự tạo phiếu:** mỗi loại trong bảng 1.1 tạo đúng một phiếu; loại không có trong bảng không tạo; cảnh
  báo lặp lại không tạo thêm; hai lần gọi đồng thời chỉ một phiếu (index thật); máy mất kết nối ngắn hơn
  ngưỡng không có phiếu; máy `DISABLED` hoặc đã gỡ bị bỏ qua; tạo phiếu không đổi chế độ máy.
- **FR-ALR-05:** telemetry có slot `FAULT` sinh `ACTUATOR_FAULT` qua đường IOT thật, không gọi thẳng
  `raiseAlert`.
- **Phiếu bảo hành:** thiếu nhà cung cấp bị từ chối; phiếu khác gửi trường bảo hành bị từ chối; checklist và
  chặn về `NORMAL` áp như phiếu thường.
- **Cửa:** mở khi không có phiếu → cảnh báo ngay; mở khi có phiếu nạp `STARTED`, phiếu bảo trì
  `IN_PROGRESS` hoặc máy `MAINTENANCE` → không có; đóng rồi mở lại → cảnh báo thứ hai; thương hiệu không
  nhận thông báo.
- **Dung tích:** sản phẩm chưa có dung tích; khai số khác sản phẩm; nhận lệch dung tích nhưng đủ số lượng
  vẫn là `DISCREPANCY`; chai gốc sinh ra mang dung tích thực nhận.
- **Chiết:** một chai gốc ra nhiều chai nền tảng và nhiều chai gốc vào một chai; ml ra lớn hơn ml vào bị từ
  chối; hao hụt quá ngưỡng bắt ghi chú và báo thương hiệu; không đủ chai gốc `IN_STOCK`; thiếu ảnh; hai
  phiếu chiết đồng thời trên cùng lô không dùng trùng chai gốc; chai nền tảng kế thừa hạn dùng và lô; thương
  hiệu B không xem được phiếu chiết của A; thương hiệu không thấy mã tem.
- **Lắp chai:** chai gốc bị từ chối `BOTTLE_NOT_DECANTED`; mã tem sai trả `SEAL_CODE_INVALID`; thiếu
  `sealIntact`; cùng người chiết và lắp vẫn lắp được và có nhãn; mã tem không có trong AuditLog.
- **Các luồng cũ:** bồi thường chai gốc bằng giá bán lẻ như trước, chai nền tảng tính theo ml; trả hàng gồm
  cả hai loại và không gồm chai `DECANTED`; thanh lý bỏ qua chai `DECANTED`; báo cáo tồn không cộng chai
  `DECANTED`.
- **Báo cáo:** khoảng cắt ngang giữa một lần mất kết nối; máy tạo hoặc gỡ giữa khoảng; trạng thái đầu khoảng
  lấy từ trước `from`; Brand Admin bị từ chối; CSV có BOM, chống chèn công thức, chỉ chứa dữ liệu trong
  phạm vi.
- **Lô sắp hết hạn:** còn 29 ngày → báo; còn 30 ngày → không (FR-INV-20 AC2); chạy lại không báo trùng; lô
  không còn chai dùng được thì không báo.

**Rủi ro.**

- Mục 2, 4, 5, 6 thêm phạm vi trong giai đoạn đóng băng. Mục 5 đổi mô hình chai và chạm 5 module. Duyệt ADR
  không thay cho việc hỏi giảng viên.
- Tem do kho dán chỉ chứng minh chai không bị tráo sau khi chiết. Người chiết vẫn có thể pha hàng lúc chiết;
  phần này chỉ giảm được nhờ ảnh chai gốc, đối chiếu ml, camera và kiểm tra ngẫu nhiên.
- Khi chưa lắp cảm biến cửa, mục 3 không chạy trên máy thật. Lúc lắp phải sửa firmware: nếu công tắc đi qua
  PCF8575 thì `ValveDriver` phải bỏ qua bit đầu vào khi so sánh, nếu không máy sẽ tự khóa van.

## Các điểm cần duyệt cùng ADR

1. **Mô hình chiết** (mục 5.1, 5.2): dùng chung bảng `bottles`, mỗi lần chiết mở nguyên chai gốc và rót hết,
   không có chai gốc mở dở trong kho.
2. **Tem do kho dán sau khi chiết**, không bắt buộc người chiết và người lắp khác nhau, chỉ ghi lại và gắn
   nhãn khi trùng (mục 5.3, 5.4).
3. **Bồi thường tính theo ml trong chai lúc hỏng** (mục 5.5), và chai nền tảng giao kèm khi trả hàng.
4. **Ba loại cảnh báo tự tạo phiếu** (mục 1.1), và chờ 30 phút với máy mất kết nối.
5. **Phiếu bảo hành có hai ô nhà cung cấp và mã bảo hành** (mục 2). Nếu không cần, chỉ thêm giá trị
   `WARRANTY` cho `category` và không đổi CSDL.
6. Cảnh báo cửa mở ngoài phiếu không gửi cho thương hiệu (mục 3); FR-INV-20 dùng thông báo thay cho cảnh
   báo (mục 7).
7. Khoảng nhiệt độ 15–25 °C ghi trong hợp đồng (mục 8.1), dung tích tối đa chai nền tảng, và các hằng có
   nguồn "Đề xuất".

**Ghi chú khi triển khai mục 1 và 3 (2026-12-05), không đổi quyết định:**

- Mục 1.3: ALR không tiêm handler qua token như phương án 3, vì `AlrService` cần handler mà handler lại cần
  `AlrService` để gửi thông báo, tạo vòng phụ thuộc lúc khởi tạo. Thay vào đó ALR có
  `registerAlertRaisedHandler`, và `AutoTicketService` của MNT tự đăng ký lúc khởi động. ALR vẫn không
  import MNT. `raiseAlert` gọi không kèm transaction thì tự mở transaction, để cảnh báo và phiếu cùng thành
  công hoặc cùng thất bại.
- Mục 1.3: thêm một lớp chặn ngoài `uq_ticket_source_alert`: máy còn phiếu chưa xong tạo từ cảnh báo cùng
  loại trên cùng slot thì cảnh báo mới không tạo thêm phiếu. Nếu không có lớp này, mỗi lần nhân viên đóng
  cảnh báo mà lỗi vẫn còn thì hệ thống lại mở thêm một phiếu.
- Mục 3: chỉ dùng telemetry, không dùng event `DOOR_OPENED`. Firmware không gửi event này, và nếu một lần mở
  được báo bằng cả event lẫn telemetry thì sẽ thành hai cảnh báo. FR-ALR-03 cũng chỉ dùng telemetry.
- Test của FR-ALR-05 trước đây gọi thẳng `raiseAlert`; đã thay bằng test đi qua `IotService.telemetry`. Các
  test dọn bảng `alerts` phải xóa phiếu gắn với cảnh báo trước, vì phiếu tự tạo trỏ khóa ngoại tới cảnh báo.

**Ghi chú khi triển khai mục 2 (2026-12-05), không đổi quyết định:**

- Chưa có API sửa phiếu, cũng chưa có đường nào đưa phiếu sang `WAITING_PART`. Vì vậy thêm
  `POST /maintenance-tickets/{id}/warranty` ("gửi bảo hành"): ghi nhà cung cấp, mã phiếu bảo hành và chuyển
  phiếu sang `WAITING_PART`. Gọi lại khi đang chờ để sửa thông tin. API không đổi chế độ máy; hàng về thì
  nhân viên mở phiếu tại máy (`start`) hoặc ghi kết quả xử lý như phiếu thường. Web hiện nút "Mở phiếu tại
  máy" cho phiếu `WAITING_PART`.
- Ngoài kiểm tra ở API, CSDL có hai CHECK: `chk_ticket_warranty_provider` (phiếu `WARRANTY` khi và chỉ khi
  có nhà cung cấp) và `chk_ticket_warranty_reference` (chỉ phiếu `WARRANTY` có mã bảo hành).
- API từ chối tạo tay phiếu nhóm `PERIODIC_INSPECTION` và các nhóm của mục 1, vì phiếu định kỳ đạt `PASS`
  dời lịch kiểm tra của máy. Nhóm nhập tự do của phiếu cũ vẫn nhận.

**Ghi chú khi triển khai mục 7 (2026-12-06), không đổi quyết định:**

- Job quét mỗi giờ, không phải mỗi ngày: ngưỡng tính theo mốc hiện tại và thông báo đã gửi là dấu chống
  trùng, nên quét dày hơn không báo lặp mà chạy bù sau downtime nhanh hơn.
- Brand Admin nhận thông báo trong ứng dụng, không kèm email: FR-ALR-16 chỉ gửi email cho tám sự kiện
  tiền/hàng đã liệt kê. Inventory Staff nhận qua `notifyUsers` như thông báo khai báo gửi hàng.
- Lô đã quá hạn không được báo "sắp hết hạn". Lô không có người nhận nào (chưa có Brand Admin hay Inventory
  Staff) thì chưa có dấu đã báo, nên job báo lại khi có người nhận.

**Ghi chú khi triển khai mục 4 (2026-12-06), không đổi quyết định:**

- Chuỗi ml của mục 4.3 trả trên `InventoryBatch`: `declaredVolumeMl` (số chai khai × dung tích khai, null
  với lô nhập thủ công), `receivedVolumeMl` (tổng `initial_volume_ml` các chai của lô) và
  `consumedVolumeMl` (tổng liều đã trừ, gồm cả lượt xịt chẩn đoán). Con số thứ tư, ml đã chiết sang chai nền
  tảng, thêm ở mục 5. Khi đó `receivedVolumeMl` chỉ cộng chai gốc, vì chai nền tảng cũng mang `batch_id`.
- Màn khai báo hiện dung tích khai và dung tích thực nhận (đỏ khi lệch); màn lô hiện ba con số trên. Ô dung
  tích ở form khai báo chỉ để xem, lấy theo sản phẩm; web không gửi trường này.
- Chai được tạo khi nhận hàng chưa có `kind = ORIGINAL`, vì cột `bottles.kind` thuộc mục 5.


**Ghi chú khi triển khai mục 5 (2026-12-07), không đổi quyết định:**

- `POST /decant-sessions` nhận một form multipart: `payload` (JSON của `DecantSessionCreate`) cùng các ảnh ở
  `photos`. Phiếu và ảnh tạo trong một bước, vì phiếu không sửa được nên không có bước gắn ảnh sau như khai
  báo gửi hàng. Ảnh lỗi giữa chừng thì gỡ ảnh đã lưu.
- `refill-worklist` thêm lý do chặn `NEEDS_DECANT`: sản phẩm chỉ còn chai gốc chưa chiết trong kho. Thứ tự:
  `NO_STOCK`, rồi `NEEDS_DECANT`, rồi `DOCS_NOT_APPROVED` (đã có chai nền tảng nhưng lô chưa duyệt).
- Trong phiếu chiết, `volumeMl` của chai gốc là `initial_volume_ml`: chai gốc chưa từng lắp nên ml hiện tại
  bằng ml ban đầu, và chai đã chiết còn 0 ml nên không đọc lại được con số lúc chiết.
- Báo cáo tồn theo slot (FR-RPT-07, FR-INV-21) không đổi: chỉ chai nền tảng được lắp. Phần "tách hai loại"
  nằm ở danh sách chai (`GET /bottles?kind=`) và chuỗi ml của lô (`decantedVolumeMl`, `decantLossMl`).
- Khi so mã tem, ngoài bỏ dấu gạch, khoảng trắng và không phân biệt hoa thường, hệ thống đọc `I`, `L` thành
  `1` và `O` thành `0` theo quy ước Crockford, vì bảng chữ không có các ký tự này.
- Chai `DECANTED` không ghi hỏng (`mark-damaged`) và không điều chỉnh tồn kho được, vì chai còn 0 ml và đã
  ra khỏi vòng đời.
- Seed dựng lại theo mô hình mới: mỗi lô có phiếu chiết, chai đang lắp là chai nền tảng có tem, lô đã duyệt
  còn một chai nền tảng trong kho và hai chai gốc chưa chiết để demo. Mã tem seed sinh ngẫu nhiên; xem ở tab
  Chai hoặc in lại tem trên web.

**Ghi chú khi triển khai mục 6 (2026-12-07), không đổi quyết định:**

- Quyền của `GET /reports/machine-uptime` giống dashboard nền tảng: `report.platform` và phạm vi
  `UNRESTRICTED`. Operations Staff cũng có `report.platform` nên gọi được API; tài khoản thương hiệu bị từ
  chối. Trên web, tab nằm ở trang Báo cáo, trang này chỉ mở cho Super Admin và Brand Admin.
- Bốn khoảng thời gian chia hết thời gian máy tồn tại, không chồng nhau: chế độ quyết định trước
  (`DISABLED`, rồi `DRAINING`/`MAINTENANCE`), chỉ ở `NORMAL` thì kết nối mới tách bán được và mất kết nối.
  Báo cáo trả thêm `periodMinutes` (thời gian tồn tại trong khoảng) để cộng kiểm.
- `to` ở tương lai được cắt về hiện tại. Máy chưa có dòng lịch sử nào trước `from` thì trạng thái đầu khoảng
  lấy `from_*` của dòng đầu tiên sau `from`; máy chưa từng đổi trạng thái thì lấy trạng thái hiện tại.
- Xuất CSV thêm `'` trước ô chữ bắt đầu bằng tab hoặc CR, ngoài bốn ký tự `=`, `+`, `-`, `@`. Số do hệ thống
  tính (kể cả số âm) giữ nguyên để Excel còn tính. Tiền xuất dạng số, không định dạng VND.
- Trang Doanh thu không có bảng; nút xuất ghi hai dòng đang hiện (doanh thu thương hiệu, doanh thu nền tảng).
  Trang kỳ chi trả xuất đúng trang đang hiện, như mọi bảng có phân trang.

**Ghi chú khi triển khai mục 8 (2026-12-07), không đổi quyết định:**

- Hợp đồng v2.0 (`scripts/lib/agreement-v2.ts`) sửa tại chỗ: Điều 1 thêm định nghĩa "Chai gốc" và "Chai nền
  tảng"; Điều 9 khoản 7 (trả hàng gồm chai nền tảng, không tính tiền vỏ); Điều 11 khoản 8 tới 10 (chiết, xem
  phiếu chiết, tem); Điều 13 khoản 5 (phần dư dưới một liều); Điều 14 (bước checklist xem điều kiện đặt máy);
  Điều 15 khoản 1 (nhiệt độ); Điều 18 khoản 6 (giới hạn xác nhận lượt xịt). Điều 16 khoản 2 ghi thêm giá trị
  hàng tính theo ml như mục 5.5, cho hợp đồng khớp với cách bồi thường đang chạy. Test hợp đồng kiểm thêm hai
  con số `PLATFORM_BOTTLE_MAX_ML` và `DECANT_LOSS_MAX_PERCENT`.
- Nội dung v2.0 đổi nên mã băm đổi: DB dev hoặc staging đã nạp v2.0 cũ phải dựng lại (`npm run db:reset`)
  trước khi seed, vì seed dừng khi mã băm lệch.
- SRS (file Word ngoài repo) không sửa trực tiếp. Các đoạn tiếng Anh viết sẵn để dán nằm ở
  `docs/BO_SUNG_SRS_REVIEW2.md`: BR-38 sửa, BR-41 tới BR-48, mục 3.4.2 và 3.9.1, hàng chức năng nền 39 tới 41,
  MSG51 tới MSG53. Sơ đồ luồng báo cáo ở `docs/srs-report-flow.drawio`.
- Sơ đồ ghi phạm vi theo quyền thực tế: Operations Staff có `report.platform` nên thấy dashboard nền tảng và
  doanh số theo thời gian, nhưng menu Báo cáo chỉ có cho Super Admin và Brand Admin nên tab thời gian chạy
  vẫn chỉ Super Admin dùng, đúng mục 6.1.

**Ghi chú khi triển khai mục 9 (2026-12-07), không đổi quyết định:**

- Kịch bản ở `docs/KICH_BAN_DEMO_REVIEW2.md`, chạy nối nhau trên dữ liệu mẫu: R2-8, R2-7, chuỗi chiết và tem
  (mục 5), R2-10, cửa mở ngoài phiếu (mục 3). Mọi bước đã chạy thử trên một DB tạm vừa migrate và seed, qua
  API, broker và Device Simulator thật.
- Device Simulator chỉ gửi heartbeat, không gửi telemetry. Thêm `npm run sim:telemetry`
  (`scripts/send-telemetry.ts`) gửi một bản tin telemetry đúng `mqtt.md` §3: `--door open|closed`,
  `--fault <slot>` (lặp được), `--serial`. Dùng cho demo mục 3 và cho đường tự tạo phiếu từ lỗi cơ cấu ở mục 1.
- Chạy thử thấy hai điểm, ghi ở cuối kịch bản để nhóm quyết, chưa sửa:
  - Slot hết liều chuyển `UNAVAILABLE`, nạp chai mới không tự về `AVAILABLE`; phải bật tay. `UNAVAILABLE`
    đang dùng chung cho "hết hàng" và "tắt tay", nên tự bật lại có thể mở bán slot bị tắt có chủ ý.
  - `DOOR_OPEN_UNAUTHORIZED` không gửi thông báo cho thương hiệu (đúng FR-ALR-18 AC4) nhưng vẫn hiện trong
    danh sách cảnh báo mức máy của Brand Admin.
