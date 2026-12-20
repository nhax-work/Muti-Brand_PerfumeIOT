# Từ điển dữ liệu

> **CONTRACT ĐÓNG BĂNG — SINH TỰ ĐỘNG. Không sửa file này bằng tay.**
>
> Sinh bằng `npx tsx scripts/gen-data-dictionary.ts` từ CSDL đã áp migration. Muốn đổi mô tả một cột: thêm `COMMENT ON` trong `spec/contracts/schema.sql` rồi chạy lại script. Muốn đổi cấu trúc: viết ADR trong `spec/decisions/`, TV1 duyệt (`spec/contracts/README.md`).

Sơ đồ quan hệ: `spec/contracts/erd.md` · Lược đồ thi hành: `spec/contracts/schema.sql`

## Quy ước chung

| | |
|---|---|
| Khóa chính | `uuid`, mặc định `gen_random_uuid()` |
| Thời điểm | `timestamptz`, lưu ở UTC (NFR-DAT-01) |
| Tiền tệ | `numeric(19,4)`, không dùng dấu phẩy động (NFR-DAT-02, ADR-0002) |
| Thể tích | `numeric(14,4)` mililít |
| Loại tiền | `char(3)` mã ISO-4217, mặc định `VND` |

Tổng: **65 bảng**, **45 kiểu enum**.

---

## Kiểu enum

| Kiểu | Giá trị |
|---|---|
| `agreement_kind` | `FRAMEWORK` · `ANNEX` |
| `alert_severity` | `INFO` · `WARNING` · `HIGH` · `CRITICAL` |
| `alert_status` | `OPEN` · `ACKNOWLEDGED` · `IN_PROGRESS` · `RESOLVED` · `CLOSED` |
| `batch_authenticity_status` | `NOT_SUBMITTED` · `PENDING` · `APPROVED` · `REJECTED` |
| `bottle_event_attribution` | `REFILL_SESSION` · `MAINTENANCE_TICKET` · `USER` · `UNATTRIBUTED` |
| `bottle_kind` | `ORIGINAL` · `PLATFORM` |
| `bottle_return_method` | `WAREHOUSE_PICKUP` · `SHIP_TO_BRAND` |
| `bottle_status` | `IN_STOCK` · `INSTALLED` · `LOW` · `EMPTY` · `DAMAGED` · `EXPIRED` · `LIQUIDATED` · `RETURNED_TO_BRAND` · `DECANTED` |
| `brand_complaint_author_side` | `BRAND` · `PLATFORM` |
| `brand_complaint_category` | `SLOT_RENTAL` · `MACHINE` · `INVENTORY` · `ORDER` · `PAYOUT` · `ACCOUNT` · `OTHER` |
| `brand_complaint_status` | `OPEN` · `ANSWERED` · `CLOSED` |
| `brand_payout_status` | `DRAFT` · `CONFIRMED` · `PAID` |
| `brand_status` | `ACTIVE` · `SUSPENDED` · `DISABLED` |
| `command_status` | `CREATED` · `SENT` · `ACKNOWLEDGED` · `SUCCEEDED` · `FAILED` · `REJECTED` · `EXPIRED` · `UNKNOWN` |
| `credential_status` | `ACTIVE` · `REVOKED` · `EXPIRED` |
| `dispense_type` | `CUSTOMER` · `DIAGNOSTIC` |
| `empty_bottle_issue_status` | `REQUESTED` · `ISSUED` · `RECEIVED` · `DISCREPANCY` · `CANCELLED` |
| `evidence_kind` | `VIDEO` · `IMAGE` |
| `footage_request_status` | `OPEN` · `FULFILLED` · `UNAVAILABLE` |
| `kiosk_interaction_type` | `PRODUCT_IMPRESSION` · `PRODUCT_SELECTED` |
| `machine_connection_status` | `ONLINE` · `UNSTABLE` · `OFFLINE` |
| `machine_operating_mode` | `NORMAL` · `DRAINING` · `MAINTENANCE` · `DISABLED` · `TEST` |
| `machine_outage_status` | `PENDING` · `APPROVED` · `REJECTED` |
| `notification_status` | `PENDING` · `SENT` · `FAILED` · `READ` |
| `order_status` | `CREATED` · `PENDING_PAYMENT` · `PAID` · `DISPENSE_REQUESTED` · `DISPENSED` · `FAILED` · `EXPIRED` · `REFUND_PENDING` · `REFUNDED` · `FORFEITED` |
| `payment_status` | `PENDING` · `SUCCEEDED` · `FAILED` · `CANCELLED` · `EXPIRED` · `REFUND_PENDING` · `PARTIALLY_REFUNDED` · `REFUNDED` |
| `refill_request_reason` | `LOW_STOCK` · `EXPIRING` · `PRODUCT_CHANGE` |
| `refill_request_status` | `SUBMITTED` · `ACCEPTED` · `REJECTED` · `SCHEDULED` · `COMPLETED` · `CANCELLED` |
| `refill_status` | `STARTED` · `COMPLETED` · `CANCELLED` |
| `refund_claim_incident` | `POWER_LOSS` · `SCREEN_FROZEN` · `NO_SPRAY` · `OTHER` |
| `refund_claim_source` | `KIOSK_QR` · `MANUAL_FORM` |
| `refund_claim_status` | `OPEN` · `REFUNDED` · `REJECTED` · `EXPIRED` |
| `rental_relocation_status` | `PENDING` · `RELOCATED` · `REFUND_PENDING` · `REFUNDED` |
| `return_damage_report_status` | `PENDING` · `APPROVED` · `REJECTED` |
| `revenue_owner_type` | `BRAND` · `PLATFORM` |
| `shipment_declaration_status` | `DECLARED` · `RECEIVED` · `DISCREPANCY` · `CANCELLED` |
| `shipment_photo_kind` | `BEFORE_PACKING` · `PACKED` |
| `slot_bottle_event_kind` | `REMOVED` · `REINSERTED` · `UNLOCKED` · `REFILL_CLOSED` |
| `slot_rental_request_status` | `REQUESTED` · `APPROVED` · `REJECTED` · `CONVERTED` · `CANCELLED` |
| `slot_rental_status` | `DRAFT` · `ACTIVE` · `EXPIRING` · `GRACE` · `RENEWED` · `LIQUIDATED` · `CLOSED` · `TERMINATED` · `CANCELLED` |
| `slot_status` | `AVAILABLE` · `UNAVAILABLE` · `MAINTENANCE` · `DISABLED` |
| `storage_compensation_status` | `PENDING` · `PAID` |
| `ticket_priority` | `LOW` · `MEDIUM` · `HIGH` · `CRITICAL` |
| `ticket_status` | `OPEN` · `ASSIGNED` · `IN_PROGRESS` · `WAITING_PART` · `POST_TEST` · `RESOLVED` · `CLOSED` · `REOPENED` |
| `user_status` | `INVITED` · `ACTIVE` · `LOCKED` · `DISABLED` |

---

## Nhóm Identity và Brands

Thương hiệu, tài khoản, vai trò và phiên đăng nhập. Vai trò là dữ liệu chứ không phải enum: đổi tập vai trò chỉ cần sửa dữ liệu seed, không cần migration.

### `brands`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `code` | `character varying(50)` | — |  |  |
| `name` | `character varying(200)` | — |  |  |
| `logo_url` | `text` | có |  |  |
| `description` | `text` | có |  |  |
| `contact_info` | `jsonb` | có |  |  |
| `kiosk_content` | `jsonb` | có |  |  |
| `status` | `brand_status` | — | `'ACTIVE'::brand_status` |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `tax_code` | `character varying(20)` | có |  | Mã số thuế do Brand Admin khai (FR-BND-09). Bắt buộc trước khi Super Admin xác minh pháp nhân. |
| `business_license_number` | `character varying(100)` | có |  |  |
| `payout_account_ciphertext` | `bytea` | có |  | Tài khoản doanh nghiệp nhận doanh thu (mã ngân hàng, số tài khoản, tên chủ tài khoản), mã hóa tầng ứng dụng (FR-BND-09, ADR-0013). Tài khoản của THƯƠNG HIỆU, không thuộc phạm vi NFR-DAT-04. |
| `payout_account_key_version` | `smallint` | có |  | Phiên bản khóa đã mã hóa payout_account_ciphertext — để xoay khóa mà vẫn đọc được bản cũ. |
| `legal_verified_at` | `timestamp with time zone` | có |  | Super Admin ghi nhận đã xác minh pháp nhân (FR-BND-10). NULL thì kỳ chi trả không chuyển được sang PAID (BRAND_NOT_VERIFIED, FR-SLT-53). Không chặn việc thuê slot. |
| `legal_verified_by` | `uuid` | có |  |  |
| `suspended_at` | `timestamp with time zone` | có |  | Lúc rời ACTIVE. Đổi giữa SUSPENDED và DISABLED không làm mới mốc này; về ACTIVE thì xóa, sau khi đã dời các hạn đúng bằng thời gian bị giữ (FR-BND-11, ADR-0037 mục 3). |

**Ràng buộc kiểm tra**

- `chk_brand_legal_verified_has_tax_code` — `CHECK (((legal_verified_at IS NULL) OR (tax_code IS NOT NULL)))`
- `chk_brand_legal_verified_pair` — `CHECK (((legal_verified_at IS NULL) = (legal_verified_by IS NULL)))`
- `chk_brand_payout_account_key` — `CHECK (((payout_account_ciphertext IS NULL) = (payout_account_key_version IS NULL)))`
- `chk_brand_suspended_at` — `CHECK (((status = 'ACTIVE'::brand_status) = (suspended_at IS NULL)))`

**Khóa ngoại**

- `brands_legal_verified_by_fkey` — `FOREIGN KEY (legal_verified_by) REFERENCES users(id)`

**Index**

- `brands_code_key` (UNIQUE) — `USING btree (code)`
- `brands_pkey` (UNIQUE) — `USING btree (id)`

### `users`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | có |  | NULL với tài khoản mức nền tảng (Platform Super Admin, Operations Staff, Inventory Staff). Brand Admin bắt buộc có giá trị (FR-AUTH-05). |
| `email` | `citext` | — |  |  |
| `password_hash` | `text` | — |  |  |
| `full_name` | `character varying(200)` | — |  |  |
| `status` | `user_status` | — | `'INVITED'::user_status` |  |
| `permission_version` | `integer` | — | `1` | Tăng lên khi vai trò/quyền đổi, để vô hiệu hóa access token đang lưu hành (FR-AUTH-10). |
| `last_login_at` | `timestamp with time zone` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |

**Khóa ngoại**

- `users_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`

**Index**

- `idx_users_brand_status` — `USING btree (brand_id, status)`
- `users_email_key` (UNIQUE) — `USING btree (email)`
- `users_pkey` (UNIQUE) — `USING btree (id)`

### `roles`

