# FR-BND — Thương hiệu và cô lập dữ liệu

> Nguồn: `docs/FR_NFR_SCENTSTATION.md` mục A2 · 14 FR
> Trạng thái AC: **một phần** — FR-BND-05, FR-BND-08 (cô lập dữ liệu), FR-BND-09, FR-BND-10 (khai báo và xác minh pháp nhân), FR-BND-11, FR-BND-12..14 (khiếu nại của thương hiệu) đã viết AC; FR-BND-01..04, 06, 07 (hồ sơ thương hiệu) chưa viết
> Phụ trách: TV3 (hồ sơ thương hiệu, pháp nhân) · TV1 (cô lập dữ liệu)
> Cập nhật: 2026-12-08 (bổ sung FR-BND-12..14 theo ADR-0039)

Đọc kèm: `spec/glossary.md` §"Quy tắc cô lập dữ liệu", `spec/modules/AUTH.md` FR-AUTH-07/08,
`spec/decisions/0003-to-chuc-ma-nguon.md` QT4

---

## FR-BND-05 — Tự động lọc truy vấn theo hóa đơn thuê slot
* **Statement:** Hệ thống phải tự động lọc mọi truy vấn dữ liệu của người dùng thuộc thương hiệu theo tập hóa đơn thuê slot của thương hiệu đó.
* **Traces:** BR-003, BR-012 · **Priority:** M
* **Cơ chế:** chốt chặn duy nhất ở `apps/api/src/shared/scoping` (QT4, ADR-0003). Controller lấy phạm vi bằng `@CurrentBrandScope()`, truyền xuống query, dựng điều kiện bằng các hàm `brandScoped*`.
* **Acceptance criteria:**
  * **AC1 (Một chốt chặn):** Given bất kỳ truy vấn nào trả dữ liệu thuộc thương hiệu,  
    When rà soát mã nguồn,  
    Then điều kiện lọc lấy từ `brandScopedOrders`, `brandScopedByColumn`, `brandScopedBySlotAndTime` hoặc `brandOccupiesSlotNow` — không có `where brand_id = ...` viết tay.
  * **AC2 (Không lọc qua máy):** Given mọi điều kiện do chốt chặn sinh ra,  
    When kiểm nội dung,  
    Then không điều kiện nào tham chiếu bảng `machines` — `machines` không có `brand_id`.
  * **AC3 (Đơn hàng lọc cả chủ sở hữu doanh thu):** Given truy vấn trên `orders` của người dùng thuộc thương hiệu,  
    When dựng điều kiện,  
    Then điều kiện gồm cả `brand_id` và `revenue_owner = 'BRAND'` — đơn phát sinh sau thanh lý không lọt ra (FR-EXP-20, FR-REV-06).
  * **AC4 (Bảng không có brand_id):** Given truy vấn trên bảng gắn slot/máy như `sensor_readings`, `device_events`,  
    When dựng điều kiện,  
    Then điều kiện nối qua `slot_rentals` VÀ so mốc thời gian của bản ghi với kỳ hạn hóa đơn — cùng một slot phục vụ nhiều thương hiệu ở các kỳ khác nhau.
  * **AC5 (Tài khoản nền tảng):** Given người dùng không gắn thương hiệu,  
    When dựng điều kiện,  
    Then điều kiện luôn đúng — Platform Super Admin xem được mọi thương hiệu (FR-BND-07).
* **Test:** `tests/unit/scoping.test.ts` kiểm logic của chốt chặn. Nghiệm thu đầu-cuối trên CSDL thật với hai thương hiệu cùng một máy là `tests/integration/test_slot_isolation.test.ts` — nhóm test trọng yếu (`spec/testing.md`).

> **Nợ kỹ thuật:** Row-Level Security chưa bật (`schema.sql` §12, ADR-0002). Chốt chặn này là lớp
> bảo vệ **duy nhất** cho FR này — một truy vấn bỏ qua nó là rò rỉ, không có lưới đỡ ở CSDL.

---

