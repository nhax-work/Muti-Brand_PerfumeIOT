# ADR-0040 — Xác minh email bằng mã 6 số ngay trong bước đăng ký thương hiệu

**Ngày:** 2026-12-08 · **Trạng thái:** đã duyệt 2026-12-08 · **Người quyết:** TV1

## Bối cảnh

Hiện tại (ADR-0013, ADR-0021, FR-USR-07), `POST /auth/register-brand` đã gửi email xác minh ngay lúc
thương hiệu tự đăng ký. Email chứa một **liên kết** `/verify-email?token=…` (mã ngẫu nhiên 32+ ký tự,
hạn `EMAIL_VERIFICATION_TOKEN_TTL_HOURS` = 24 giờ).

Tuy nhiên trải nghiệm hiện tại có ba vấn đề:

- Màn hình đăng ký thành công lại thông báo *"Bạn có thể đăng nhập ngay"* và hiển thị nút quay lại
  đăng nhập. Brand Admin thường bỏ qua email và đăng nhập thẳng vào hệ thống.
- Khi đã vào trang quản trị, Brand Admin thấy cùng lúc thanh cảnh báo vàng **"Email chưa được xác minh"**
  (`EmailVerificationBanner`) và khung **"Cần xác minh pháp nhân để nhận doanh thu"** (`LegalStatusAlert`).
  Hai chữ "xác minh" khác nghĩa đứng cạnh nhau gây nhầm lẫn.
- Việc kiểm tra xác minh email hiện chỉ chặn ở bước tạo phiên thanh toán thuê slot (`EMAIL_NOT_VERIFIED`).

Mục tiêu là đưa xác minh email thành **một bước ngay trong luồng đăng ký**, hoàn tất trước khi vào hệ
thống, để khi đã đăng nhập thì chỉ còn một loại "xác minh" là xác minh pháp nhân.

## Phương án đã cân nhắc

### 1. Hình thức xác minh: mã 6 số hay bấm liên kết

| Tiêu chí | Chỉ dùng mã 6 số nhập tại trang đăng ký | Bấm liên kết trong email |
|---|---|---|
| Ở lại trong luồng đăng ký | Có: cùng tab, nhập xong đi tiếp | Mở tab mới, tab đăng ký không tự biết đã xong |
| Đọc mail trên điện thoại, đăng ký trên máy tính | Đọc mã rồi gõ, vẫn tiếp tục được | Xác minh trên điện thoại, máy tính không biết |
| Trình quét link của mail công ty (Outlook Safe Links…) | Không bị ảnh hưởng | Có thể mở trước liên kết |
| Bảo mật | Mã ngắn nên giới hạn 15 phút và khóa sau 5 lần nhập sai | Mã dài, khó đoán |

1. **Chỉ giữ liên kết:** không giải quyết được việc đứt luồng trên trình duyệt đăng ký và trường hợp
   đọc email trên thiết bị khác.
2. **Gửi song song cả mã 6 số và liên kết:** tăng phức tạp ở cả template email, DB, API lẫn giao diện,
   trong khi người dùng chỉ cần một cơ chế nhất quán.
3. **Chỉ dùng mã 6 số (chọn phương án này):** email xác minh **chỉ gửi mã 6 số** (in to, dễ đọc),
   không gửi liên kết xác minh mới. Toàn bộ luồng đăng ký mới và gửi lại mã chỉ xoay quanh mã 6 số.

### 2. Chặn đăng nhập khi chưa xác minh email

1. **Không chặn đăng nhập:** vẫn chuyển sang bước nhập mã sau đăng ký, nhưng nếu người dùng bỏ qua và
   quay lại `/login` thì vẫn đăng nhập vào được hệ thống. Khi đó vẫn tồn tại đồng thời hai cảnh báo
   "xác minh" trong giao diện quản trị.
2. **Chặn đăng nhập với tài khoản tự đăng ký chưa xác minh (chọn phương án này):** tài khoản có bản ghi
   `email_verifications` mà `verified_at` còn `NULL` khi đăng nhập đúng mật khẩu và không bị khóa
   thì trả `403 EMAIL_NOT_VERIFIED`, không cấp token. Trang đăng nhập điều hướng sang màn nhập mã.
   Tài khoản do Super Admin tạo (không có dòng `email_verifications`) không bị ảnh hưởng.