Vai trò là dữ liệu, không phải enum — đổi tập vai trò chỉ cần sửa dữ liệu seed, không cần migration (DB_DIAGRAM implementation note #15). MVP có 4 vai trò hệ thống.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | có |  | NULL với vai trò mức nền tảng/hệ thống. |
| `code` | `character varying(100)` | — |  |  |
| `name` | `character varying(150)` | — |  |  |
| `description` | `text` | có |  |  |
| `is_system` | `boolean` | — | `false` |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |

**Khóa ngoại**

- `roles_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`

**Index**

- `roles_pkey` (UNIQUE) — `USING btree (id)`
- `uq_roles_brand_code` (UNIQUE) — `USING btree (brand_id, code)`

### `permissions`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `code` | `character varying(150)` | — |  |  |
| `description` | `text` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |

**Index**

- `permissions_code_key` (UNIQUE) — `USING btree (code)`
- `permissions_pkey` (UNIQUE) — `USING btree (id)`

### `user_roles`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `user_id` | `uuid` | — |  |  |
| `role_id` | `uuid` | — |  |  |
| `scope_type` | `character varying(30)` | — | `'BRAND'::character varying` |  |
| `scope_id` | `uuid` | có |  | Id địa điểm hoặc máy khi scope_type yêu cầu (FR-AUTH-12). NULL với scope PLATFORM/BRAND. |
| `assigned_by` | `uuid` | có |  |  |
| `assigned_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_user_role_scope_type` — `CHECK (((scope_type)::text = ANY ((ARRAY['PLATFORM'::character varying, 'BRAND'::character varying, 'LOCATION'::character varying, 'MACHINE'::character varying])::text[])))`

**Khóa ngoại**

- `user_roles_assigned_by_fkey` — `FOREIGN KEY (assigned_by) REFERENCES users(id)`
- `user_roles_role_id_fkey` — `FOREIGN KEY (role_id) REFERENCES roles(id)`
- `user_roles_user_id_fkey` — `FOREIGN KEY (user_id) REFERENCES users(id)`

**Index**

- `uq_user_role_scope` (UNIQUE) — `USING btree (user_id, role_id, scope_type, COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid))`
- `user_roles_pkey` (UNIQUE) — `USING btree (id)`

### `role_permissions`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `role_id` | `uuid` | — |  |  |
| `permission_id` | `uuid` | — |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |

**Khóa ngoại**

- `role_permissions_permission_id_fkey` — `FOREIGN KEY (permission_id) REFERENCES permissions(id)`
- `role_permissions_role_id_fkey` — `FOREIGN KEY (role_id) REFERENCES roles(id)`

**Index**

- `role_permissions_pkey` (UNIQUE) — `USING btree (role_id, permission_id)`

### `refresh_sessions`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `user_id` | `uuid` | — |  |  |
| `token_hash` | `text` | — |  | Chỉ lưu băm của refresh token, không lưu token gốc (NFR-SEC-05). TTL: REFRESH_TOKEN_TTL_DAYS. |
| `ip_address` | `inet` | có |  |  |
| `user_agent` | `text` | có |  |  |
| `expires_at` | `timestamp with time zone` | — |  |  |
| `revoked_at` | `timestamp with time zone` | có |  |  |
| `last_used_at` | `timestamp with time zone` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |

**Khóa ngoại**

- `refresh_sessions_user_id_fkey` — `FOREIGN KEY (user_id) REFERENCES users(id)`

**Index**

- `idx_refresh_sessions_user_expiry` — `USING btree (user_id, expires_at)`
- `refresh_sessions_pkey` (UNIQUE) — `USING btree (id)`
- `refresh_sessions_token_hash_key` (UNIQUE) — `USING btree (token_hash)`

### `email_verifications`

Xác minh email của tài khoản Brand Admin tự đăng ký (FR-USR-07, ADR-0013). Không có dòng = tài khoản do Super Admin tạo, không cần xác minh. Có dòng, verified_at NULL = chưa xác minh.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `user_id` | `uuid` | — |  |  |
| `email` | `citext` | — |  | Địa chỉ đã gửi mã — đổi email thì phải xác minh lại địa chỉ mới. |
| `token_hash` | `character(64)` | có |  | SHA-256 (hex) của token liên kết cũ (legacy trước ADR-0040). NULL với bản ghi chỉ dùng mã 6 số. |
| `expires_at` | `timestamp with time zone` | có |  | Thời điểm hết hạn của token liên kết cũ (legacy trước ADR-0040). NULL với bản ghi chỉ dùng mã 6 số. |
| `verified_at` | `timestamp with time zone` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `code_hash` | `character(64)` | có |  | SHA-256 (hex) của `${id}:${code}` cho mã 6 số gửi qua email (ADR-0040). NULL = không có mã hiệu lực. |
| `code_expires_at` | `timestamp with time zone` | có |  | Thời điểm hết hạn của mã 6 số (EMAIL_VERIFICATION_CODE_TTL_MIN phút). NULL cùng lúc với code_hash. |
| `code_failed_attempts` | `smallint` | — | `0` | Số lần nhập sai mã 6 số liên tiếp; đạt EMAIL_VERIFICATION_CODE_MAX_ATTEMPTS thì hủy mã (code_hash = NULL). |
| `last_sent_at` | `timestamp with time zone` | — | `now()` | Thời điểm gửi mã xác minh gần nhất — dùng kiểm tra cooldown EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC. |

**Ràng buộc kiểm tra**

- `chk_email_verification_code` — `CHECK (((code_hash IS NULL) = (code_expires_at IS NULL)))`
- `chk_email_verification_code_attempts` — `CHECK ((code_failed_attempts >= 0))`
- `chk_email_verification_expiry` — `CHECK (((expires_at IS NULL) OR (expires_at > created_at)))`

**Khóa ngoại**

- `email_verifications_user_id_fkey` — `FOREIGN KEY (user_id) REFERENCES users(id)`

**Index**

- `email_verifications_pkey` (UNIQUE) — `USING btree (id)`
- `uq_email_verification_token` (UNIQUE) — `USING btree (token_hash)`
- `uq_email_verification_user` (UNIQUE) — `USING btree (user_id)`

### `password_reset_tokens`

Mã đặt lại mật khẩu gửi qua email (FR-AUTH-13, ADR-0030). Mỗi tài khoản một dòng: yêu cầu mới thay mã cũ. used_at khác NULL = mã đã dùng.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `user_id` | `uuid` | — |  |  |
| `token_hash` | `character(64)` | — |  | SHA-256 (hex) của mã gửi trong email. Không lưu mã gốc (NFR-SEC-05). |
| `expires_at` | `timestamp with time zone` | — |  |  |
| `used_at` | `timestamp with time zone` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_password_reset_expiry` — `CHECK ((expires_at > created_at))`

**Khóa ngoại**

- `password_reset_tokens_user_id_fkey` — `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`

**Index**

- `password_reset_tokens_pkey` (UNIQUE) — `USING btree (id)`
- `uq_password_reset_token` (UNIQUE) — `USING btree (token_hash)`
- `uq_password_reset_user` (UNIQUE) — `USING btree (user_id)`

### `brand_complaints`

Phiếu khiếu nại Brand Admin gửi nền tảng về slot, máy, kho, đơn, chi trả hay tài khoản (ADR-0039, FR-BND-12). OPEN = chờ nền tảng, ANSWERED = chờ thương hiệu, CLOSED = kết thúc, không mở lại. Khiếu nại số liệu kỳ chi trả đã chốt vẫn đi theo brand_payouts.dispute_* (FR-SLT-54).

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `complaint_number` | `bigint` | — |  | Số phiếu hiển thị (#123), tăng dần trên toàn nền tảng. |
| `brand_id` | `uuid` | — |  |  |
| `created_by` | `uuid` | — |  |  |
| `category` | `brand_complaint_category` | — |  |  |
| `subject` | `character varying(200)` | — |  |  |
| `reference_text` | `character varying(100)` | có |  | Mã hóa đơn, đơn hàng, lô hay số phiếu cũ do thương hiệu tự ghi để nền tảng tra cứu; không phải khóa ngoại. |
| `status` | `brand_complaint_status` | — | `'OPEN'::brand_complaint_status` |  |
| `last_message_at` | `timestamp with time zone` | — |  | Thời điểm tin nhắn mới nhất — dùng để sắp danh sách phiếu. |
| `closed_at` | `timestamp with time zone` | có |  |  |
| `closed_by` | `uuid` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_brand_complaint_closed` — `CHECK ((((status = 'CLOSED'::brand_complaint_status) = (closed_at IS NOT NULL)) AND ((status = 'CLOSED'::brand_complaint_status) = (closed_by IS NOT NULL))))`
- `chk_brand_complaint_subject_not_blank` — `CHECK ((btrim((subject)::text) <> ''::text))`

**Khóa ngoại**

- `brand_complaints_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `brand_complaints_closed_by_fkey` — `FOREIGN KEY (closed_by) REFERENCES users(id)`
- `brand_complaints_created_by_fkey` — `FOREIGN KEY (created_by) REFERENCES users(id)`

**Index**

- `brand_complaints_pkey` (UNIQUE) — `USING btree (id)`
- `idx_brand_complaints_brand` — `USING btree (brand_id, status, last_message_at DESC)`
- `idx_brand_complaints_status` — `USING btree (status, last_message_at DESC)`
- `uq_brand_complaint_number` (UNIQUE) — `USING btree (complaint_number)`

### `brand_complaint_messages`

Tin nhắn trên phiếu khiếu nại của thương hiệu (FR-BND-13). Chỉ thêm, không sửa hay xóa; tin đầu tiên là nội dung thương hiệu mô tả khi mở phiếu.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `complaint_id` | `uuid` | — |  |  |
| `author_user_id` | `uuid` | — |  |  |
| `author_side` | `brand_complaint_author_side` | — |  | Bên gửi, ghi lúc tạo theo phạm vi người gửi: BRAND (tài khoản thuộc thương hiệu) hoặc PLATFORM. |
| `body` | `text` | — |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_brand_complaint_message_length` — `CHECK (((char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 4000)))`

**Khóa ngoại**

- `brand_complaint_messages_author_user_id_fkey` — `FOREIGN KEY (author_user_id) REFERENCES users(id)`
- `brand_complaint_messages_complaint_id_fkey` — `FOREIGN KEY (complaint_id) REFERENCES brand_complaints(id)`

**Index**

- `brand_complaint_messages_pkey` (UNIQUE) — `USING btree (id)`
- `idx_brand_complaint_messages_complaint` — `USING btree (complaint_id, created_at)`

## Nhóm Catalog và Machines

Địa điểm, máy, slot, danh mục sản phẩm, gói thuê và hóa đơn thuê slot. `machines` KHÔNG có `brand_id` — đường duy nhất nối thương hiệu với máy là `slot_rentals` (BR-003, BR-012). Một lần thanh toán có thể gồm nhiều hóa đơn, gom bằng `rental_checkouts` (ADR-0008).

### `locations`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `code` | `character varying(50)` | — |  |  |
| `name` | `character varying(200)` | — |  |  |
| `address` | `text` | có |  |  |
| `timezone` | `character varying(50)` | — | `'Asia/Ho_Chi_Minh'::character varying` |  |
| `status` | `character varying(30)` | — | `'ACTIVE'::character varying` |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `latitude` | `numeric(9,6)` | có |  | Vĩ độ để hiện trên bản đồ slot trống (FR-SLT-62). NULL cùng longitude = chưa có tọa độ. |
| `longitude` | `numeric(9,6)` | có |  |  |

**Ràng buộc kiểm tra**

- `chk_location_coordinates` — `CHECK ((((latitude IS NULL) = (longitude IS NULL)) AND ((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)) AND ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric))))`

**Index**

- `locations_code_key` (UNIQUE) — `USING btree (code)`
- `locations_pkey` (UNIQUE) — `USING btree (id)`

### `fragrance_products`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  |  |
| `sku` | `character varying(100)` | — |  |  |
| `name` | `character varying(200)` | — |  |  |
| `description` | `text` | có |  |  |
| `fragrance_notes` | `jsonb` | có |  |  |
| `image_url` | `text` | có |  |  |
| `product_url` | `text` | có |  |  |
| `default_price` | `numeric(19,4)` | — |  | Giá gợi ý mỗi lượt xịt, dùng làm gợi ý khi Brand Admin đặt giá slot (FR-PRD-04). Giá thực tế nằm ở slot_rentals.price_per_spray. |
| `currency` | `character(3)` | — | `'VND'::bpchar` |  |
| `full_bottle_retail_price` | `numeric(19,4)` | có |  | Giá bán lẻ một chai đầy, dùng tính phí lưu kho thời gian ân hạn (FR-PRD-05, FR-EXP-10). |
| `full_bottle_volume_ml` | `numeric(14,4)` | có |  |  |
| `status` | `character varying(30)` | — | `'ACTIVE'::character varying` |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `deleted_at` | `timestamp with time zone` | có |  |  |
| `allergen_codes` | `text[]` | — | `'{}'::text[]` | Mã chất dễ gây dị ứng do thương hiệu chọn, thuộc enum AllergenCode của openapi.yaml (API kiểm). Cùng other_allergens rỗng nghĩa là CHƯA KHAI, không phải là không có chất gây dị ứng (FR-PRD-07, ADR-0037). |
| `other_allergens` | `character varying(500)` | có |  | Chất dễ gây dị ứng khác ngoài danh sách, thương hiệu tự nhập. Không lưu chuỗi rỗng (ADR-0037). |

**Ràng buộc kiểm tra**

- `chk_product_price_nonnegative` — `CHECK ((default_price >= (0)::numeric))`
- `chk_product_retail_price_nonnegative` — `CHECK (((full_bottle_retail_price IS NULL) OR (full_bottle_retail_price >= (0)::numeric)))`
- `chk_product_volume_nonnegative` — `CHECK (((full_bottle_volume_ml IS NULL) OR (full_bottle_volume_ml >= (0)::numeric)))`

**Khóa ngoại**

- `fragrance_products_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`

**Index**

- `fragrance_products_pkey` (UNIQUE) — `USING btree (id)`
- `uq_product_id_brand` (UNIQUE) — `USING btree (id, brand_id)`
- `uq_products_brand_sku` (UNIQUE) — `USING btree (brand_id, sku)`

### `machines`

Máy thuộc nền tảng, KHÔNG có brand_id. Một máy chứa slot của nhiều thương hiệu; quan hệ thương hiệu ↔ máy đi qua slot_rentals (BR-003, BR-012, spec/PROJECT.md §3).

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `location_id` | `uuid` | — |  |  |
| `serial_number` | `character varying(100)` | — |  |  |
| `display_name` | `character varying(200)` | — |  |  |
| `status` | `machine_connection_status` | — | `'OFFLINE'::machine_connection_status` | Trục kết nối, suy ra từ heartbeat (FR-MCH-08, FR-IOT-01..03). Độc lập với operating_mode. |
| `operating_mode` | `machine_operating_mode` | — | `'NORMAL'::machine_operating_mode` | Trục chế độ, do người vận hành đặt (FR-MCH-09, FR-MNT-05/12). Độc lập với status. DRAINING (ADR-0015): đã yêu cầu bảo trì, không nhận đơn mới nhưng phục vụ nốt đơn đã trả tiền, rồi tự sang MAINTENANCE; chỉ tồn tại ở backend — thiết bị vẫn nhận chế độ NORMAL. |
| `last_seen_at` | `timestamp with time zone` | có |  |  |
| `firmware_version` | `character varying(100)` | có |  |  |
| `configuration_version` | `integer` | — | `1` |  |
| `simulator_enabled` | `boolean` | — | `false` |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `camera_label` | `character varying(100)` | có |  | Nhãn camera an ninh quay máy này (ADR-0032, FR-MCH-20) — để người đi lấy hình biết tua đầu ghi nào. |
| `operations_staff_id` | `uuid` | có |  | Nhân viên vận hành phụ trách máy (ADR-0066 mục 1): tự nhận phiếu bảo trì, cảnh báo (trừ cảnh báo hàng), khiếu nại hoàn tiền và yêu cầu trích camera của máy. Cũng là người nhận phiếu kiểm tra định kỳ (ADR-0036). |
| `periodic_maintenance_interval_days` | `integer` | — | `30` |  |
| `next_periodic_maintenance_at` | `timestamp with time zone` | — | `(now() + '30 days'::interval)` | Mốc kiểm tra định kỳ tiếp theo, bắt buộc với mọi máy (FR-MNT-18). |
| `last_periodic_maintenance_at` | `timestamp with time zone` | có |  |  |
| `last_periodic_reminder_for` | `timestamp with time zone` | có |  | Mốc kiểm tra đã nhắc gần nhất — mỗi mốc chỉ nhắc một lần trước hạn (FR-MNT-19). |
| `maintenance_ticket_id` | `uuid` | có |  | Phiếu đã đưa máy từ NORMAL vào bảo trì (ADR-0037 mục 1.1). NULL khi máy vào bảo trì theo đường khác hoặc đã về NORMAL. Chỉ phiếu này đạt PASS mới tự đưa máy về NORMAL. |
| `outage_tracked_since` | `timestamp with time zone` | — | `now()` | Chỉ tính lần ngừng bán bắt đầu sau mốc này (FR-SLT-57, ADR-0037 mục 5). Không sửa. |
| `decommissioned_at` | `timestamp with time zone` | có |  | Lúc báo gỡ máy (FR-SLT-59). Không hủy được; slot của máy không cho thuê, gia hạn hay lắp chai. |
| `decommission_reason` | `character varying(30)` | có |  |  |
| `last_uptime_sec` | `bigint` | có |  |  |
| `inventory_staff_id` | `uuid` | có |  | Nhân viên kho phụ trách máy (ADR-0066 mục 1): tự nhận cảnh báo LOW_STOCK, SLOT_EMPTY của máy. |

**Ràng buộc kiểm tra**

- `chk_machine_decommission` — `CHECK (((decommissioned_at IS NULL) = (decommission_reason IS NULL)))`
- `chk_machine_decommission_reason` — `CHECK (((decommission_reason)::text = ANY ((ARRAY['MACHINE_REMOVED'::character varying, 'LOCATION_CLOSED'::character varying])::text[])))`
- `chk_machine_decommissioned_not_normal` — `CHECK (((decommissioned_at IS NULL) OR (operating_mode <> 'NORMAL'::machine_operating_mode)))`

**Khóa ngoại**

- `fk_machines_maintenance_ticket` — `FOREIGN KEY (maintenance_ticket_id) REFERENCES maintenance_tickets(id)`
- `machines_inventory_staff_id_fkey` — `FOREIGN KEY (inventory_staff_id) REFERENCES users(id)`
- `machines_location_id_fkey` — `FOREIGN KEY (location_id) REFERENCES locations(id)`
- `machines_operations_staff_id_fkey` — `FOREIGN KEY (operations_staff_id) REFERENCES users(id)`

**Index**

- `idx_machines_last_seen` — `USING btree (last_seen_at)`
- `idx_machines_location_status` — `USING btree (location_id, status)`
- `idx_machines_periodic_due` — `USING btree (next_periodic_maintenance_at)`
- `machines_pkey` (UNIQUE) — `USING btree (id)`
- `machines_serial_number_key` (UNIQUE) — `USING btree (serial_number)`

### `machine_slots`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `machine_id` | `uuid` | — |  |  |
| `slot_number` | `integer` | — |  |  |
| `active_bottle_id` | `uuid` | có |  | Chai đang lắp ở slot. Một slot tối đa một chai do chính cardinality của cột; chiều ngược lại (một chai không lắp ở hai slot) do uq_slot_active_bottle chặn (FR-MCH-07, ADR-0002). |
| `calibrated_dosage_ml` | `numeric(10,4)` | có |  |  |
| `low_stock_threshold_ml` | `numeric(14,4)` | có |  |  |
| `estimated_remaining_ml` | `numeric(14,4)` | — | `0` |  |
| `estimated_remaining_sprays` | `integer` | — | `0` |  |
| `status` | `slot_status` | — | `'DISABLED'::slot_status` |  |
| `version` | `integer` | — | `1` | Optimistic locking cho thao tác đồng thời trên slot. |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `monthly_rent_price` | `numeric(19,4)` | có |  | Giá thuê niêm yết mỗi tháng (FR-SLT-32). NULL = slot chưa mở cho thuê, không hiện trong danh sách slot trống (FR-SLT-19). |
| `grace_fee_per_day` | `numeric(19,4)` | — | `0` | Phí lưu kho mỗi ngày khi hóa đơn ở GRACE, Platform Super Admin đặt (FR-SLT-32, FR-EXP-11). |
| `actuator_run_ms` | `integer` | có |  | ADR-0045: thời gian bơm theo ms; NULL dùng mặc định trên bo (100 ms), giá trị riêng từ 1 đến 3499 ms. |
| `admin_enabled` | `boolean` | — | `true` | Công tắc bật/tắt thủ công, độc lập trạng thái còn hàng và hợp đồng. Tắt thì không chào thuê hoặc bán. |
| `bottle_check_required_at` | `timestamp with time zone` | có |  | Lúc máy báo bình bị rút khỏi slot đang có chai mà không có phiếu nạp mở (FR-MCH-21, ADR-0062). Khác NULL thì slot không nhận đơn mới. Gỡ khi đóng phiếu nạp của slot, hoặc khi nhân sự nền tảng nhập lại mã tem của chai đang lắp lúc công tắc không báo ABSENT. |
| `last_bottle_presence` | `character varying(10)` | có |  | Trạng thái chắc chắn gần nhất của công tắc bình (PRESENT/ABSENT), để nhận ra lúc đổi (ADR-0066 mục 3). NULL khi máy chưa từng báo chắc chắn. |

**Ràng buộc kiểm tra**

- `chk_slot_actuator_run_ms` — `CHECK (((actuator_run_ms > 0) AND (actuator_run_ms < 3500)))`
- `chk_slot_grace_fee_nonnegative` — `CHECK ((grace_fee_per_day >= (0)::numeric))`
- `chk_slot_last_bottle_presence` — `CHECK (((last_bottle_presence IS NULL) OR ((last_bottle_presence)::text = ANY ((ARRAY['PRESENT'::character varying, 'ABSENT'::character varying])::text[]))))`
- `chk_slot_number_positive` — `CHECK ((slot_number > 0))`
- `chk_slot_remaining_ml_nonnegative` — `CHECK ((estimated_remaining_ml >= (0)::numeric))`
- `chk_slot_remaining_sprays_nonnegative` — `CHECK ((estimated_remaining_sprays >= 0))`
- `chk_slot_rent_price_nonnegative` — `CHECK (((monthly_rent_price IS NULL) OR (monthly_rent_price >= (0)::numeric)))`

**Khóa ngoại**

- `fk_slot_active_bottle` — `FOREIGN KEY (active_bottle_id) REFERENCES bottles(id)`
- `machine_slots_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id)`

**Index**

- `idx_slots_machine_status` — `USING btree (machine_id, status)`
- `machine_slots_pkey` (UNIQUE) — `USING btree (id)`
- `uq_slot_active_bottle` (UNIQUE) — `USING btree (active_bottle_id) WHERE (active_bottle_id IS NOT NULL)`
- `uq_slot_machine_number` (UNIQUE) — `USING btree (machine_id, slot_number)`

### `machine_status_histories`

Một hàng cho mỗi lần chuyển. Thay đổi kết nối (FR-MCH-08, FR-IOT-02/03) điền cặp *_connection_status và để trống cặp *_operating_mode; thay đổi chế độ (FR-MCH-09, FR-MNT-05/12) làm ngược lại (FR-MCH-13).

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `machine_id` | `uuid` | — |  |  |
| `from_connection_status` | `machine_connection_status` | có |  |  |
| `to_connection_status` | `machine_connection_status` | có |  |  |
| `from_operating_mode` | `machine_operating_mode` | có |  |  |
| `to_operating_mode` | `machine_operating_mode` | có |  |  |
| `reason` | `text` | có |  |  |
| `source` | `character varying(30)` | — |  |  |
| `changed_by` | `uuid` | có |  |  |
| `occurred_at` | `timestamp with time zone` | — | `now()` |  |

**Khóa ngoại**

- `machine_status_histories_changed_by_fkey` — `FOREIGN KEY (changed_by) REFERENCES users(id)`
- `machine_status_histories_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id)`

**Index**

- `idx_machine_status_hist` — `USING btree (machine_id, occurred_at)`
- `machine_status_histories_pkey` (UNIQUE) — `USING btree (id)`

### `slot_rental_requests`

DEPRECATED (ADR-0006): luồng Brand Admin gửi yêu cầu thuê, Super Admin duyệt (FR-SLT-20 ÷ 26) đã bãi bỏ. Không ghi thêm bản ghi mới. Giữ bảng vì xóa là thay đổi phá hủy.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `slot_id` | `uuid` | — |  |  |
| `brand_id` | `uuid` | — |  |  |
| `requested_by` | `uuid` | — |  |  |
| `desired_starts_at` | `timestamp with time zone` | — |  |  |
| `desired_ends_at` | `timestamp with time zone` | — |  |  |
| `status` | `slot_rental_request_status` | — | `'REQUESTED'::slot_rental_request_status` |  |
| `reviewed_by` | `uuid` | có |  |  |
| `reviewed_at` | `timestamp with time zone` | có |  |  |
| `rejection_reason` | `text` | có |  |  |
| `resulting_rental_id` | `uuid` | có |  | DEPRECATED (ADR-0006). Trước đây: đặt khi yêu cầu được duyệt và hóa đơn DRAFT được tạo tự động. |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_request_period` — `CHECK ((desired_ends_at > desired_starts_at))`

**Khóa ngoại**

- `fk_request_resulting_rental` — `FOREIGN KEY (resulting_rental_id) REFERENCES slot_rentals(id)`
- `slot_rental_requests_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `slot_rental_requests_requested_by_fkey` — `FOREIGN KEY (requested_by) REFERENCES users(id)`
- `slot_rental_requests_reviewed_by_fkey` — `FOREIGN KEY (reviewed_by) REFERENCES users(id)`
- `slot_rental_requests_slot_id_fkey` — `FOREIGN KEY (slot_id) REFERENCES machine_slots(id)`

**Index**

- `idx_rental_requests_brand` — `USING btree (brand_id, status, created_at)`
- `idx_rental_requests_slot` — `USING btree (slot_id, status)`
- `slot_rental_requests_pkey` (UNIQUE) — `USING btree (id)`
- `uq_slot_rental_request_open` (UNIQUE) — `USING btree (slot_id) WHERE (status = ANY (ARRAY['REQUESTED'::slot_rental_request_status, 'APPROVED'::slot_rental_request_status]))`

### `rental_packages`

Gói thuê niêm yết: thời hạn theo tháng và tỷ lệ ưu đãi (FR-SLT-30, ADR-0006). Ngừng mở bán bằng is_active = false; hóa đơn đã mua không bị ảnh hưởng vì giá đã được chụp (FR-SLT-33).

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `name` | `character varying(100)` | — |  |  |
| `duration_months` | `smallint` | — |  |  |
| `discount_percent` | `numeric(5,2)` | — | `0` |  |
| `is_active` | `boolean` | — | `true` |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_package_discount_percent` — `CHECK (((discount_percent >= (0)::numeric) AND (discount_percent <= (100)::numeric)))`
- `chk_package_duration_positive` — `CHECK ((duration_months > 0))`

**Index**

- `rental_packages_pkey` (UNIQUE) — `USING btree (id)`
- `uq_rental_package_name` (UNIQUE) — `USING btree (name)`

### `storage_plans`

Gói bảo quản — bảo hiểm hàng hóa (FR-SLT-31, ADR-0006). Mỗi hóa đơn bắt buộc chọn đúng một gói. Domain service phải giữ ít nhất một gói is_active = true (FR-SLT-31 AC3).

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `name` | `character varying(100)` | — |  |  |
| `description` | `text` | có |  |  |
| `monthly_price` | `numeric(19,4)` | — |  |  |
| `currency` | `character(3)` | — | `'VND'::bpchar` |  |
| `coverage_percent` | `numeric(5,2)` | — |  | Tỷ lệ bồi thường tính trên giá bán lẻ chai (fragrance_products.full_bottle_retail_price). |
| `coverage_cap` | `numeric(19,4)` | — |  | Hạn mức bồi thường tối đa cộng dồn cho MỘT hóa đơn. |
| `is_active` | `boolean` | — | `true` |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_storage_plan_cap_nonnegative` — `CHECK ((coverage_cap >= (0)::numeric))`
- `chk_storage_plan_coverage_percent` — `CHECK (((coverage_percent >= (0)::numeric) AND (coverage_percent <= (100)::numeric)))`
- `chk_storage_plan_price_nonnegative` — `CHECK ((monthly_price >= (0)::numeric))`

**Index**

- `storage_plans_pkey` (UNIQUE) — `USING btree (id)`
- `uq_storage_plan_name` (UNIQUE) — `USING btree (name)`

### `rental_checkouts`

Phiên thanh toán thuê slot (ADR-0008): một lần Brand Admin chọn một hoặc nhiều slot rồi trả tiền một lần. Mỗi slot vẫn là một hóa đơn (slot_rentals) có số hóa đơn, ảnh chụp giá và vòng đời riêng; phiên chỉ gom giữ chỗ, tổng tiền và thanh toán. Trạng thái suy ra từ paid_at và cancelled_at: cả hai NULL = chờ thanh toán.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  |  |
| `currency` | `character(3)` | — | `'VND'::bpchar` |  |
| `total_amount` | `numeric(19,4)` | — |  | Tổng total_amount của mọi hóa đơn trong phiên (FR-SLT-36), chỉ ghi một lần lúc tạo. Số tiền webhook đối chiếu (FR-SLT-38). trg_rental_checkouts_consistency kiểm lúc COMMIT. |
| `hold_expires_at` | `timestamp with time zone` | — |  | Hết giờ giữ chỗ cho MỌI slot trong phiên: lúc tạo + RENTAL_CHECKOUT_HOLD_MIN (FR-SLT-35). Quá mốc mà paid_at NULL thì phiên và mọi hóa đơn của nó chuyển CANCELLED (FR-SLT-39). |
| `paid_at` | `timestamp with time zone` | có |  | Thời điểm thanh toán được xác nhận (FR-SLT-38). Cùng transaction: mọi hóa đơn của phiên nhận paid_at và mỗi hóa đơn một số hóa đơn riêng. |
| `cancelled_at` | `timestamp with time zone` | có |  | Hết giờ giữ chỗ mà chưa thanh toán (FR-SLT-39). Cùng transaction: mọi hóa đơn của phiên → CANCELLED và payment PENDING của phiên → EXPIRED. |
| `created_by` | `uuid` | — |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `agreement_version_id` | `uuid` | có |  | Hợp đồng khung hiện hành lúc tạo phiên — thương hiệu phải đã đồng ý phiên bản này (AGREEMENT_NOT_ACCEPTED). Phụ lục của phiên là phụ lục của phiên bản này. NULL với phiên tạo trước ADR-0013. |

**Ràng buộc kiểm tra**

- `chk_checkout_amount_nonnegative` — `CHECK ((total_amount >= (0)::numeric))`
- `chk_checkout_paid_or_cancelled` — `CHECK (((paid_at IS NULL) OR (cancelled_at IS NULL)))`

**Khóa ngoại**

- `rental_checkouts_agreement_version_id_fkey` — `FOREIGN KEY (agreement_version_id) REFERENCES agreement_versions(id)`
- `rental_checkouts_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `rental_checkouts_created_by_fkey` — `FOREIGN KEY (created_by) REFERENCES users(id)`

**Index**

- `idx_checkouts_brand` — `USING btree (brand_id, created_at)`
- `idx_checkouts_unpaid_hold` — `USING btree (hold_expires_at) WHERE ((paid_at IS NULL) AND (cancelled_at IS NULL))`
- `rental_checkouts_pkey` (UNIQUE) — `USING btree (id)`
- `uq_checkout_id_brand` (UNIQUE) — `USING btree (id, brand_id)`

### `slot_rentals`

Hóa đơn thuê slot: một lần thương hiệu mua gói thuê một slot (ADR-0006). Một hóa đơn ứng với đúng một slot; thương hiệu thuê 3 slot có 3 hóa đơn độc lập (BR-009), có thể thanh toán chung trong một phiên (rental_checkouts, ADR-0008). Đây là đường duy nhất nối thương hiệu với máy.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `slot_id` | `uuid` | — |  |  |
| `brand_id` | `uuid` | — |  |  |
| `fragrance_product_id` | `uuid` | có |  | Nullable ở tầng CSDL CHỈ để phục vụ cửa sổ giữa lúc thanh toán (FR-SLT-38) và lúc Brand Admin cấu hình slot (FR-SLT-27). Domain service phải chặn tạo đơn khi cột này NULL (FR-SLT-29). Xem §13. |
| `product_assigned_at` | `timestamp with time zone` | có |  |  |
| `request_id` | `uuid` | có |  | DEPRECATED (ADR-0006): luồng yêu cầu thuê và duyệt tay đã bãi bỏ. Hóa đơn mới để NULL. |
| `previous_rental_id` | `uuid` | có |  | Hóa đơn liền trước khi đây là hóa đơn gia hạn (FR-SLT-12). |
| `status` | `slot_rental_status` | — | `'DRAFT'::slot_rental_status` |  |
| `starts_at` | `timestamp with time zone` | — |  | Hóa đơn DRAFT: mốc TẠM để excl_slot_rental_overlap giữ được slot. Ghi đè bằng thời điểm thật khi kích hoạt — lắp chai đầu tiên (FR-SLT-24), quá RENTAL_MAX_STOCKING_DAYS (FR-SLT-42), hoặc nối tiếp hóa đơn cũ (FR-SLT-12). |
| `ends_at` | `timestamp with time zone` | — |  | Hóa đơn DRAFT: mốc TẠM = starts_at + RENTAL_MAX_STOCKING_DAYS + số tháng (hóa đơn mới) hoặc starts_at + số tháng (hóa đơn gia hạn). Khi kích hoạt: starts_at + duration_months. |
| `grace_ends_at` | `timestamp with time zone` | có |  | Ngày kết thúc ân hạn do Platform Super Admin ấn định (FR-EXP-07). |
| `price_per_spray` | `numeric(19,4)` | có |  | Nullable từ ADR-0006: Brand Admin đặt giá ở bước cấu hình slot sau khi thanh toán (FR-SLT-08). Domain service phải chặn tạo đơn khi cột này NULL (FR-SLT-29). |
| `currency` | `character(3)` | — | `'VND'::bpchar` |  |
| `fixed_fee` | `numeric(19,4)` | — | `0` | DEPRECATED (ADR-0006): mô hình phí cố định theo kỳ đã bỏ. Giữ cột để không phá migration và test hiện có; hóa đơn mới để mặc định 0. |
| `revenue_share_percent` | `numeric(5,2)` | — | `0` | DEPRECATED (ADR-0006): không còn ăn chia doanh thu lượt xịt. Giữ cột để không phá migration và test hiện có; hóa đơn mới để mặc định 0. |
| `terminated_reason` | `text` | có |  |  |
| `created_by` | `uuid` | — |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `invoice_number` | `character varying(30)` | có |  | Số hóa đơn, cấp đúng lúc thanh toán thành công và duy nhất toàn hệ thống (FR-SLT-38). |
| `rental_package_id` | `uuid` | có |  | Gói thuê đã mua. NULL với hóa đơn tạo theo mô hình cũ trước ADR-0006. |
| `storage_plan_id` | `uuid` | có |  |  |
| `duration_months` | `smallint` | có |  |  |
| `monthly_rent_price` | `numeric(19,4)` | có |  | Ảnh chụp giá niêm yết của slot lúc tạo hóa đơn (FR-SLT-33). Cùng với duration_months, discount_percent, storage_* , rent_amount, storage_amount, total_amount: chỉ ghi một lần. |
| `discount_percent` | `numeric(5,2)` | có |  |  |
| `storage_monthly_price` | `numeric(19,4)` | có |  |  |
| `storage_coverage_percent` | `numeric(5,2)` | có |  |  |
| `storage_coverage_cap` | `numeric(19,4)` | có |  |  |
| `rent_amount` | `numeric(19,4)` | có |  |  |
| `storage_amount` | `numeric(19,4)` | có |  |  |
| `grace_fee_amount` | `numeric(19,4)` | — | `0` | Phí ân hạn chốt vào hóa đơn gia hạn (ADR-0058); phần đã thu qua kỳ chi trả không cộng lại. |
| `total_amount` | `numeric(19,4)` | có |  |  |
| `paid_at` | `timestamp with time zone` | có |  | Thời điểm thanh toán được xác nhận (FR-SLT-38) — ghi cùng lúc với rental_checkouts.paid_at của phiên. DRAFT + paid_at NULL = chờ thanh toán; DRAFT + paid_at khác NULL = chờ nạp hàng. |
| `cancelled_at` | `timestamp with time zone` | có |  |  |
| `checkout_id` | `uuid` | có |  | Phiên thanh toán sinh ra hóa đơn (ADR-0008). Bắt buộc với hóa đơn theo gói (chk_rental_package_snapshot_complete); NULL với hóa đơn mô hình cũ trước ADR-0006. |
| `non_renewal_requested_at` | `timestamp with time zone` | có |  | Brand Admin báo không gia hạn (FR-EXP-23): hóa đơn không vào GRACE, không tính phí ân hạn, giữ ACTIVE/EXPIRING tới khi Inventory Staff tháo chai (FR-EXP-25). Rút lại trước ends_at thì về NULL (FR-EXP-24). |
| `non_renewal_requested_by` | `uuid` | có |  |  |
| `return_method` | `bottle_return_method` | có |  | Cách nhận hàng trả về, chọn lúc báo không gia hạn (FR-EXP-23). |
| `swapped_from_slot_id` | `uuid` | có |  | Slot cũ khi hóa đơn đã đổi slot (FR-SLT-55). Khác NULL nghĩa là đã dùng lượt đổi duy nhất. |
| `swapped_at` | `timestamp with time zone` | có |  |  |
| `grace_fee_per_day` | `numeric(19,4)` | có |  | Ảnh chụp phí lưu kho mỗi ngày của slot lúc tạo hóa đơn (FR-SLT-33). Chỉ ghi một lần. NULL = hóa đơn tạo trước ADR-0037, không phát sinh phí. |

**Ràng buộc kiểm tra**

- `chk_rental_amounts_nonnegative` — `CHECK ((((monthly_rent_price IS NULL) OR (monthly_rent_price >= (0)::numeric)) AND ((storage_monthly_price IS NULL) OR (storage_monthly_price >= (0)::numeric)) AND ((storage_coverage_cap IS NULL) OR (storage_coverage_cap >= (0)::numeric)) AND ((rent_amount IS NULL) OR (rent_amount >= (0)::numeric)) AND ((storage_amount IS NULL) OR (storage_amount >= (0)::numeric)) AND (grace_fee_amount >= (0)::numeric) AND ((total_amount IS NULL) OR (total_amount >= (0)::numeric))))`
- `chk_rental_cancelled_at` — `CHECK ((((status)::text = 'CANCELLED'::text) = (cancelled_at IS NOT NULL)))`
- `chk_rental_cancelled_unpaid` — `CHECK ((((status)::text <> 'CANCELLED'::text) OR (paid_at IS NULL)))`
- `chk_rental_duration_positive` — `CHECK (((duration_months IS NULL) OR (duration_months > 0)))`
- `chk_rental_fee_nonnegative` — `CHECK ((fixed_fee >= (0)::numeric))`
- `chk_rental_grace_fee_per_day_nonnegative` — `CHECK ((grace_fee_per_day >= (0)::numeric))`
- `chk_rental_invoice_on_payment` — `CHECK (((paid_at IS NULL) = (invoice_number IS NULL)))`
- `chk_rental_non_renewal_fields` — `CHECK ((num_nulls(non_renewal_requested_at, non_renewal_requested_by, return_method) = ANY (ARRAY[0, 3])))`
- `chk_rental_package_snapshot_complete` — `CHECK (((rental_package_id IS NULL) OR (num_nulls(storage_plan_id, duration_months, monthly_rent_price, discount_percent, storage_monthly_price, storage_coverage_percent, storage_coverage_cap, rent_amount, storage_amount, total_amount, checkout_id) = 0)))`
- `chk_rental_percents` — `CHECK ((((discount_percent IS NULL) OR ((discount_percent >= (0)::numeric) AND (discount_percent <= (100)::numeric))) AND ((storage_coverage_percent IS NULL) OR ((storage_coverage_percent >= (0)::numeric) AND (storage_coverage_percent <= (100)::numeric)))))`
- `chk_rental_period` — `CHECK ((ends_at > starts_at))`
- `chk_rental_price_nonnegative` — `CHECK ((price_per_spray >= (0)::numeric))`
- `chk_rental_swap_fields` — `CHECK (((swapped_from_slot_id IS NULL) = (swapped_at IS NULL)))`
- `chk_rental_swap_other_slot` — `CHECK (((swapped_from_slot_id IS NULL) OR (swapped_from_slot_id <> slot_id)))`
- `chk_rental_total_amount` — `CHECK (((total_amount IS NULL) OR (total_amount = ((rent_amount + storage_amount) + grace_fee_amount))))`
- `chk_revenue_share_percent` — `CHECK (((revenue_share_percent >= (0)::numeric) AND (revenue_share_percent <= (100)::numeric)))`
- `excl_slot_rental_overlap` — `EXCLUDE USING gist (slot_id WITH =, tstzrange(starts_at, ends_at, '[)'::text) WITH &&) WHERE ((status = ANY (ARRAY['DRAFT'::slot_rental_status, 'ACTIVE'::slot_rental_status, 'EXPIRING'::slot_rental_status, 'GRACE'::slot_rental_status, 'LIQUIDATED'::slot_rental_status])))`

**Khóa ngoại**

- `fk_rental_checkout_same_brand` — `FOREIGN KEY (checkout_id, brand_id) REFERENCES rental_checkouts(id, brand_id)` — *ràng buộc cùng thương hiệu*
- `fk_rental_product_same_brand` — `FOREIGN KEY (fragrance_product_id, brand_id) REFERENCES fragrance_products(id, brand_id)` — *ràng buộc cùng thương hiệu*
- `slot_rentals_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `slot_rentals_created_by_fkey` — `FOREIGN KEY (created_by) REFERENCES users(id)`
- `slot_rentals_fragrance_product_id_fkey` — `FOREIGN KEY (fragrance_product_id) REFERENCES fragrance_products(id)`
- `slot_rentals_non_renewal_requested_by_fkey` — `FOREIGN KEY (non_renewal_requested_by) REFERENCES users(id)`
- `slot_rentals_previous_rental_id_fkey` — `FOREIGN KEY (previous_rental_id) REFERENCES slot_rentals(id)`
- `slot_rentals_rental_package_id_fkey` — `FOREIGN KEY (rental_package_id) REFERENCES rental_packages(id)`
- `slot_rentals_request_id_fkey` — `FOREIGN KEY (request_id) REFERENCES slot_rental_requests(id)`
- `slot_rentals_slot_id_fkey` — `FOREIGN KEY (slot_id) REFERENCES machine_slots(id)`
- `slot_rentals_storage_plan_id_fkey` — `FOREIGN KEY (storage_plan_id) REFERENCES storage_plans(id)`
- `slot_rentals_swapped_from_slot_id_fkey` — `FOREIGN KEY (swapped_from_slot_id) REFERENCES machine_slots(id)`

**Index**

- `excl_slot_rental_overlap` — `USING gist (slot_id, tstzrange(starts_at, ends_at, '[)'::text)) WHERE (status = ANY (ARRAY['DRAFT'::slot_rental_status, 'ACTIVE'::slot_rental_status, 'EXPIRING'::slot_rental_status, 'GRACE'::slot_rental_status, 'LIQUIDATED'::slot_rental_status]))`
- `idx_rentals_brand` — `USING btree (brand_id, status, starts_at)`
- `idx_rentals_checkout` — `USING btree (checkout_id) WHERE (checkout_id IS NOT NULL)`
- `idx_rentals_draft_awaiting_stock` — `USING btree (paid_at) WHERE ((status = 'DRAFT'::slot_rental_status) AND (paid_at IS NOT NULL))`
- `idx_rentals_product` — `USING btree (fragrance_product_id, status)`
- `idx_rentals_slot` — `USING btree (slot_id, starts_at, ends_at)`
- `slot_rentals_pkey` (UNIQUE) — `USING btree (id)`
- `uq_rental_id_brand` (UNIQUE) — `USING btree (id, brand_id)`
- `uq_rental_invoice_number` (UNIQUE) — `USING btree (invoice_number)`
- `uq_slot_active_rental` (UNIQUE) — `USING btree (slot_id) WHERE (status = ANY (ARRAY['ACTIVE'::slot_rental_status, 'EXPIRING'::slot_rental_status, 'GRACE'::slot_rental_status, 'LIQUIDATED'::slot_rental_status]))`

### `agreement_versions`

Hợp đồng khung do nền tảng soạn, giống nhau cho mọi thương hiệu (ADR-0013). Bản nháp sửa được; đã công bố (published_at) thì nội dung bất biến. Đổi điều khoản = công bố phiên bản mới.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `version` | `character varying(20)` | — |  |  |
| `title` | `character varying(200)` | — |  |  |
| `content` | `text` | — |  |  |
| `content_hash` | `character(64)` | — |  | SHA-256 (hex) của content — thứ được lưu lại trong agreement_acceptances làm bằng chứng. |
| `is_current` | `boolean` | — | `false` |  |
| `published_at` | `timestamp with time zone` | có |  |  |
| `created_by` | `uuid` | — |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_agreement_current_published` — `CHECK (((NOT is_current) OR (published_at IS NOT NULL)))`

**Khóa ngoại**

- `agreement_versions_created_by_fkey` — `FOREIGN KEY (created_by) REFERENCES users(id)`

**Index**

- `agreement_versions_pkey` (UNIQUE) — `USING btree (id)`
- `uq_agreement_version` (UNIQUE) — `USING btree (version)`
- `uq_agreement_version_current` (UNIQUE) — `USING btree (is_current) WHERE is_current`

### `agreement_acceptances`

Bằng chứng thương hiệu đồng ý hợp đồng khung (FRAMEWORK) hoặc phụ lục của một phiên thanh toán (ANNEX) — ADR-0013. Chỉ thêm mới: trigger và REVOKE như audit_logs.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  |  |
| `accepted_by` | `uuid` | — |  |  |
| `kind` | `agreement_kind` | — |  |  |
| `agreement_version_id` | `uuid` | — |  | FRAMEWORK: phiên bản được đồng ý. ANNEX: phiên bản hợp đồng khung mà phụ lục thuộc về (= rental_checkouts.agreement_version_id). |
| `rental_checkout_id` | `uuid` | có |  |  |
| `content_hash` | `character(64)` | — |  | SHA-256 (hex) của đúng văn bản người dùng đã thấy: nội dung hợp đồng khung, hoặc phụ lục sinh từ ảnh chụp giá của các hóa đơn trong phiên (FR-SLT-50). |
| `ip_address` | `inet` | — |  |  |
| `user_agent` | `text` | có |  |  |
| `accepted_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_acceptance_annex_has_checkout` — `CHECK (((kind = 'ANNEX'::agreement_kind) = (rental_checkout_id IS NOT NULL)))`

**Khóa ngoại**

- `agreement_acceptances_accepted_by_fkey` — `FOREIGN KEY (accepted_by) REFERENCES users(id)`
- `agreement_acceptances_agreement_version_id_fkey` — `FOREIGN KEY (agreement_version_id) REFERENCES agreement_versions(id)`
- `agreement_acceptances_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `fk_acceptance_checkout_same_brand` — `FOREIGN KEY (rental_checkout_id, brand_id) REFERENCES rental_checkouts(id, brand_id)` — *ràng buộc cùng thương hiệu*

**Index**

- `agreement_acceptances_pkey` (UNIQUE) — `USING btree (id)`
- `uq_acceptance_annex` (UNIQUE) — `USING btree (rental_checkout_id) WHERE (kind = 'ANNEX'::agreement_kind)`
- `uq_acceptance_framework` (UNIQUE) — `USING btree (brand_id, agreement_version_id) WHERE (kind = 'FRAMEWORK'::agreement_kind)`

### `brand_payouts`

Kỳ chi trả doanh thu lượt xịt hằng tháng cho một thương hiệu (ADR-0013): DRAFT → CONFIRMED → PAID. Tính đơn revenue_owner = BRAND ở DISPENSED hoặc FORFEITED; không trừ phí cổng hay khoản đã hoàn cho khách (FR-SLT-18).

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  |  |
| `period_month` | `date` | — |  | Ngày đầu tháng dương lịch của kỳ, theo giờ Việt Nam (Asia/Ho_Chi_Minh). |
| `status` | `brand_payout_status` | — | `'DRAFT'::brand_payout_status` |  |
| `currency` | `character(3)` | — | `'VND'::bpchar` |  |
| `order_count` | `integer` | — | `0` |  |
| `amount` | `numeric(19,4)` | — | `0` | Doanh thu trước khi trừ phí ân hạn; số thực nhận = amount - grace_fee_amount (ADR-0037). DRAFT: số cộng dồn tạm, tính lại mỗi lần cập nhật. Từ CONFIRMED trở đi: số đã khóa, không đổi. |
| `confirmed_at` | `timestamp with time zone` | có |  |  |
| `paid_at` | `timestamp with time zone` | có |  |  |
| `paid_by` | `uuid` | có |  |  |
| `transfer_reference` | `character varying(100)` | có |  | Mã giao dịch chuyển khoản Super Admin nhập khi chuyển PAID, sau khi xác thực lại (FR-SLT-53). |
| `dispute_note` | `text` | có |  | Khiếu nại số liệu của Brand Admin trên kỳ CONFIRMED (FR-SLT-54) — mỗi kỳ một khiếu nại. |
| `disputed_at` | `timestamp with time zone` | có |  |  |
| `disputed_by` | `uuid` | có |  |  |
| `dispute_response` | `text` | có |  |  |
| `dispute_resolved_at` | `timestamp with time zone` | có |  |  |
| `dispute_resolved_by` | `uuid` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `grace_fee_amount` | `numeric(19,4)` | — | `0` | Phí ân hạn đã trừ, bằng tổng brand_payout_grace_fees của kỳ. Ghi lúc chốt; kỳ DRAFT luôn 0. |

**Ràng buộc kiểm tra**

- `chk_payout_amounts_nonnegative` — `CHECK (((amount >= (0)::numeric) AND (order_count >= 0)))`
- `chk_payout_confirmed_at` — `CHECK (((status = 'DRAFT'::brand_payout_status) = (confirmed_at IS NULL)))`
- `chk_payout_dispute_fields` — `CHECK (((num_nulls(dispute_note, disputed_at, disputed_by) = ANY (ARRAY[0, 3])) AND (num_nulls(dispute_response, dispute_resolved_at, dispute_resolved_by) = ANY (ARRAY[0, 3]))))`
- `chk_payout_dispute_on_confirmed` — `CHECK (((disputed_at IS NULL) OR (status <> 'DRAFT'::brand_payout_status)))`
- `chk_payout_dispute_resolution_after_dispute` — `CHECK (((dispute_resolved_at IS NULL) OR (disputed_at IS NOT NULL)))`
- `chk_payout_grace_fee_amount` — `CHECK (((grace_fee_amount >= (0)::numeric) AND (grace_fee_amount <= amount)))`
- `chk_payout_paid` — `CHECK ((((status = 'PAID'::brand_payout_status) = (paid_at IS NOT NULL)) AND ((status <> 'PAID'::brand_payout_status) OR ((paid_by IS NOT NULL) AND (transfer_reference IS NOT NULL)))))`
- `chk_payout_paid_dispute_resolved` — `CHECK (((status <> 'PAID'::brand_payout_status) OR (disputed_at IS NULL) OR (dispute_resolved_at IS NOT NULL)))`
- `chk_payout_period_first_day` — `CHECK ((EXTRACT(day FROM period_month) = (1)::numeric))`

**Khóa ngoại**

- `brand_payouts_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `brand_payouts_dispute_resolved_by_fkey` — `FOREIGN KEY (dispute_resolved_by) REFERENCES users(id)`
- `brand_payouts_disputed_by_fkey` — `FOREIGN KEY (disputed_by) REFERENCES users(id)`
- `brand_payouts_paid_by_fkey` — `FOREIGN KEY (paid_by) REFERENCES users(id)`

**Index**

- `brand_payouts_pkey` (UNIQUE) — `USING btree (id)`
- `idx_brand_payouts_status` — `USING btree (status, period_month)`
- `uq_brand_payout_brand` (UNIQUE) — `USING btree (id, brand_id)`
- `uq_brand_payout_period` (UNIQUE) — `USING btree (brand_id, period_month)`

## Nhóm Inventory

Khai báo gửi hàng, lô nhập, chai, phiên nạp và điều chỉnh tồn kho. `refill_sessions` chính là phiếu nạp của FR-INV-29..31, không phải một bảng riêng.

### `brand_shipment_declarations`

Brand Admin khai báo lô hàng gửi đến kho nền tảng; Inventory Staff đối chiếu khi nhận (FR-INV-22 đến FR-INV-28). Lô sinh ra trỏ ngược về đây qua inventory_batches.source_declaration_id.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  |  |
| `fragrance_product_id` | `uuid` | — |  |  |
| `declared_quantity` | `integer` | — |  |  |
| `declared_bottle_volume_ml` | `numeric(14,4)` | — |  | Ảnh chụp dung tích sản phẩm (fragrance_products.full_bottle_volume_ml) lúc khai báo — dung tích sản phẩm sửa được sau đó (ADR-0038 mục 4). |
| `expected_ship_date` | `date` | có |  |  |
| `status` | `shipment_declaration_status` | — | `'DECLARED'::shipment_declaration_status` |  |
| `received_quantity` | `integer` | có |  |  |
| `discrepancy_notes` | `text` | có |  | Bắt buộc khi received_quantity khác declared_quantity, hoặc received_bottle_volume_ml khác declared_bottle_volume_ml (FR-INV-25, ADR-0038 mục 4). |
| `received_by` | `uuid` | có |  |  |
| `received_at` | `timestamp with time zone` | có |  |  |
| `declared_by` | `uuid` | — |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `received_bottle_volume_ml` | `numeric(14,4)` | có |  | Dung tích ghi trên nhãn chai kho thực nhận (ADR-0038 mục 4). Khác declared_bottle_volume_ml thì khai báo vào DISCREPANCY. Chai sinh lúc nhận lấy số này làm initial_volume_ml. NULL với phiếu chưa nhận, nhận 0 chai hoặc nhận trước ADR-0038. |
| `expiry_date` | `date` | có |  | Hạn sử dụng in trên chai, do thương hiệu khai (ADR-0048). Lúc tiếp nhận thành expires_at của lô và chai: hết ngày này theo giờ Việt Nam. NULL với khai báo tạo trước ADR-0048. |
| `discrepancy_evidence` | `jsonb` | — | `'[]'::jsonb` | Bằng chứng ảnh/video do kho tải khi đối soát (ADR-0055). Lệch số lượng phải có ít nhất một tệp; phiếu cũ giữ mảng rỗng. |
| `seal_codes` | `jsonb` | — | `'[]'::jsonb` | ADR-0061: mảng mã tem hệ thống sinh cho brand in và dán lên từng chai nền tảng. Không trả cho Inventory Staff (chỉ thấy trên chai vật lý). Khai báo trước ADR-0061 là mảng rỗng. |
| `declared_bottle_volumes_ml` | `jsonb` | — | `'[]'::jsonb` | ADR-0065: dung tích khai của từng chai, cùng thứ tự với seal_codes. Rỗng khi khai một dung tích chung (declared_bottle_volume_ml). Khác rỗng thì declared_bottle_volume_ml là dung tích lớn nhất trong mảng. |

**Ràng buộc kiểm tra**

- `chk_declared_quantity_positive` — `CHECK ((declared_quantity > 0))`
- `chk_received_bottle_volume_positive` — `CHECK (((received_bottle_volume_ml IS NULL) OR (received_bottle_volume_ml > (0)::numeric)))`
- `chk_shipment_bottle_volumes_array` — `CHECK ((jsonb_typeof(declared_bottle_volumes_ml) = 'array'::text))`
- `chk_shipment_bottle_volumes_match_seals` — `CHECK (((jsonb_array_length(declared_bottle_volumes_ml) = 0) OR (jsonb_array_length(declared_bottle_volumes_ml) = jsonb_array_length(seal_codes))))`
- `chk_shipment_discrepancy_evidence` — `CHECK (((jsonb_typeof(discrepancy_evidence) = 'array'::text) AND (jsonb_array_length(discrepancy_evidence) <= 3)))`
- `chk_shipment_seal_codes_array` — `CHECK ((jsonb_typeof(seal_codes) = 'array'::text))`

**Khóa ngoại**

- `brand_shipment_declarations_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `brand_shipment_declarations_declared_by_fkey` — `FOREIGN KEY (declared_by) REFERENCES users(id)`
- `brand_shipment_declarations_fragrance_product_id_fkey` — `FOREIGN KEY (fragrance_product_id) REFERENCES fragrance_products(id)`
- `brand_shipment_declarations_received_by_fkey` — `FOREIGN KEY (received_by) REFERENCES users(id)`
- `fk_shipment_product_same_brand` — `FOREIGN KEY (fragrance_product_id, brand_id) REFERENCES fragrance_products(id, brand_id)` — *ràng buộc cùng thương hiệu*

**Index**

- `brand_shipment_declarations_pkey` (UNIQUE) — `USING btree (id)`
- `idx_shipment_decl_brand` — `USING btree (brand_id, status, created_at)`

### `shipment_declaration_photos`

Ảnh lô hàng trước khi đóng gói và kiện hàng đã đóng gói của một khai báo gửi hàng (FR-INV-22, ADR-0024). Chỉ thêm/xóa khi khai báo còn DECLARED.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `declaration_id` | `uuid` | — |  |  |
| `kind` | `shipment_photo_kind` | — |  |  |
| `url` | `text` | — |  | URL tuyệt đối trên kho ảnh, khóa shipments/{declaration_id}-{hash}.webp (ADR-0024). |
| `uploaded_by` | `uuid` | — |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |

**Khóa ngoại**

- `shipment_declaration_photos_declaration_id_fkey` — `FOREIGN KEY (declaration_id) REFERENCES brand_shipment_declarations(id) ON DELETE CASCADE`
- `shipment_declaration_photos_uploaded_by_fkey` — `FOREIGN KEY (uploaded_by) REFERENCES users(id)`

**Index**

- `idx_shipment_photo_declaration` — `USING btree (declaration_id, kind, created_at)`
- `shipment_declaration_photos_pkey` (UNIQUE) — `USING btree (id)`

### `inventory_batches`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  |  |
| `fragrance_product_id` | `uuid` | — |  |  |
| `source_declaration_id` | `uuid` | có |  | Đặt khi lô được tạo tự động từ khai báo gửi hàng đã nhận (FR-INV-26); NULL với lô nhập thủ công. |
| `batch_number` | `character varying(100)` | — |  |  |
| `received_at` | `timestamp with time zone` | — |  |  |
| `expires_at` | `timestamp with time zone` | có |  |  |
| `quantity_received` | `integer` | — |  |  |
| `supplier_info` | `jsonb` | có |  |  |
| `created_by` | `uuid` | — |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `authenticity_status` | `batch_authenticity_status` | — | `'NOT_SUBMITTED'::batch_authenticity_status` | Xác minh giấy tờ chính hãng của lô (FR-INV-33 ÷ 35, ADR-0013, ADR-0017). Chỉ chai thuộc lô APPROVED mới được lắp vào slot (BATCH_NOT_APPROVED). |
| `authenticity_document_url` | `character varying(1000)` | có |  |  |
| `authenticity_document_type` | `character varying(50)` | có |  |  |
| `authenticity_submitted_by` | `uuid` | có |  |  |
| `authenticity_submitted_at` | `timestamp with time zone` | có |  |  |
| `authenticity_verified_by` | `uuid` | có |  |  |
| `authenticity_verified_at` | `timestamp with time zone` | có |  |  |
| `authenticity_rejection_reason` | `text` | có |  |  |

**Ràng buộc kiểm tra**

- `chk_batch_authenticity_rejection` — `CHECK (((authenticity_status = 'REJECTED'::batch_authenticity_status) = (authenticity_rejection_reason IS NOT NULL)))`
- `chk_batch_authenticity_submitted` — `CHECK (((authenticity_status = 'NOT_SUBMITTED'::batch_authenticity_status) OR ((authenticity_document_url IS NOT NULL) AND (authenticity_submitted_by IS NOT NULL) AND (authenticity_submitted_at IS NOT NULL))))`
- `chk_batch_authenticity_verified` — `CHECK (((authenticity_status = ANY (ARRAY['APPROVED'::batch_authenticity_status, 'REJECTED'::batch_authenticity_status])) = ((authenticity_verified_by IS NOT NULL) AND (authenticity_verified_at IS NOT NULL))))`
- `chk_batch_quantity_positive` — `CHECK ((quantity_received > 0))`

**Khóa ngoại**

- `fk_batch_product_same_brand` — `FOREIGN KEY (fragrance_product_id, brand_id) REFERENCES fragrance_products(id, brand_id)` — *ràng buộc cùng thương hiệu*
- `inventory_batches_authenticity_submitted_by_fkey` — `FOREIGN KEY (authenticity_submitted_by) REFERENCES users(id)`
- `inventory_batches_authenticity_verified_by_fkey` — `FOREIGN KEY (authenticity_verified_by) REFERENCES users(id)`
- `inventory_batches_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `inventory_batches_created_by_fkey` — `FOREIGN KEY (created_by) REFERENCES users(id)`
- `inventory_batches_fragrance_product_id_fkey` — `FOREIGN KEY (fragrance_product_id) REFERENCES fragrance_products(id)`
- `inventory_batches_source_declaration_id_fkey` — `FOREIGN KEY (source_declaration_id) REFERENCES brand_shipment_declarations(id)`

**Index**

- `idx_batches_authenticity` — `USING btree (authenticity_status, brand_id)`
- `inventory_batches_pkey` (UNIQUE) — `USING btree (id)`
- `uq_batch_brand_product_number` (UNIQUE) — `USING btree (brand_id, fragrance_product_id, batch_number)`
- `uq_batch_id_brand` (UNIQUE) — `USING btree (id, brand_id)`

### `bottles`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  | Thương hiệu gốc, bất biến để phục vụ kiểm toán kể cả sau khi quyền sở hữu chuyển về nền tảng. |
| `owner` | `revenue_owner_type` | — | `'BRAND'::revenue_owner_type` | Chủ sở hữu hiện tại. Lật sang PLATFORM khi thanh lý (FR-EXP-15). Đây mới là cột quyết định quyền sở hữu, không phải brand_id. |
| `batch_id` | `uuid` | — |  |  |
| `fragrance_product_id` | `uuid` | — |  |  |
| `identifier` | `character varying(150)` | — |  |  |
| `status` | `bottle_status` | — | `'IN_STOCK'::bottle_status` |  |
| `initial_volume_ml` | `numeric(14,4)` | — |  |  |
| `current_estimated_ml` | `numeric(14,4)` | — |  |  |
| `opened_at` | `timestamp with time zone` | có |  |  |
| `installed_at` | `timestamp with time zone` | có |  |  |
| `removed_at` | `timestamp with time zone` | có |  |  |
| `expires_at` | `timestamp with time zone` | có |  |  |
| `source_rental_id` | `uuid` | có |  | Hóa đơn mà chai đang phục vụ tại thời điểm thanh lý (FR-EXP-16). |
| `liquidated_at` | `timestamp with time zone` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `bottle_return_id` | `uuid` | có |  | Phiếu trả hàng chứa chai này (FR-EXP-26). Bắt buộc khi status = RETURNED_TO_BRAND. |
| `damaged_at` | `timestamp with time zone` | có |  | Thời điểm Inventory Staff ghi nhận chai hư hỏng (POST /bottles/{id}/mark-damaged, ADR-0018). |
| `damage_reason` | `text` | có |  | Lý do hư hỏng do Inventory Staff nhập — căn cứ của khoản bồi thường (FR-SLT-44). |
| `kind` | `bottle_kind` | — | `'ORIGINAL'::bottle_kind` | ORIGINAL: chai gốc thương hiệu gửi tới. PLATFORM: chai nền tảng kho chiết ra; chỉ chai này lắp được vào máy (FR-INV-41, ADR-0038 mục 5). |
| `decant_session_id` | `uuid` | có |  | Chai gốc: phiếu chiết đã mở nó. Chai nền tảng: phiếu chiết đã tạo ra nó; NULL nếu brand chiết (ADR-0061). |
| `seal_code` | `character varying(16)` | có |  | Mã tem niêm phong trên chai nền tảng: 10 ký tự Crockford base32, lưu không dấu gạch. Hệ thống sinh khi kho chiết (ADR-0038) hoặc khi brand khai báo gửi hàng (ADR-0061). Không trả cho Inventory Staff, không ghi vào AuditLog hay thông báo. |
| `pre_decant_ml` | `numeric(14,4)` | có |  | Chai gốc đã chiết: current_estimated_ml ngay trước khi chiết, để hủy phiếu chiết trả lại đúng số ml (ADR-0041). NULL với chai chưa chiết và chai nền tảng. |
| `damage_photos` | `jsonb` | — | `'[]'::jsonb` | Mảng URL ảnh hư hỏng trong MEDIA_STORAGE do Inventory Staff chụp lúc ghi nhận (ADR-0049). Ghi nhận qua POST /bottles/{id}/mark-damaged bắt buộc ít nhất một ảnh; rỗng với chai hỏng trước ADR-0049 hoặc hỏng khi vận chuyển trả hàng (bằng chứng nằm ở báo cáo hư hỏng của thương hiệu). |

**Ràng buộc kiểm tra**

- `chk_bottle_current_nonnegative` — `CHECK ((current_estimated_ml >= (0)::numeric))`
- `chk_bottle_damage_photos` — `CHECK ((jsonb_typeof(damage_photos) = 'array'::text))`
- `chk_bottle_initial_nonnegative` — `CHECK ((initial_volume_ml >= (0)::numeric))`
- `chk_bottle_original_decanted` — `CHECK (((kind = 'PLATFORM'::bottle_kind) OR ((seal_code IS NULL) AND ((decant_session_id IS NOT NULL) = ((status)::text = 'DECANTED'::text)))))`
- `chk_bottle_platform_sealed` — `CHECK (((kind = 'ORIGINAL'::bottle_kind) OR ((seal_code IS NOT NULL) AND ((status)::text <> 'DECANTED'::text))))`
- `chk_bottle_pre_decant_ml` — `CHECK (((kind = 'PLATFORM'::bottle_kind) OR ((pre_decant_ml IS NOT NULL) = ((status)::text = 'DECANTED'::text))))`
- `chk_bottle_returned_has_return` — `CHECK ((((status)::text <> 'RETURNED_TO_BRAND'::text) OR (bottle_return_id IS NOT NULL)))`

**Khóa ngoại**

- `bottles_batch_id_fkey` — `FOREIGN KEY (batch_id) REFERENCES inventory_batches(id)`
- `bottles_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `bottles_fragrance_product_id_fkey` — `FOREIGN KEY (fragrance_product_id) REFERENCES fragrance_products(id)`
- `bottles_source_rental_id_fkey` — `FOREIGN KEY (source_rental_id) REFERENCES slot_rentals(id)`
- `fk_bottle_batch_same_brand` — `FOREIGN KEY (batch_id, brand_id) REFERENCES inventory_batches(id, brand_id)` — *ràng buộc cùng thương hiệu*
- `fk_bottle_decant_same_brand` — `FOREIGN KEY (decant_session_id, brand_id) REFERENCES decant_sessions(id, brand_id)` — *ràng buộc cùng thương hiệu*
- `fk_bottle_return_same_brand` — `FOREIGN KEY (bottle_return_id, brand_id) REFERENCES bottle_returns(id, brand_id)` — *ràng buộc cùng thương hiệu*

**Index**

- `bottles_pkey` (UNIQUE) — `USING btree (id)`
- `idx_bottles_batch` — `USING btree (batch_id)`
- `idx_bottles_brand_status_expiry` — `USING btree (brand_id, status, expires_at)`
- `idx_bottles_decant_session` — `USING btree (decant_session_id)`
- `idx_bottles_return` — `USING btree (bottle_return_id) WHERE (bottle_return_id IS NOT NULL)`
- `uq_bottle_brand_identifier` (UNIQUE) — `USING btree (brand_id, identifier)`
- `uq_bottle_id_brand` (UNIQUE) — `USING btree (id, brand_id)`
- `uq_bottle_seal_code` (UNIQUE) — `USING btree (seal_code)`

### `refill_sessions`

Hàng này CHÍNH LÀ phiếu nạp. status=STARTED/started_at = mở phiếu (FR-INV-29); status=COMPLETED/completed_at = đóng phiếu (FR-INV-31). Trong lúc STARTED, cảnh báo cửa mở quá hạn (FR-ALR-03) phải bị tạm ngưng cho máy/slot này (FR-INV-30) — xem §13.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  |  |
| `machine_id` | `uuid` | — |  |  |
| `slot_id` | `uuid` | — |  |  |
| `old_bottle_id` | `uuid` | có |  |  |
| `new_bottle_id` | `uuid` | có |  | Nullable vì phiếu được mở trước khi chọn chai thay thế (FR-INV-29). Domain service phải bảo đảm NOT NULL trước khi status chuyển COMPLETED — xem §13. |
| `performed_by` | `uuid` | — |  |  |
| `status` | `refill_status` | — | `'STARTED'::refill_status` |  |
| `checklist_completed` | `boolean` | — | `false` | Cổng chặn của FR-INV-14: phải true trước khi đóng phiếu. |
| `notes` | `text` | có |  |  |
| `started_at` | `timestamp with time zone` | — | `now()` |  |
| `completed_at` | `timestamp with time zone` | có |  |  |
| `completion_photo_urls` | `jsonb` | — | `'[]'::jsonb` | Ảnh nhân viên chụp khi hoàn tất nạp (ADR-0056), tách khỏi camera giám sát. |
| `bottle_presence_at_close` | `character varying(10)` | có |  | Công tắc bình lúc đóng phiếu (FR-INV-43, ADR-0062): PRESENT, hoặc UNKNOWN khi máy không xác nhận được bình. ABSENT không có vì phiếu bị từ chối đóng. NULL với phiếu đóng trước ADR-0062. |
| `bottle_swap_observed` | `boolean` | có |  | true khi trong lúc phiếu mở máy đã báo ABSENT rồi sau đó báo PRESENT — bằng chứng bình đã được rút ra và cắm lại (FR-INV-43, ADR-0062). |

**Ràng buộc kiểm tra**

- `chk_refill_bottle_evidence_together` — `CHECK (((bottle_presence_at_close IS NULL) = (bottle_swap_observed IS NULL)))`
- `chk_refill_bottle_presence_at_close` — `CHECK (((bottle_presence_at_close IS NULL) OR ((bottle_presence_at_close)::text = ANY ((ARRAY['PRESENT'::character varying, 'UNKNOWN'::character varying])::text[]))))`
- `ck_refill_completion_photos` — `CHECK (((jsonb_typeof(completion_photo_urls) = 'array'::text) AND (jsonb_array_length(completion_photo_urls) <= 3)))`

**Khóa ngoại**

- `refill_sessions_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `refill_sessions_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id)`
- `refill_sessions_new_bottle_id_fkey` — `FOREIGN KEY (new_bottle_id) REFERENCES bottles(id)`
- `refill_sessions_old_bottle_id_fkey` — `FOREIGN KEY (old_bottle_id) REFERENCES bottles(id)`
- `refill_sessions_performed_by_fkey` — `FOREIGN KEY (performed_by) REFERENCES users(id)`
- `refill_sessions_slot_id_fkey` — `FOREIGN KEY (slot_id) REFERENCES machine_slots(id)`

**Index**

- `idx_refill_sessions_brand_machine` — `USING btree (brand_id, machine_id, started_at)`
- `refill_sessions_pkey` (UNIQUE) — `USING btree (id)`
- `uq_refill_session_id_brand` (UNIQUE) — `USING btree (id, brand_id)`
- `uq_slot_open_refill_session` (UNIQUE) — `USING btree (slot_id) WHERE (status = 'STARTED'::refill_status)`

### `inventory_adjustments`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  |  |
| `bottle_id` | `uuid` | — |  |  |
| `slot_id` | `uuid` | có |  |  |
| `before_quantity_ml` | `numeric(14,4)` | — |  |  |
| `after_quantity_ml` | `numeric(14,4)` | — |  |  |
| `difference_ml` | `numeric(14,4)` | — |  |  |
| `reason` | `text` | — |  | NOT NULL: lý do là bắt buộc (FR-INV-16, lỗi ADJUSTMENT_REASON_REQUIRED). |
| `adjusted_by` | `uuid` | — |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_adjust_after_nonnegative` — `CHECK ((after_quantity_ml >= (0)::numeric))`
- `chk_adjust_before_nonnegative` — `CHECK ((before_quantity_ml >= (0)::numeric))`

