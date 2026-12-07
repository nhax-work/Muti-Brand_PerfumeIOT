# FR-RPT — Dashboard và báo cáo

> Nguồn: `docs/FR_NFR_SCENTSTATION.md` mục A16 · 15 FR  
> Trạng thái AC: **một phần** — FR-RPT-04 soát lại và có AC theo ADR-0015; FR-RPT-13, 14 có AC theo ADR-0038 mục 6 (2026-12-07); các FR khác dạng CRUD/báo cáo tổng hợp  
> Phụ trách: TV4 / Tài  
> Mức chi tiết: AC cho FR có điều kiện; CRUD để dạng phát biểu  

Đọc kèm: `spec/glossary.md`, `spec/errors.md`, `spec/constraints.md`,
`spec/decisions/0015-dung-ban-an-toan-va-bao-ve-khach-tai-may.md`,
`spec/decisions/0038-hoan-thien-theo-nhan-xet-review-2.md`

---

## FR-RPT-04 — Báo cáo tỷ lệ xịt thành công, thất bại và bỏ lượt
* **Statement:** Hệ thống phải hiển thị tỷ lệ lượt xịt thành công, thất bại và khách bỏ lượt (FORFEITED), tổng và theo từng máy, trong đó khách bỏ lượt không tính là thất bại (ADR-0015).
* **Traces:** BR-002, BR-007 · **Priority:** M · ADR-0015 mục 4
* **API:** `GET /reports/dispense-outcomes`
* **Acceptance criteria:**
  * **AC1 (Tách bạch tỷ lệ):** Given báo cáo lượt xịt của máy `M` trong khoảng thời gian có 100 đơn hàng đã thanh toán: 85 đơn `DISPENSED` (thành công), 10 đơn `FORFEITED` (khách không bấm nút trong thời gian chờ), 5 đơn `FAILED` (thiết bị báo lỗi hoặc timeout),  
    When Platform Super Admin hoặc Operations Staff xem báo cáo,  
    Then hệ thống tính và hiển thị:
    - Tỷ lệ thành công = 85%
    - Tỷ lệ khách bỏ lượt (`FORFEITED`) = 10%
    - Tỷ lệ thất bại kỹ thuật = 5%
    Tuyệt đối **không gộp** 10 đơn `FORFEITED` vào tỷ lệ thất bại kỹ thuật của máy.
  * **AC2 (Theo từng máy và tổng thể):** Báo cáo cho phép xem chỉ số tổng hợp trên toàn hệ thống và phân rã chi tiết theo từng máy `machine_id`.
  * **AC3 (Phân quyền):** Given người dùng là Brand Admin truy cập báo cáo này,  
    Then hệ thống chỉ trả về số liệu lượt xịt liên quan đến các slot mà thương hiệu đang thuê, không tiết lộ số liệu toàn máy của thương hiệu khác (FR-RPT-10, FR-RPT-11).
* **Test:** `test_FR_RPT_04_dispense_outcome_rates_report`

---

## FR-RPT-06 — Xếp hạng sản phẩm theo mức độ quan tâm
* **Statement:** Hệ thống phải hiển thị xếp hạng sản phẩm theo số lượt được chọn, lọc theo slot, máy, địa điểm và khoảng thời gian.
* **Traces:** BR-007 · **Priority:** M · Phụ trách hiện thực: TV1 (lộ trình tuần 8)
* **API:** `GET /reports/product-ranking`
* **Acceptance criteria:**
  * **AC1 (Xếp hạng):** Given trong `[from, to)` kiosk ghi cho sản phẩm `P1` 5 lượt `PRODUCT_SELECTED`, 12 lượt `PRODUCT_IMPRESSION`, và cho `P2` 2 lượt `PRODUCT_SELECTED`; `P1` có 3 đơn đã thanh toán trong khoảng đó,  
    When Platform Super Admin xem xếp hạng,  
    Then `P1` đứng trước `P2`, mỗi mục có `selectionCount`, `impressionCount` và `orderCount` (đơn có `paid_at` trong khoảng, `revenue_owner = BRAND`). Nguồn xếp hạng là `kiosk_interaction_events`, không phải `orders`; hòa thì xếp theo tên sản phẩm.
  * **AC2 (Bộ lọc):** Given sự kiện trên nhiều slot, máy, địa điểm,  
    When lọc `slotId`, `machineId` hoặc `locationId`,  
    Then chỉ tính sự kiện thỏa bộ lọc; `from ≥ to` trả HTTP 400 `VALIDATION_ERROR`.
  * **AC3 (Cô lập dữ liệu):** Given thương hiệu `B1` và `B2` cùng máy,  
    When Brand Admin của `B1` xem xếp hạng (kể cả lọc theo máy dùng chung),  
    Then kết quả chỉ có sản phẩm của `B1`; không mục nào, không số đếm nào gồm sự kiện của `B2` (BR-007, BR-012).
