# ADR-0062 — Hoàn thiện logic theo góp ý của hội đồng 1.1

**Ngày:** 2026-12-17 · **Trạng thái:** đã duyệt; cả 8 mục đã triển khai · **Người quyết:** TV1

ADR này chỉ chốt quyết định. Contract, migration, code và kiểm thử của các mục 1 ÷ 6 làm ở đợt sau.

- **Mục 1, 2** (2026-12-20): migration `1797753600000_adr-0062-khoa-slot-khi-rut-binh.sql`
  (`machine_slots.bottle_check_required_at`; `refill_sessions.bottle_presence_at_close`, `bottle_swap_observed`),
  mã lỗi `BOTTLE_NOT_DETECTED`, endpoint `POST /slots/{id}/bottle-check`, FR-MCH-21, FR-ALR-19, FR-INV-43. "Máy
  báo" dùng cùng quy tắc tươi với mục 3; mốc khóa lấy đồng hồ máy chủ lúc nhận bản tin. Thẻ "Đối chiếu bình"
  hiện slot đang khóa và nút nhập lại mã tem; danh sách phiếu nạp hiện bằng chứng công tắc. Chỉ có tác dụng
  khi máy bật `PCF_BOTTLE_PRESENCE_ENABLED=1`.
- **Mục 3** (2026-12-19): không có migration. Endpoint `GET /machines/{id}/slot-reconciliation`, FR-IOT-16,
  thẻ "Đối chiếu bình" ở mục Slot của trang chi tiết máy. Trạng thái máy báo dùng cùng quy tắc với cấu hình kiosk
  (máy `ONLINE`, bản tin không quá `MACHINE_OFFLINE_SEC`). Số ml đã xịt là số lượt × liều hiệu chuẩn hiện tại vì
  hệ thống không lưu liều của từng lượt.
- **Mục 4** (2026-12-18): migration `1797580800000_adr-0062-xac-nhan-san-sang.sql`, endpoint
  `POST /kiosk/orders/{id}/ready`, trường `readyDeadline` trong `OrderStatusView`, FR-ORD-43, màn sẵn sàng
  trên kiosk web và kiosk app.
- **Mục 7** (2026-12-19): không đổi API. Danh sách hóa đơn thêm cột máy · slot, cột thời hạn hiện ngày bắt
  đầu, ngày kết thúc và "còn N ngày" / "quá hạn N ngày"; thẻ slot ở trang chi tiết máy hiện số hóa đơn, thời
  hạn và số ngày còn lại của hóa đơn đang giữ slot.
- **Mục 8** (2026-12-18): topic `scentstation/{serial}/status` (mqtt.md §2.1), trường `connection_id` trong
  heartbeat, quyền ACL mới, firmware `scentstation-fp2-service-test-9`, câu FR-IOT-03 và AC.
- **Mục 5** (2026-12-19): migration `1797667200000_adr-0062-lich-su-san-pham-slot.sql` (bảng
  `slot_product_periods`, trigger `trg_slot_rentals_product_period`, nạp lại dữ liệu cũ), endpoint
  `GET /slot-rentals/{id}/product-periods`, FR-SLT-63, thẻ "Lịch sử sản phẩm" ở trang chi tiết hóa đơn.
  Hóa đơn DRAFT đã trả tiền của lần thuê đầu tính từ lúc gán sản phẩm; hóa đơn LIQUIDATED vẫn mở giai
  đoạn vì slot còn bán sản phẩm đó.
- **Mục 6** (2026-12-19): không có migration. Endpoint `GET /reports/brand-overview` và
  `GET /reports/brand-overview/{brandId}/slots`, FR-RPT-16, tab "Tổng quan thương hiệu" ở trang Báo cáo cho
  cả nền tảng và Brand Admin. Mở một thương hiệu thấy từng slot, mở một slot thấy lịch sử sản phẩm của mục 5.
  Phí lưu kho còn nợ tính cùng công thức với FR-EXP-12.

