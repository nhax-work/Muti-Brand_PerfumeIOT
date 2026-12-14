# Tài liệu Thiết kế Chi tiết UML (Class & Sequence Diagrams) — F-05, F-06, F-07

Bộ sơ đồ UML được phân tích và trích xuất **trực tiếp từ codebase thực tế** của dự án **ScentStation** (`apps/api/src`, `spec/contracts/schema.sql`, `spec/decisions/ADR-*`), thiết kế bằng **shape UML gốc của Draw.io** (`.drawio` đa trang: tab `Class` và tab `Sequence` đặt cạnh nhau trong cùng file, chuẩn in 1 trang A4 ngang, cỡ chữ >= 11pt).

---

## 1. Mục lục 4 Cặp Sơ đồ & Tệp xuất

| Mã | Mục báo cáo | File Draw.io gốc (2 tab: `Class` \| `Sequence`) | Ảnh xem nhanh (PNG 144 DPI) | Module nguồn đối chiếu chính |
| :--- | :--- | :--- | :--- | :--- |
| **F-05** | **3.8** Brand Sign-up and Framework Agreement *(Thương hiệu tự đăng ký & Hợp đồng khung)* | [`F05-brand-signup.drawio`](./F05-brand-signup.drawio) | [`Class`](./png/F05-brand-signup-Class.png) · [`Sequence`](./png/F05-brand-signup-Sequence.png) | `apps/api/src/modules/auth/*`, `apps/api/src/modules/slt/*` |
| **F-06** | **3.9** Rent Slots *(Mua gói thuê nhiều slot, giữ chỗ & xuất hóa đơn)* | [`F06-rent-slots.drawio`](./F06-rent-slots.drawio) | [`Class`](./png/F06-rent-slots-Class.png) · [`Sequence`](./png/F06-rent-slots-Sequence.png) | `apps/api/src/modules/slt/*`, `apps/api/src/modules/ord/payment/*` |
| **F-07** | **3.10** Lease Expiry, Grace, Renewal and Liquidation *(Hết hạn, ân hạn, gia hạn & thanh lý)* | [`F07-lease-lifecycle.drawio`](./F07-lease-lifecycle.drawio) | [`Class`](./png/F07-lease-lifecycle-Class.png) · [`Sequence`](./png/F07-lease-lifecycle-Sequence.png) | `apps/api/src/modules/slt/slt.jobs.ts`, `slt.service.ts`, `alr.service.ts` |
| **F-07** | **3.11** Decline Renewal and Return Bottles *(Chủ động không gia hạn & Trả hàng)* | [`F07-decline-return.drawio`](./F07-decline-return.drawio) | [`Class`](./png/F07-decline-return-Class.png) · [`Sequence`](./png/F07-decline-return-Sequence.png) | `apps/api/src/modules/slt/*`, `apps/api/src/modules/exp/*` |
| **F-03** | **3.16** Execute Dispense on Device *(Firmware nhận lệnh và xịt)* | [`F03-device-dispense.drawio`](./F03-device-dispense.drawio) | [`Class`](./png/F03-device-dispense-Class.png) · [`Sequence`](./png/F03-device-dispense-Sequence.png) | `arduino/ScentStationValveDevice/*` |
| **F-10** | **3.17** Report Device Status *(Heartbeat, telemetry, mất kết nối & outbox)* | [`F10-device-status.drawio`](./F10-device-status.drawio) | [`Class`](./png/F10-device-status-Class.png) · [`Sequence`](./png/F10-device-status-Sequence.png) | `arduino/ScentStationValveDevice/*`, `spec/contracts/mqtt.md` |

### Quy ước màu sắc (BCE Stereotypes)
- **Xanh dương nhạt (`#DAE8FC` / `#6C8EBF`)** — `<<boundary>>`: HTTP Controller API (`AuthController`, `AgreementsController`, `RentalCheckoutsController`, `SltController`, `ExpHttp`) và Port giao tiếp ngoại vi (`EmailVerificationSender`, `PaymentGateway`).
- **Xanh lá nhạt (`#D5E8D4` / `#82B366`)** — `<<control>>`: Domain Service, Webhook Handler và Scheduler Job (`AuthService`, `SltService`, `PaymentService`, `PaymentWebhookService`, `SltCheckoutPaymentHandler`, `SltJobs`, `AlrService`, `ExpService`, `ExpJobs`).
- **Vàng kem (`#FFF2CC` / `#D6B656`)** — `<<entity>>`: Thực thể CSDL / Kysely Table Model và lớp truy vấn dữ liệu (`*Queries`).
- **Tím nhạt (`#E1D5E7` / `#9673A6`)** — `<<enumeration>>`: Kiểu liệt kê trạng thái (`UserStatus`, `PaymentStatus`, `SlotRentalStatus`, `BottleReturnMethod`, `BottleStatus`).