**Khóa ngoại**

- `inventory_adjustments_adjusted_by_fkey` — `FOREIGN KEY (adjusted_by) REFERENCES users(id)`
- `inventory_adjustments_bottle_id_fkey` — `FOREIGN KEY (bottle_id) REFERENCES bottles(id)`
- `inventory_adjustments_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `inventory_adjustments_slot_id_fkey` — `FOREIGN KEY (slot_id) REFERENCES machine_slots(id)`

**Index**

- `idx_adjustments_brand_bottle` — `USING btree (brand_id, bottle_id, created_at)`
- `inventory_adjustments_pkey` (UNIQUE) — `USING btree (id)`

### `storage_compensations`

Khoản bồi thường khi chai của thương hiệu chuyển DAMAGED lúc nền tảng đang giữ (FR-SLT-44). Tiền chuyển ngoài hệ thống; Super Admin ghi nhận chi trả sau khi xác thực lại (FR-SLT-45).

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  |  |
| `bottle_id` | `uuid` | — |  |  |
| `slot_rental_id` | `uuid` | — |  | Hóa đơn có gói bảo quản được áp: hóa đơn của slot chai đang lắp, hoặc — với chai trong kho — hóa đơn hiệu lực có coverage_percent cao nhất của thương hiệu. Hạn mức cộng dồn theo cột này. |
| `bottle_retail_price` | `numeric(19,4)` | — |  | Giá trị hàng trong chai lúc hỏng = full_bottle_retail_price × current_estimated_ml / full_bottle_volume_ml, làm tròn nửa lên tới đồng (ADR-0038 mục 5.5). Với chai gốc chưa mở bằng giá bán lẻ. Giữ tên cột cũ. |
| `coverage_percent` | `numeric(5,2)` | — |  |  |
| `amount` | `numeric(19,4)` | — |  | min(coverage_percent × bottle_retail_price, hạn mức còn lại của hóa đơn). Domain service tính. |
| `currency` | `character(3)` | — | `'VND'::bpchar` |  |
| `status` | `storage_compensation_status` | — | `'PENDING'::storage_compensation_status` |  |
| `payout_reference` | `character varying(200)` | có |  |  |
| `paid_by` | `uuid` | có |  |  |
| `paid_at` | `timestamp with time zone` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_compensation_amounts_nonnegative` — `CHECK (((bottle_retail_price >= (0)::numeric) AND (amount >= (0)::numeric)))`
- `chk_compensation_coverage_percent` — `CHECK (((coverage_percent >= (0)::numeric) AND (coverage_percent <= (100)::numeric)))`
- `chk_compensation_paid_fields` — `CHECK (((status = 'PAID'::storage_compensation_status) = ((paid_at IS NOT NULL) AND (paid_by IS NOT NULL) AND (payout_reference IS NOT NULL))))`