## FR-BND-08 — Không tiết lộ thông tin thương hiệu khác
* **Statement:** Hệ thống phải không tiết lộ cho người dùng thuộc một thương hiệu bất kỳ thông tin nào về thương hiệu khác, bao gồm tên, sản phẩm và sự tồn tại của hóa đơn thuê trên cùng máy; trừ mức quan tâm của slot còn trống theo FR-SLT-62.
* **Traces:** BR-012 · **Priority:** M
* **Cơ chế:** `notFoundFor(principal)` ở `apps/api/src/shared/errors` — mọi chỗ tra tài nguyên theo id mà không thấy đều gọi hàm này, không tự chọn 403 hay 404.
* **Acceptance criteria:**
  * **AC1 (Không lộ sự tồn tại):** Given người dùng thuộc thương hiệu `B1` tra một id,  
    When id đó là tài nguyên của `B2` **hoặc** không tồn tại,  
    Then hai trường hợp trả **cùng** HTTP 403 `FORBIDDEN_SCOPE` — không suy ra được tài nguyên của thương hiệu khác có tồn tại hay không (FR-AUTH-08 AC2).
  * **AC2 (Tài khoản nền tảng):** Given Platform Super Admin tra một id không tồn tại,  
    When không thấy,  
    Then hệ thống trả HTTP 404 `NOT_FOUND` — người quản trị không cần bị che thông tin.
  * **AC3 (Sơ đồ máy):** Given máy có slot của `B1` và `B2`,  
    When Brand Admin của `B1` xem sơ đồ máy,  
    Then slot của `B2` hiển thị là không khả dụng, không kèm tên thương hiệu, sản phẩm hay số liệu (FR-RPT-12) — điều kiện dựng bằng `brandOccupiesSlotNow`.
* **Test:** như FR-BND-05 — nghiệm thu bằng `tests/integration/test_slot_isolation.test.ts` (nhóm test trọng yếu).

---

## Hồ sơ thương hiệu — FR-BND-01..04, 06, 07 (chưa viết)

Chưa viết. Không thuộc task Auth · RBAC · cô lập dữ liệu mức slot. Nội dung FR ở
`docs/FR_NFR_SCENTSTATION.md` mục A2; viết theo đúng định dạng của FR-BND-05 ở trên.

---

## FR-BND-09 — Khai báo thông tin pháp nhân thương hiệu
* **Statement:** Hệ thống phải cho phép Brand Admin khai báo mã số thuế, giấy phép kinh doanh và tài khoản doanh nghiệp nhận doanh thu của thương hiệu mình; tài khoản nhận doanh thu được lưu mã hóa (ADR-0013).
* **Traces:** BR-009, ADR-0013 · **Priority:** M
* **API:** `PUT /brands/me/legal-profile`
* **Acceptance criteria:**
  * **AC1:** Given Brand Admin của thương hiệu `B`,  
    When cập nhật thông tin pháp nhân gồm mã số thuế, số giấy phép kinh doanh và tài khoản ngân hàng doanh nghiệp nhận doanh thu,  
    Then hệ thống lưu thông tin, mã hóa tài khoản nhận tiền (`payout_account`), ghi nhận thời điểm cập nhật và xóa trạng thái xác minh trước đó (`legal_verified_at = null`).
  * **AC2 (Mã hóa tài khoản):** Given tài khoản ngân hàng nhận tiền của thương hiệu,  
    When lưu vào CSDL,  
    Then trường `payout_account` được mã hóa đối xứng AES-256-GCM ở tầng ứng dụng, không lưu bản rõ trong CSDL hay log.
  * **AC3 (Phân quyền):** Given người dùng không phải Brand Admin của thương hiệu hoặc tài khoản nền tảng,  
    When gọi cập nhật hồ sơ pháp nhân của thương hiệu khác,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
* **Test:** `tests/unit/bnd.test.ts` — các test `test_FR_BND_09_*`

---

## FR-BND-10 — Xác minh pháp nhân thương hiệu
* **Statement:** Hệ thống phải cho phép Platform Super Admin ghi nhận đã xác minh pháp nhân của thương hiệu, kèm người và thời điểm xác minh (ADR-0013).
* **Traces:** BR-008, BR-009, ADR-0013 · **Priority:** M
* **API:** `POST /brands/{id}/verify-legal`
* **Acceptance criteria:**
  * **AC1:** Given thương hiệu `B` đã khai báo thông tin pháp nhân,  
    When Platform Super Admin xác nhận thông tin hợp lệ,  
    Then hệ thống cập nhật `legal_verified_at = now()`, `legal_verified_by = admin.id` và ghi AuditLog `bnd.legal.verified`.
  * **AC2 (Điều kiện chi trả doanh thu):** Given kỳ chi trả của thương hiệu ở trạng thái `CONFIRMED`,  
    When thương hiệu chưa được xác minh pháp nhân (`legal_verified_at` NULL),  
    Then hệ thống từ chối chuyển kỳ chi trả sang `PAID` với mã lỗi `BRAND_NOT_VERIFIED` (ADR-0013 §3).
  * **AC3 (Phân quyền):** Given tài khoản không có quyền Platform Super Admin,  
    When gọi xác minh pháp nhân cho thương hiệu,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
* **Test:** `tests/unit/bnd.test.ts` — các test `test_FR_BND_10_*`