---

## 2. Ánh xạ Khái niệm Nghiệp vụ ↔ Tên thật trong Codebase

Codebase ScentStation sử dụng kiến trúc **NestJS Modular Monolith + Kysely SQL** (tách lớp `*Controller` → `*Service` → `*Queries` thao tác trên các bảng thực thể). Bảng dưới đây đối chiếu các khái niệm nghiệp vụ tổng quát với đúng tên class/bảng thật trong code:

| Khái niệm nghiệp vụ đề bài | Tên thật trong Codebase (`types.generated.ts` / `*.ts`) | Giải thích thiết kế thực tế trong Repo |
| :--- | :--- | :--- |
| `Account/User` & trạng thái tài khoản | `User` (bảng `users`), enum `UserStatus` (`INVITED`, `ACTIVE`, `LOCKED`, `DISABLED`) | Tài khoản tự đăng ký được tạo ở `ACTIVE` kèm vai trò `BRAND_ADMIN` gắn `brandId`, nhưng bị khóa phiên đăng nhập & mua gói cho đến khi `EmailVerification.verifiedAt != null`. |
| `EmailVerification (token, hạn)` | `EmailVerification` (bảng `email_verifications`) | Hỗ trợ mã OTP 6 số (`codeHash`, `codeExpiresAt` = **15 phút**, tối đa **5** lần sai theo **ADR-0040**) và vẫn giữ cột `tokenHash`, `expiresAt` (**24 giờ**) cho liên kết cũ trước ADR-0040. |
| `FrameworkAgreement` | `AgreementVersion` + `AgreementAcceptance` (`kind = 'FRAMEWORK'`) | Tách chuẩn hóa 2 bảng theo **ADR-0013**: văn bản hợp đồng khung có phiên bản bất biến (`AgreementVersion`) và bằng chứng thương hiệu đồng ý (`AgreementAcceptance`: lưu `acceptedBy`, `acceptedAt`, `ipAddress`, `contentHash`). |
| `Slot` | `MachineSlot` (bảng `machine_slots`) | Lưu `slotNumber`, `monthlyRentPrice`, `graceFeePerDay`, `activeBottleId`, `status: SlotStatus`. |
| `SlotHold/Reservation` + `Order` (mua nhiều slot) | `RentalCheckout` (bảng `rental_checkouts`) | **ADR-0008** gộp phiên giữ chỗ và giỏ thanh toán nhiều slot vào `RentalCheckout` (`holdExpiresAt = createdAt + 15 phút`, giới hạn tối đa `BRAND_MAX_HELD_SLOTS = 5` slot giữ chỗ chưa thanh toán). *(Lưu ý: bảng `orders` trong DB chỉ dùng cho đơn mua 1 lượt xịt tại Kiosk).* |
| `OrderItem` + `Invoice` + `Lease/Contract` | `SlotRental` (bảng `slot_rentals`), enum `SlotRentalStatus` | Mỗi slot trong phiên `RentalCheckout` sinh 1 dòng `SlotRental` (`DRAFT`) giữ khóa chống chồng lấn `excl_slot_rental_overlap`. Khi thanh toán thành công, từng `SlotRental` được cấp `invoiceNumber` riêng (xem qua DTO `RentalInvoice`) và đi suốt vòng đời hợp đồng thuê (`DRAFT → ACTIVE → EXPIRING → GRACE → RENEWED / LIQUIDATED → CLOSED`). |
| `Renewal` (Gia hạn) | `SlotRental` nối tiếp (`H2.previousRentalId = H1.id`) + `RentalGraceFee` | `SltService.renew()` tạo phiên `RentalCheckout` chứa hóa đơn nối tiếp `H2` trỏ `previousRentalId` về `H1`, cộng phần phí ân hạn còn nợ từ `RentalGraceFee` (**ADR-0058**). |
| `Liquidation` (Thanh lý) | `SltQueries.liquidateRentalTx()` trên `SlotRental` & `Bottle` | Không tách bảng `liquidations` riêng; thanh lý chuyển `SlotRental.status = 'LIQUIDATED'` và lật toàn bộ `Bottle` tại slot sang `owner = 'PLATFORM'`, `status = 'LIQUIDATED'`, lưu `sourceRentalId` và `liquidatedAt`. |
| `DeclineRenewal request` | Trường `nonRenewalRequestedAt`, `nonRenewalRequestedBy`, `returnMethod` trên `SlotRental` | **ADR-0014** lưu trực tiếp yêu cầu không gia hạn trên `SlotRental` (`POST/DELETE /slot-rentals/:id/non-renewal`), liên kết trực tiếp với hợp đồng thuê ở mục 3.10. |
| `ReturnOrder/Shipment` | `BottleReturn` (bảng `bottle_returns`) | Phiếu trả hàng liên kết `slotRentalId` và tập `Bottle` (`bottleReturnId`), lưu `returnMethod` (`WAREHOUSE_PICKUP` \| `SHIP_TO_BRAND`), `packingPhotos`, `readyAt`, `pickupDeadline`, `handedOverAt`, `trackingNumber`, `receivedAt`, `forfeitedAt`. |