**Khóa ngoại**

- `fk_compensation_bottle_same_brand` — `FOREIGN KEY (bottle_id, brand_id) REFERENCES bottles(id, brand_id)` — *ràng buộc cùng thương hiệu*
- `fk_compensation_rental_same_brand` — `FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals(id, brand_id)` — *ràng buộc cùng thương hiệu*
- `storage_compensations_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `storage_compensations_paid_by_fkey` — `FOREIGN KEY (paid_by) REFERENCES users(id)`

**Index**

- `idx_compensations_brand_status` — `USING btree (brand_id, status, created_at)`
- `idx_compensations_rental` — `USING btree (slot_rental_id)`
- `storage_compensations_pkey` (UNIQUE) — `USING btree (id)`
- `uq_compensation_bottle` (UNIQUE) — `USING btree (bottle_id)`

### `bottle_returns`

Phiếu trả hàng khi thương hiệu chủ động không gia hạn (ADR-0014). Lập lúc Inventory Staff tháo chai (FR-EXP-26); đóng bằng bàn giao (FR-EXP-27) hoặc quá hạn nhận → chuyển sở hữu về nền tảng như thanh lý (FR-EXP-28). Chai trên phiếu trỏ về đây qua bottles.bottle_return_id.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `slot_rental_id` | `uuid` | — |  |  |
| `brand_id` | `uuid` | — |  |  |
| `return_method` | `bottle_return_method` | — |  |  |
| `shipping_address` | `text` | có |  | Địa chỉ gửi hàng khi SHIP_TO_BRAND — ảnh chụp lúc lập phiếu; phí vận chuyển thu ngoài hệ thống. |
| `ready_at` | `timestamp with time zone` | — |  |  |
| `pickup_deadline` | `timestamp with time zone` | — |  | ready_at + RETURN_PICKUP_MAX_DAYS. Báo trước cho Brand Admin 3 ngày (reminder_sent_at). |
| `reminder_sent_at` | `timestamp with time zone` | có |  |  |
| `handed_over_at` | `timestamp with time zone` | có |  |  |
| `handed_over_by` | `uuid` | có |  |  |
| `recipient_name` | `character varying(200)` | có |  |  |
| `tracking_number` | `character varying(100)` | có |  |  |
| `forfeited_at` | `timestamp with time zone` | có |  | Quá hạn nhận hàng: mọi chai trên phiếu chuyển owner = PLATFORM, status LIQUIDATED (FR-EXP-28). |
| `created_by` | `uuid` | — |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `packing_photos` | `jsonb` | — | `'[]'::jsonb` | Mảng khóa ảnh đóng gói trong MEDIA_STORAGE (FR-EXP-29). Phiếu SHIP_TO_BRAND phải có ít nhất một ảnh trước khi bàn giao; sau bàn giao không sửa. |
| `received_at` | `timestamp with time zone` | có |  | Lúc thương hiệu nhận được hàng gửi trả (FR-EXP-30). Không xác nhận thì bằng handed_over_at + RETURN_AUTO_RECEIVE_DAYS và received_by NULL. |
| `received_by` | `uuid` | có |  |  |

**Ràng buộc kiểm tra**

- `chk_bottle_return_closed_once` — `CHECK (((handed_over_at IS NULL) OR (forfeited_at IS NULL)))`
- `chk_bottle_return_deadline` — `CHECK ((pickup_deadline > ready_at))`
- `chk_bottle_return_handover_fields` — `CHECK ((num_nulls(handed_over_at, handed_over_by, recipient_name) = ANY (ARRAY[0, 3])))`
- `chk_bottle_return_packing_photos` — `CHECK ((jsonb_typeof(packing_photos) = 'array'::text))`
- `chk_bottle_return_received` — `CHECK ((((received_by IS NULL) OR (received_at IS NOT NULL)) AND ((received_at IS NULL) OR ((return_method = 'SHIP_TO_BRAND'::bottle_return_method) AND (handed_over_at IS NOT NULL) AND (received_at >= handed_over_at)))))`
- `chk_bottle_return_ship_address` — `CHECK (((return_method <> 'SHIP_TO_BRAND'::bottle_return_method) OR (shipping_address IS NOT NULL)))`
- `chk_bottle_return_shipped_has_tracking` — `CHECK (((return_method <> 'SHIP_TO_BRAND'::bottle_return_method) OR (handed_over_at IS NULL) OR (tracking_number IS NOT NULL)))`

**Khóa ngoại**

- `bottle_returns_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `bottle_returns_created_by_fkey` — `FOREIGN KEY (created_by) REFERENCES users(id)`
- `bottle_returns_handed_over_by_fkey` — `FOREIGN KEY (handed_over_by) REFERENCES users(id)`
- `bottle_returns_received_by_fkey` — `FOREIGN KEY (received_by) REFERENCES users(id)`
- `fk_bottle_return_rental_same_brand` — `FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals(id, brand_id)` — *ràng buộc cùng thương hiệu*

