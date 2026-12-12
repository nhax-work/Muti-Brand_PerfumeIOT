# ADR-0048 — Hạn sử dụng của lô do thương hiệu khai

**Ngày:** 2026-12-12 · **Trạng thái:** đã chọn phương án 2026-12-12, chờ TV1 xác nhận · **Người quyết:** TV1

## Bối cảnh

Trước ADR này, Inventory Staff nhập hạn sử dụng ở ba chỗ: lúc tiếp nhận khai báo gửi hàng, lúc tạo lô thủ công
và lúc đăng ký từng chai. Ô này không bắt buộc. Có hai vấn đề:

- Hạn sử dụng là thông tin của nhà sản xuất. Thương hiệu chịu trách nhiệm về nó, không phải kho.
- Kho bỏ trống thì lô không có hạn. Chai của lô đó không bao giờ bị chặn vì hết hạn (FR-INV-08) và không có
  thông báo sắp hết hạn (FR-INV-20).

## Phương án đã cân nhắc

1. **Giữ ô nhập của kho, đổi thành bắt buộc.** Loại: kho vẫn là người quyết định một thông tin không thuộc kho.
2. **Thương hiệu khai, kho được sửa khi nhãn chai ghi khác.** Loại: hai bên cùng sửa thì không rõ ai chịu trách
   nhiệm khi ngày sai.
3. **Chỉ thương hiệu khai và sửa, kho chỉ xem (chọn).**

## Quyết định

### 1. Khai báo gửi hàng

`expiryDate` (ngày in trên chai) là trường bắt buộc của khai báo. Ngày này phải sau ngày hiện tại theo giờ Việt
Nam, và sau ngày gửi dự kiến nếu có.

### 2. Tiếp nhận

Kho thấy hạn thương hiệu khai, không có ô nhập. Lô và chai sinh ra có `expires_at` là **hết ngày** `expiryDate`
theo giờ Việt Nam (23:59:59.999 +07:00), vì chai còn dùng được trọn ngày in trên nhãn. Nhãn chai ghi ngày khác
thì kho báo thương hiệu sửa theo mục 3.

### 3. Khai bổ sung và sửa lại

Thương hiệu khai hoặc sửa hạn của lô khi nộp giấy tờ chính hãng (FR-INV-33). Hạn mới áp cho lô và mọi chai của
lô. Lô chưa có hạn thì bắt buộc phải khai mới nộp được giấy tờ.

Chọn bước này vì chai của lô chưa duyệt giấy tờ không lắp được vào máy (FR-INV-35). Do đó mọi lô nộp giấy tờ từ
ADR này đều có hạn trước khi chai được bán. Super Admin thấy hạn lúc duyệt và có thể từ chối với lý do sai hạn
để thương hiệu nộp lại. Lô đã duyệt thì không sửa hạn được nữa.

Cách này cũng dùng cho hai trường hợp lô chưa có hạn:

- Khai báo tạo trước ADR này (`expiry_date` NULL). Kho vẫn tiếp nhận được.
- Lô kho tạo thủ công (FR-INV-01).

### 4. Đăng ký chai

Chai đăng ký thủ công (FR-INV-02) luôn mang hạn của lô. Không còn hạn riêng cho từng chai.

### 5. Lược đồ và API

- `brand_shipment_declarations.expiry_date date`, cho phép NULL vì dữ liệu cũ chưa có.
- `ShipmentDeclaration.expiryDate`; `ShipmentDeclarationCreate.expiryDate` (bắt buộc);
  `AuthenticityDocumentSubmit.expiryDate` (tùy chọn, bắt buộc khi lô chưa có hạn).
- Bỏ `expiresAt` khỏi `ShipmentReceive`, `InventoryBatchCreate` và `BottleCreate`. Ứng dụng cũ còn gửi trường
  này thì máy chủ bỏ qua.

Không thêm mã lỗi. Sai hạn trả `VALIDATION_ERROR` ở trường `expiryDate`.

## Hệ quả

- Đổi FR-INV-01, FR-INV-02, FR-INV-22, FR-INV-26, FR-INV-33.
- Contract đổi: `schema.sql`, `openapi.yaml`, `erd.md`, `data-dictionary.md` (sinh lại). Thêm migration
  `1791801230000_adr-0048-han-su-dung-khai-bao.sql`.
- Admin web phải triển khai cùng lúc với API: bản web cũ khai báo gửi hàng sẽ bị từ chối vì thiếu `expiryDate`.

**Ngoài phạm vi:** lô đã duyệt giấy tờ từ trước mà chưa có hạn.