---

## 3. Tham số Cấu hình Thời gian trích từ Code (`constraints.generated.ts` & `scheduler.ts`)

| Hằng số cấu hình | Giá trị thật trong Code | Ý nghĩa nghiệp vụ trên sơ đồ |
| :--- | :--- | :--- |
| `EMAIL_VERIFICATION_CODE_TTL_MIN` | **15 phút** | Thời hạn hiệu lực mã xác minh email 6 số khi đăng ký thương hiệu (ADR-0040; tối đa `5` lần thử). |
| `EMAIL_VERIFICATION_TOKEN_TTL_HOURS` | **24 giờ** | Thời hạn token liên kết xác minh email cũ (giữ tương thích ngược từ ADR-0013). |
| `RENTAL_CHECKOUT_HOLD_MIN` | **15 phút** | Thời gian giữ chỗ các slot trong phiên `RentalCheckout` chờ thanh toán QR PayOS. |
| `BRAND_MAX_HELD_SLOTS` | **5 slot** | Tổng số slot chưa thanh toán tối đa mà một thương hiệu được giữ chỗ cùng lúc. |
| `RENTAL_EXPIRING_DAYS` | **7 ngày** | Số ngày trước `endsAt` để `SltJobs.scanExpiringRentals()` chuyển `ACTIVE → EXPIRING`. |
| `RENTAL_NOTICE_DAYS` | **`[7, 3]` ngày** | Hai mốc `T-7` và `T-3` ngày trước `endsAt` gửi thông báo nhắc hạn gộp theo thương hiệu. |
| `GRACE_PERIOD_DEFAULT_DAYS` | **7 ngày** | Độ dài thời gian ân hạn mặc định (`graceEndsAt = endsAt + 7 ngày`) khi quá `endsAt` mà chưa gia hạn và chưa báo không gia hạn. |
| `RETURN_PICKUP_MAX_DAYS` | **14 ngày** | Hạn tối đa nhận/bàn giao hàng trả về (`pickupDeadline = readyAt + 14 ngày`, nhắc trước 3 ngày) trước khi bị tịch thu/thanh lý sang `PLATFORM`. |
| `SLOT_SWAP_WINDOW_HOURS` | **48 giờ** | Cửa sổ đổi slot khi mua nhầm sau thanh toán và trước khi lắp chai đầu tiên (xem mục 5 — `ADR-0014`). |
| `RENTAL_CHECKOUT_EXPIRY_TICK_MS` | **60.000 ms (60 giây)** | Chu kỳ chạy `SltJobs` (hủy hold hết hạn, quét `EXPIRING`, chuyển `GRACE`, ghi phí ân hạn, thanh lý `LIQUIDATED`). |
| `BOTTLE_RETURN_TICK_MS` | **300.000 ms (5 phút)** | Chu kỳ chạy `ExpJobs` (nhắc hạn nhận hàng trả trước 3 ngày, tịch thu hàng trả quá 14 ngày, tự xác nhận nhận hàng sau 7 ngày). |