**Index**

- `bottle_returns_pkey` (UNIQUE) — `USING btree (id)`
- `idx_bottle_returns_brand` — `USING btree (brand_id, created_at)`
- `idx_bottle_returns_in_transit` — `USING btree (handed_over_at) WHERE ((return_method = 'SHIP_TO_BRAND'::bottle_return_method) AND (handed_over_at IS NOT NULL) AND (received_at IS NULL) AND (packing_photos <> '[]'::jsonb))`
- `idx_bottle_returns_pending` — `USING btree (pickup_deadline) WHERE ((handed_over_at IS NULL) AND (forfeited_at IS NULL))`
- `uq_bottle_return_id_brand` (UNIQUE) — `USING btree (id, brand_id)`
- `uq_bottle_return_rental` (UNIQUE) — `USING btree (slot_rental_id)`

## Nhóm Orders và Payments

Đơn hàng, thanh toán, lệnh xịt và tương tác kiosk. Ba ràng buộc duy nhất ở nhóm này (`uq_payment_event`, `uq_order_active_command`, `dispense_results.command_id`) là toàn bộ cơ chế giữ cho BR-002 "một giao dịch một lượt xịt" đúng.

### `orders`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  | Thương hiệu sở hữu sản phẩm trong danh mục tại thời điểm tạo đơn — LUÔN có giá trị, kể cả với đơn phát sinh sau thanh lý (khi đó revenue_owner = PLATFORM). Quyền sở hữu tiền nằm ở revenue_owner, KHÔNG phải cột này. Màn hình của Brand Admin (FR-EXP-20, FR-REV-06) phải lọc theo revenue_owner = BRAND, không bao giờ chỉ theo brand_id. |
| `slot_rental_id` | `uuid` | — |  |  |
| `revenue_owner` | `revenue_owner_type` | — |  | Ảnh chụp bất biến tại thời điểm tạo đơn: BRAND hoặc PLATFORM (FR-REV-01/02/03). Không có đường cập nhật (NFR-DAT-06). |
| `machine_id` | `uuid` | — |  |  |
| `slot_id` | `uuid` | — |  |  |
| `fragrance_product_id` | `uuid` | — |  |  |
| `product_name_snapshot` | `character varying(200)` | — |  |  |
| `amount` | `numeric(19,4)` | — |  | Giá đã chụp tại thời điểm tạo đơn; đổi giá slot sau đó không ảnh hưởng đơn này (FR-ORD-06, FR-SLT-09). Không có đường cập nhật (NFR-DAT-06). |
| `currency` | `character(3)` | — |  |  |
| `status` | `order_status` | — | `'CREATED'::order_status` |  |
| `payment_reference` | `character varying(150)` | — |  |  |
| `idempotency_key` | `character varying(150)` | — |  |  |
| `expires_at` | `timestamp with time zone` | — |  | created_at + ORDER_PAYMENT_TTL_SEC (FR-ORD-09). |
| `paid_at` | `timestamp with time zone` | có |  |  |
| `dispensed_at` | `timestamp with time zone` | có |  |  |
| `failure_code` | `character varying(100)` | có |  |  |
| `needs_manual_review` | `boolean` | — | `false` | Đặt true khi đã thanh toán nhưng lượt xịt thất bại, không xác định, bị thiết bị từ chối (kể cả trước khi đèn sáng) hoặc chờ lượt quá PAID_QUEUE_MAX_SEC (FR-ORD-19, FR-ORD-34, ADR-0015). Không đặt với đơn FORFEITED. Dẫn vào luồng hoàn tiền thủ công (FR-ORD-20, ADR-0012). |
| `manual_review_resolved_by` | `uuid` | có |  |  |
| `manual_review_resolved_at` | `timestamp with time zone` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `ready_confirmed_at` | `timestamp with time zone` | có |  | Lúc khách chạm "Tôi đã sẵn sàng" trên kiosk (FR-ORD-43, ADR-0062). NULL khi khách chưa chạm: đơn PAID chỉ được tạo lệnh khi đã có giá trị này hoặc đã quá paid_at + READY_CONFIRM_MAX_SEC. |

**Ràng buộc kiểm tra**

- `chk_order_amount_nonnegative` — `CHECK ((amount >= (0)::numeric))`
- `chk_order_ready_after_paid` — `CHECK (((ready_confirmed_at IS NULL) OR ((paid_at IS NOT NULL) AND (ready_confirmed_at >= paid_at))))`

**Khóa ngoại**

- `fk_order_rental_same_brand` — `FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals(id, brand_id)` — *ràng buộc cùng thương hiệu*
- `orders_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `orders_fragrance_product_id_fkey` — `FOREIGN KEY (fragrance_product_id) REFERENCES fragrance_products(id)`
- `orders_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id)`
- `orders_manual_review_resolved_by_fkey` — `FOREIGN KEY (manual_review_resolved_by) REFERENCES users(id)`
- `orders_slot_id_fkey` — `FOREIGN KEY (slot_id) REFERENCES machine_slots(id)`
- `orders_slot_rental_id_fkey` — `FOREIGN KEY (slot_rental_id) REFERENCES slot_rentals(id)`

**Index**

- `idx_orders_brand` — `USING btree (brand_id, created_at)`
- `idx_orders_brand_status` — `USING btree (brand_id, status, created_at)`
- `idx_orders_machine` — `USING btree (machine_id, created_at)`
- `idx_orders_paid_queue` — `USING btree (paid_at) WHERE (status = 'PAID'::order_status)`
- `idx_orders_rental` — `USING btree (slot_rental_id)`
- `idx_orders_slot` — `USING btree (slot_id)`
- `idx_orders_slot_counted` — `USING btree (slot_id, status) WHERE (paid_at IS NOT NULL)`
- `orders_idempotency_key_key` (UNIQUE) — `USING btree (idempotency_key)`
- `orders_payment_reference_key` (UNIQUE) — `USING btree (payment_reference)`
- `orders_pkey` (UNIQUE) — `USING btree (id)`
- `uq_machine_open_order` (UNIQUE) — `USING btree (machine_id) WHERE (status = ANY (ARRAY['CREATED'::order_status, 'PENDING_PAYMENT'::order_status]))`
- `uq_order_id_brand` (UNIQUE) — `USING btree (id, brand_id)`

### `order_status_histories`

Toàn bộ lịch sử chuyển trạng thái đơn (FR-ORD-18).

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  |  |
| `order_id` | `uuid` | — |  |  |
| `from_status` | `order_status` | có |  |  |
| `to_status` | `order_status` | — |  |  |
| `reason` | `text` | có |  |  |
| `metadata` | `jsonb` | có |  |  |
| `actor_type` | `character varying(30)` | — |  |  |
| `actor_id` | `uuid` | có |  |  |
| `occurred_at` | `timestamp with time zone` | — | `now()` |  |

**Khóa ngoại**

- `order_status_histories_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `order_status_histories_order_id_fkey` — `FOREIGN KEY (order_id) REFERENCES orders(id)`

**Index**

- `idx_order_status_hist` — `USING btree (order_id, occurred_at)`
- `order_status_histories_pkey` (UNIQUE) — `USING btree (id)`

### `payments`

Không lưu thông tin thẻ của khách, và không lưu tài khoản ngân hàng của khách — tài khoản nhận hoàn tiền chỉ nằm trong refund_claims (NFR-DAT-04, ADR-0012). raw_response chỉ chứa phản hồi của cổng thanh toán đã loại dữ liệu nhạy cảm, kể cả tài khoản người chuyển.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  |  |
| `order_id` | `uuid` | có |  | Đơn kiosk được thanh toán. Đúng một trong order_id, rental_checkout_id có giá trị (chk_payment_single_target). |
| `provider` | `character varying(50)` | — |  |  |
| `provider_transaction_id` | `character varying(200)` | có |  |  |
| `provider_reference` | `character varying(200)` | có |  | Mã tham chiếu cổng thanh toán gửi lại trong webhook (FR-ORD-14). Cổng có mã riêng thì lưu mã của cổng — PayOS: orderCode (số nguyên, ADR-0016); cổng không có (mock) thì lưu mã hệ thống: đơn kiosk bằng orders.payment_reference, phiên thuê slot mã riêng cho MỖI payment. Duy nhất theo provider (uq_payment_provider_reference, ADR-0009). |
| `amount` | `numeric(19,4)` | — |  |  |
| `currency` | `character(3)` | — |  |  |
| `status` | `payment_status` | — | `'PENDING'::payment_status` |  |
| `raw_response` | `jsonb` | có |  |  |
| `paid_at` | `timestamp with time zone` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `rental_checkout_id` | `uuid` | có |  | Phiên thanh toán thuê slot được thanh toán (FR-SLT-37, ADR-0008) — một thanh toán cho mọi hóa đơn trong phiên. Mỗi phiên tối đa một payment PENDING (uq_checkout_payment_pending). |

**Ràng buộc kiểm tra**

- `chk_payment_amount_nonnegative` — `CHECK ((amount >= (0)::numeric))`
- `chk_payment_single_target` — `CHECK ((num_nonnulls(order_id, rental_checkout_id) = 1))`

**Khóa ngoại**

- `fk_payment_checkout_same_brand` — `FOREIGN KEY (rental_checkout_id, brand_id) REFERENCES rental_checkouts(id, brand_id)` — *ràng buộc cùng thương hiệu*
- `payments_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `payments_order_id_fkey` — `FOREIGN KEY (order_id) REFERENCES orders(id)`

**Index**

- `idx_payments_brand_status` — `USING btree (brand_id, status, created_at)`
- `idx_payments_checkout` — `USING btree (rental_checkout_id) WHERE (rental_checkout_id IS NOT NULL)`
- `idx_payments_order` — `USING btree (order_id)`
- `payments_pkey` (UNIQUE) — `USING btree (id)`
- `uq_checkout_payment_pending` (UNIQUE) — `USING btree (rental_checkout_id) WHERE ((rental_checkout_id IS NOT NULL) AND (status = 'PENDING'::payment_status))`
- `uq_payment_provider_reference` (UNIQUE) — `USING btree (provider, provider_reference) WHERE (provider_reference IS NOT NULL)`
- `uq_payment_provider_txn` (UNIQUE) — `USING btree (provider, provider_transaction_id) WHERE (provider_transaction_id IS NOT NULL)`

### `payment_events`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | có |  | NULL khi webhook không khớp được với payment/order nào (chữ ký sai, mã tham chiếu lạ) — vẫn ghi lại để rà soát bảo mật (FR-ORD-13/14). |
| `payment_id` | `uuid` | có |  |  |
| `provider` | `character varying(50)` | — |  |  |
| `provider_event_id` | `character varying(200)` | — |  |  |
| `payload_hash` | `character varying(128)` | — |  |  |
| `signature_valid` | `boolean` | — |  |  |
| `payload` | `jsonb` | — |  |  |
| `processing_result` | `character varying(50)` | có |  |  |
| `received_at` | `timestamp with time zone` | — | `now()` |  |
| `processed_at` | `timestamp with time zone` | có |  |  |

**Khóa ngoại**

- `payment_events_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `payment_events_payment_id_fkey` — `FOREIGN KEY (payment_id) REFERENCES payments(id)`

**Index**

- `idx_payment_events_brand` — `USING btree (brand_id, received_at)`
- `idx_payment_events_payment` — `USING btree (payment_id)`
- `payment_events_pkey` (UNIQUE) — `USING btree (id)`
- `uq_payment_event` (UNIQUE) — `USING btree (provider, provider_event_id)`

### `dispense_commands`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | có |  | Có giá trị với lệnh CUSTOMER (chép từ đơn). NULL với lệnh DIAGNOSTIC chạy trên slot chưa có hóa đơn nào. |
| `order_id` | `uuid` | có |  |  |
| `machine_id` | `uuid` | — |  |  |
| `slot_id` | `uuid` | — |  |  |
| `command_type` | `dispense_type` | — |  |  |
| `command_token` | `character varying(255)` | — |  | Mã lệnh duy nhất toàn hệ thống (FR-DSP-02). Thiết bị lưu lại để từ chối lệnh trùng (FR-DSP-10, lỗi CMD_DUPLICATE). |
| `signature` | `text` | — |  |  |
| `status` | `command_status` | — | `'CREATED'::command_status` |  |
| `expires_at` | `timestamp with time zone` | — |  | created_at + DISPENSE_CMD_TTL_SEC (FR-DSP-06): hạn để thiết bị NHẬN lệnh và sáng đèn nút. Thời gian khách được bấm là DISPENSE_PRESS_WINDOW_SEC, tính từ lúc sáng đèn (ADR-0007). |
| `sent_at` | `timestamp with time zone` | có |  |  |
| `acknowledged_at` | `timestamp with time zone` | có |  | Lệnh CUSTOMER: lúc đèn nút của slot đích sáng, bắt đầu chờ khách bấm (FR-DSP-11, FR-DSP-21). Lệnh DIAGNOSTIC: lúc thiết bị nhận lệnh, kích hoạt ngay sau đó (FR-DSP-27). |
| `completed_at` | `timestamp with time zone` | có |  |  |
| `retry_count` | `integer` | — | `0` |  |
| `created_by` | `uuid` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_command_retry_nonnegative` — `CHECK ((retry_count >= 0))`

**Khóa ngoại**

- `dispense_commands_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `dispense_commands_created_by_fkey` — `FOREIGN KEY (created_by) REFERENCES users(id)`
- `dispense_commands_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id)`
- `dispense_commands_order_id_fkey` — `FOREIGN KEY (order_id) REFERENCES orders(id)`
- `dispense_commands_slot_id_fkey` — `FOREIGN KEY (slot_id) REFERENCES machine_slots(id)`

**Index**

- `dispense_commands_command_token_key` (UNIQUE) — `USING btree (command_token)`
- `dispense_commands_pkey` (UNIQUE) — `USING btree (id)`
- `idx_commands_machine` — `USING btree (machine_id, created_at)`
- `idx_commands_slot_customer` — `USING btree (slot_id, created_at) WHERE (command_type = 'CUSTOMER'::dispense_type)`
- `uq_machine_active_customer_command` (UNIQUE) — `USING btree (machine_id) WHERE ((command_type = 'CUSTOMER'::dispense_type) AND (status = ANY (ARRAY['CREATED'::command_status, 'SENT'::command_status, 'ACKNOWLEDGED'::command_status])))`
- `uq_order_active_command` (UNIQUE) — `USING btree (order_id) WHERE ((order_id IS NOT NULL) AND (command_type = 'CUSTOMER'::dispense_type) AND (status = ANY (ARRAY['CREATED'::command_status, 'SENT'::command_status, 'ACKNOWLEDGED'::command_status])))`

### `dispense_results`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | có |  |  |
| `command_id` | `uuid` | — |  |  |
| `success` | `boolean` | — |  |  |
| `result_code` | `character varying(100)` | có |  |  |
| `failure_code` | `character varying(100)` | có |  | Chỉ dùng mã trong spec/errors.md §"Lệnh xịt": CMD_INVALID_SIGNATURE, CMD_EXPIRED, CMD_WRONG_MACHINE, CMD_DUPLICATE, DOOR_OPEN, SLOT_EMPTY, ACTUATOR_FAULT, HARD_TIMEOUT, NO_CURRENT. |
| `executed_at` | `timestamp with time zone` | có |  |  |
| `received_at` | `timestamp with time zone` | — | `now()` |  |
| `sensor_snapshot` | `jsonb` | có |  |  |
| `raw_payload` | `jsonb` | có |  |  |
| `device_event_id` | `character varying(150)` | có |  |  |

**Khóa ngoại**

- `dispense_results_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `dispense_results_command_id_fkey` — `FOREIGN KEY (command_id) REFERENCES dispense_commands(id)`

**Index**

- `dispense_results_command_id_key` (UNIQUE) — `USING btree (command_id)`
- `dispense_results_pkey` (UNIQUE) — `USING btree (id)`
- `idx_results_brand` — `USING btree (brand_id, received_at)`

### `kiosk_interaction_events`

Nguồn dữ liệu cho xếp hạng sản phẩm theo mức độ quan tâm (FR-RPT-06, BR-007).

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `event_id` | `character varying(150)` | — |  |  |
| `event_type` | `kiosk_interaction_type` | — |  |  |
| `brand_id` | `uuid` | — |  |  |
| `slot_rental_id` | `uuid` | — |  |  |
| `machine_id` | `uuid` | — |  |  |
| `slot_id` | `uuid` | — |  |  |
| `fragrance_product_id` | `uuid` | — |  |  |
| `kiosk_session_id` | `uuid` | — |  | Phiên ẩn danh, xoay vòng — KHÔNG chứa bất kỳ định danh khách hàng nào. |
| `occurred_at` | `timestamp with time zone` | — |  |  |
| `received_at` | `timestamp with time zone` | — | `now()` |  |

**Khóa ngoại**

- `fk_kiosk_event_rental_same_brand` — `FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals(id, brand_id)` — *ràng buộc cùng thương hiệu*
- `kiosk_interaction_events_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `kiosk_interaction_events_fragrance_product_id_fkey` — `FOREIGN KEY (fragrance_product_id) REFERENCES fragrance_products(id)`
- `kiosk_interaction_events_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id)`
- `kiosk_interaction_events_slot_id_fkey` — `FOREIGN KEY (slot_id) REFERENCES machine_slots(id)`
- `kiosk_interaction_events_slot_rental_id_fkey` — `FOREIGN KEY (slot_rental_id) REFERENCES slot_rentals(id)`

**Index**

- `idx_kiosk_events_brand` — `USING btree (brand_id, occurred_at)`
- `idx_kiosk_events_machine` — `USING btree (machine_id, event_type, occurred_at)`
- `idx_kiosk_events_product` — `USING btree (fragrance_product_id, event_type, occurred_at)`
- `idx_kiosk_events_rental` — `USING btree (slot_rental_id, event_type, occurred_at)`
- `kiosk_interaction_events_event_id_key` (UNIQUE) — `USING btree (event_id)`
- `kiosk_interaction_events_pkey` (UNIQUE) — `USING btree (id)`

### `refund_claims`

