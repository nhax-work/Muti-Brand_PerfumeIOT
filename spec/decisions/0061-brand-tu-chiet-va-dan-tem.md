# ADR-0061 — Quy trình cấp chai rỗng và Brand tự chiết, hệ thống sinh tem

**Ngày:** 2026-12-14 · **Trạng thái:** đã áp dụng · **Thay thế một phần:** ADR-0025, ADR-0038 mục 5

## Bối cảnh

Ở luồng cũ (ADR-0025, ADR-0038 mục 5), thương hiệu gửi chai gốc (`ORIGINAL`) về kho nền tảng để nhân viên kho mở chai chiết sang chai nền tảng (`PLATFORM`) và dán tem niêm phong (FR-INV-40). Tuy nhiên, việc nhân viên kho trực tiếp mở chai nước hoa dễ phát sinh rủi ro tráo hàng giả hoặc chiếm đoạt tài sản.

## Quyết định

1. **Quy trình cấp chai nền tảng rỗng (`empty_bottle_issues`, FR-INV-42):**
   - Quản lý theo số lượng (`REQUESTED` → `ISSUED` → `RECEIVED` / `DISCREPANCY`, hoặc `CANCELLED` khi còn `REQUESTED`).
   - Brand gửi yêu cầu cấp chai rỗng (hoặc Inventory Staff chủ động lập phiếu xuất thẳng `ISSUED`); Inventory Staff xác nhận xuất gửi; Brand xác nhận số lượng thực nhận (lệch số lượng bắt buộc ghi chú).
2. **Brand tự chiết, hệ thống sinh tem cho brand in và dán:**
   - Khi Brand Admin khai báo lô hàng gửi về (`POST /shipment-declarations`, FR-INV-22), `declaredBottleVolumeMl` bắt buộc `> 0` và `<= PLATFORM_BOTTLE_MAX_ML` (500 ml) — bỏ ràng buộc phải bằng `fragrance_products.full_bottle_volume_ml`.
   - Hệ thống tự sinh `declaredQuantity` mã tem (`generateSealCode()`, Crockford base32 10 ký tự), không trùng lặp trong khai báo và với `bottles.seal_code`, lưu vào `brand_shipment_declarations.seal_codes`. Brand Admin xem và in tem để dán lên chai trước khi gửi.
3. **Tiếp nhận mù & khóa quyền xem mã tem của Inventory Staff:**
   - Inventory Staff không nhìn thấy `sealCodes` trên khai báo, `sealCode` trên `GET /bottles`, hay `sealCode` trên `GET /decant-sessions*` (chỉ thấy ở chai vật lý; Super Admin vẫn xem được).
   - Khi tiếp nhận (`POST /shipment-declarations/{id}/receive`), Inventory Staff đọc mã tem trên chai vật lý và gửi qua `receivedSealCodes`. Hệ thống đối chiếu với `seal_codes` đã sinh, tạo trực tiếp các chai `PLATFORM` (`decant_session_id = NULL`, `seal_code` đã chuẩn hóa). Tem rách/mất thì không nhập mã đó → `DISCREPANCY` kèm ghi chú và bằng chứng (ADR-0055).
   - Khai báo cũ (`seal_codes = []`) giữ luồng cũ để bảo toàn tương thích ngược.
4. **Khóa Inventory Staff tạo phiếu chiết mới (FR-INV-40):**
   - Giữ bảng `decant_sessions` và lịch sử để xem lại, nhưng chặn Inventory Staff gọi `POST /decant-sessions` (`FORBIDDEN_SCOPE`) và ẩn nút tạo phiếu chiết trên UI.
5. **Kiểm soát hàng giả từ phía Brand:**
   - Tiếp tục sử dụng quy trình nộp và duyệt giấy tờ chính hãng của lô (FR-INV-33 ÷ 35) và ràng buộc pháp lý trong hợp đồng khung.