---

## 4. Kết quả Kiểm tra Đối ứng 2 chiều (Class ↔ Sequence Pairing Checklist)

Tất cả 4 cặp đã qua kiểm định tự động 2 chiều:
1. **100% System Participant** trong tab `Sequence` là thực thể/class có mặt trong tab `Class` cùng file.
2. **100% Call Message** trong tab `Sequence` trùng khớp tên method và thuộc đúng class nhận message trong tab `Class`.
3. **100% Method** khai báo trong tab `Class` xuất hiện ít nhất 1 lần trong tab `Sequence`.

| Cặp tính năng | Số Class / Enum (Tab `Class`) | Số System Participant (Tab `Sequence`) | Số Method trong `Class` | Số Call Message trong `Sequence` | Độ phủ Method (`Class ↔ Sequence`) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **F-05 (3.8)** `F05-brand-signup.drawio` | 14 (13 class/interface + 1 enum) | 8 (`AuthController`, `AuthService`, `AuthQueries`, `EmailVerificationSender`, `RentalCheckoutsController`, `AgreementsController`, `SltService`, `SltQueries`) | 16 | 16 | **16 / 16 (100%) — PASS** |
| **F-06 (3.9)** `F06-rent-slots.drawio` | 13 (12 class/interface + 1 enum) | 8 (`RentalCheckoutsController`, `SltService`, `PaymentService`, `PaymentGateway`, `PaymentWebhookService`, `SltCheckoutPaymentHandler`, `SltJobs`, `SltQueries`) | 19 | 20 | **19 / 19 (100%) — PASS** |
| **F-07 (3.10)** `F07-lease-lifecycle.drawio` | 11 (10 class + 1 enum) | 6 (`SltController`, `SltService`, `SltJobs`, `SltCheckoutPaymentHandler`, `SltQueries`, `AlrService`) | 15 | 21 | **15 / 15 (100%) — PASS** |
| **F-07 (3.11)** `F07-decline-return.drawio` | 13 (11 class + 2 enum) | 8 (`SltController`, `SltService`, `SltQueries`, `ExpHttp`, `ExpService`, `ExpJobs`, `ExpQueries`, `AlrService`) | 14 | 15 | **14 / 14 (100%) — PASS** |

---

## 5. Danh sách ASSUMPTION & Kết quả Rà soát ADR-0014 (Cần xác nhận)

### `[ASSUMPTION-01]` Không vẽ luồng "Đổi slot khi mua nhầm" (`swapSlot`) trong sơ đồ F-07 — 3.11
- **Kết quả tra cứu repo:** Tài liệu `spec/decisions/0014-an-han-chu-dong-khong-gia-han-va-doi-slot.md` (**ADR-0014**) **CÓ tồn tại và đang ở trạng thái Đã duyệt**. Trong code hiện tại (`SltController.swapSlot`, `SltService.swapSlot`, `POST /slot-rentals/{id}/swap-slot`, và giao diện `RentalDetailPage.tsx`), tính năng **Đổi slot khi mua nhầm trong `48 giờ` (`SLOT_SWAP_WINDOW_HOURS`) trước khi lắp chai đầu tiên VẪN CÒN HOẠT ĐỘNG**, chưa bị xóa khỏi codebase.
- **Lý do không vẽ vào mục 3.11:**
  1. Xét theo vòng đời nghiệp vụ, `swapSlot` chỉ được phép thực hiện ở **đầu vòng đời** ngay sau khi thanh toán mua gói (`status = DRAFT`, chưa lắp chai nào vào máy), thuộc miền mua gói thuê slot (**SLT / F-06**), không liên quan đến pha **kết thúc hợp đồng & tháo trả chai** của **F-07 (3.11)**.
  2. Đề cương báo cáo của bạn đã chủ động gạch bỏ cụm *"đổi slot (ADR-0014)"* khỏi tiêu đề mục **3.11** để mục 3.11 chỉ còn *"Decline Renewal and Return Bottles (Không gia hạn, trả hàng)"*.