Gộp mọi thay đổi contract cần cho góp ý ngày 13/12/2026 vào một ADR, như ADR-0037 và ADR-0038. ADR này
thay câu "chỉ hiển thị" của ADR-0060 (năm công tắc bình) và bổ sung ADR-0007 (khách bấm nút), ADR-0017
(phiếu nạp), ADR-0035 (đổi sản phẩm).

## Bối cảnh

| Góp ý (mốc trong bản chép lời) | Hiện trạng | Mục |
|---|---|---|
| Rút một bình ra thì web có biết không (18:58); lấy chai đi, bỏ chai khác vô thì sao (31:51) | Có năm công tắc và có hiển thị. Không cảnh báo, không dừng bán | 1 |
| Bấm nút trên web là thành đã nạp, không có bằng chứng (30:48) | Phiếu nạp đòi đúng mã tem, ảnh và xác nhận thử máy. Chưa đối chiếu công tắc bình | 2 |
| Làm sao biết dữ liệu web và máy giống nhau (19:22); thiếu số lần xịt, dung tích (23:17) | Có ml và số lượt còn lại theo slot. Chưa có số lượt đã xịt, chưa đặt số máy báo cạnh số hệ thống | 3 |
| Chưa chuẩn bị mà đã xịt; nên có một bước xác nhận rồi mới xịt (33:43, 42:48) | Trả tiền xong nút sáng ngay và đếm 60 giây. Có hướng dẫn và giọng nói, chưa có bước xác nhận | 4 |
| Thời gian đầu bán sản phẩm A, sau đổi sang B, phải ghi nhận lại (49:04) | Hóa đơn chỉ giữ sản phẩm hiện tại; lần đổi chỉ nằm trong nhật ký | 5 |
| Dior thuê bao nhiêu slot, ở máy nào, trả tiền đúng hạn không (48:18, 49:16) | Chưa có báo cáo gộp theo thương hiệu | 6 |
| Danh sách hợp đồng của máy, ngày bắt đầu, ngày kết thúc từng slot (46:45) | API đã trả đủ; màn danh sách và thẻ slot chưa hiện | 7 |
| Tắt máy thì 1–2 phút sau web mới báo mất tín hiệu (21:33) | UNSTABLE sau 60 giây, OFFLINE sau 90 giây | 8 |
| Chiết nước hoa, hàng chính hãng (25:43 ÷ 27:20) | Xong ở ADR-0061 | — |
| Tại sao không tự cảnh báo brand khi gần hết (46:36) | Đã có: cảnh báo sắp hết và hết hàng tự gửi Brand Admin | — |
| Vì sao nền tảng giữ hộ tiền (43:13); sơ đồ thiết bị, đi dây, sequence (05:30, 50:24, 51:04) | Không phải lỗi logic | Tài liệu |

## Phương án đã cân nhắc

1. **Bình bị rút: chỉ cảnh báo, hay cảnh báo và dừng bán slot.** Chỉ cảnh báo thì khách vẫn trả tiền cho
   một slot không có bình. Chọn dừng bán riêng slot đó, các slot khác bán bình thường.
2. **Bình được cắm lại: mở bán ngay, hay chờ kiểm tra.** Mở bán ngay thì không trả lời được câu "bỏ chai
   khác vô thì sao". Chọn giữ khóa tới khi có người đối chiếu mã tem.
3. **Công tắc chưa lắp hoặc hỏng: coi như có bình, hay chưa xác định.** Chọn chưa xác định. Slot chưa xác
   định chạy như trước ADR này, nên máy chưa đấu công tắc không bị ngừng bán.
4. **Khách chưa bấm "Sẵn sàng": chờ mãi, hay tự đi tiếp.** Chờ mãi thì khách bỏ đi làm máy kẹt, đơn quá
   `PAID_QUEUE_MAX_SEC` thành lỗi. Chọn tự đi tiếp sau một khoảng cố định.
5. **Lịch sử sản phẩm: đọc từ nhật ký, hay bảng riêng.** Nhật ký không dùng để tính báo cáo. Chọn bảng riêng.

## Quyết định

