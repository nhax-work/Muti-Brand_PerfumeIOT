# ADR-0039 — Kênh khiếu nại của thương hiệu gửi nền tảng

**Ngày:** 2026-12-08 · **Trạng thái:** đã duyệt 2026-12-08 · **Người quyết:** TV1

## Bối cảnh

Brand Admin hiện chỉ gửi được **một** loại khiếu nại: khiếu nại số liệu của một kỳ chi trả đã chốt
(FR-SLT-54, ADR-0013). Nút gửi nằm trong ngăn chi tiết của kỳ `CONFIRMED`, mỗi kỳ một lần, một vòng hỏi–đáp.
Mọi việc khác thương hiệu muốn phản ánh với nền tảng đều không có chỗ gửi trong hệ thống, ví dụ:

- slot bán chậm vì máy hay mất kết nối, đèn nút hỏng, slot bị chuyển `MAINTENANCE` lâu;
- kho nhận hàng ghi lệch số chai hoặc dung tích so với phiếu gửi, chai bị ghi hỏng;
- hóa đơn thuê, gia hạn, ân hạn, hoàn tiền khi gỡ máy tính chưa đúng;
- đơn của khách bị ghi `FAILED` hay hoàn tiền mà thương hiệu không đồng ý;
- tài khoản, quyền truy cập, câu hỏi về hợp đồng.

Thương hiệu phải liên hệ ngoài hệ thống (email, điện thoại), nên nền tảng không lưu được ai hỏi gì, ai trả
lời, trả lời lúc nào. Điều này trái tinh thần truy vết đầu cuối (BR-008). Nó cũng làm thương hiệu khó tin
vào mô hình tự phục vụ (BR-011), vì không có kênh chính thức khi có chuyện.

## Phương án đã cân nhắc

1. **Mở rộng khiếu nại kỳ chi trả (`brand_payouts.dispute_*`).** Không được: các cột đó gắn với một kỳ, chỉ
   một vòng, và chặn chuyển kỳ sang `PAID` bằng ràng buộc CSDL. Khiếu nại về máy hay kho không được làm treo
   tiền chi trả.
2. **Dùng chung `refund_claims` (phiếu khiếu nại của khách, ADR-0012).** Không được: phiếu đó gắn với một
   đơn, do khách gửi qua QR không đăng nhập, Operations Staff xử lý và kết thúc bằng hoàn tiền. Khác người
   gửi, người xử lý lẫn kết quả.
3. **Bảng phiếu khiếu nại mới, trao đổi nhiều lượt.** Phiếu thuộc một thương hiệu, có loại, tiêu đề và mã
   tham chiếu tự do. Hai bên nhắn qua lại tới khi đóng phiếu. **Chọn phương án này.**
4. **Phiếu một vòng hỏi–đáp như FR-SLT-54.** Đơn giản hơn, nhưng việc vận hành hay cần hỏi thêm (mã lô nào,
   ảnh nào, ngày nào). Một vòng sẽ buộc thương hiệu mở phiếu mới cho mỗi câu hỏi tiếp theo. Không chọn.

## Quyết định

### 1. Phạm vi

- Chỉ **Brand Admin** gửi phiếu, cho thương hiệu của mình. Người xử lý phía nền tảng là tài khoản có quyền
  `brand.manage` (Platform Super Admin), giống người xác minh pháp nhân.
- Khiếu nại **số liệu kỳ chi trả đã chốt** vẫn đi theo FR-SLT-54, vì chỉ đường đó chặn được việc chuyển
  tiền. Khi thương hiệu chọn loại `PAYOUT`, form nhắc dùng nút khiếu nại trong kỳ chi trả nếu muốn hoãn chi.
  Phiếu mới không chặn hay đổi bất kỳ trạng thái nghiệp vụ nào khác.
- Kết quả xử lý ghi bằng lời trong phiếu. Mọi điều chỉnh tiền hay hàng (hoàn tiền thuê, bồi thường, điều
  chỉnh tồn kho…) vẫn làm qua chức năng có sẵn của module tương ứng, kèm xác thực lại khi chức năng đó yêu
  cầu. Phiếu không tự sinh giao dịch.

### 2. Dữ liệu (module BND sở hữu)