Phiếu khiếu nại hoàn tiền thủ công (ADR-0012). Chỗ DUY NHẤT được lưu tài khoản ngân hàng của khách (NFR-DAT-04): mã hóa tầng ứng dụng, xóa khi phiếu đóng. Không ghi dữ liệu tài khoản vào audit_logs, log, payment_events hay notifications.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `order_id` | `uuid` | có |  |  |
| `brand_id` | `uuid` | có |  |  |
| `status` | `refund_claim_status` | — | `'OPEN'::refund_claim_status` |  |
| `refund_order` | `boolean` | — |  | TRUE: hoàn cả tiền đơn (khách không nhận được lượt xịt) — ghi nhận hoàn thì đơn chuyển REFUNDED. FALSE: chỉ hoàn tiền chuyển khoản thừa (EXTRA_TRANSFER), trạng thái đơn giữ nguyên. |
| `amount` | `numeric(19,4)` | — |  | Số tiền phải hoàn: tiền đơn (nếu refund_order) cộng các khoản chuyển thừa, tính lúc tạo phiếu hoặc lúc nối đơn. Phiếu MANUAL_FORM chưa nối đơn thì là số khách khai (ADR-0052). |
| `currency` | `character(3)` | — |  |  |
| `account_ciphertext` | `bytea` | có |  | Tài khoản nhận hoàn tiền (mã ngân hàng, số tài khoản, tên chủ tài khoản), AES-256-GCM tầng ứng dụng. Chỉ Operations Staff được phân công giải mã, sau khi xác thực lại. NULL ngay khi phiếu đóng. |
| `contact_ciphertext` | `bytea` | có |  | Email liên hệ (phiếu trước ADR-0031 có thể là số điện thoại), mã hóa riêng. Giữ thêm REFUND_CLAIM_CONTACT_RETENTION_DAYS ngày sau khi đóng phiếu rồi job xóa. |
| `pii_key_version` | `smallint` | — |  | Phiên bản khóa đã mã hóa hai khối trên — để xoay khóa mà vẫn đọc được phiếu cũ. |
| `consented_at` | `timestamp with time zone` | — |  | Thời điểm khách tick đồng ý xử lý dữ liệu cá nhân trên trang khiếu nại. |
| `assigned_to` | `uuid` | có |  |  |
| `assigned_at` | `timestamp with time zone` | có |  |  |
| `payout_reference` | `character varying(100)` | có |  | Mã giao dịch chuyển khoản hoàn tiền nhân viên nhập khi ghi nhận đã hoàn. Bắt buộc khi REFUNDED. |
| `resolution_note` | `text` | có |  |  |
| `resolved_by` | `uuid` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `closed_at` | `timestamp with time zone` | có |  |  |
| `account_purged_at` | `timestamp with time zone` | có |  |  |
| `contact_purged_at` | `timestamp with time zone` | có |  |  |
| `public_code` | `character(10)` | — |  | Mã khiếu nại khách dùng để tra cứu (ADR-0031): 10 ký tự Crockford Base32 ngẫu nhiên, hiển thị dạng KN-XXXXX-XXXXX. Không phải dữ liệu cá nhân — không bị xóa khi xóa khối tài khoản hay liên hệ. |
| `locale` | `character varying(5)` | — | `'vi'::character varying` | Ngôn ngữ trang khiếu nại lúc khách gửi — email gửi khách theo ngôn ngữ này (FR-ORD-37). |
| `source` | `refund_claim_source` | — | `'KIOSK_QR'::refund_claim_source` | KIOSK_QR: khách quét QR sự cố trên máy, phiếu có đơn ngay. MANUAL_FORM: khách điền form không cần mã (ADR-0052), order_id và brand_id NULL cho tới khi nhân viên nối đơn. |
| `reported_machine_id` | `uuid` | có |  | Máy khách khai trong form không cần mã (ADR-0052). |
| `reported_incident` | `refund_claim_incident` | có |  | Sự cố khách chọn trong form không cần mã (ADR-0052). |
| `reported_paid_at` | `timestamp with time zone` | có |  | Thời điểm trả tiền khách khai — dùng để tìm đơn có khả năng khớp (ADR-0052). |
| `reported_amount` | `numeric(19,4)` | có |  | Số tiền khách khai đã chuyển. Số tiền phải hoàn là amount, lấy theo đơn khi nối (ADR-0052). |
| `statement_ciphertext` | `bytea` | có |  | Phần khách gõ tự do (nội dung chuyển khoản, nước hoa, mô tả), AES-256-GCM tầng ứng dụng vì có thể chứa họ tên. Xóa cùng lúc với contact_ciphertext (ADR-0052). |
| `contact_digest` | `bytea` | có |  | HMAC của email viết thường — đếm phiếu đang mở của một email mà không cần giải mã. Xóa cùng lúc với contact_ciphertext (ADR-0052). |
| `linked_by` | `uuid` | có |  | Nhân viên đã đối chiếu và nối phiếu với đơn (ADR-0052). |
| `linked_at` | `timestamp with time zone` | có |  |  |

**Ràng buộc kiểm tra**

- `chk_refund_claim_account_purged_on_close` — `CHECK (((status = 'OPEN'::refund_claim_status) OR ((account_ciphertext IS NULL) AND (account_purged_at IS NOT NULL))))`
- `chk_refund_claim_amount_positive` — `CHECK ((amount > (0)::numeric))`
- `chk_refund_claim_assignment` — `CHECK (((assigned_to IS NULL) = (assigned_at IS NULL)))`
- `chk_refund_claim_closed_at` — `CHECK (((status = 'OPEN'::refund_claim_status) = (closed_at IS NULL)))`
- `chk_refund_claim_contact_purge` — `CHECK (((contact_purged_at IS NULL) OR (contact_ciphertext IS NULL)))`
- `chk_refund_claim_kiosk_has_order` — `CHECK (((source <> 'KIOSK_QR'::refund_claim_source) OR (order_id IS NOT NULL)))`
- `chk_refund_claim_locale` — `CHECK (((locale)::text = ANY ((ARRAY['vi'::character varying, 'en'::character varying])::text[])))`
- `chk_refund_claim_manual_link` — `CHECK ((num_nonnulls(linked_by, linked_at) = CASE WHEN ((source = 'MANUAL_FORM'::refund_claim_source) AND (order_id IS NOT NULL)) THEN 2 ELSE 0 END))`
- `chk_refund_claim_manual_report` — `CHECK ((num_nonnulls(reported_machine_id, reported_incident, reported_paid_at, reported_amount) = CASE source WHEN 'MANUAL_FORM'::refund_claim_source THEN 4 ELSE 0 END))`
- `chk_refund_claim_open_has_account` — `CHECK (((status <> 'OPEN'::refund_claim_status) OR (account_ciphertext IS NOT NULL)))`
- `chk_refund_claim_order_has_brand` — `CHECK (((order_id IS NULL) = (brand_id IS NULL)))`
- `chk_refund_claim_public_code` — `CHECK ((public_code ~ '^[0-9A-HJKMNP-TV-Z]{10}$'::text))`
- `chk_refund_claim_refunded_has_order` — `CHECK (((status <> 'REFUNDED'::refund_claim_status) OR (order_id IS NOT NULL)))`
- `chk_refund_claim_refunded_has_payout` — `CHECK (((status <> 'REFUNDED'::refund_claim_status) OR (payout_reference IS NOT NULL)))`
- `chk_refund_claim_rejected_has_note` — `CHECK (((status <> 'REJECTED'::refund_claim_status) OR (resolution_note IS NOT NULL)))`
- `chk_refund_claim_statement_purge` — `CHECK (((contact_purged_at IS NULL) OR ((statement_ciphertext IS NULL) AND (contact_digest IS NULL))))`

**Khóa ngoại**

- `fk_refund_claim_order_same_brand` — `FOREIGN KEY (order_id, brand_id) REFERENCES orders(id, brand_id)` — *ràng buộc cùng thương hiệu*
- `refund_claims_assigned_to_fkey` — `FOREIGN KEY (assigned_to) REFERENCES users(id)`
- `refund_claims_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `refund_claims_linked_by_fkey` — `FOREIGN KEY (linked_by) REFERENCES users(id)`
- `refund_claims_reported_machine_id_fkey` — `FOREIGN KEY (reported_machine_id) REFERENCES machines(id)`
- `refund_claims_resolved_by_fkey` — `FOREIGN KEY (resolved_by) REFERENCES users(id)`

**Index**

- `idx_refund_claims_assigned` — `USING btree (assigned_to, status)`
- `idx_refund_claims_contact_digest` — `USING btree (contact_digest) WHERE ((status = 'OPEN'::refund_claim_status) AND (contact_digest IS NOT NULL))`
- `idx_refund_claims_contact_purge` — `USING btree (closed_at) WHERE (contact_ciphertext IS NOT NULL)`
- `idx_refund_claims_status` — `USING btree (status, created_at)`
- `refund_claims_pkey` (UNIQUE) — `USING btree (id)`
- `uq_refund_claim_order` (UNIQUE) — `USING btree (order_id)`
- `uq_refund_claim_public_code` (UNIQUE) — `USING btree (public_code)`

### `camera_evidence`

Đoạn video hoặc ảnh trích từ camera an ninh độc lập với máy, gắn vào phiếu khiếu nại hoặc phiếu nạp (ADR-0032). Tệp nằm ở kho riêng tư, chỉ đọc qua đường dẫn ký có hạn. Xóa tệp thì giữ dòng: ai tải, lúc nào, SHA-256, purged_at.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `refund_claim_id` | `uuid` | có |  |  |
| `refill_session_id` | `uuid` | có |  |  |
| `kind` | `evidence_kind` | — |  |  |
| `storage_key` | `text` | có |  | Khóa đối tượng ở kho riêng tư. NULL khi tệp đã bị gỡ (removed_*) hoặc job xóa theo hạn (purged_at). |
| `content_type` | `character varying(50)` | — |  |  |
| `size_bytes` | `integer` | — |  |  |
| `sha256` | `character(64)` | — |  | SHA-256 (hex) của đúng tệp đã lưu, tính lúc tải lên — chứng minh hình không bị sửa sau đó. |
| `camera_label` | `character varying(100)` | — |  |  |
| `recorded_from` | `timestamp with time zone` | — |  | Đầu khoảng ghi, theo giờ hệ thống (đã trừ clock_offset_sec). Phải giao khung giờ hệ thống đề xuất. |
| `recorded_to` | `timestamp with time zone` | — |  |  |
| `clock_offset_sec` | `integer` | — | `0` | Giờ trên hình trừ giờ thật, giây — người tải đọc dấu giờ trên hình và đối chiếu khi tải lên. |
| `note` | `text` | có |  |  |
| `uploaded_by` | `uuid` | — |  |  |
| `uploaded_at` | `timestamp with time zone` | — | `now()` |  |
| `removed_by` | `uuid` | có |  |  |
| `removed_at` | `timestamp with time zone` | có |  |  |
| `removed_reason` | `text` | có |  |  |
| `purged_at` | `timestamp with time zone` | có |  |  |
| `slot_bottle_event_id` | `uuid` | có |  |  |

**Ràng buộc kiểm tra**

- `chk_evidence_file_present` — `CHECK (((storage_key IS NULL) = ((purged_at IS NOT NULL) OR (removed_by IS NOT NULL))))`
- `chk_evidence_one_target` — `CHECK ((num_nonnulls(refund_claim_id, refill_session_id, slot_bottle_event_id) = 1))`
- `chk_evidence_recorded_range` — `CHECK ((recorded_to > recorded_from))`
- `chk_evidence_removed` — `CHECK ((((removed_by IS NULL) = (removed_at IS NULL)) AND ((removed_by IS NULL) = (removed_reason IS NULL))))`
- `chk_evidence_sha256` — `CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))`
- `chk_evidence_size_positive` — `CHECK ((size_bytes > 0))`

**Khóa ngoại**

- `camera_evidence_refill_session_id_fkey` — `FOREIGN KEY (refill_session_id) REFERENCES refill_sessions(id)`
- `camera_evidence_refund_claim_id_fkey` — `FOREIGN KEY (refund_claim_id) REFERENCES refund_claims(id)`
- `camera_evidence_removed_by_fkey` — `FOREIGN KEY (removed_by) REFERENCES users(id)`
- `camera_evidence_slot_bottle_event_id_fkey` — `FOREIGN KEY (slot_bottle_event_id) REFERENCES slot_bottle_events(id)`
- `camera_evidence_uploaded_by_fkey` — `FOREIGN KEY (uploaded_by) REFERENCES users(id)`

**Index**

- `camera_evidence_pkey` (UNIQUE) — `USING btree (id)`
- `idx_evidence_bottle_event` — `USING btree (slot_bottle_event_id) WHERE (slot_bottle_event_id IS NOT NULL)`
- `idx_evidence_claim` — `USING btree (refund_claim_id) WHERE (refund_claim_id IS NOT NULL)`
- `idx_evidence_refill` — `USING btree (refill_session_id) WHERE (refill_session_id IS NOT NULL)`
- `idx_evidence_stored` — `USING btree (uploaded_at) WHERE (storage_key IS NOT NULL)`

### `footage_requests`

Yêu cầu trích hình camera cho một phiếu nạp, do Brand Admin gửi (ADR-0032, FR-INV-39). Đóng FULFILLED khi đã gắn bằng chứng, UNAVAILABLE khi không có hình (bắt buộc response_note).

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `refill_session_id` | `uuid` | có |  |  |
| `brand_id` | `uuid` | có |  |  |
| `status` | `footage_request_status` | — | `'OPEN'::footage_request_status` |  |
| `reason` | `text` | — |  |  |
| `requested_by` | `uuid` | có |  |  |
| `response_note` | `text` | có |  |  |
| `resolved_by` | `uuid` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `resolved_at` | `timestamp with time zone` | có |  |  |
| `slot_bottle_event_id` | `uuid` | có |  | Yêu cầu trích hình cho một sự kiện chai (ADR-0066 mục 5); hệ thống tự tạo thì requested_by rỗng. |
| `assigned_to` | `uuid` | có |  | Nhân viên vận hành phụ trách máy lúc tạo yêu cầu (ADR-0066 mục 2). NULL khi máy chưa có người phụ trách. |

**Ràng buộc kiểm tra**

- `chk_footage_request_one_target` — `CHECK ((num_nonnulls(refill_session_id, slot_bottle_event_id) = 1))`
- `chk_footage_request_refill_has_brand` — `CHECK (((refill_session_id IS NULL) OR ((brand_id IS NOT NULL) AND (requested_by IS NOT NULL))))`
- `chk_footage_request_resolved` — `CHECK ((((status = 'OPEN'::footage_request_status) = (resolved_at IS NULL)) AND ((status = 'OPEN'::footage_request_status) = (resolved_by IS NULL))))`
- `chk_footage_request_system_only_for_events` — `CHECK (((requested_by IS NOT NULL) OR (slot_bottle_event_id IS NOT NULL)))`
- `chk_footage_request_unavailable_has_note` — `CHECK (((status <> 'UNAVAILABLE'::footage_request_status) OR (response_note IS NOT NULL)))`

**Khóa ngoại**

- `fk_footage_request_session_same_brand` — `FOREIGN KEY (refill_session_id, brand_id) REFERENCES refill_sessions(id, brand_id)` — *ràng buộc cùng thương hiệu*
- `footage_requests_assigned_to_fkey` — `FOREIGN KEY (assigned_to) REFERENCES users(id)`
- `footage_requests_requested_by_fkey` — `FOREIGN KEY (requested_by) REFERENCES users(id)`
- `footage_requests_resolved_by_fkey` — `FOREIGN KEY (resolved_by) REFERENCES users(id)`
- `footage_requests_slot_bottle_event_id_fkey` — `FOREIGN KEY (slot_bottle_event_id) REFERENCES slot_bottle_events(id)`

**Index**

- `footage_requests_pkey` (UNIQUE) — `USING btree (id)`
- `idx_footage_requests_brand` — `USING btree (brand_id, created_at)`
- `uq_footage_request_event_open` (UNIQUE) — `USING btree (slot_bottle_event_id) WHERE ((status = 'OPEN'::footage_request_status) AND (slot_bottle_event_id IS NOT NULL))`
- `uq_footage_request_open` (UNIQUE) — `USING btree (refill_session_id) WHERE (status = 'OPEN'::footage_request_status)`

## Nhóm Operations

Cảnh báo, bảo trì, yêu cầu bổ sung, thông báo và nhật ký kiểm toán. `alerts.brand_id` và `maintenance_tickets.brand_id` gần như luôn NULL — danh sách thương hiệu bị ảnh hưởng suy ra lúc đọc bằng join `slot_rentals` (FR-ALR-09, FR-MNT-07).

### `alerts`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | có |  | CHỈ có giá trị với cảnh báo mức slot, khi biết chắc một thương hiệu (vd FR-ALR-02). NULL với cảnh báo mức máy (FR-ALR-01/03/05) vì có thể ảnh hưởng nhiều thương hiệu cùng lúc — FR-ALR-09 suy ra danh sách thương hiệu bị ảnh hưởng lúc đọc, bằng cách join slot_rentals đang hiệu lực của máy, KHÔNG lấy từ cột này. |
| `machine_id` | `uuid` | — |  |  |
| `slot_id` | `uuid` | có |  |  |
| `type` | `character varying(80)` | — |  |  |
| `severity` | `alert_severity` | — |  |  |
| `status` | `alert_status` | — | `'OPEN'::alert_status` |  |
| `deduplication_key` | `character varying(255)` | — |  |  |
| `title` | `character varying(250)` | — |  |  |
| `description` | `text` | có |  |  |
| `first_occurred_at` | `timestamp with time zone` | — |  |  |
| `last_occurred_at` | `timestamp with time zone` | — |  |  |
| `occurrence_count` | `integer` | — | `1` |  |
| `acknowledged_by` | `uuid` | có |  |  |
| `acknowledged_at` | `timestamp with time zone` | có |  |  |
| `assigned_to` | `uuid` | có |  |  |
| `resolved_by` | `uuid` | có |  |  |
| `resolved_at` | `timestamp with time zone` | có |  |  |
| `resolution` | `text` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `escalated_at` | `timestamp with time zone` | có |  | Lúc nâng mức vì quá ALERT_ESCALATE_AFTER_HOURS chưa xử lý. Mỗi cảnh báo chỉ nâng một lần (FR-ALR-14). |

**Ràng buộc kiểm tra**

- `chk_alert_occurrence_positive` — `CHECK ((occurrence_count > 0))`

**Khóa ngoại**

- `alerts_acknowledged_by_fkey` — `FOREIGN KEY (acknowledged_by) REFERENCES users(id)`
- `alerts_assigned_to_fkey` — `FOREIGN KEY (assigned_to) REFERENCES users(id)`
- `alerts_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `alerts_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id)`
- `alerts_resolved_by_fkey` — `FOREIGN KEY (resolved_by) REFERENCES users(id)`
- `alerts_slot_id_fkey` — `FOREIGN KEY (slot_id) REFERENCES machine_slots(id)`

**Index**

- `alerts_pkey` (UNIQUE) — `USING btree (id)`
- `idx_alerts_brand` — `USING btree (brand_id, status, severity, created_at)`
- `idx_alerts_escalation` — `USING btree (first_occurred_at) WHERE ((escalated_at IS NULL) AND (status = ANY (ARRAY['OPEN'::alert_status, 'ACKNOWLEDGED'::alert_status, 'IN_PROGRESS'::alert_status])))`
- `idx_alerts_machine` — `USING btree (machine_id)`
- `uq_alert_dedup_unresolved` (UNIQUE) — `USING btree (deduplication_key) WHERE (status = ANY (ARRAY['OPEN'::alert_status, 'ACKNOWLEDGED'::alert_status, 'IN_PROGRESS'::alert_status]))`

### `maintenance_tickets`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | có |  | Hầu như luôn NULL: phiếu bảo trì là tài nguyên của nền tảng/máy, không thuộc thương hiệu nào. FR-MNT-07 thông báo cho mọi Brand Admin có slot trên máy, suy ra bằng join slot_rentals đang hiệu lực — không lưu ở đây. |
| `machine_id` | `uuid` | — |  |  |
| `source_alert_id` | `uuid` | có |  |  |
| `ticket_number` | `character varying(80)` | — |  |  |
| `category` | `character varying(100)` | — |  |  |
| `severity` | `alert_severity` | — |  |  |
| `priority` | `ticket_priority` | — |  |  |
| `status` | `ticket_status` | — | `'OPEN'::ticket_status` |  |
| `assigned_to` | `uuid` | có |  |  |
| `due_at` | `timestamp with time zone` | có |  |  |
| `started_at` | `timestamp with time zone` | có |  |  |
| `resolved_at` | `timestamp with time zone` | có |  |  |
| `closed_at` | `timestamp with time zone` | có |  |  |
| `diagnosis` | `text` | có |  |  |
| `corrective_action` | `text` | có |  |  |
| `replacement_parts` | `jsonb` | có |  |  |
| `cost` | `numeric(19,4)` | có |  |  |
| `post_test_result` | `character varying(30)` | có |  |  |
| `post_tested_by` | `uuid` | có |  |  |
| `post_tested_at` | `timestamp with time zone` | có |  |  |
| `downtime_minutes` | `integer` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `warranty_provider` | `character varying(200)` | có |  | Nhà cung cấp bảo hành, tùy chọn khi tạo phiếu WARRANTY. |
| `warranty_reference` | `character varying(100)` | có |  | Mã phiếu bảo hành của nhà cung cấp, nhập khi gửi bảo hành. Chỉ phiếu WARRANTY có (FR-MNT-20). |

**Ràng buộc kiểm tra**

- `chk_downtime_nonnegative` — `CHECK (((downtime_minutes IS NULL) OR (downtime_minutes >= 0)))`
- `chk_ticket_cost_nonnegative` — `CHECK (((cost IS NULL) OR (cost >= (0)::numeric)))`
- `chk_ticket_warranty_provider` — `CHECK (((warranty_provider IS NULL) OR ((category)::text = 'WARRANTY'::text)))`
- `chk_ticket_warranty_reference` — `CHECK (((warranty_reference IS NULL) OR ((category)::text = 'WARRANTY'::text)))`

**Khóa ngoại**

- `maintenance_tickets_assigned_to_fkey` — `FOREIGN KEY (assigned_to) REFERENCES users(id)`
- `maintenance_tickets_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `maintenance_tickets_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id)`
- `maintenance_tickets_post_tested_by_fkey` — `FOREIGN KEY (post_tested_by) REFERENCES users(id)`
- `maintenance_tickets_source_alert_id_fkey` — `FOREIGN KEY (source_alert_id) REFERENCES alerts(id)`

**Index**

- `idx_tickets_machine` — `USING btree (machine_id, status, assigned_to, due_at)`
- `idx_tickets_unfinished_due` — `USING btree (due_at) WHERE ((status <> 'CLOSED'::ticket_status) AND ((post_test_result)::text IS DISTINCT FROM 'PASS'::text))`
- `maintenance_tickets_pkey` (UNIQUE) — `USING btree (id)`
- `uq_ticket_number` (UNIQUE) — `USING btree (ticket_number)`
- `uq_ticket_source_alert` (UNIQUE) — `USING btree (source_alert_id) WHERE (source_alert_id IS NOT NULL)`

### `maintenance_activities`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `ticket_id` | `uuid` | — |  |  |
| `actor_id` | `uuid` | — |  |  |
| `activity_type` | `character varying(80)` | — |  |  |
| `from_status` | `ticket_status` | có |  |  |
| `to_status` | `ticket_status` | có |  |  |
| `notes` | `text` | có |  |  |
| `attachments` | `jsonb` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |

**Khóa ngoại**

- `maintenance_activities_actor_id_fkey` — `FOREIGN KEY (actor_id) REFERENCES users(id)`
- `maintenance_activities_ticket_id_fkey` — `FOREIGN KEY (ticket_id) REFERENCES maintenance_tickets(id)`

**Index**

- `idx_maintenance_activities` — `USING btree (ticket_id, created_at)`
- `maintenance_activities_pkey` (UNIQUE) — `USING btree (id)`

### `refill_requests`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  |  |
| `slot_rental_id` | `uuid` | — |  |  |
| `slot_id` | `uuid` | — |  |  |
| `fragrance_product_id` | `uuid` | — |  |  |
| `reason` | `refill_request_reason` | — |  |  |
| `status` | `refill_request_status` | — | `'SUBMITTED'::refill_request_status` |  |
| `requested_by` | `uuid` | — |  |  |
| `reviewed_by` | `uuid` | có |  |  |
| `rejection_reason` | `text` | có |  |  |
| `scheduled_at` | `timestamp with time zone` | có |  |  |
| `refill_session_id` | `uuid` | có |  | Phiên nạp thực tế liên kết (FR-RFQ-08). Chỉ đặt được COMPLETED khi cột này có giá trị (FR-RFQ-09) — chk_refill_request_completed_has_session. |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `note` | `text` | có |  | Ghi chú của Brand Admin khi tạo yêu cầu (RefillRequestCreate.note). |

**Ràng buộc kiểm tra**

- `chk_refill_request_completed_has_session` — `CHECK ((((status)::text <> 'COMPLETED'::text) OR (refill_session_id IS NOT NULL)))`

**Khóa ngoại**

- `fk_refill_request_rental_same_brand` — `FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals(id, brand_id)` — *ràng buộc cùng thương hiệu*
- `refill_requests_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `refill_requests_fragrance_product_id_fkey` — `FOREIGN KEY (fragrance_product_id) REFERENCES fragrance_products(id)`
- `refill_requests_refill_session_id_fkey` — `FOREIGN KEY (refill_session_id) REFERENCES refill_sessions(id)`
- `refill_requests_requested_by_fkey` — `FOREIGN KEY (requested_by) REFERENCES users(id)`
- `refill_requests_reviewed_by_fkey` — `FOREIGN KEY (reviewed_by) REFERENCES users(id)`
- `refill_requests_slot_id_fkey` — `FOREIGN KEY (slot_id) REFERENCES machine_slots(id)`
- `refill_requests_slot_rental_id_fkey` — `FOREIGN KEY (slot_rental_id) REFERENCES slot_rentals(id)`