* **Test:** `test_FR_RPT_06_product_ranking`

---

## FR-RPT-13 — Thời gian chạy, ngừng và cảnh báo theo máy
* **Statement:** Hệ thống phải báo cáo thời gian hoạt động, thời gian ngừng và tần suất cảnh báo theo máy (ADR-0038 mục 6.1).
* **Traces:** BR-006 · **Priority:** S · ADR-0038
* **API:** `GET /reports/machine-uptime?from&to&locationId`
* **Acceptance criteria:**
  * **AC1 (Bốn phần thời gian):** Given lịch sử trạng thái của máy `M` trong `[from, to)`,  
    When tài khoản nền tảng xem báo cáo,  
    Then thời gian `M` tồn tại trong khoảng chia hết thành bán được (`ONLINE` và `NORMAL`), mất kết nối (`NORMAL` nhưng `OFFLINE`/`UNSTABLE`), bảo trì (`DRAINING`/`MAINTENANCE`) và vô hiệu hóa (`DISABLED`); tỷ lệ sẵn sàng = bán được / thời gian tồn tại, làm tròn 1 chữ số.
  * **AC2 (Đầu khoảng):** Given `M` mất kết nối từ trước `from`,  
    When xem báo cáo,  
    Then phần đầu khoảng tính là mất kết nối — trạng thái đầu khoảng lấy từ thay đổi gần nhất trước `from`.
  * **AC3 (Máy tạo hoặc gỡ giữa khoảng):** Máy tạo giữa khoảng chỉ tính từ lúc tạo; máy đã gỡ chỉ tính tới `decommissionedAt`; máy gỡ trước `from` hoặc tạo sau `to` không có mặt.
  * **AC4 (Cảnh báo, phiếu):** Mỗi máy có số cảnh báo có `first_occurred_at` trong khoảng theo từng mức độ, và số phiếu bảo trì tạo trong khoảng.
  * **AC5 (Mặc định, kiểm tra):** Thiếu `from`/`to` thì lấy 30 ngày gần nhất; `to` ở tương lai cắt về hiện tại; `from ≥ to` trả HTTP 400 `VALIDATION_ERROR`; lọc được theo `locationId`.
  * **AC6 (Phân quyền):** Given Brand Admin gọi báo cáo, Then hệ thống từ chối 403 (FR-RPT-15).
* **Test:** `test_FR_RPT_13_*` (`tests/integration/test_rpt_machine_uptime.test.ts`, `tests/unit/machine-uptime.test.ts`)

---

## FR-RPT-14 — Xuất báo cáo CSV
* **Statement:** Hệ thống phải cho phép người có quyền xuất báo cáo ở định dạng CSV (ADR-0038 mục 6.2).
* **Traces:** BR-007 · **Priority:** S · ADR-0038
* **Acceptance criteria:**
  * **AC1 (Đúng dữ liệu đang hiện):** Given một bảng ở trang báo cáo, doanh thu hoặc kỳ chi trả đang hiện theo bộ lọc,  
    When người dùng bấm "Xuất CSV",  
    Then file chứa đúng các dòng đang hiện, tiêu đề cột theo ngôn ngữ đang dùng. Không có API xuất riêng: dữ liệu đã qua lọc phạm vi của máy chủ, nên Brand Admin chỉ xuất được dữ liệu của mình (FR-RPT-10).
  * **AC2 (Excel đọc đúng):** File mã hóa UTF-8 có BOM, ngăn dòng CRLF; ô có dấu phẩy, ngoặc kép hoặc xuống dòng được bọc ngoặc kép.
  * **AC3 (Chống chèn công thức):** Ô chữ bắt đầu bằng `=`, `+`, `-`, `@` (và tab, CR) được thêm dấu `'` phía trước. Số do hệ thống tính giữ nguyên.
* **Test:** `test_FR_RPT_14_*` (`apps/admin-web/src/shared/csv/csv.test.ts`, `apps/admin-web/src/routes/reports/ReportsPage.test.tsx`)

---

## Các FR Báo cáo khác — FR-RPT-01..03, 05..12, 15 (Dashboard / Thống kê)

Các báo cáo thống kê, dashboard trạng thái kết nối, doanh thu theo thời gian, tồn kho và xuất file CSV tuân theo các quy tắc lọc dữ liệu cô lập thương hiệu ở FR-RPT-10, FR-RPT-11, FR-BND-05 và phân quyền Platform Super Admin ở FR-RPT-15.
