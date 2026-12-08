# ADR-0041 — Hủy phiếu chiết nhập sai

**Ngày:** 2026-12-08 · **Trạng thái:** đã chọn phương án 2026-12-08, chờ TV1 xác nhận · **Người quyết:** TV1

## Bối cảnh

ADR-0038 mục 5.2 chốt: *"Phiếu chiết không sửa, không xóa. Chiết sai thì ghi điều chỉnh tồn kho (FR-INV-16)."*

Khi chạy thử phát sinh một lỗi nhập liệu điển hình. Thương hiệu gửi 5 chai 100 ml, kho đổ cả 5 chai vào **một**
chai nền tảng 500 ml. Nhưng người kho nhập 5 dòng 100 ml, nên hệ thống sinh 5 chai nền tảng, mỗi chai một tem.
Số liệu sai so với thực tế: kho có 1 chai, hệ thống ghi 5 chai.

Điều chỉnh tồn kho (FR-INV-16) không sửa được lỗi này. Nó chỉ đổi số ml của từng chai, không gộp được 5 chai
thành một, không thu hồi được 4 mã tem thừa, và không đổi được số chai gốc đã mở. Còn tạo phiếu mới thì không
được, vì chai gốc đã ở `DECANTED`. Vì vậy hiện không có cách sửa nào ngoài sửa tay trong CSDL.

## Phương án đã cân nhắc

1. **Giữ nguyên ADR-0038.** Chỉ ghi rõ trên giao diện rằng phiếu không sửa được. Loại: lỗi nhập như trên vẫn
   phải sửa tay trong CSDL.
2. **Sửa trực tiếp phiếu và xóa hẳn phiếu.** Loại: mất dấu vết kiểm toán. Tem đã in vẫn mang mã chai và dung
   tích cũ, nên dữ liệu sẽ lệch với tem đang dán trên chai.
3. **Hủy phiếu khi chai nền tảng chưa được dùng, rồi tạo phiếu mới (chọn).** Phiếu vẫn còn, có nhãn "Đã hủy"
   kèm lý do và người hủy. Chai gốc trở lại kho với đúng số ml lúc chiết. Chai nền tảng của phiếu bị xóa, nên
   tem đã in hết giá trị. "Sửa" được hiểu là hủy rồi tạo lại, vì tem in rồi thì không sửa được.

## Quyết định

### 1. Điều kiện hủy

Chỉ Inventory Staff và Super Admin (`inventory.manage`) hủy được, và phải xác thực lại (FR-AUTH-09), như mọi
thao tác điều chỉnh tồn kho. Lý do là bắt buộc. Hủy được khi đủ cả ba điều kiện:

- Phiếu chưa hủy.
- Mọi chai nền tảng của phiếu còn `IN_STOCK`, và `current_estimated_ml = initial_volume_ml` (chưa lắp, chưa
  xịt, chưa điều chỉnh).
- Không bảng nào tham chiếu tới chai nền tảng đó, ví dụ phiếu nạp hay bồi thường. Khóa ngoại của CSDL là lớp
  chặn cuối.

Không đủ điều kiện thì trả `DECANT_NOT_CANCELLABLE` (409, mã mới). Khi đó chai đã rời kho, và cách sửa vẫn là
điều chỉnh tồn kho như ADR-0038.

### 2. Hủy làm gì (một transaction)

Khóa phiếu, rồi khóa lô theo đúng thứ tự của phiếu chiết, để không đụng số thứ tự chai với một phiếu đang tạo.
Sau đó khóa các chai của phiếu và làm bốn việc:

1. Chai gốc trở lại `IN_STOCK`, `current_estimated_ml` = số ml lúc chiết (cột mới `bottles.pre_decant_ml`),
   bỏ `decant_session_id`. `opened_at` trở lại NULL nếu nó do chính phiếu này đặt.
2. Xóa chai nền tảng của phiếu. Mã tem của chúng không còn chai nào để khớp, nên lắp bằng tem cũ sẽ bị từ chối
   với `SEAL_CODE_INVALID` (FR-INV-41).
3. Ghi lên phiếu `cancelled_at`, `cancelled_by`, `cancel_reason` và `cancelled_bottles`. `cancelled_bottles`
   là danh sách mã chai và dung tích của các chai đã đổi (cả chai gốc lẫn chai nền tảng), để phiếu vẫn đọc
   được sau khi hủy. Danh sách này không có mã tem.