```sql
CREATE TYPE brand_complaint_category AS ENUM
  ('SLOT_RENTAL', 'MACHINE', 'INVENTORY', 'ORDER', 'PAYOUT', 'ACCOUNT', 'OTHER');
CREATE TYPE brand_complaint_status AS ENUM ('OPEN', 'ANSWERED', 'CLOSED');
CREATE TYPE brand_complaint_author_side AS ENUM ('BRAND', 'PLATFORM');

CREATE TABLE brand_complaints (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,  -- số hiển thị "#123"
    brand_id         uuid NOT NULL REFERENCES brands (id),
    created_by       uuid NOT NULL REFERENCES users (id),
    category         brand_complaint_category NOT NULL,
    subject          varchar(200) NOT NULL,
    reference_text   varchar(100),          -- mã hóa đơn, đơn, lô… thương hiệu tự ghi
    status           brand_complaint_status NOT NULL DEFAULT 'OPEN',
    last_message_at  timestamptz NOT NULL,
    closed_at        timestamptz,
    closed_by        uuid REFERENCES users (id),
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_brand_complaint_closed
      CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL AND closed_by IS NOT NULL))
);
CREATE INDEX idx_brand_complaints_brand ON brand_complaints (brand_id, status, last_message_at DESC);
CREATE INDEX idx_brand_complaints_status ON brand_complaints (status, last_message_at DESC);

CREATE TABLE brand_complaint_messages (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_id   uuid NOT NULL REFERENCES brand_complaints (id),
    author_user_id uuid NOT NULL REFERENCES users (id),
    author_side    brand_complaint_author_side NOT NULL,
    body           text NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_brand_complaint_message_length
      CHECK (char_length(body) BETWEEN 1 AND 4000)
);
CREATE INDEX idx_brand_complaint_messages_complaint
  ON brand_complaint_messages (complaint_id, created_at);
```

Tin nhắn chỉ thêm, không sửa, không xóa: không có endpoint sửa hay xóa. `author_side` được ghi lúc tạo
theo vai trò người gửi, để hiển thị đúng bên ngay cả khi tài khoản sau này đổi vai trò.

### 3. Trạng thái

```
            nền tảng trả lời
   OPEN ─────────────────────▶ ANSWERED
    ▲  ◀─────────────────────    │
    │    thương hiệu nhắn thêm   │
    │                            │
    └──── đóng (một trong hai bên) ──▶ CLOSED  (kết thúc, không mở lại)
```

- Tạo phiếu → `OPEN`. Nội dung mô tả là tin nhắn đầu tiên (`author_side = BRAND`).
- Nền tảng nhắn → `ANSWERED`. Thương hiệu nhắn → `OPEN`. Bên nào nhắn tiếp khi phiếu đã ở trạng thái do
  chính mình đặt thì trạng thái giữ nguyên.
- Thương hiệu hoặc nền tảng đều đóng được. Phiếu `CLOSED` không nhận tin nhắn mới và không mở lại. Muốn hỏi
  tiếp, thương hiệu mở phiếu mới và ghi số phiếu cũ vào `reference_text`.
- Nhắn hoặc đóng phiếu đã `CLOSED` → 409 `COMPLAINT_CLOSED` (mã mới, thêm vào `spec/errors.md`).

### 4. API

| Method | Path | Ai gọi | Ghi chú |
|---|---|---|---|
| `POST` | `/brand-complaints` | Brand Admin | `{ category, subject, referenceText?, message }` |
| `GET` | `/brand-complaints` | Brand Admin (phiếu của mình) / `brand.manage` (mọi phiếu) | Lọc `status`, `category`, `brandId` (chỉ nền tảng); phân trang; sắp theo `lastMessageAt` mới nhất |
| `GET` | `/brand-complaints/{id}` | Như trên | Kèm danh sách tin nhắn theo thời gian |
| `POST` | `/brand-complaints/{id}/messages` | Brand Admin chủ phiếu / `brand.manage` | `{ body }` |
| `POST` | `/brand-complaints/{id}/close` | Brand Admin chủ phiếu / `brand.manage` | Không có body |

Phân quyền không thêm mã quyền mới (quyền chỉ nạp bằng `scripts/seed.ts`, thêm mã mới là phải seed lại
mọi môi trường): phía thương hiệu dùng `report.brand` mà Brand Admin đã có; mở phiếu còn đòi tài khoản
thuộc thương hiệu. Đọc, nhắn, đóng mở cho `report.brand` hoặc `brand.manage`; tài khoản nền tảng nhắn hay
đóng phải có `brand.manage` (kiểm thêm ở service).

Cô lập dữ liệu: người dùng thuộc thương hiệu chỉ thấy phiếu có `brand_id` của mình. Gọi vào phiếu của
thương hiệu khác thì nhận `FORBIDDEN_SCOPE` (FR-AUTH-08 AC2). Tài khoản nền tảng không có `brand.manage`
cũng nhận `FORBIDDEN_SCOPE`, như các endpoint `@RequirePermissions` khác.

### 5. Thông báo và nhật ký