**Index**

- `idx_refill_requests_brand` — `USING btree (brand_id, status, created_at)`
- `idx_refill_requests_rental` — `USING btree (slot_rental_id)`
- `idx_refill_requests_slot` — `USING btree (slot_id, status)`
- `refill_requests_pkey` (UNIQUE) — `USING btree (id)`
- `uq_refill_request_open` (UNIQUE) — `USING btree (slot_id) WHERE (status = ANY (ARRAY['SUBMITTED'::refill_request_status, 'ACCEPTED'::refill_request_status, 'SCHEDULED'::refill_request_status]))`

### `notifications`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | có |  | Thương hiệu của sự kiện — để Super Admin lọc bằng chứng gửi (ADR-0017). NULL = thông báo nội bộ nền tảng, ví dụ phân công cảnh báo mức máy hay phiếu bảo trì (ADR-0029). |
| `recipient_user_id` | `uuid` | — |  |  |
| `type` | `character varying(80)` | — |  |  |
| `channel` | `character varying(30)` | — |  |  |
| `subject` | `character varying(250)` | có |  |  |
| `content` | `text` | — |  |  |
| `status` | `notification_status` | — | `'PENDING'::notification_status` |  |
| `sent_at` | `timestamp with time zone` | có |  |  |
| `read_at` | `timestamp with time zone` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `recipient_address` | `character varying(320)` | có |  | Hòm thư nhận tại thời điểm gửi (FR-ALR-16 AC2) — chụp lại, không đọc lại từ users. |
| `reference_id` | `character varying(100)` | có |  | Mã sự kiện nghiệp vụ sinh ra thông báo, ví dụ id phiên thanh toán thuê slot (FR-ALR-16 AC2). |
| `provider_message_id` | `character varying(255)` | có |  | Mã thư do dịch vụ email trả về khi nhận gửi (FR-ALR-16 AC2). |
| `delivery_attempts` | `integer` | — | `0` | Số lần đã thử gửi email. Job dừng tự thử khi đạt EMAIL_MAX_ATTEMPTS (FR-ALR-16 AC3). |
| `last_attempt_at` | `timestamp with time zone` | có |  |  |
| `last_error` | `text` | có |  | Phản hồi lỗi của dịch vụ email ở lần thử gần nhất (FR-ALR-16 AC2). |

**Ràng buộc kiểm tra**

- `chk_notification_attempts_nonnegative` — `CHECK ((delivery_attempts >= 0))`

**Khóa ngoại**

- `notifications_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `notifications_recipient_user_id_fkey` — `FOREIGN KEY (recipient_user_id) REFERENCES users(id)`

**Index**

- `idx_notifications_email_outbox` — `USING btree (status, last_attempt_at) WHERE (((channel)::text = 'EMAIL'::text) AND (status = ANY (ARRAY['PENDING'::notification_status, 'FAILED'::notification_status])))`
- `idx_notifications_recipient` — `USING btree (recipient_user_id, status, created_at)`
- `notifications_pkey` (UNIQUE) — `USING btree (id)`

### `audit_logs`

CHỈ THÊM MỚI. Không sửa, không xóa — được cưỡng chế ở §11 bằng cả quyền lẫn trigger (FR-AUD-09, NFR-SEC-08).

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | có |  | NULL với sự kiện mức nền tảng. |
| `actor_type` | `character varying(30)` | — |  |  |
| `actor_id` | `uuid` | có |  |  |
| `action` | `character varying(150)` | — |  |  |
| `target_type` | `character varying(100)` | — |  |  |
| `target_id` | `uuid` | có |  |  |
| `source_ip` | `inet` | có |  |  |
| `user_agent` | `text` | có |  |  |
| `severity` | `character varying(30)` | — | `'INFO'::character varying` |  |
| `before_data` | `jsonb` | có |  |  |
| `after_data` | `jsonb` | có |  |  |
| `metadata` | `jsonb` | có |  |  |
| `occurred_at` | `timestamp with time zone` | — | `now()` |  |

**Khóa ngoại**

- `audit_logs_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`

**Index**

- `audit_logs_pkey` (UNIQUE) — `USING btree (id)`
- `idx_audit_actor` — `USING btree (actor_id, occurred_at)`
- `idx_audit_brand` — `USING btree (brand_id, occurred_at)`
- `idx_audit_target` — `USING btree (target_type, target_id)`

## Nhóm Device và IoT

Thông tin xác thực thiết bị, sự kiện và telemetry. Cấu trúc bản tin trên đường truyền nằm ở `spec/contracts/mqtt.md`.

### `device_credentials`

Mỗi máy một bộ thông tin xác thực riêng, không dùng chung (FR-MCH-02, NFR-SEC-07). Chỉ lưu băm/khóa công khai, không lưu bí mật gốc (NFR-SEC-05).

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `machine_id` | `uuid` | — |  |  |
| `credential_identifier` | `character varying(200)` | — |  |  |
| `public_key_or_secret_hash` | `text` | — |  |  |
| `certificate_fingerprint` | `character varying(255)` | có |  |  |
| `status` | `credential_status` | — | `'ACTIVE'::credential_status` |  |
| `issued_at` | `timestamp with time zone` | — |  |  |
| `expires_at` | `timestamp with time zone` | có |  |  |
| `revoked_at` | `timestamp with time zone` | có |  |  |
| `last_authenticated_at` | `timestamp with time zone` | có |  |  |

**Khóa ngoại**

- `device_credentials_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id)`

**Index**

- `device_credentials_credential_identifier_key` (UNIQUE) — `USING btree (credential_identifier)`
- `device_credentials_machine_id_key` (UNIQUE) — `USING btree (machine_id)`
- `device_credentials_pkey` (UNIQUE) — `USING btree (id)`

### `device_events`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `machine_id` | `uuid` | — |  |  |
| `device_event_id` | `character varying(150)` | — |  |  |
| `event_type` | `character varying(100)` | — |  |  |
| `occurred_at` | `timestamp with time zone` | — |  |  |
| `received_at` | `timestamp with time zone` | — | `now()` |  |
| `payload` | `jsonb` | có |  |  |

**Khóa ngoại**

- `device_events_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id)`

**Index**

- `device_events_pkey` (UNIQUE) — `USING btree (id)`
- `idx_device_events_time` — `USING btree (machine_id, occurred_at)`
- `uq_device_event` (UNIQUE) — `USING btree (machine_id, device_event_id)`

### `sensor_readings`

Telemetry theo FR-IOT-04, lưu lịch sử phục vụ báo cáo và phân tích (FR-IOT-14).

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `machine_id` | `uuid` | — |  |  |
| `slot_id` | `uuid` | có |  |  |
| `reading_type` | `character varying(100)` | — |  |  |
| `numeric_value` | `numeric(18,6)` | có |  |  |
| `unit` | `character varying(30)` | có |  |  |
| `payload` | `jsonb` | có |  |  |
| `measured_at` | `timestamp with time zone` | — |  |  |
| `received_at` | `timestamp with time zone` | — | `now()` |  |

**Khóa ngoại**

- `sensor_readings_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id)`
- `sensor_readings_slot_id_fkey` — `FOREIGN KEY (slot_id) REFERENCES machine_slots(id)`

**Index**

- `idx_sensor_readings` — `USING btree (machine_id, slot_id, measured_at)`
- `sensor_readings_pkey` (UNIQUE) — `USING btree (id)`

## Bảng chưa xếp nhóm

Những bảng sau có trong CSDL nhưng chưa được xếp vào nhóm nào trong `scripts/gen-data-dictionary.ts`. Bổ sung vào `GROUPS` rồi sinh lại.

### `bottle_return_damage_reports`

Thương hiệu báo chai hỏng khi vận chuyển trả hàng (FR-EXP-31). Mỗi chai chỉ báo một lần. Duyệt thì chai sang DAMAGED và tính bồi thường trong cùng transaction.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `bottle_return_id` | `uuid` | — |  |  |
| `bottle_id` | `uuid` | — |  |  |
| `brand_id` | `uuid` | — |  |  |
| `description` | `text` | — |  |  |
| `evidence_url` | `character varying(2048)` | — |  | Link https do thương hiệu cung cấp. Máy chủ không tải link này (tránh SSRF). |
| `status` | `return_damage_report_status` | — | `'PENDING'::return_damage_report_status` |  |
| `decided_by` | `uuid` | có |  |  |
| `decided_at` | `timestamp with time zone` | có |  |  |
| `decision_note` | `text` | có |  |  |
| `created_by` | `uuid` | — |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_damage_report_decision` — `CHECK ((((status = 'PENDING'::return_damage_report_status) = (decided_at IS NULL)) AND ((decided_at IS NULL) = (decided_by IS NULL))))`
- `chk_damage_report_description` — `CHECK ((btrim(description) <> ''::text))`
- `chk_damage_report_evidence_https` — `CHECK (((evidence_url)::text ~~ 'https://%'::text))`
- `chk_damage_report_reject_reason` — `CHECK (((status <> 'REJECTED'::return_damage_report_status) OR (COALESCE(btrim(decision_note), ''::text) <> ''::text)))`

**Khóa ngoại**

- `bottle_return_damage_reports_created_by_fkey` — `FOREIGN KEY (created_by) REFERENCES users(id)`
- `bottle_return_damage_reports_decided_by_fkey` — `FOREIGN KEY (decided_by) REFERENCES users(id)`
- `fk_damage_report_bottle_brand` — `FOREIGN KEY (bottle_id, brand_id) REFERENCES bottles(id, brand_id)`
- `fk_damage_report_return_brand` — `FOREIGN KEY (bottle_return_id, brand_id) REFERENCES bottle_returns(id, brand_id)`

**Index**

- `bottle_return_damage_reports_pkey` (UNIQUE) — `USING btree (id)`
- `idx_return_damage_reports_pending` — `USING btree (created_at) WHERE (status = 'PENDING'::return_damage_report_status)`
- `idx_return_damage_reports_return` — `USING btree (bottle_return_id)`
- `uq_return_damage_report_bottle` (UNIQUE) — `USING btree (bottle_id)`

### `brand_payout_grace_fees`

Phần phí ân hạn đã trừ vào từng kỳ chi trả (FR-REV-08). Chỉ REV ghi, lúc chốt kỳ. Một khoản phí có thể chia cho nhiều kỳ; tổng không vượt khoản phí.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `payout_id` | `uuid` | — |  |  |
| `rental_grace_fee_id` | `uuid` | — |  |  |
| `brand_id` | `uuid` | — |  |  |
| `amount` | `numeric(19,4)` | — |  |  |

**Ràng buộc kiểm tra**

- `chk_payout_grace_fee_amount_positive` — `CHECK ((amount > (0)::numeric))`

**Khóa ngoại**

- `fk_payout_grace_fee_fee_brand` — `FOREIGN KEY (rental_grace_fee_id, brand_id) REFERENCES rental_grace_fees(id, brand_id)`
- `fk_payout_grace_fee_payout_brand` — `FOREIGN KEY (payout_id, brand_id) REFERENCES brand_payouts(id, brand_id)`

**Index**

- `brand_payout_grace_fees_pkey` (UNIQUE) — `USING btree (payout_id, rental_grace_fee_id)`
- `idx_payout_grace_fees_fee` — `USING btree (rental_grace_fee_id)`

### `decant_sessions`

Phiếu chiết (FR-INV-40, ADR-0038 mục 5.2): kho mở nguyên originalCount chai gốc của một lô, rót hết sang các chai nền tảng. Không sửa, không xóa; nhập sai thì hủy khi chai nền tảng chưa dùng (ADR-0041), còn lại ghi điều chỉnh tồn kho.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  |  |
| `batch_id` | `uuid` | — |  |  |
| `original_count` | `integer` | — |  |  |
| `volume_in_ml` | `numeric(14,4)` | — |  | Tổng current_estimated_ml của các chai gốc đã mở, đọc lúc chiết. |
| `volume_out_ml` | `numeric(14,4)` | — |  | Tổng dung tích thực rót vào các chai nền tảng sinh ra. |
| `loss_ml` | `numeric(14,4)` | — |  | Hao hụt = volume_in_ml − volume_out_ml. Quá DECANT_LOSS_MAX_PERCENT phần trăm thì bắt buộc notes và thông báo cho thương hiệu. |
| `notes` | `text` | có |  |  |
| `photos` | `jsonb` | — | `'[]'::jsonb` | Mảng {"url": …}: ảnh chai gốc còn niêm phong của nhà sản xuất trước khi mở. Ít nhất một ảnh. |
| `performed_by` | `uuid` | — |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `cancelled_at` | `timestamp with time zone` | có |  | Thời điểm hủy phiếu (ADR-0041). Ba cột cancelled_at, cancelled_by, cancel_reason cùng NULL hoặc cùng có giá trị. |
| `cancelled_by` | `uuid` | có |  |  |
| `cancel_reason` | `text` | có |  |  |
| `cancelled_bottles` | `jsonb` | — | `'[]'::jsonb` | Mảng {"identifier", "kind", "volumeMl"}: các chai phiếu đã đổi, ghi lúc hủy (ADR-0041). Không chứa mã tem. Số chai PLATFORM trong mảng được cộng vào số thứ tự chai nền tảng để mã chai không dùng lại. |

**Ràng buộc kiểm tra**

- `chk_decant_cancel_complete` — `CHECK ((((cancelled_at IS NULL) = (cancelled_by IS NULL)) AND ((cancelled_at IS NULL) = (cancel_reason IS NULL))))`
- `chk_decant_cancelled_bottles_array` — `CHECK ((jsonb_typeof(cancelled_bottles) = 'array'::text))`
- `chk_decant_loss_nonnegative` — `CHECK ((loss_ml >= (0)::numeric))`
- `chk_decant_original_count_positive` — `CHECK ((original_count > 0))`
- `chk_decant_photos_array` — `CHECK ((jsonb_typeof(photos) = 'array'::text))`
- `chk_decant_volume_balance` — `CHECK ((volume_in_ml = (volume_out_ml + loss_ml)))`
- `chk_decant_volume_in_positive` — `CHECK ((volume_in_ml > (0)::numeric))`
- `chk_decant_volume_out_positive` — `CHECK ((volume_out_ml > (0)::numeric))`

**Khóa ngoại**

- `decant_sessions_batch_id_fkey` — `FOREIGN KEY (batch_id) REFERENCES inventory_batches(id)`
- `decant_sessions_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `decant_sessions_cancelled_by_fkey` — `FOREIGN KEY (cancelled_by) REFERENCES users(id)`
- `decant_sessions_performed_by_fkey` — `FOREIGN KEY (performed_by) REFERENCES users(id)`
- `fk_decant_batch_same_brand` — `FOREIGN KEY (batch_id, brand_id) REFERENCES inventory_batches(id, brand_id)` — *ràng buộc cùng thương hiệu*

**Index**

- `decant_sessions_pkey` (UNIQUE) — `USING btree (id)`
- `idx_decant_sessions_batch` — `USING btree (batch_id)`
- `idx_decant_sessions_brand_created` — `USING btree (brand_id, created_at)`
- `uq_decant_session_id_brand` (UNIQUE) — `USING btree (id, brand_id)`

### `device_test_commands`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `session_id` | `uuid` | — |  |  |
| `command_token` | `character varying(100)` | — |  |  |
| `action` | `character varying(30)` | — |  |  |
| `wire_action` | `character varying(64)` | — |  |  |
| `arguments` | `jsonb` | — | `'{}'::jsonb` |  |
| `sequence` | `integer` | có |  |  |
| `status` | `character varying(20)` | — | `'QUEUED'::character varying` |  |
| `expires_at` | `timestamp with time zone` | có |  |  |
| `responded_at` | `timestamp with time zone` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `device_test_commands_status_check` — `CHECK (((status)::text = ANY ((ARRAY['QUEUED'::character varying, 'SENT'::character varying, 'ACCEPTED'::character varying, 'REJECTED'::character varying, 'EXPIRED'::character varying, 'FAILED'::character varying])::text[])))`

**Khóa ngoại**

- `device_test_commands_session_id_fkey` — `FOREIGN KEY (session_id) REFERENCES device_test_sessions(id) ON DELETE CASCADE`

**Index**

- `device_test_commands_command_token_key` (UNIQUE) — `USING btree (command_token)`
- `device_test_commands_pkey` (UNIQUE) — `USING btree (id)`
- `idx_device_test_commands_queue` — `USING btree (session_id, status, created_at)`

### `device_test_sessions`

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `machine_id` | `uuid` | — |  |  |
| `owner_id` | `uuid` | — |  |  |
| `context_kind` | `character varying(20)` | — |  |  |
| `context_id` | `uuid` | có |  |  |
| `status` | `character varying(20)` | — | `'PREPARING'::character varying` |  |
| `previous_mode` | `machine_operating_mode` | — |  |  |
| `previous_ticket_id` | `uuid` | có |  |  |
| `reason` | `character varying(255)` | có |  |  |
| `lease_until` | `timestamp with time zone` | — |  |  |
| `next_sequence` | `integer` | — | `0` |  |
| `capability_confirmed` | `boolean` | — | `false` |  |
| `last_keepalive_at` | `timestamp with time zone` | có |  |  |
| `last_keepalive_token` | `character varying(100)` | có |  |  |
| `last_keepalive_sequence` | `integer` | có |  |  |
| `last_device_at` | `timestamp with time zone` | có |  |  |
| `device_state` | `jsonb` | có |  |  |
| `stop_requested_at` | `timestamp with time zone` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `device_test_sessions_check` — `CHECK ((((context_kind)::text = 'MACHINE'::text) = (context_id IS NULL)))`
- `device_test_sessions_context_kind_check` — `CHECK (((context_kind)::text = ANY ((ARRAY['MACHINE'::character varying, 'REFILL'::character varying, 'MAINTENANCE'::character varying])::text[])))`
- `device_test_sessions_next_sequence_check` — `CHECK ((next_sequence >= 0))`
- `device_test_sessions_status_check` — `CHECK (((status)::text = ANY ((ARRAY['PREPARING'::character varying, 'STARTING'::character varying, 'ACTIVE'::character varying, 'STOPPING'::character varying, 'ENDED'::character varying, 'FAILED'::character varying])::text[])))`

**Khóa ngoại**

- `device_test_sessions_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE`
- `device_test_sessions_owner_id_fkey` — `FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE`

**Index**

- `device_test_sessions_pkey` (UNIQUE) — `USING btree (id)`
- `idx_device_test_lease` — `USING btree (status, lease_until)`
- `uq_device_test_machine_active` (UNIQUE) — `USING btree (machine_id) WHERE ((status)::text = ANY ((ARRAY['PREPARING'::character varying, 'STARTING'::character varying, 'ACTIVE'::character varying, 'STOPPING'::character varying])::text[]))`

### `empty_bottle_issues`

ADR-0061: phiếu cấp chai nền tảng rỗng cho thương hiệu tự chiết (quản lý theo số lượng).

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `brand_id` | `uuid` | — |  |  |
| `requested_quantity` | `integer` | — |  |  |
| `issued_quantity` | `integer` | có |  |  |
| `received_quantity` | `integer` | có |  |  |
| `status` | `empty_bottle_issue_status` | — | `'REQUESTED'::empty_bottle_issue_status` |  |
| `notes` | `text` | có |  |  |
| `discrepancy_notes` | `text` | có |  |  |
| `requested_by` | `uuid` | — |  |  |
| `issued_by` | `uuid` | có |  |  |
| `issued_at` | `timestamp with time zone` | có |  |  |
| `received_by` | `uuid` | có |  |  |
| `received_at` | `timestamp with time zone` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `shipping_address` | `text` | có |  | ADR-0061: địa chỉ nhận chai rỗng của thương hiệu (nhập tay hoặc lấy từ brands.address). |
| `packing_photo_urls` | `jsonb` | — | `'[]'::jsonb` | ADR-0061: mảng URL ảnh đóng gói chai rỗng do Inventory Staff chụp khi xuất gửi cho brand. |
| `seal_codes` | `jsonb` | — | `'[]'::jsonb` | ADR-0061: mảng mã tem niêm phong hệ thống tự sinh theo số chai rỗng brand xác nhận đã nhận. Ẩn (null) đối với Inventory Staff. |
| `planned_volume_ml` | `numeric(14,4)` | có |  | ADR-0061: tổng dung tích (ml) brand dự kiến chiết gửi về kho, làm căn cứ gợi ý số chai rỗng 500 ml. |
| `box_seal_code` | `character varying(16)` | có |  | ADR-0061: mã tem niêm phong dán thùng gửi chai rỗng cho brand (sinh khi kho xuất). |
| `unboxing_evidence` | `jsonb` | — | `'[]'::jsonb` | ADR-0061: bằng chứng ảnh/video khui thùng chai rỗng do brand tải khi xác nhận nhận hàng. |

**Ràng buộc kiểm tra**

- `chk_empty_issue_discrepancy_notes` — `CHECK (((status <> 'DISCREPANCY'::empty_bottle_issue_status) OR ((discrepancy_notes IS NOT NULL) AND (length(TRIM(BOTH FROM discrepancy_notes)) > 0))))`
- `chk_empty_issue_issued_fields` — `CHECK (((status = ANY (ARRAY['REQUESTED'::empty_bottle_issue_status, 'CANCELLED'::empty_bottle_issue_status])) OR ((issued_quantity IS NOT NULL) AND (issued_by IS NOT NULL) AND (issued_at IS NOT NULL))))`
- `chk_empty_issue_issued_positive` — `CHECK (((issued_quantity IS NULL) OR (issued_quantity > 0)))`
- `chk_empty_issue_packing_photos` — `CHECK ((jsonb_typeof(packing_photo_urls) = 'array'::text))`
- `chk_empty_issue_planned_volume_positive` — `CHECK (((planned_volume_ml IS NULL) OR (planned_volume_ml > (0)::numeric)))`
- `chk_empty_issue_received_fields` — `CHECK (((status <> ALL (ARRAY['RECEIVED'::empty_bottle_issue_status, 'DISCREPANCY'::empty_bottle_issue_status])) OR ((received_quantity IS NOT NULL) AND (received_by IS NOT NULL) AND (received_at IS NOT NULL))))`
- `chk_empty_issue_received_nonnegative` — `CHECK (((received_quantity IS NULL) OR (received_quantity >= 0)))`
- `chk_empty_issue_requested_positive` — `CHECK ((requested_quantity > 0))`
- `chk_empty_issue_seal_codes` — `CHECK ((jsonb_typeof(seal_codes) = 'array'::text))`
- `chk_empty_issue_unboxing_evidence` — `CHECK (((jsonb_typeof(unboxing_evidence) = 'array'::text) AND (jsonb_array_length(unboxing_evidence) <= 3)))`

**Khóa ngoại**

- `empty_bottle_issues_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `empty_bottle_issues_issued_by_fkey` — `FOREIGN KEY (issued_by) REFERENCES users(id)`
- `empty_bottle_issues_received_by_fkey` — `FOREIGN KEY (received_by) REFERENCES users(id)`
- `empty_bottle_issues_requested_by_fkey` — `FOREIGN KEY (requested_by) REFERENCES users(id)`