### 1. Bình bị rút thì cảnh báo và khóa slot (FR-ALR-19, FR-MCH-21)

- Slot đang có chai lắp mà máy báo chuyển sang `ABSENT`, và slot không có phiếu nạp đang mở: đặt
  `machine_slots.bottle_check_required_at`. Slot bị khóa không nhận đơn mới, trả `SLOT_UNAVAILABLE`.
- Nếu lúc đó máy không ở bảo trì và không có phiếu sửa đang làm: sinh cảnh báo `BOTTLE_REMOVED` mức HIGH,
  báo nền tảng và thương hiệu của đúng slot đó. Mỗi lần rút một cảnh báo.
- Đơn đã trả tiền nhưng chưa phát lệnh trên slot bị khóa: FAILED với `SLOT_UNAVAILABLE`, đi luồng kiểm tra
  thủ công và hoàn tiền sẵn có.
- Mở khóa bằng một trong hai cách: đóng phiếu nạp của slot, hoặc Platform Super Admin/Operations Staff nhập
  lại mã tem của chai đang lắp. Cách hai chỉ nhận khi công tắc không báo `ABSENT`; ghi nhật ký.
- `UNKNOWN` không tạo khóa và không gỡ khóa.

### 2. Đóng phiếu nạp phải thấy bình (FR-INV-43)

- Công tắc báo `ABSENT`: từ chối đóng phiếu, mã lỗi mới `BOTTLE_NOT_DETECTED` (409).
- Công tắc báo `PRESENT`: cho đóng. Phiếu lưu `bottle_presence_at_close` và có thấy chuyển
  `ABSENT → PRESENT` trong lúc phiếu mở hay không, để làm bằng chứng đã thay bình.
- `UNKNOWN`: cho đóng với mã tem và ảnh như hiện nay; phiếu ghi rõ "máy không xác nhận được bình".

### 3. Đối chiếu số hệ thống và số máy báo theo slot (FR-IOT-16)

API chi tiết máy trả cho từng slot: hệ thống ghi có chai hay không, máy báo có bình hay không, thời điểm máy
báo, kết quả `MATCH`/`MISMATCH`/`UNKNOWN`, số lượt đã xịt và số ml đã xịt của chai đang lắp, ml còn lại. Số
lượt đếm từ `dispense_results` thành công, gồm cả lượt thử của nhân viên, tách hai con số.

### 4. Khách xác nhận "Sẵn sàng" rồi nút mới sáng (FR-ORD-43, sửa FR-DSP-01)

- Trả tiền xong, kiosk hiện hướng dẫn đứng và đưa tay vào chỗ xịt, cùng nút "Tôi đã sẵn sàng". Đơn vẫn ở
  `PAID`.
- Khách chạm nút, kiosk gọi API mới, đơn ghi `orders.ready_confirmed_at`, máy chủ mới tạo lệnh và nút sáng.
- Không chạm trong `READY_CONFIRM_MAX_SEC` (**30 giây**) thì tự đi tiếp. `DISPENSE_PRESS_WINDOW_SEC`
  giữ 60 giây, nên khách có tối đa 90 giây.
- `WEBHOOK_TO_ARMED_MAX_SEC` đo từ lúc sẵn sàng, không đo từ lúc nhận tiền.
- Khách đã trả tiền mà không bấm nút vẫn mất lượt như ADR-0007. Không đổi chính sách hoàn tiền.

### 5. Lịch sử sản phẩm theo slot (FR-SLT-63)

- Bảng mới `slot_product_periods`: hóa đơn, slot, sản phẩm, bắt đầu, kết thúc. Mỗi hóa đơn có
  nhiều nhất một dòng đang mở. Người gán đã có trong nhật ký.
- Bảng do trigger trên `slot_rentals` ghi, vì hóa đơn bị sửa ở nhiều nơi (SLT, EXP, đổi chỗ, đổi slot); ghi
  tay từng nơi dễ sót.
- Gán sản phẩm mới, đổi slot, đóng hoặc chấm dứt hóa đơn thì đóng dòng cũ trong cùng transaction. Hóa đơn
  gia hạn còn `DRAFT` chưa tính.