| Sự kiện | Người nhận | Kênh | `type` |
|---|---|---|---|
| Thương hiệu mở phiếu | Người có `brand.manage` | Trong ứng dụng | `BRAND_COMPLAINT_OPENED` |
| Thương hiệu nhắn thêm | Người có `brand.manage` | Trong ứng dụng | `BRAND_COMPLAINT_REPLIED` |
| Nền tảng trả lời | Brand Admin của thương hiệu | Trong ứng dụng + email | `BRAND_COMPLAINT_ANSWERED` |
| Nền tảng đóng phiếu | Brand Admin của thương hiệu | Trong ứng dụng + email | `BRAND_COMPLAINT_CLOSED` |

Thông báo đi qua `AlrService.notifyPermissionHolders` và `notifyBrandAdmins`, trong cùng transaction với
thao tác. `reference_id` là id phiếu. AuditLog ghi `bnd.complaint.created` và `bnd.complaint.closed`. Từng
tin nhắn đã là bản ghi chỉ thêm, nên không ghi thêm AuditLog cho tin nhắn.

### 6. Yêu cầu chức năng mới

| Mã | Nội dung | BR | Ưu tiên |
|---|---|---|---|
| FR-BND-12 | Hệ thống phải cho phép Brand Admin gửi phiếu khiếu nại tới nền tảng cho thương hiệu của mình, gồm loại, tiêu đề, mã tham chiếu tùy chọn và nội dung | BR-008, BR-011 | M |
| FR-BND-13 | Hệ thống phải cho phép Brand Admin và Platform Super Admin trao đổi nhiều lượt trên phiếu khiếu nại và đóng phiếu; phiếu đã đóng không nhận thêm tin nhắn | BR-008, BR-011 | M |
| FR-BND-14 | Hệ thống phải cho phép Platform Super Admin xem và lọc phiếu khiếu nại của mọi thương hiệu, và báo cho bên kia mỗi khi có tin nhắn mới hoặc phiếu được đóng; người dùng thuộc thương hiệu chỉ thấy phiếu của thương hiệu mình | BR-008, BR-012 | M |

Test đặt tên `test_FR_BND_12_*`, `test_FR_BND_13_*`, `test_FR_BND_14_*`. Test cô lập dữ liệu (một thương
hiệu không đọc, nhắn hay đóng phiếu của thương hiệu khác) thuộc nhóm trọng yếu, chạy trên Postgres thật.

### 7. Giao diện quản trị

- Menu mới **"Khiếu nại & hỗ trợ"** (`/brand-complaints`) cho Brand Admin và Super Admin.
- Brand Admin: danh sách phiếu của mình, nút **"Gửi khiếu nại"** (form chọn loại, tiêu đề, mã tham chiếu,
  nội dung), ngăn chi tiết dạng hội thoại có ô trả lời và nút đóng phiếu.
- Super Admin: cùng màn hình, thêm cột và bộ lọc thương hiệu. Phiếu `OPEN` (đang chờ nền tảng) nổi lên đầu.
  Trang Tổng quan hiện số phiếu đang chờ trả lời.

## Hệ quả

- **Contract:** thêm 3 kiểu enum, 2 bảng, 3 index vào `schema.sql` và `erd.md`. Sinh lại
  `data-dictionary.md`. Thêm 5 operation và các schema `BrandComplaint*` vào `openapi.yaml`. Một migration
  mới `migrations/<ts>_adr-0039-khieu-nai-thuong-hieu.sql`. Enum mới tạo và dùng ngay trong cùng file được,
  vì đây không phải thêm giá trị vào enum có sẵn.
- **Đặc tả:** thêm FR-BND-12..14 vào `docs/FR_NFR_SCENTSTATION.md` mục A2 (thống kê: M +3, BND +3), viết
  AC trong `spec/modules/BND.md`. Thêm mã lỗi `COMPLAINT_CLOSED` (409) vào `spec/errors.md`. Không có ngưỡng
  số mới; độ dài tối đa của tiêu đề và tin nhắn là ràng buộc lược đồ, giống các cột `varchar` khác.
- **Module:** BND sở hữu `brand_complaints`, `brand_complaint_messages` (cập nhật bảng ở `spec/PROJECT.md`
  mục 3). BND gọi ALR để gửi thông báo, gọi `shared/audit` để ghi nhật ký. Không ghi chéo bảng nào.
- **Sơ đồ SDD:** ERD và class diagram trong báo cáo cần thêm hai bảng (4 khóa ngoại mới, `created_by` và
  `closed_by` cùng trỏ `users`).

**Không làm trong ADR này:** đính kèm ảnh hay tệp vào phiếu (thương hiệu mô tả bằng lời và mã tham chiếu;
ảnh hàng hỏng đã có luồng riêng ở FR-EXP-31); tự đóng phiếu sau một thời gian không trả lời; cam kết thời
gian phản hồi (SLA); phân công phiếu cho từng nhân sự; cho Operations Staff hay Inventory Staff trả lời
trực tiếp.