- **Giả định áp dụng:** Giữ sơ đồ `F07-decline-return.drawio` tập trung 100% vào **Báo không gia hạn & Trả hàng (`FR-EXP-23..28`)** và ghi chú rõ quyết định này ngay trên sơ đồ. Nếu giảng viên muốn bổ sung `swapSlot` thành một nhánh phụ hoặc sơ đồ riêng, có thể mở file `.drawio` thêm trực tiếp hoặc yêu cầu vẽ bổ sung.

### `[ASSUMPTION-02]` Vẽ luồng xác minh email ở F-05 theo mã OTP 6 số (`verifyEmailCode` — ADR-0040)
- **Bối cảnh code:** Bảng `email_verifications` và `AuthController` hiện có cả endpoint mới `POST /auth/verify-email/code` (`verifyEmailCode`, mã 6 số hạn 15 phút theo **ADR-0040**) lẫn endpoint cũ đã đánh dấu deprecated `POST /auth/verify-email` (`verifyEmail(token)`, hạn 24 giờ theo **ADR-0013**).
- **Giả định áp dụng:** Trên Class Diagram `EmailVerification` giữ đầy đủ cả hai nhóm thuộc tính (`codeHash`/`codeExpiresAt` và `tokenHash`/`expiresAt`), còn Sequence Diagram của **F-05** biểu diễn luồng chính hiện hành đang chạy trên giao diện đăng ký là **`verifyEmailCode(email, code)`**.

---

## 6. Phát hiện Chỗ Code Lệch Đặc tả / Nghiệp vụ (Code vs. Spec Discrepancies)

Quá trình đối chiếu code thật với đặc tả `spec/modules/*.md` ghi nhận 5 điểm khác biệt đáng lưu ý khi bảo vệ đồ án:

1. **Trạng thái phiếu trả hàng (`BottleReturn`) không có cột `status` enum trong CSDL (`EXP.md` vs `schema.sql`):**
   - Trong `spec/modules/EXP.md` (`FR-EXP-27`, `FR-EXP-28`), AC mô tả phiếu trả hàng chuyển trạng thái chữ `READY_FOR_PICKUP` → `COMPLETED` / `LIQUIDATED`.
   - Trong code & `schema.sql` thực tế, bảng `bottle_returns` **không có cột `status`**, mà biểu diễn trạng thái hoàn toàn qua các cột mốc thời gian (`ready_at`, `handed_over_at`, `received_at`, `forfeited_at`) kết hợp với `bottles.status` (`RETURNED_TO_BRAND` hoặc `LIQUIDATED`).
2. **Đường dẫn API đổi slot lệch giữa `SLT.md` và `openapi.yaml` / `slt.http.ts`:**
   - `spec/modules/SLT.md` (`FR-SLT-55`) ghi `API: POST /slot-rentals/{id}/swap` và mã lỗi HTTP `400 SLOT_SWAP_NOT_ALLOWED`.
   - `spec/contracts/openapi.yaml` và `apps/api/src/modules/slt/slt.http.ts` hiện thực endpoint là `POST /slot-rentals/{id}/swap-slot` (trả `409 SLOT_SWAP_NOT_ALLOWED`).
3. **Chặn tài khoản chưa xác minh email ở cả 2 tầng (`login` và `createCheckout`):**
   - Nghiệp vụ ban đầu (`ADR-0013`) cho phép đăng nhập rồi mới chặn tại `SltService.createCheckout()` (`403 EMAIL_NOT_VERIFIED`).
   - Sau `ADR-0040`, `AuthService.login()` đã chặn sớm `403 EMAIL_NOT_VERIFIED` ngay khi đăng nhập; tuy nhiên guard `hasUnverifiedEmailRecord()` trong `SltService.createCheckout()` vẫn được giữ lại làm lớp phòng thủ thứ hai (Defense-in-Depth) — phù hợp hoàn toàn với kịch bản ngoại lệ của **F-05**.
4. **Hai tiến trình quét nhắc hạn hợp đồng cùng chạy trong `entrypoints/scheduler.ts`:**
   - File `apps/api/src/entrypoints/scheduler.ts` hiện đăng ký cả `slt.sendExpiringNotices()` (chu kỳ `60s`, dòng 148) lẫn `alr.sweepExpiringRentals()` (chu kỳ `5 phút`, dòng 272) cùng phục vụ nhắc hạn hợp đồng sắp hết hạn.