- Migration nạp dữ liệu cũ từ nhật ký `slt.slot_rental.product_assigned` và sản phẩm đang gán.
- API trả từng giai đoạn kèm số lượt xịt và doanh thu, tính từ đơn hàng của đúng sản phẩm đó.

### 6. Tổng quan theo thương hiệu (FR-RPT-16)

- Nền tảng xem mọi thương hiệu: số slot đang thuê, số máy và tên máy, hóa đơn hết hạn gần nhất, hóa đơn quá
  hạn, phí lưu kho còn nợ, slot sắp hết hàng, số đơn và doanh thu trong kỳ.
- Bấm vào một thương hiệu thấy từng slot: máy, số slot, sản phẩm, ngày bắt đầu, ngày kết thúc, ngày trả
  tiền, hàng còn lại, lịch sử sản phẩm.
- Brand Admin dùng cùng báo cáo nhưng chỉ thấy thương hiệu mình. Đơn sau thanh lý không hiện (FR-REV-06).

### 7. Hợp đồng theo từng slot

Không đổi API. Thẻ slot và danh sách hóa đơn hiện máy, số slot, số hóa đơn, ngày bắt đầu, ngày kết thúc, số
ngày còn lại. Làm cùng đợt sửa giao diện.

### 8. Báo mất kết nối nhanh hơn (FR-IOT-03)

Dùng tin "di chúc" của MQTT (Last Will) thì broker tự báo khi máy mất điện, khoảng 22 giây thay cho 90 giây.
Cần sửa `mqtt.md`, quyền trên broker và nạp lại firmware.

Mỗi lần kết nối, firmware sinh một mã kết nối ngẫu nhiên, dùng làm đuôi client id, gắn vào di chúc và vào mọi
heartbeat. Máy chủ chỉ hạ OFFLINE khi di chúc mang đúng mã của heartbeat gần nhất. Lý do: máy khởi động lại
nhanh thì broker phát di chúc của kết nối cũ ngay khi kết nối mới vào; không có mã thì máy vừa lên đã bị báo
mất. Không thêm ngưỡng: `MACHINE_OFFLINE_SEC` giữ nguyên làm lưới an toàn khi di chúc không tới (máy chủ vừa
khởi động lại, firmware cũ, broker mất tin).

Thứ tự triển khai bắt buộc: thêm quyền `topic write scentstation/{serial}/status` trên broker trước
(`infra/staging/mqtt-device.sh` bổ sung cho máy đã cấp), rồi mới nạp firmware. Broker kiểm quyền này ngay lúc
kết nối, nên nạp firmware trước sẽ mất kết nối.

## Hệ quả

- **Contract:** `schema.sql` (hai cột mới ở `machine_slots`, `orders`; cột bằng chứng ở `refill_sessions`;
  bảng `slot_product_periods`), `openapi.yaml`, `errors.md` (`BOTTLE_NOT_DETECTED`), `constraints.md`
  (`READY_CONFIRM_MAX_SEC`). `mqtt.md` thêm topic `status` và trường `connection_id` trong heartbeat (mục 8).
- **Module:** IOT, ALR, MCH, INV, ORD, DSP, SLT, RPT; kiosk web và kiosk app (mục 4).
- **Firmware:** mục 8 cần nạp `scentstation-fp2-service-test-9` sau khi đã thêm quyền trên broker. Mục 1 và 2 chỉ có tác dụng khi máy bật `PCF_BOTTLE_PRESENCE_ENABLED=1` sau khi đấu
  đủ công tắc. Trước đó mọi slot là `UNKNOWN`.
- **Kiosk app cũ** không có nút "Sẵn sàng": khách chờ thêm `READY_CONFIRM_MAX_SEC` rồi nút mới sáng. Phải cập
  nhật app trên máy cùng lúc với máy chủ.
- **Giới hạn cần nói rõ:** công tắc chỉ biết có bình, không biết đúng bình. Đúng bình dựa vào mã tem và ảnh.
