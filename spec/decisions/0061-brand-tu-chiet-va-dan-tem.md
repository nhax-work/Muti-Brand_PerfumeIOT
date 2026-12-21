# ADR-0061 — Quy trình cấp chai rỗng và Brand tự chiết, hệ thống sinh tem

**Ngày:** 2026-12-14 · **Cập nhật:** 2026-12-21 (mục 3) · **Trạng thái:** đã áp dụng · **Thay thế một phần:** ADR-0025, ADR-0038 mục 5

## Bối cảnh

Ở luồng cũ (ADR-0025, ADR-0038 mục 5), thương hiệu gửi chai gốc (`ORIGINAL`) về kho nền tảng để nhân viên kho mở chai chiết sang chai nền tảng (`PLATFORM`) và dán tem niêm phong (FR-INV-40). Tuy nhiên, việc nhân viên kho trực tiếp mở chai nước hoa dễ phát sinh rủi ro tráo hàng giả hoặc chiếm đoạt tài sản.

## Quyết định

1. **Quy trình cấp chai nền tảng rỗng (`empty_bottle_issues`, FR-INV-42):**
   - Quản lý theo số lượng (`REQUESTED` → `ISSUED` → `RECEIVED` / `DISCREPANCY`, hoặc `CANCELLED` khi còn `REQUESTED`).
   - Brand gửi yêu cầu cấp chai rỗng (hoặc Inventory Staff chủ động lập phiếu xuất thẳng `ISSUED`); Inventory Staff xác nhận xuất gửi; Brand xác nhận số lượng thực nhận (lệch số lượng bắt buộc ghi chú).
2. **Brand tự chiết, hệ thống sinh tem cho brand in và dán:**
   - Khi Brand Admin khai báo lô hàng gửi về (`POST /shipment-declarations`, FR-INV-22), `declaredBottleVolumeMl` bắt buộc `> 0` và `<= PLATFORM_BOTTLE_MAX_ML` (500 ml) — bỏ ràng buộc phải bằng `fragrance_products.full_bottle_volume_ml`.
   - Hệ thống tự sinh `declaredQuantity` mã tem (`generateSealCode()`, Crockford base32 10 ký tự), không trùng lặp trong khai báo và với `bottles.seal_code`, lưu vào `brand_shipment_declarations.seal_codes`. Brand Admin xem và in tem để dán lên chai trước khi gửi.
3. **Tiếp nhận có đối chiếu mã tem (cập nhật 2026-12-21, bỏ "tiếp nhận mù"):**
   - Trên khai báo gửi hàng, Inventory Staff thấy `sealCodes` đã khai như Brand Admin và Super Admin. Màn hình tiếp
     nhận điền sẵn mỗi chai một ô mang mã đã khai; kho đối chiếu với tem trên chai vật lý và sửa ô nào khác.
   - Inventory Staff vẫn không thấy `sealCode` trên `GET /bottles*`, `GET /decant-sessions*` và `sealCodes` trên
     `GET /empty-bottle-issues*`; Super Admin vẫn xem được.
   - Khi tiếp nhận (`POST /shipment-declarations/{id}/receive`), `receivedSealCodes` phải đủ `receivedQuantity` mã và
     không trùng nhau (`inv.sealCodeDuplicate`, `inv.sealCodeCountMismatch`). Mã không có trong khai báo **không bị từ
     chối**: khai báo thành `DISCREPANCY`, bắt buộc ghi chú (`inv.discrepancyNotesRequired`) và bằng chứng (ADR-0055).
     Chai `PLATFORM` tạo trực tiếp (`decant_session_id = NULL`) mang đúng mã kho đọc được, đã chuẩn hóa.
   - Tem rách/mất thì không nhập mã đó → nhận thiếu chai → `DISCREPANCY` kèm ghi chú và bằng chứng, như trước.
   - Khai báo đã tiếp nhận trả thêm `receivedSealCodes` và `receivedBottleVolumesMl` (mã và dung tích của từng chai thực
     tạo) cho mọi người xem được khai báo; giao diện có hộp "Chi tiết khai báo" so mã, dung tích đã khai với thực nhận.
   - Nhật ký kiểm toán `inv.shipment.received` ghi mã tem đã khai (`before.sealCodes`), mã thực nhận
     (`after.receivedSealCodes`) và cờ `after.sealMismatch` để truy vết khi mã lệch.
   - Khai báo cũ (`seal_codes = []`) giữ luồng cũ để bảo toàn tương thích ngược.

   Lý do bỏ tiếp nhận mù: kho phải gõ lại toàn bộ mã từ chai, dễ gõ sai và một lỗi gõ chặn cả lô; tem in lệch hoặc
   thương hiệu dán nhầm chai cũng chặn tiếp nhận dù hàng đã nằm trong kho. Đánh đổi: kho biết trước mã cần thấy nên
   kiểm tra "mã đúng" yếu hơn. Bù lại, mọi chênh lệch đều thành `DISCREPANCY` có ghi chú, bằng chứng, nhật ký kiểm toán,
   và thương hiệu thấy chi tiết mã đã khai so với mã thực nhận.
4. **Khóa Inventory Staff tạo phiếu chiết mới (FR-INV-40):**
   - Giữ bảng `decant_sessions` và lịch sử để xem lại, nhưng chặn Inventory Staff gọi `POST /decant-sessions` (`FORBIDDEN_SCOPE`) và ẩn nút tạo phiếu chiết trên UI.
5. **Kiểm soát hàng giả từ phía Brand:**
   - Tiếp tục sử dụng quy trình nộp và duyệt giấy tờ chính hãng của lô (FR-INV-33 ÷ 35) và ràng buộc pháp lý trong hợp đồng khung.