**Index**

- `empty_bottle_issues_pkey` (UNIQUE) — `USING btree (id)`
- `idx_empty_bottle_issues_brand_status` — `USING btree (brand_id, status)`

### `machine_outages`

Một lần máy ngừng bán dài hơn OUTAGE_COMPENSATION_MIN_HOURS (FR-SLT-57). Ngừng bán là kết nối khác ONLINE hoặc chế độ khác NORMAL; các nguyên nhân nối tiếp hoặc chồng nhau là một lần. Không gồm đoạn đang làm phiếu PERIODIC_INSPECTION.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `machine_id` | `uuid` | — |  |  |
| `started_at` | `timestamp with time zone` | — |  |  |
| `ended_at` | `timestamp with time zone` | có |  | NULL khi máy còn ngừng bán. |
| `status` | `machine_outage_status` | — | `'PENDING'::machine_outage_status` |  |
| `decided_by` | `uuid` | có |  |  |
| `decided_at` | `timestamp with time zone` | có |  |  |
| `decision_note` | `text` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_outage_decided_after_end` — `CHECK (((status = 'PENDING'::machine_outage_status) OR (ended_at IS NOT NULL)))`
- `chk_outage_decision` — `CHECK ((((status = 'PENDING'::machine_outage_status) = (decided_at IS NULL)) AND ((decided_at IS NULL) = (decided_by IS NULL))))`
- `chk_outage_ended_after_start` — `CHECK (((ended_at IS NULL) OR (ended_at > started_at)))`
- `chk_outage_reject_reason` — `CHECK (((status <> 'REJECTED'::machine_outage_status) OR (COALESCE(btrim(decision_note), ''::text) <> ''::text)))`

**Khóa ngoại**

- `machine_outages_decided_by_fkey` — `FOREIGN KEY (decided_by) REFERENCES users(id)`
- `machine_outages_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id)`

**Index**

- `idx_machine_outages_status` — `USING btree (status, started_at)`
- `machine_outages_pkey` (UNIQUE) — `USING btree (id)`
- `uq_machine_outage_ongoing` (UNIQUE) — `USING btree (machine_id) WHERE (ended_at IS NULL)`
- `uq_machine_outage_start` (UNIQUE) — `USING btree (machine_id, started_at)`

### `rental_extensions`

Ngày bù đã cộng cho từng hóa đơn khi duyệt một lần ngừng bán (FR-SLT-58). Chỉ thêm mới.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `outage_id` | `uuid` | — |  |  |
| `slot_rental_id` | `uuid` | — |  |  |
| `brand_id` | `uuid` | — |  |  |
| `days` | `integer` | — |  |  |
| `previous_ends_at` | `timestamp with time zone` | — |  |  |
| `new_ends_at` | `timestamp with time zone` | — |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_rental_extension_days` — `CHECK ((days > 0))`
- `chk_rental_extension_later` — `CHECK ((new_ends_at > previous_ends_at))`

**Khóa ngoại**

- `fk_rental_extension_rental_brand` — `FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals(id, brand_id)`
- `rental_extensions_outage_id_fkey` — `FOREIGN KEY (outage_id) REFERENCES machine_outages(id)`

**Index**

- `idx_rental_extensions_rental` — `USING btree (slot_rental_id)`
- `rental_extensions_pkey` (UNIQUE) — `USING btree (id)`
- `uq_rental_extension_outage` (UNIQUE) — `USING btree (outage_id, slot_rental_id)`

### `rental_grace_fees`

Sổ phí lưu kho ân hạn (FR-EXP-10, ADR-0037): mỗi khoảng 24 giờ tính từ ends_at là một dòng, ghi khi khoảng bắt đầu và trước grace_ends_at. Dư nợ = amount trừ tổng đã phân bổ ở brand_payout_grace_fees và renewal_amount khi checkout đã trả; khoản đã miễn có dư nợ 0.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `slot_rental_id` | `uuid` | — |  |  |
| `brand_id` | `uuid` | — |  |  |
| `period_start` | `timestamp with time zone` | — |  |  |
| `amount` | `numeric(19,4)` | — |  |  |
| `waived_at` | `timestamp with time zone` | có |  |  |
| `waived_reason` | `character varying(30)` | có |  | SUSPENDED: khoảng bắt đầu lúc thương hiệu bị giữ. COMPENSATED: được bù ngày thuê. LIQUIDATED: còn dư sau khi chốt tháng hết ân hạn của hóa đơn đã thanh lý. |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `renewal_checkout_id` | `uuid` | có |  | ADR-0058: phiên gia hạn giữ phần phí chưa thu; paid_at của phiên xác định đã thu. Phiên hết hạn/hủy giải phóng phần giữ. |
| `renewal_amount` | `numeric(19,4)` | — | `0` | ADR-0058: phí thu qua gia hạn, không trừ lại vào chi trả. Có thể nhỏ hơn amount vì đã trừ một phần qua chi trả. |

**Ràng buộc kiểm tra**

- `chk_rental_grace_fee_amount` — `CHECK ((amount >= (0)::numeric))`
- `chk_rental_grace_fee_waived` — `CHECK (((waived_at IS NULL) = (waived_reason IS NULL)))`
- `chk_rental_grace_fee_waived_reason` — `CHECK (((waived_reason)::text = ANY ((ARRAY['SUSPENDED'::character varying, 'COMPENSATED'::character varying, 'LIQUIDATED'::character varying])::text[])))`
- `ck_grace_fee_renewal_amount` — `CHECK (((renewal_amount >= (0)::numeric) AND (renewal_amount <= amount) AND (((renewal_checkout_id IS NULL) AND (renewal_amount = (0)::numeric)) OR ((renewal_checkout_id IS NOT NULL) AND (renewal_amount > (0)::numeric)))))`

**Khóa ngoại**

- `fk_grace_fee_checkout_brand` — `FOREIGN KEY (renewal_checkout_id, brand_id) REFERENCES rental_checkouts(id, brand_id)`
- `fk_rental_grace_fee_rental_brand` — `FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals(id, brand_id)`

**Index**

- `idx_grace_fee_renewal_checkout` — `USING btree (renewal_checkout_id) WHERE (renewal_checkout_id IS NOT NULL)`
- `idx_rental_grace_fees_open` — `USING btree (brand_id, period_start) WHERE (waived_at IS NULL)`
- `rental_grace_fees_pkey` (UNIQUE) — `USING btree (id)`
- `uq_rental_grace_fee_brand` (UNIQUE) — `USING btree (id, brand_id)`
- `uq_rental_grace_fee_period` (UNIQUE) — `USING btree (slot_rental_id, period_start)`

### `rental_relocations`

Lựa chọn của thương hiệu khi nền tảng gỡ máy giữa kỳ thuê (FR-SLT-59 ÷ 61). Hóa đơn gia hạn DRAFT đi cùng hóa đơn trước nó nên không có bản ghi riêng.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `slot_rental_id` | `uuid` | — |  |  |
| `brand_id` | `uuid` | — |  |  |
| `machine_id` | `uuid` | — |  |  |
| `from_slot_id` | `uuid` | — |  |  |
| `status` | `rental_relocation_status` | — | `'PENDING'::rental_relocation_status` |  |
| `notified_at` | `timestamp with time zone` | — |  |  |
| `notified_by` | `uuid` | — |  |  |
| `respond_by` | `timestamp with time zone` | — |  |  |
| `remaining_days` | `integer` | — |  | Số ngày thuê còn lại, chụp lúc báo gỡ. Không sửa. |
| `remaining_value` | `numeric(19,4)` | — |  | Số tiền hoàn nếu không chuyển slot, chụp lúc báo gỡ và gồm cả hóa đơn gia hạn đã trả. Không sửa. |
| `to_slot_id` | `uuid` | có |  |  |
| `return_method` | `bottle_return_method` | có |  |  |
| `shipping_address` | `text` | có |  |  |
| `decided_at` | `timestamp with time zone` | có |  |  |
| `decided_by` | `uuid` | có |  | NULL khi hệ thống tự chọn hoàn tiền vì quá hạn trả lời. |
| `resumed_at` | `timestamp with time zone` | có |  | Lúc kỳ thuê chạy tiếp ở slot mới: lắp chai đầu tiên, hoặc quá RENTAL_MAX_STOCKING_DAYS từ lúc chọn. |
| `superseded_at` | `timestamp with time zone` | có |  | Máy mới cũng bị gỡ trước khi kỳ thuê chạy tiếp; lần chuyển sau thay lần này. |
| `refund_reference` | `character varying(100)` | có |  |  |
| `refunded_by` | `uuid` | có |  |  |
| `refunded_at` | `timestamp with time zone` | có |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_relocation_decided` — `CHECK ((((status = 'PENDING'::rental_relocation_status) = (decided_at IS NULL)) AND ((decided_by IS NULL) OR (decided_at IS NOT NULL))))`
- `chk_relocation_refunded` — `CHECK ((((status = 'REFUNDED'::rental_relocation_status) = (refunded_at IS NOT NULL)) AND (num_nulls(refund_reference, refunded_by, refunded_at) = ANY (ARRAY[0, 3]))))`
- `chk_relocation_remaining` — `CHECK (((remaining_days >= 0) AND (remaining_value >= (0)::numeric)))`
- `chk_relocation_respond_by` — `CHECK ((respond_by > notified_at))`
- `chk_relocation_resumed` — `CHECK ((((resumed_at IS NULL) AND (superseded_at IS NULL)) OR ((status = 'RELOCATED'::rental_relocation_status) AND (num_nonnulls(resumed_at, superseded_at) = 1))))`
- `chk_relocation_return` — `CHECK ((((status = ANY (ARRAY['REFUND_PENDING'::rental_relocation_status, 'REFUNDED'::rental_relocation_status])) = (return_method IS NOT NULL)) AND ((return_method IS DISTINCT FROM 'SHIP_TO_BRAND'::bottle_return_method) OR (COALESCE(btrim(shipping_address), ''::text) <> ''::text))))`
- `chk_relocation_target` — `CHECK (((status = 'RELOCATED'::rental_relocation_status) = (to_slot_id IS NOT NULL)))`

**Khóa ngoại**

- `fk_relocation_rental_brand` — `FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals(id, brand_id)`
- `rental_relocations_decided_by_fkey` — `FOREIGN KEY (decided_by) REFERENCES users(id)`
- `rental_relocations_from_slot_id_fkey` — `FOREIGN KEY (from_slot_id) REFERENCES machine_slots(id)`
- `rental_relocations_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id)`
- `rental_relocations_notified_by_fkey` — `FOREIGN KEY (notified_by) REFERENCES users(id)`
- `rental_relocations_refunded_by_fkey` — `FOREIGN KEY (refunded_by) REFERENCES users(id)`
- `rental_relocations_to_slot_id_fkey` — `FOREIGN KEY (to_slot_id) REFERENCES machine_slots(id)`

**Index**

- `idx_rental_relocations_brand` — `USING btree (brand_id, status)`
- `idx_rental_relocations_due` — `USING btree (respond_by) WHERE (status = 'PENDING'::rental_relocation_status)`
- `idx_rental_relocations_rental` — `USING btree (slot_rental_id, decided_at)`
- `rental_relocations_pkey` (UNIQUE) — `USING btree (id)`
- `uq_rental_relocation_active` (UNIQUE) — `USING btree (slot_rental_id) WHERE ((status = 'PENDING'::rental_relocation_status) OR ((status = 'RELOCATED'::rental_relocation_status) AND (resumed_at IS NULL) AND (superseded_at IS NULL)))`

### `slot_bottle_events`

Nhật ký chai của slot (ADR-0066 mục 3): rút, cắm lại, mở khóa bằng mã tem, đóng phiếu nạp. Chỉ thêm mới. Người chịu trách nhiệm suy ra từ phiếu nạp đang mở, rồi phiếu bảo trì đang xử lý; không có thì UNATTRIBUTED kèm hai người phụ trách máy lúc đó.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `machine_id` | `uuid` | — |  |  |
| `slot_id` | `uuid` | — |  |  |
| `bottle_id` | `uuid` | có |  |  |
| `slot_rental_id` | `uuid` | có |  | Hóa đơn đang giữ slot lúc xảy ra, để Brand Admin của hóa đơn xem lịch sử chai (ADR-0066 mục 6). |
| `brand_id` | `uuid` | có |  |  |
| `kind` | `slot_bottle_event_kind` | — |  |  |
| `occurred_at` | `timestamp with time zone` | — |  |  |
| `attribution` | `bottle_event_attribution` | — |  |  |
| `responsible_user_id` | `uuid` | có |  |  |
| `refill_session_id` | `uuid` | có |  |  |
| `maintenance_ticket_id` | `uuid` | có |  |  |
| `operations_staff_id` | `uuid` | có |  |  |
| `inventory_staff_id` | `uuid` | có |  |  |
| `seal_photo_key` | `text` | có |  | Khóa ảnh tem trên chai trong kho tệp riêng tư; chỉ sự kiện UNLOCKED có (ADR-0066 mục 4). |
| `note` | `text` | có |  |  |
| `self_confirmed` | `boolean` | có |  | Người mở khóa cũng là người chịu trách nhiệm của lần rút hoặc cắm lại gần nhất. Không chặn, chỉ gắn cờ. |
| `created_at` | `timestamp with time zone` | — | `now()` |  |

**Ràng buộc kiểm tra**

- `chk_bottle_event_attributed` — `CHECK (((attribution = 'UNATTRIBUTED'::bottle_event_attribution) = (responsible_user_id IS NULL)))`
- `chk_bottle_event_refill` — `CHECK (((attribution = 'REFILL_SESSION'::bottle_event_attribution) = (refill_session_id IS NOT NULL)))`
- `chk_bottle_event_ticket` — `CHECK (((attribution = 'MAINTENANCE_TICKET'::bottle_event_attribution) = (maintenance_ticket_id IS NOT NULL)))`
- `chk_bottle_event_unlock` — `CHECK ((((kind = 'UNLOCKED'::slot_bottle_event_kind) = (seal_photo_key IS NOT NULL)) AND ((kind = 'UNLOCKED'::slot_bottle_event_kind) = (self_confirmed IS NOT NULL)) AND ((kind <> 'UNLOCKED'::slot_bottle_event_kind) OR (attribution = 'USER'::bottle_event_attribution))))`

**Khóa ngoại**

- `slot_bottle_events_bottle_id_fkey` — `FOREIGN KEY (bottle_id) REFERENCES bottles(id)`
- `slot_bottle_events_brand_id_fkey` — `FOREIGN KEY (brand_id) REFERENCES brands(id)`
- `slot_bottle_events_inventory_staff_id_fkey` — `FOREIGN KEY (inventory_staff_id) REFERENCES users(id)`
- `slot_bottle_events_machine_id_fkey` — `FOREIGN KEY (machine_id) REFERENCES machines(id)`
- `slot_bottle_events_maintenance_ticket_id_fkey` — `FOREIGN KEY (maintenance_ticket_id) REFERENCES maintenance_tickets(id)`
- `slot_bottle_events_operations_staff_id_fkey` — `FOREIGN KEY (operations_staff_id) REFERENCES users(id)`
- `slot_bottle_events_refill_session_id_fkey` — `FOREIGN KEY (refill_session_id) REFERENCES refill_sessions(id)`
- `slot_bottle_events_responsible_user_id_fkey` — `FOREIGN KEY (responsible_user_id) REFERENCES users(id)`
- `slot_bottle_events_slot_id_fkey` — `FOREIGN KEY (slot_id) REFERENCES machine_slots(id)`
- `slot_bottle_events_slot_rental_id_fkey` — `FOREIGN KEY (slot_rental_id) REFERENCES slot_rentals(id)`

**Index**

- `idx_bottle_events_machine` — `USING btree (machine_id, occurred_at)`
- `idx_bottle_events_rental` — `USING btree (slot_rental_id, occurred_at) WHERE (slot_rental_id IS NOT NULL)`
- `idx_bottle_events_slot` — `USING btree (slot_id, occurred_at)`
- `slot_bottle_events_pkey` (UNIQUE) — `USING btree (id)`

### `slot_product_periods`

Lịch sử sản phẩm theo slot (ADR-0062 mục 5, FR-SLT-63): mỗi dòng là một giai đoạn hóa đơn bán một sản phẩm trên một slot. Chỉ trigger trg_slot_rentals_product_period ghi; người gán nằm trong nhật ký slt.slot_rental.product_assigned.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `id` | `uuid` | — | `gen_random_uuid()` |  |
| `slot_rental_id` | `uuid` | — |  |  |
| `slot_id` | `uuid` | — |  |  |
| `fragrance_product_id` | `uuid` | — |  |  |
| `started_at` | `timestamp with time zone` | — |  | Lúc bắt đầu bán: gán sản phẩm, kích hoạt hóa đơn gia hạn, hoặc chuyển sang slot mới. |
| `ended_at` | `timestamp with time zone` | có |  | NULL khi đang bán. Đóng khi đổi sản phẩm, đổi slot, hoặc hóa đơn RENEWED, CLOSED, TERMINATED. |

**Ràng buộc kiểm tra**

- `chk_slot_product_period_range` — `CHECK (((ended_at IS NULL) OR (ended_at > started_at)))`

**Khóa ngoại**

- `slot_product_periods_fragrance_product_id_fkey` — `FOREIGN KEY (fragrance_product_id) REFERENCES fragrance_products(id) ON DELETE CASCADE`
- `slot_product_periods_slot_id_fkey` — `FOREIGN KEY (slot_id) REFERENCES machine_slots(id)`
- `slot_product_periods_slot_rental_id_fkey` — `FOREIGN KEY (slot_rental_id) REFERENCES slot_rentals(id) ON DELETE CASCADE`

**Index**

- `idx_slot_product_periods_rental` — `USING btree (slot_rental_id, started_at)`
- `idx_slot_product_periods_slot` — `USING btree (slot_id, started_at)`
- `slot_product_periods_pkey` (UNIQUE) — `USING btree (id)`
- `uq_slot_product_period_open` (UNIQUE) — `USING btree (slot_rental_id) WHERE (ended_at IS NULL)`

### `staff_identity_documents`

CCCD của nhân viên vận hành và nhân viên kho (ADR-0066 mục 7). Số và họ tên mã hóa bằng khóa PII; hai ảnh mã hóa rồi lưu kho tệp riêng tư. Chỉ Platform Super Admin xem, mỗi lần xem ghi AuditLog.

| Cột | Kiểu | Null | Mặc định | Mô tả |
|---|---|---|---|---|
| `user_id` | `uuid` | — |  |  |
| `id_number_ciphertext` | `bytea` | có |  |  |
| `id_number_last4` | `character(4)` | — |  |  |
| `full_name_ciphertext` | `bytea` | có |  |  |
| `front_image_key` | `text` | có |  |  |
| `back_image_key` | `text` | có |  |  |
| `front_content_type` | `character varying(50)` | — |  |  |
| `back_content_type` | `character varying(50)` | — |  |  |
| `pii_key_version` | `smallint` | — |  |  |
| `consented_at` | `timestamp with time zone` | — |  | Lúc Super Admin xác nhận nhân viên đã đồng ý cho lưu CCCD (Nghị định 13/2023/NĐ-CP). |
| `recorded_by` | `uuid` | — |  |  |
| `created_at` | `timestamp with time zone` | — | `now()` |  |
| `updated_at` | `timestamp with time zone` | — | `now()` |  |
| `purge_after` | `timestamp with time zone` | có |  | Đặt khi tài khoản bị vô hiệu hóa: lúc đó + STAFF_IDENTITY_RETENTION_DAYS. Kích hoạt lại thì về NULL. |
| `purged_at` | `timestamp with time zone` | có |  |  |

**Ràng buộc kiểm tra**

- `chk_identity_last4` — `CHECK ((id_number_last4 ~ '^[0-9]{4}$'::text))`
- `chk_identity_present_until_purged` — `CHECK (((purged_at IS NULL) = ((id_number_ciphertext IS NOT NULL) AND (full_name_ciphertext IS NOT NULL) AND (front_image_key IS NOT NULL) AND (back_image_key IS NOT NULL))))`

**Khóa ngoại**

- `staff_identity_documents_recorded_by_fkey` — `FOREIGN KEY (recorded_by) REFERENCES users(id)`
- `staff_identity_documents_user_id_fkey` — `FOREIGN KEY (user_id) REFERENCES users(id)`

**Index**

- `idx_identity_purge_due` — `USING btree (purge_after) WHERE ((purge_after IS NOT NULL) AND (purged_at IS NULL))`
- `staff_identity_documents_pkey` (UNIQUE) — `USING btree (user_id)`