## Quyết định

### 1. Luồng đăng ký và xác minh — chỉ dùng mã 6 số

- `POST /auth/register-brand` giữ nguyên việc không tự đăng nhập (không trả token).
- Email xác minh **chỉ chứa mã 6 số** (không có nút hay liên kết xác minh). Nội dung gồm đoạn mở
  đầu, mã 6 số in to với font monospace giãn chữ, ghi chú hạn sử dụng (`EMAIL_VERIFICATION_CODE_TTL_MIN`
  = 15 phút) và ghi chú bỏ qua nếu không phải người đăng ký.
- Giao diện đăng ký sau khi gửi form thành công không hiện màn hình mời đăng nhập ngay, mà chuyển sang
  bước 2 trong cùng thẻ để người dùng nhập mã 6 số gửi tới email vừa đăng ký.
- Khi xác minh thành công, giao diện thông báo email đã được xác minh và hiện nút **Đăng nhập** dẫn
  tới `/login?email=…` (điền sẵn email).
- Cơ chế chặn tạo phiên thanh toán khi chưa xác minh và `EmailVerificationBanner` vẫn giữ nguyên làm
  lớp phòng thủ cho các phiên đã đăng nhập trước khi có thay đổi này. Không thay đổi `LegalStatusAlert`.

### 2. Chặn đăng nhập khi chưa xác minh

- Trong `AuthService.login`, **sau khi** kiểm tra mật khẩu đúng và tài khoản không bị khóa, trước khi
  cấp token: nếu `email_verifications` của tài khoản có `verified_at IS NULL`, ghi audit log
  `auth.login.rejected_unverified` (mức `WARNING`) và trả `403 EMAIL_NOT_VERIFIED`.
- Kiểm tra theo thứ tự này đảm bảo không lộ email nào đang chờ xác minh khi sai mật khẩu, và không
  tăng bộ đếm khóa tài khoản (`LOGIN_LOCKOUT_ATTEMPTS`).
- Trên môi trường staging, tài khoản tự đăng ký cũ chưa xác minh khi đăng nhập lại sẽ được trang đăng
  nhập điều hướng sang trang nhập mã để tự bấm "Gửi lại mã", không cần sửa tay CSDL.
- *(Ghi chú phương án dự phòng: nếu chủ dự án không muốn chặn đăng nhập, chỉ cần bỏ mục kiểm tra ở
  `AuthService.login`, phần mô tả `POST /auth/login` và phần xử lý `EMAIL_NOT_VERIFIED` ở `LoginPage`.)*

### 3. Dữ liệu (`email_verifications`, module AUTH sở hữu)

Bổ sung các cột phục vụ mã 6 số vào bảng `email_verifications` và bỏ `NOT NULL` ở hai cột token cũ
vì luồng mới chỉ sinh mã 6 số:

```sql
ALTER TABLE email_verifications
    ALTER COLUMN token_hash DROP NOT NULL,
    ALTER COLUMN expires_at DROP NOT NULL,
    DROP CONSTRAINT chk_email_verification_expiry,
    ADD CONSTRAINT chk_email_verification_expiry
        CHECK (expires_at IS NULL OR expires_at > created_at),
    ADD COLUMN code_hash            char(64),
    ADD COLUMN code_expires_at      timestamptz,
    ADD COLUMN code_failed_attempts smallint    NOT NULL DEFAULT 0,
    ADD COLUMN last_sent_at         timestamptz NOT NULL DEFAULT now(),
    ADD CONSTRAINT chk_email_verification_code
        CHECK ((code_hash IS NULL) = (code_expires_at IS NULL)),
    ADD CONSTRAINT chk_email_verification_code_attempts
        CHECK (code_failed_attempts >= 0);
```

- **Không** đặt `UNIQUE` trên `code_hash`: mã 6 số trùng nhau giữa các tài khoản là bình thường; hệ
  thống tra bản ghi theo `email` (`citext`) rồi mới kiểm tra mã.
- Băm kèm `id` của bản ghi (`SHA-256` hex của `${id}:${code}`) để hai tài khoản có cùng mã 6 số không
  tạo ra cùng giá trị hash.