5. **Thay đổi cơ chế thu phí ân hạn khi gia hạn (`ADR-0037` → `ADR-0058`):**
   - `ADR-0037` từng bỏ cộng phí ân hạn vào hóa đơn gia hạn (`grace_fee_amount = 0`, chỉ trừ vào kỳ chi trả doanh thu tháng).
   - Code mới nhất đã áp dụng **`ADR-0058`** (`1797235260000_renewal-grace-fees.sql`): khi tạo checkout gia hạn trong `GRACE`, hệ thống khóa sổ `rental_grace_fees` và cộng phần phí còn nợ vào `H2.grace_fee_amount` để thu ngay cùng thanh toán QR gia hạn, đồng thời đánh dấu `renewal_checkout_id` / `renewal_amount` để không khấu trừ trùng ở kỳ chi trả.


---

## 7. Bản sao bổ sung tầng UI (`docs/diagrams/with-ui/`)

Thư mục `docs/diagrams/with-ui/` là **bản sao độc lập** (giữ nguyên toàn bộ bộ gốc backend/API ở `docs/diagrams/`), bổ sung các màn hình React (`<<boundary>>`, từ `apps/admin-web/src/routes/`) vào **3 tính năng có tương tác người dùng trực tiếp**, đồng thời giữ nguyên cặp không cần UI:

| Tính năng | File trong `docs/diagrams/with-ui/` | Có thêm UI? | Các màn hình UI (`<<boundary>>`) & lý do | Đối ứng Class ↔ Sequence |
| :--- | :--- | :---: | :--- | :---: |
| **F-05 (3.8)** | `F05-brand-signup.drawio` | ✅ Có | `RegisterPage` (`handleFinish`, `submitEmailCode`), `AvailableSlotsPage` (`submitCheckout`), `MyAgreementPage` (`loadCurrentAgreement`, `confirmAccept`) — luồng người dùng tự đăng ký, nhập OTP 6 số, thử checkout bị chặn, và ký hợp đồng khung | 17 class · 11 system participants · 21/21 methods (`100%`) |
| **F-06 (3.9)** | `F06-rent-slots.drawio` | ✅ Có | `AvailableSlotsPage` (`submitCheckout`), `CheckoutDetailPage` (`acceptAnnex`, `clickPay`) — giỏ slot, ký phụ lục hợp đồng, mở QR thanh toán PayOS trước khi webhook/scheduler xử lý | 15 class · 10 system participants · 22/22 methods (`100%`) |
| **F-07 (3.10)** | `F07-lease-lifecycle.drawio` | ⏭️ Giữ nguyên | Không thêm UI — luồng chính được kích hoạt bởi **Scheduler** (`SltJobs`: `sendExpiringNotices`, `processLeaseLifecycle`, `sweepOverdueGraceLeases`), chỉ có một nhánh Brand Admin gọi API gia hạn trên `SltController` nên giữ nguyên bản gốc | 11 class · 6 system participants · 15/15 methods (`100%`) |
| **F-07 (3.11)** | `F07-decline-return.drawio` | ✅ Có | `RentalDetailPage` (`submitNonRenewal`), `BottleReturnsPage` (`submitCreateReturn`, `handleHandoverSubmit`) — Brand Admin báo không gia hạn và Inventory Staff tạo phiếu trả hàng / xác nhận bàn giao trong 14 ngày | 15 class · 10 system participants · 17/17 methods (`100%`) |

- Ảnh PNG render tự động tương ứng nằm trong `docs/diagrams/with-ui/png/` (8 ảnh).
- Toàn bộ 4 file trong `docs/diagrams/with-ui/` đều giữ phong cách **đen trắng cơ bản (monochrome)**, **100% tiếng Anh**, **0 lỗi XML/overlap**, và **đối ứng 100% hai chiều Class ↔ Sequence**.


---

## 8. Bổ sung Sơ đồ Firmware ESP32 — F-03 (3.16) & F-10 (3.17)

Hai cặp sơ đồ phía thiết bị được phân tích trực tiếp từ mã nguồn C++ trong `arduino/ScentStationValveDevice/` (`ScentStationValveDevice.ino`, `ValveDriver.h`, `PumpTiming.h`, `TokenHistory.h`, `WifiFailover.h`, `MqttLink.h`, `DevicePolicy.h`) và `spec/contracts/mqtt.md`. Cả 2 cặp sử dụng **form đen trắng cơ bản (monochrome)**, **100% chữ tiếng Anh**, không thêm Web UI (do F-03 chỉ tương tác nút vật lý/đèn trên máy, F-10 là vòng lặp nền tự động trên ESP32) và đã được đồng bộ sang `docs/diagrams/with-ui/`.