4. Ghi AuditLog: `inv.decant.cancelled` (WARNING) cho phiếu, `inv.bottle.decant_reverted` cho mỗi chai gốc,
   `inv.bottle.decant_voided` cho mỗi chai nền tảng. AuditLog không chứa mã tem.

Ảnh chai gốc của phiếu giữ nguyên. Thông báo hao hụt đã gửi cho thương hiệu (nếu có) cũng giữ nguyên. Hủy
phiếu không gửi thêm thông báo, vì thương hiệu thấy nhãn "Đã hủy" ngay trong danh sách phiếu chiết.

### 3. Số thứ tự chai nền tảng

Phiếu mới đánh số sau mọi chai nền tảng **từng** sinh ra từ lô, kể cả chai đã xóa khi hủy. Số này bằng số chai
nền tảng còn lại cộng số chai nền tảng trong `cancelled_bottles` của các phiếu đã hủy. Như vậy mã chai không
bao giờ dùng lại, và tem cũ không trùng mã với chai mới.

### 4. Số liệu của lô

`decantedVolumeMl` và `decantLossMl` của lô (FR-INV-26 AC6) chỉ cộng các phiếu chưa hủy.

### 5. Dữ liệu (module INV sở hữu)

```sql
ALTER TABLE decant_sessions
    ADD COLUMN cancelled_at      timestamptz,
    ADD COLUMN cancelled_by      uuid REFERENCES users (id),
    ADD COLUMN cancel_reason     text,
    ADD COLUMN cancelled_bottles jsonb NOT NULL DEFAULT '[]';
    -- chk_decant_cancel_complete: ba cột cancelled_* cùng NULL hoặc cùng có giá trị
    -- chk_decant_cancelled_bottles_array

ALTER TABLE bottles ADD COLUMN pre_decant_ml numeric(14,4);
    -- chk_bottle_pre_decant_ml: với chai gốc, có giá trị khi và chỉ khi status = DECANTED
```

`pre_decant_ml` của chai gốc đã chiết trước ADR này lấy từ `before_data.currentEstimatedMl` của dòng AuditLog
`inv.bottle.decanted`, vì dòng đó được ghi trong cùng transaction chiết. Không có dòng đó (dữ liệu seed) thì
lấy `initial_volume_ml`.

### 6. API (`openapi.yaml`)

- `POST /decant-sessions/{id}/cancel`, body `DecantSessionCancel { reason }`, header `X-Reauth-Token`, trả
  `DecantSession`.
- `DecantSession` thêm `cancelledAt`, `cancelledBy`, `cancelledByName`, `cancelReason`, `cancelledBottles`.

### 7. Mã lỗi (`spec/errors.md`)

`DECANT_NOT_CANCELLABLE` (409): hủy phiếu chiết đã hủy, hoặc phiếu có chai nền tảng đã lắp, đã dùng hay đã
điều chỉnh. Thiếu lý do thì trả `VALIDATION_ERROR` ở trường `reason`, như hủy phiếu nạp (ADR-0028).

### 8. Giao diện quản trị

Tab "Chiết chai" thêm nút "Hủy phiếu" cạnh "In lại tem". Hộp xác nhận nói rõ chai gốc nào trở lại kho, chai
nền tảng nào bị xóa, và nhắc bóc bỏ tem đã in. Phiếu đã hủy hiện nhãn "Đã hủy" cùng lý do, và không in lại
tem được nữa.

## Hệ quả

- Thay câu "Phiếu chiết không sửa, không xóa" của ADR-0038 mục 5.2. Phiếu vẫn không sửa, không xóa, nhưng
  được **hủy** theo các điều kiện ở mục 1.
- FR-INV-40 thêm AC8 (Hủy phiếu nhập sai).
- Contract đổi: `schema.sql`, `openapi.yaml`, `data-dictionary.md` (sinh lại), `errors.md`. Thêm migration
  `1791801140000_adr-0041-huy-phieu-chiet.sql`.
- Chai nền tảng là bảng duy nhất bị **xóa** dòng. Điều này chấp nhận được, vì chai chưa từng rời kho và mọi
  dấu vết đã nằm ở `cancelled_bottles` và AuditLog.

**Ngoài phạm vi:** hủy một phần (giữ vài chai nền tảng, bỏ vài chai khác); hủy khi chai nền tảng đã lắp.