- Mỗi bản ghi mới sinh khi đăng ký hoặc gửi lại chỉ đặt `code_hash`, `code_expires_at`, còn
  `token_hash` và `expires_at` để `NULL` (giữ cột cũ ở trạng thái legacy cho dữ liệu trước ADR-0040,
  không xóa cột để giữ nguyên lược đồ cũ).
- Mỗi cột bổ sung có `COMMENT ON COLUMN`; migration có phần `down` để hoàn tác.

### 4. Ngưỡng số mới (`spec/constraints.md`, mục Xác thực)

| Hằng | Giá trị | FR |
|---|---|---|
| `EMAIL_VERIFICATION_CODE_TTL_MIN` | 15 | FR-USR-07, ADR-0040 |
| `EMAIL_VERIFICATION_CODE_MAX_ATTEMPTS` | 5 | FR-USR-07, ADR-0040 |
| `EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC` | 60 | FR-USR-07, ADR-0040 |

`EMAIL_VERIFICATION_TOKEN_TTL_HOURS` (24) giữ lại ở `spec/constraints.md` ở trạng thái legacy cho
token liên kết cũ nếu còn hiệu lực; email mới không dùng hằng này.

### 5. API và quy tắc xử lý (`openapi.yaml`)

1. Thêm schema `EmailVerificationCodeConfirm` (`required: [email, code]`, `email` format `email`,
   `code` pattern `^[0-9]{6}$`) và `EmailVerificationCodeResend` (`required: [email]`, `email`).
2. `POST /auth/verify-email/code` (`operationId: verifyEmailCode`, `security: []`, tag `AUTH`):
   - Giới hạn tần suất theo IP (dùng ngưỡng `PASSWORD_RESET_RATE_LIMIT_PER_MIN`, vượt trả `429 RATE_LIMITED`).
   - `204`: mã đúng và còn hạn → ghi nhận `verified_at = now()`, xóa cache principal (ADR-0021), ghi
     audit `auth.email.verified`, gọi `signupListener.onBrandEmailVerified`. Nếu email đã xác minh
     trước đó → vẫn trả `204` (idempotent).
   - `400 VALIDATION_ERROR` (chi tiết ở trường `code`): email không tồn tại / không cần xác minh, mã
     sai, mã hết hạn, hoặc đã sai quá `EMAIL_VERIFICATION_CODE_MAX_ATTEMPTS` lần. **Cùng một thông báo**
     cho email không tồn tại và mã sai để không lộ tài khoản đã đăng ký.
   - Khi mã sai: trong transaction dùng `SELECT … FOR UPDATE` để tăng `code_failed_attempts`; khi đạt
     `EMAIL_VERIFICATION_CODE_MAX_ATTEMPTS` thì đặt `code_hash` và `code_expires_at` về `NULL` (hủy mã
     cho tới khi người dùng yêu cầu gửi lại). So sánh hash bằng `crypto.timingSafeEqual`.
3. `POST /auth/verify-email/resend-code` (`operationId: resendEmailVerificationCode`, `security: []`, tag `AUTH`):
   - Giới hạn tần suất theo IP (`429 RATE_LIMITED`).
   - Luôn trả `204` dù email không tồn tại, không cần xác minh, đã xác minh, hay chưa qua
     `EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC` tính từ `last_sent_at` (không gửi thêm email).
   - Khi đủ điều kiện: sinh **chỉ mã 6 số mới**, đặt `token_hash = NULL`, `expires_at = NULL`, reset
     `code_failed_attempts = 0`, cập nhật `last_sent_at = now()`, ghi audit `auth.email.verification_resent`,
     gửi email mới.
4. `POST /auth/verify-email/resend` (đã đăng nhập) giữ nguyên endpoint nhưng sinh lại **chỉ mã 6 số**
   qua cùng hàm cập nhật ở trên.
5. `POST /auth/verify-email` (xác minh qua token liên kết cũ): đánh dấu `deprecated: true` trong
   `openapi.yaml`, chỉ dùng để xử lý token liên kết đã phát trước khi áp ADR-0040 (bản ghi mới không
   còn `token_hash`).
6. Cập nhật mô tả `POST /auth/register-brand` (email chỉ gửi mã 6 số; tài khoản chưa đăng nhập được
   cho tới khi xác minh) và mô tả `POST /auth/login` (thêm `403 EMAIL_NOT_VERIFIED`).