### 8.1 Kết quả kiểm tra đối ứng 2 chiều (F-03 & F-10)
- **`F03-device-dispense.drawio`**: 9 class (`CommandVerifier`, `CutoffTimerISR`, `DeviceState`, `DispenseCommand`, `DispenseController`, `LittleFSOutbox`, `MqttClient`, `TokenHistory`, `ValveDriver`) · 7 system participants · 20/20 methods (`100%`) · `Errors found: 0`.
- **`F10-device-status.drawio`**: 9 class (`ConnectionState`, `HealthScheduler`, `LittleFSOutbox`, `MqttClient`, `MqttLink`, `OutboxEnvelope`, `TelemetryCollector`, `TelemetryPayload`, `WifiFailover`) · 6 system participants · 14/14 methods (`100%`) · `Errors found: 0`.

### 8.2 Các `[ASSUMPTION]` & Chênh lệch Code thật vs. Mô tả đề bài
1. **`[ASSUMPTION-03]` Không tìm thấy tài liệu thiết kế `DS-08` trong repo:**
   - Đã tìm kiếm toàn bộ `docs/`, `spec/`, `review_2/` nhưng không có tài liệu `DS-08`. Sơ đồ **F-10** bám hoàn toàn vào mã nguồn firmware thật (`ScentStationValveDevice.ino`, `WifiFailover.h`, `MqttLink.h`) và `spec/contracts/mqtt.md`.
2. **`[ASSUMPTION-04]` Enum `ConnectionState` trong F-10:**
   - Code thật biểu diễn trạng thái kết nối bằng `WiFi.status() == WL_CONNECTED`, `WifiFailover::Network (Primary | Backup)` và `mqtt.connected()`; sơ đồ tổng hợp thành enum `ConnectionState (CONNECTED, DISCONNECTED, RECONNECTING)` để thể hiện rõ trên UML.
3. **Chữ ký `Ed25519` thay vì `HMAC` (F-03):**
   - Mô tả đề bài ghi "HMAC", nhưng firmware thực tế dùng **Ed25519** (`verifyCommand` gọi `Ed25519::verify` với khóa công khai `COMMAND_PUBLIC_KEY_HEX` 32 byte).
4. **Thời gian bơm `100 ms` mặc định & ngắt cứng ISR `3500 ms` thay vì `800 ms` (F-03):**
   - Trong `PumpTiming.h`, thời gian bơm mặc định mỗi lượt là `DEFAULT_RUN_MS = 100 ms` (ADR-0045 cho phép cấu hình từng slot `1..3499 ms`), còn bộ ngắt phần cứng `cutOffPumps()` (`cutoffTimer` ISR) ngắt cứng ở `ACTUATOR_MAX_MS = 3500 ms` (khác mốc `800 ms` trong mô tả đề bài).
5. **Cơ chế "bấm" trước khi bơm (F-03):**
   - Sau khi xác thực lệnh và gửi `ACK`, thiết bị chuyển `DeviceState::WAITING`, bật đèn slot (`LIGHT_PINS`), rồi chờ khách nhấn nút vật lý qua `updateButtons()` (debounce `30 ms`) trước khi mở van PCF8575 (`ValveDriver`) và bật bơm.
6. **Phạm vi Outbox bền trên LittleFS (F-10):**
   - `publishHealth()` (`heartbeatMs = 30000 ms`) và `publishTelemetry()` (`telemetryMs = 60000 ms`) gửi trực tiếp **QoS 0** khi có mạng (bỏ qua nếu offline). Chỉ các sự kiện quan trọng (`BOOT`, `RECONNECTED`, `DISPENSE_ERROR`, `command/result`) mới ghi vào `LittleFSOutbox` (`/outbox/{seq}.json`, giới hạn `OUTBOX_SIZE = 500`, FIFO) và gửi lại ở **QoS 1** (`flushOutbox()` tăng `qHead` trong NVS trước khi xóa file; backend chống trùng bằng `device_event_id`).