## FR-BND-11 — Giữ tiền và hàng khi thương hiệu không ACTIVE

**Tuyên bố:** Hệ thống phải, khi thương hiệu không ở trạng thái ACTIVE, giữ tiền và hàng của thương hiệu đó (không chi trả, không lắp chai, không bàn giao, không thanh lý); khi về ACTIVE thì dời các hạn đúng bằng thời gian bị giữ (ADR-0037 mục 3).

**Dấu vết:** BR-009, BR-011, BR-013 · **Ưu tiên:** M · **API:** `PUT /brands/{id}/status`

**Tiêu chí xét tuyển**

- AC1: Cho thương hiệu SUSPENDED hoặc DISABLED, Khi chi trả doanh thu, chi bồi thường, hoàn tiền thuê khi gỡ máy (FR-SLT-61), mở hoặc đóng phiếu nạp, bàn giao hàng trả, Thì hệ thống từ chối với 409 `BRAND_SUSPENDED`. Vẫn chốt kỳ chi trả, nhận hàng, tháo chai và ghi nhận chai hỏng được.
- AC2: Cho thương hiệu bị giữ, Khi thanh lý tay thì từ chối với 409 `BRAND_SUSPENDED`; Khi job thanh lý hết ân hạn (FR-EXP-14) hoặc job chuyển sở hữu hàng trả quá hạn (FR-EXP-28) chạy, Thì bỏ qua thương hiệu đó. Thời hạn thuê vẫn chạy.
- AC3: Cho thương hiệu rời ACTIVE, Khi đổi qua lại giữa SUSPENDED và DISABLED, Thì `suspended_at` giữ mốc đầu tiên.
- AC4: Cho thương hiệu về ACTIVE, Khi đổi trạng thái, Thì trong cùng transaction: `grace_ends_at` của hóa đơn GRACE dời bằng thời gian tính từ mốc muộn hơn giữa `suspended_at` và `ends_at`; `pickup_deadline` của phiếu trả hàng còn mở dời bằng thời gian tính từ mốc muộn hơn giữa `suspended_at` và `ready_at`. `respond_by` của bản ghi gỡ máy còn `PENDING` dời bằng thời gian tính từ mốc muộn hơn giữa `suspended_at` và `notified_at`. Hạn đã qua trước khi bị giữ không dời. Tiếp theo, mọi khoảng phí ân hạn bắt đầu lúc bị giữ được ghi và miễn (FR-EXP-10 AC5). Sau đó mới xóa `suspended_at`.
- AC5: Cho thao tác tiền hoặc hàng, hay job, chạy cùng lúc với việc đình chỉ, Khi cả hai hoàn tất, Thì thao tác xong trước khi đình chỉ có hiệu lực, hoặc bị từ chối hay bỏ qua.

**Kiểm tra:** `test_FR_BND_11_*` trong `tests/integration/test_bnd_suspension.test.ts`

---