### 6. Giao diện quản trị (`apps/admin-web`)

- Tạo component dùng chung `routes/verify-email/EmailCodeForm.tsx` với `Input.OTP` 6 chữ số (tự gửi
  khi nhập đủ 6 số), hiển thị lỗi máy chủ, nút "Gửi lại mã" khóa và đếm ngược theo
  `SPEC_CONSTRAINTS.EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC`. Không còn dòng nhắc bấm liên kết trong thư.
- `RegisterPage`: bước 1 điền thông tin đăng ký → bước 2 nhập mã 6 số trong cùng thẻ → hoàn tất hiện
  `Result` thành công kèm nút **Đăng nhập** tới `/login?email=…`.
- `LoginPage` / `useLogin`: đọc `?email=` để điền sẵn; khi nhận `403 EMAIL_NOT_VERIFIED` thì hiện
  `Alert` và nút chuyển sang `/verify-email?email=…` (không tự gửi lại mã).
- `VerifyEmailPage`: đọc `?email=` để hiển thị `EmailCodeForm` (và nút Đăng nhập sau khi xác minh
  xong). Nếu không có `?email=` (hoặc truy cập trực tiếp) thì hướng dẫn quay lại đăng nhập (giữ nhánh
  `?token=` chỉ ở mức tương thích ngược cho liên kết cũ nếu còn hạn, hoặc thông báo dùng mã từ trang
  đăng nhập).

## Hệ quả

- **Contract:** cập nhật bảng `email_verifications` trong `spec/contracts/schema.sql` (kèm dòng header
  ADR-0040), cập nhật `spec/contracts/erd.md`, sinh lại `spec/contracts/data-dictionary.md`; cập nhật
  `spec/contracts/openapi.yaml` rồi chạy `npm run contracts:generate`. Tạo 1 migration mới
  `migrations/<timestamp>_adr-0040-ma-xac-minh-email.sql`.
- **Cấu hình và mã lỗi:** thêm 3 hằng ngưỡng vào `spec/constraints.md` rồi chạy `npm run spec:generate`.
  Cập nhật mô tả `EMAIL_NOT_VERIFIED` (403) trong `spec/errors.md` (bổ sung trường hợp đăng nhập tài
  khoản tự đăng ký chưa xác minh; không thêm mã lỗi mới).
- **Đặc tả FR:** cập nhật `FR-USR-07` trong `spec/modules/USR.md` (cập nhật statement yêu cầu xác
  minh bằng mã gửi qua email trước khi đăng nhập và trước khi tạo phiên thanh toán thuê slot; giữ các
  AC hiện có và bổ sung AC mới cho mã 6 số, khóa mã sau số lần thử sai, chặn đăng nhập
  `403 EMAIL_NOT_VERIFIED`, và cooldown gửi lại mã). Ghi chú thay đổi trong `docs/FR_NFR_SCENTSTATION.md`
  (số FR không đổi).
- **Email & i18n:** mở rộng `EmailContent` (`apps/api/src/adapters/email/email-template.ts`) thêm
  trường tùy chọn `code?: string` hiển thị nổi bật; cập nhật `DefaultEmailVerificationSender` chỉ gửi
  mã 6 số (không gửi nút liên kết); cập nhật đầy đủ khóa i18n ở cả `vi` và `en` trong `packages/i18n`
  và chạy `npm run kiosk-app:i18n`.
- **Kiểm thử:** đặt tên theo `test_FR_USR_07_<mô_tả>` cho unit test (`tests/unit/email-verification.test.ts`,
  `tests/unit/email-template.test.ts`, `tests/unit/auth.test.ts`), integration test trên Postgres thật
  (`tests/integration/test_usr_email_code.test.ts`), test web và contract test; cập nhật các
  integration test hiện có vốn tự đăng ký rồi đăng nhập hoặc xác minh bằng token cũ (`test_slt_golden_path.test.ts`,
  `test_slt_checkout_payment.test.ts`).

**Ngoài phạm vi:**

- Đổi email sau khi đăng ký hoặc đăng ký lại bằng email đang chờ xác minh.
- Tự động đăng nhập ngay sau khi xác minh email thành công.
- Xác minh email cho tài khoản do Platform Super Admin tạo.
- Xác minh pháp nhân của thương hiệu (không thay đổi).
