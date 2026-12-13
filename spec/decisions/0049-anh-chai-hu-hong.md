# ADR-0049 — Ảnh bằng chứng khi kho ghi nhận chai hư hỏng

**Ngày:** 2026-12-12 · **Trạng thái:** đã chọn phương án 2026-12-12, chờ TV1 xác nhận · **Người quyết:** TV1

## Bối cảnh

Inventory Staff ghi nhận chai hư hỏng (FR-SLT-44, ADR-0018) chỉ bằng một dòng lý do. Có hai vấn đề:

- Thương hiệu thấy khoản bồi thường nhưng không thấy chai hỏng ra sao, không kiểm chứng được.
- Super Admin chi tiền bồi thường mà không có căn cứ hình ảnh, và phải mở trang Thương hiệu riêng để tra số tài
  khoản nhận tiền.

## Quyết định

### 1. Ảnh bắt buộc

`POST /bottles/{id}/mark-damaged` đổi sang `multipart/form-data`: `payload` là JSON `BottleDamageReport`, `photos`
là 1 tới `SHIPMENT_PHOTO_MAX_PER_KIND` ảnh. Ảnh được chuẩn hóa và giới hạn như ảnh gửi hàng (ADR-0024): tối đa
`SHIPMENT_PHOTO_MAX_BYTES`, cạnh dài `SHIPMENT_PHOTO_MAX_EDGE_PX`, lưu WebP trong `MEDIA_STORAGE`. Ảnh được ghi trước
transaction; transaction lỗi thì xóa ảnh vừa ghi.

Luồng hỏng khi vận chuyển trả hàng (FR-EXP-31) không đổi: bằng chứng nằm ở báo cáo của thương hiệu.

### 2. Lược đồ và API

- `bottles.damage_photos jsonb NOT NULL DEFAULT '[]'` — mảng URL.
- `Bottle.damagePhotoUrls`; `StorageCompensation.damageReason`, `StorageCompensation.damagePhotoUrls`.

Không thêm mã lỗi. Thiếu ảnh trả `VALIDATION_ERROR` ở trường `photos`.

### 3. Màn hình

- Kho: hộp ghi nhận hư hỏng có ô tải ảnh, nút ghi nhận chỉ bật khi có lý do và ít nhất một ảnh.
- Thương hiệu và Super Admin: chi tiết khoản bồi thường hiện lý do và ảnh hư hỏng.
- Super Admin: chi tiết khoản bồi thường hiện tên thương hiệu, ngân hàng, số tài khoản và chủ tài khoản nhận tiền
  (đọc từ `GET /brands/{id}`, vốn chỉ trả số tài khoản đầy đủ cho Super Admin). Thương hiệu chưa khai tài khoản thì
  hiện cảnh báo.

## Hệ quả

- Contract đổi: `schema.sql`, `openapi.yaml`, `data-dictionary.md`. Thêm migration
  `1791801240000_adr-0049-anh-chai-hu-hong.sql`.
- Admin web và staff app phải triển khai cùng lúc với API: bản cũ gửi JSON sẽ bị từ chối vì thiếu ảnh.