## FR-BND-12 — Gửi phiếu khiếu nại tới nền tảng
* **Statement:** Hệ thống phải cho phép Brand Admin gửi phiếu khiếu nại tới nền tảng cho thương hiệu của mình, gồm loại, tiêu đề, mã tham chiếu tùy chọn và nội dung (ADR-0039).
* **Traces:** BR-008, BR-011, ADR-0039 · **Priority:** M
* **API:** `POST /brand-complaints`
* **Acceptance criteria:**
  * **AC1 (Mở phiếu):** Given Brand Admin của thương hiệu `B`,  
    When gửi phiếu với loại (`SLOT_RENTAL`, `MACHINE`, `INVENTORY`, `ORDER`, `PAYOUT`, `ACCOUNT`, `OTHER`), tiêu đề, mã tham chiếu tùy chọn và nội dung,  
    Then hệ thống tạo `brand_complaints` thuộc `B` ở `OPEN` với số phiếu tăng dần, lưu nội dung làm tin nhắn đầu tiên (`author_side = BRAND`), ghi AuditLog `bnd.complaint.created` và gửi thông báo trong ứng dụng `BRAND_COMPLAINT_OPENED` cho mọi tài khoản nền tảng có quyền `brand.manage` — cùng một transaction.
  * **AC2 (Chỉ tài khoản thuộc thương hiệu):** Given tài khoản nền tảng,  
    When gọi mở phiếu,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE` — nền tảng không mở phiếu thay thương hiệu.
  * **AC3 (Dữ liệu vào):** Given tiêu đề rỗng hoặc quá 200 ký tự, mã tham chiếu quá 100 ký tự, nội dung rỗng hoặc quá 4000 ký tự, hoặc loại không hợp lệ,  
    When gửi phiếu,  
    Then hệ thống từ chối với HTTP 400 `VALIDATION_ERROR`.
  * **AC4 (Không chặn nghiệp vụ khác):** Given phiếu loại `PAYOUT` đang mở,  
    When Super Admin chuyển một kỳ chi trả của `B` sang `PAID`,  
    Then phiếu không ảnh hưởng — chỉ khiếu nại số liệu trên kỳ (FR-SLT-54) mới chặn việc chuyển tiền.
* **Test:** `test_FR_BND_12_*`

---

## FR-BND-13 — Trao đổi và đóng phiếu khiếu nại
* **Statement:** Hệ thống phải cho phép Brand Admin và Platform Super Admin trao đổi nhiều lượt trên phiếu khiếu nại và đóng phiếu; phiếu đã đóng không nhận thêm tin nhắn (ADR-0039).
* **Traces:** BR-008, BR-011, ADR-0039 · **Priority:** M
* **API:** `POST /brand-complaints/{id}/messages`, `POST /brand-complaints/{id}/close`
* **Acceptance criteria:**
  * **AC1 (Nền tảng trả lời):** Given phiếu `OPEN` hoặc `ANSWERED`,  
    When Platform Super Admin gửi tin nhắn,  
    Then hệ thống thêm tin `author_side = PLATFORM`, chuyển phiếu sang `ANSWERED`, cập nhật `last_message_at`.
  * **AC2 (Thương hiệu nhắn thêm):** Given phiếu `OPEN` hoặc `ANSWERED` của thương hiệu mình,  
    When Brand Admin gửi tin nhắn,  
    Then hệ thống thêm tin `author_side = BRAND`, chuyển phiếu sang `OPEN`, cập nhật `last_message_at`.
  * **AC3 (Đóng phiếu):** Given phiếu chưa `CLOSED`,  
    When Brand Admin chủ phiếu hoặc Super Admin đóng phiếu,  
    Then hệ thống chuyển `CLOSED`, ghi `closed_at`, `closed_by` và AuditLog `bnd.complaint.closed`. Phiếu không mở lại được.
  * **AC4 (Phiếu đã đóng):** Given phiếu `CLOSED`,  
    When bất kỳ bên nào nhắn thêm hoặc đóng lần nữa,  
    Then hệ thống từ chối với HTTP 409 `COMPLAINT_CLOSED`.
  * **AC5 (Tin nhắn chỉ thêm):** Không có endpoint sửa hay xóa tin nhắn; tin nhắn trả về theo thứ tự thời gian.
* **Test:** `test_FR_BND_13_*`

---

## FR-BND-14 — Xem, lọc và thông báo phiếu khiếu nại
* **Statement:** Hệ thống phải cho phép Platform Super Admin xem và lọc phiếu khiếu nại của mọi thương hiệu, và báo cho bên kia mỗi khi có tin nhắn mới hoặc phiếu được đóng; người dùng thuộc thương hiệu chỉ thấy phiếu của thương hiệu mình (ADR-0039).
* **Traces:** BR-008, BR-012, ADR-0039 · **Priority:** M
* **API:** `GET /brand-complaints`, `GET /brand-complaints/{id}`
* **Acceptance criteria:**
  * **AC1 (Danh sách):** Given tài khoản có quyền `brand.manage`,  
    When xem danh sách, lọc theo trạng thái, loại hoặc thương hiệu,  
    Then hệ thống trả phiếu của mọi thương hiệu (kèm tên thương hiệu), mới nhắn gần nhất lên trước, có phân trang.
  * **AC2 (Cô lập dữ liệu):** Given Brand Admin của thương hiệu `B`,  
    When xem danh sách, xem chi tiết, nhắn hoặc đóng phiếu,  
    Then hệ thống chỉ trả và chỉ cho thao tác trên phiếu có `brand_id = B`; phiếu của thương hiệu khác trả `FORBIDDEN_SCOPE`, giống như phiếu không tồn tại (FR-AUTH-08 AC2). Bộ lọc thương hiệu bị bỏ qua.
  * **AC3 (Báo bên kia):** Given một thao tác trên phiếu,  
    When thương hiệu nhắn thêm, nền tảng nhận `BRAND_COMPLAINT_REPLIED` trong ứng dụng; When nền tảng trả lời hoặc đóng phiếu, mọi Brand Admin ACTIVE của thương hiệu nhận `BRAND_COMPLAINT_ANSWERED` hoặc `BRAND_COMPLAINT_CLOSED` trong ứng dụng và qua email,  
    Then thông báo được ghi trong cùng transaction với thao tác, `reference_id` là id phiếu.
* **Test:** `test_FR_BND_14_*` — test cô lập dữ liệu chạy trên Postgres thật (`tests/integration/`).
