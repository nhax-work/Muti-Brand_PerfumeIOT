# Sơ đồ thực thể quan hệ (ERD)

> **CONTRACT ĐÓNG BĂNG.** Không sửa trực tiếp. Muốn đổi: viết ADR trong `spec/decisions/`, TV1 duyệt
> (`spec/contracts/README.md`).

Nguồn: `seed_document/DB_DIAGRAM_MERMAID.md` · Chuẩn đặt tên: `spec/decisions/0002-chuan-dat-ten-va-kieu-du-lieu-csdl.md`
Lược đồ thi hành: `spec/contracts/schema.sql` · Mô tả từng cột: `spec/contracts/data-dictionary.md`

56 bảng, chia theo 6 nhóm (35 bảng ban đầu + `rental_packages`, `storage_plans`,
`storage_compensations` theo ADR-0006 + `rental_checkouts` theo ADR-0008 + `refund_claims` theo ADR-0012
+ `email_verifications`, `agreement_versions`, `agreement_acceptances`, `brand_payouts` theo ADR-0013 +
`bottle_returns` theo ADR-0014 + `shipment_declaration_photos` theo ADR-0024 + `password_reset_tokens`
theo ADR-0030 + `rental_grace_fees`, `brand_payout_grace_fees`,
`machine_outages`, `rental_extensions`, `rental_relocations`,
`bottle_return_damage_reports` theo ADR-0037 + `brand_complaints`, `brand_complaint_messages` theo
ADR-0039 + `slot_product_periods` theo ADR-0062). Vẽ tất cả vào một hình thì không đọc được, nên tài liệu này có một sơ đồ
tổng quan các quan hệ cốt lõi, rồi 6 sơ đồ chi tiết theo nhóm.

---

## 1. Tổng quan — trục xương sống

Đây là phần cần hiểu trước mọi thứ khác. Ba điểm dễ hiểu sai được đánh dấu bằng ghi chú bên dưới.

```mermaid
erDiagram
    LOCATIONS          ||--o{ MACHINES : "đặt tại"
    MACHINES           ||--o{ MACHINE_SLOTS : "chứa"
    MACHINE_SLOTS      ||--o{ SLOT_RENTALS : "được thuê qua"
    BRANDS             ||--o{ SLOT_RENTALS : "thuê"
    BRANDS             ||--o{ FRAGRANCE_PRODUCTS : "sở hữu"
    FRAGRANCE_PRODUCTS ||--o{ SLOT_RENTALS : "được gán vào"
    SLOT_RENTALS       ||--o{ ORDERS : "phát sinh"
    RENTAL_CHECKOUTS   ||--|{ SLOT_RENTALS : "gom để thanh toán"
    RENTAL_CHECKOUTS   ||--o{ PAYMENTS : "được thanh toán bởi"
    RENTAL_PACKAGES    ||--o{ SLOT_RENTALS : "được mua qua"
    STORAGE_PLANS      ||--o{ SLOT_RENTALS : "bảo quản cho"
    ORDERS             ||--|| DISPENSE_COMMANDS : "sinh 1 lệnh hiệu lực"
    DISPENSE_COMMANDS  ||--|| DISPENSE_RESULTS : "nhận kết quả"
    ORDERS             ||--o{ PAYMENTS : "được thanh toán bởi"
    BRANDS             ||--o{ INVENTORY_BATCHES : "gửi lô"
    INVENTORY_BATCHES  ||--o{ BOTTLES : "gồm"
    MACHINE_SLOTS      ||--o| BOTTLES : "đang lắp 1 chai"
```

**Ba điều dễ hiểu sai** (`spec/glossary.md`):

1. **`machines` KHÔNG có `brand_id`.** Máy thuộc nền tảng. Một máy chứa slot của nhiều thương hiệu.
   Đường duy nhất nối thương hiệu với máy là `slot_rentals`. Truy vấn dữ liệu của thương hiệu phải
   lọc qua `orders`/`slot_rentals`, không bao giờ qua `machines` (BR-003, BR-012).

2. **Một hóa đơn thuê slot ứng với đúng một slot.** `slot_rentals` là "hóa đơn thuê slot" — một lần
   thương hiệu mua gói (ADR-0006). Thương hiệu thuê 3 slot có 3 hàng `slot_rentals` độc lập, mỗi hàng
   có kỳ hạn, sản phẩm, giá và gói riêng, và có thể ở trạng thái khác nhau (BR-009). Ba hàng đó có
   thể thuộc cùng một `rental_checkouts` — phiên thanh toán trả tiền một lần cho cả ba (ADR-0008);
   phiên không phải hóa đơn và không có số hóa đơn.

3. **`orders` chụp `brand_id`, `slot_rental_id`, `revenue_owner`, `amount` tại thời điểm tạo đơn.**
   Không suy ra từ slot khi truy vấn. `orders.brand_id` luôn có giá trị kể cả với đơn sau thanh lý;
   quyền sở hữu tiền nằm ở `revenue_owner` (FR-REV-01/02/03).

### Quan hệ chai ↔ slot đi theo chiều nào

`machine_slots.active_bottle_id → bottles.id`, **không phải** `bottles.installed_slot_id`. Đặt ở
chiều này thì "một slot tối đa một chai" được bảo đảm bởi chính cardinality của cột; partial unique
index `uq_slot_active_bottle` chỉ cần lo chiều còn lại — một chai không lắp ở hai slot (FR-MCH-07,
ADR-0002).

Hệ quả: hai bảng phụ thuộc vòng (`machine_slots` → `bottles` → `inventory_batches`, và
`bottles` → `slot_rentals` → `machine_slots`), nên khóa ngoại `fk_slot_active_bottle` được tách ra
`ALTER TABLE` ở §9 của `schema.sql`.

---

## 2. Nhóm Identity và Brands

```mermaid
erDiagram
    BRANDS {
        uuid id PK
        varchar code UK
        varchar name
        brand_status status
        varchar tax_code "ADR-0013"
        bytea payout_account_ciphertext "mã hóa"
        timestamptz legal_verified_at "NULL = chưa xác minh pháp nhân"
        uuid legal_verified_by FK
    }
    EMAIL_VERIFICATIONS {
        uuid id PK
        uuid user_id FK,UK "chỉ tài khoản tự đăng ký"
        citext email
        char token_hash UK "legacy, NULL với mã 6 số"
        timestamptz expires_at "legacy"
        char code_hash "SHA-256 id:code (ADR-0040)"
        timestamptz code_expires_at
        smallint code_failed_attempts
        timestamptz last_sent_at
        timestamptz verified_at
    }
    PASSWORD_RESET_TOKENS {
        uuid id PK
        uuid user_id FK,UK "mỗi tài khoản một mã hiệu lực"
        char token_hash UK
        timestamptz expires_at
        timestamptz used_at "NULL = chưa dùng"
    }
    USERS {
        uuid id PK
        uuid brand_id FK "NULL với tài khoản nền tảng"
        citext email UK
        text password_hash
        user_status status
        int permission_version
    }
    ROLES {
        uuid id PK
        uuid brand_id FK "NULL với vai trò nền tảng"
        varchar code
        boolean is_system
    }
    PERMISSIONS {
        uuid id PK
        varchar code UK
    }
    USER_ROLES {
        uuid id PK
        uuid user_id FK
        uuid role_id FK
        varchar scope_type
        uuid scope_id "địa điểm hoặc máy"
    }
    ROLE_PERMISSIONS {
        uuid role_id PK,FK
        uuid permission_id PK,FK
    }
    REFRESH_SESSIONS {
        uuid id PK
        uuid user_id FK
        text token_hash UK
        timestamptz expires_at
    }
    BRAND_COMPLAINTS {
        uuid id PK
        bigint complaint_number UK "số phiếu hiển thị"
        uuid brand_id FK
        uuid created_by FK
        brand_complaint_category category
        varchar subject
        brand_complaint_status status
        timestamptz last_message_at
        uuid closed_by FK "NULL tới khi đóng"
    }
    BRAND_COMPLAINT_MESSAGES {
        uuid id PK
        uuid complaint_id FK
        uuid author_user_id FK
        brand_complaint_author_side author_side
        text body
    }

    BRANDS ||--o{ USERS : "có"
    BRANDS ||--o{ ROLES : "có vai trò riêng"
    USERS  ||--o{ USER_ROLES : "được gán"
    ROLES  ||--o{ USER_ROLES : "gán cho"
    ROLES  ||--o{ ROLE_PERMISSIONS : "gồm"
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : "thuộc"
    USERS  ||--o{ REFRESH_SESSIONS : "mở phiên"
    USERS  ||--o| EMAIL_VERIFICATIONS : "xác minh email"
    USERS  ||--o| PASSWORD_RESET_TOKENS : "đặt lại mật khẩu"
    BRANDS ||--o{ BRAND_COMPLAINTS : "gửi khiếu nại"
    USERS  ||--o{ BRAND_COMPLAINTS : "mở / đóng phiếu"
    BRAND_COMPLAINTS ||--|{ BRAND_COMPLAINT_MESSAGES : "gồm"
    USERS  ||--o{ BRAND_COMPLAINT_MESSAGES : "nhắn"
```

Vai trò là **dữ liệu**, không phải enum: đổi tập vai trò chỉ cần sửa dữ liệu seed, không cần
migration. MVP có 4 vai trò hệ thống — Platform Super Admin, Operations Staff, Inventory Staff,
Brand Admin (`docs/FR_NFR_SCENTSTATION.md` Phần D).

`users.brand_id` NULL với tài khoản mức nền tảng, bắt buộc có giá trị với Brand Admin (FR-AUTH-05).

**Tự đăng ký** (ADR-0013, ADR-0040, FR-USR-06, 07): tạo một `brands` và một `users` Brand Admin trong cùng
transaction, kèm một hàng `email_verifications` lưu mã 6 số (`code_hash`, `code_expires_at`). Tài khoản do
Super Admin tạo không có hàng nào ở đó và không phải xác minh — có hàng mà `verified_at` NULL thì
chưa đăng nhập được và chưa tạo được phiên thanh toán thuê slot (`EMAIL_NOT_VERIFIED`).
`brands.legal_verified_at` chỉ chặn chuyển kỳ chi trả sang `PAID`, không chặn việc thuê slot.

**Quên mật khẩu** (ADR-0030, FR-AUTH-13): mỗi yêu cầu thay mã của dòng `password_reset_tokens` duy
nhất của tài khoản; đặt lại xong thì `used_at` khác NULL. Xóa tài khoản thì mã đi theo (`ON DELETE
CASCADE`).

**Khiếu nại của thương hiệu** (ADR-0039, FR-BND-12..14): Brand Admin mở phiếu, tin nhắn đầu tiên là nội
dung mô tả. Hai bên nhắn qua lại: `OPEN` chờ nền tảng, `ANSWERED` chờ thương hiệu; một bên đóng thì
`CLOSED`, không mở lại. Tin nhắn chỉ thêm. Phiếu không chặn hay đổi trạng thái nghiệp vụ nào — khiếu
nại số liệu kỳ chi trả đã chốt vẫn đi theo `brand_payouts.dispute_*` (FR-SLT-54).

---

## 3. Nhóm Catalog và Machines

```mermaid
erDiagram
    LOCATIONS {
        uuid id PK
        varchar code UK
        varchar timezone
        numeric latitude "cùng NULL hoặc cùng có với longitude"
        numeric longitude
    }
    MACHINES {
        uuid id PK
        uuid location_id FK
        varchar serial_number UK
        machine_connection_status status "trục kết nối"
        machine_operating_mode operating_mode "trục chế độ"
        timestamptz last_seen_at
        varchar camera_label "camera an ninh quay máy (ADR-0032)"
        uuid periodic_maintenance_staff_id FK "người phụ trách kiểm tra định kỳ"
        timestamptz next_periodic_maintenance_at "mọi máy đều có (FR-MNT-18)"
        uuid maintenance_ticket_id FK "phiếu đã đưa máy vào bảo trì (ADR-0037)"
        timestamptz outage_tracked_since "chỉ tính lần ngừng bán sau mốc này"
        timestamptz decommissioned_at "đã báo gỡ, không bán lại"
        varchar decommission_reason "MACHINE_REMOVED, LOCATION_CLOSED"
    }
    MACHINE_SLOTS {
        uuid id PK
        uuid machine_id FK
        int slot_number
        uuid active_bottle_id FK
        numeric calibrated_dosage_ml
        slot_status status
        numeric monthly_rent_price "NULL = chưa mở cho thuê"
        numeric grace_fee_per_day "phí lưu kho ân hạn mỗi ngày (ADR-0037)"
    }
    MACHINE_STATUS_HISTORIES {
        uuid id PK
        uuid machine_id FK
        varchar source
        timestamptz occurred_at
    }
    FRAGRANCE_PRODUCTS {
        uuid id PK
        uuid brand_id FK
        varchar sku
        numeric default_price
        numeric full_bottle_retail_price
    }
    SLOT_RENTALS {
        uuid id PK
        uuid slot_id FK
        uuid brand_id FK
        uuid fragrance_product_id FK "NULL tới khi cấu hình slot"
        uuid request_id FK "DEPRECATED"
        uuid previous_rental_id FK
        uuid rental_package_id FK
        uuid storage_plan_id FK
        varchar invoice_number UK "cấp khi thanh toán"
        slot_rental_status status
        timestamptz starts_at "DRAFT: mốc tạm"
        timestamptz ends_at "DRAFT: mốc tạm"
        numeric price_per_spray "NULL tới khi cấu hình slot"
        numeric total_amount "ảnh chụp, chỉ ghi một lần"
        numeric grace_fee_per_day "ảnh chụp; NULL = không phát sinh phí"
        timestamptz paid_at
        uuid checkout_id FK "phiên thanh toán, ADR-0008"
        numeric fixed_fee "DEPRECATED"
        numeric revenue_share_percent "DEPRECATED"
        timestamptz non_renewal_requested_at "ADR-0014"
        bottle_return_method return_method
        uuid swapped_from_slot_id FK "đã đổi slot một lần"
    }
    RENTAL_CHECKOUTS {
        uuid id PK
        uuid brand_id FK
        numeric total_amount "= tổng các hóa đơn"
        timestamptz hold_expires_at "giữ chỗ cả giỏ"
        timestamptz paid_at
        timestamptz cancelled_at
        uuid agreement_version_id FK "hợp đồng khung lúc tạo, ADR-0013"
    }
    AGREEMENT_VERSIONS {
        uuid id PK
        varchar version UK
        text content "bất biến sau khi công bố"
        char content_hash
        boolean is_current "đúng một bản hiện hành"
    }
    AGREEMENT_ACCEPTANCES {
        uuid id PK "chỉ thêm mới"
        uuid brand_id FK
        uuid accepted_by FK
        agreement_kind kind "FRAMEWORK hoặc ANNEX"
        uuid agreement_version_id FK
        uuid rental_checkout_id FK "chỉ ANNEX"
        char content_hash
        inet ip_address
    }
    BRAND_PAYOUTS {
        uuid id PK
        uuid brand_id FK
        date period_month "UK cùng brand_id"
        brand_payout_status status
        numeric amount
        varchar transfer_reference "bắt buộc khi PAID"
        timestamptz disputed_at
        timestamptz dispute_resolved_at
        numeric grace_fee_amount "đã trừ; thực nhận = amount - grace_fee_amount"
    }
    RENTAL_GRACE_FEES {
        uuid id PK
        uuid slot_rental_id FK
        uuid brand_id FK
        timestamptz period_start "mỗi 24 giờ tính từ ends_at, UK theo hóa đơn"
        numeric amount
        timestamptz waived_at
        varchar waived_reason "SUSPENDED, COMPENSATED, LIQUIDATED"
    }
    MACHINE_OUTAGES {
        uuid id PK
        uuid machine_id FK
        timestamptz started_at
        timestamptz ended_at "NULL = còn ngừng bán"
        machine_outage_status status
        uuid decided_by FK
        text decision_note "bắt buộc khi từ chối"
    }
    RENTAL_EXTENSIONS {
        uuid id PK
        uuid outage_id FK
        uuid slot_rental_id FK
        uuid brand_id FK
        int days
        timestamptz previous_ends_at
        timestamptz new_ends_at
    }
    RENTAL_RELOCATIONS {
        uuid id PK
        uuid slot_rental_id FK
        uuid brand_id FK
        uuid machine_id FK "máy bị gỡ"
        uuid from_slot_id FK
        uuid to_slot_id FK "khi chuyển slot"
        rental_relocation_status status
        timestamptz respond_by
        int remaining_days "chụp lúc báo gỡ"
        numeric remaining_value "chụp lúc báo gỡ"
        bottle_return_method return_method "khi hoàn tiền"
        timestamptz resumed_at "kỳ thuê chạy tiếp ở slot mới"
        varchar refund_reference
    }
    SLOT_PRODUCT_PERIODS {
        uuid id PK
        uuid slot_rental_id FK
        uuid slot_id FK
        uuid fragrance_product_id FK
        timestamptz started_at
        timestamptz ended_at "NULL = đang bán"
    }
    BRAND_PAYOUT_GRACE_FEES {
        uuid payout_id PK
        uuid rental_grace_fee_id PK
        uuid brand_id FK
        numeric amount "phần đã trừ vào kỳ này"
    }
    RENTAL_PACKAGES {
        uuid id PK
        varchar name UK
        smallint duration_months
        numeric discount_percent
        boolean is_active
    }
    STORAGE_PLANS {
        uuid id PK
        varchar name UK
        numeric monthly_price
        numeric coverage_percent
        numeric coverage_cap
        boolean is_active
    }
    SLOT_RENTAL_REQUESTS {
        uuid id PK "DEPRECATED"
        uuid slot_id FK
        uuid brand_id FK
        slot_rental_request_status status
        uuid resulting_rental_id FK
    }

    LOCATIONS ||--o{ MACHINES : "chứa"
    MACHINES  ||--o{ MACHINE_SLOTS : "gồm"
    MACHINES  ||--o{ MACHINE_STATUS_HISTORIES : "ghi lịch sử"
    MACHINE_SLOTS ||--o{ SLOT_RENTALS : "được thuê"
    MACHINE_SLOTS ||--o{ SLOT_RENTAL_REQUESTS : "được yêu cầu thuê"
    FRAGRANCE_PRODUCTS ||--o{ SLOT_RENTALS : "gán vào"
    SLOT_RENTAL_REQUESTS ||--o| SLOT_RENTALS : "sinh hóa đơn DRAFT (DEPRECATED)"
    SLOT_RENTALS ||--o| SLOT_RENTALS : "gia hạn từ"
    RENTAL_PACKAGES ||--o{ SLOT_RENTALS : "được mua qua"
    STORAGE_PLANS ||--o{ SLOT_RENTALS : "bảo quản cho"
    RENTAL_CHECKOUTS ||--|{ SLOT_RENTALS : "gom để thanh toán"
    AGREEMENT_VERSIONS ||--o{ AGREEMENT_ACCEPTANCES : "được đồng ý"
    AGREEMENT_VERSIONS ||--o{ RENTAL_CHECKOUTS : "làm căn cứ cho"
    RENTAL_CHECKOUTS ||--o| AGREEMENT_ACCEPTANCES : "đồng ý phụ lục"
    SLOT_RENTALS ||--o{ RENTAL_GRACE_FEES : "phát sinh phí ân hạn"
    RENTAL_GRACE_FEES ||--o{ BRAND_PAYOUT_GRACE_FEES : "được trừ qua"
    BRAND_PAYOUTS ||--o{ BRAND_PAYOUT_GRACE_FEES : "trừ phí"
    MACHINES ||--o{ MACHINE_OUTAGES : "ngừng bán quá 24 giờ"
    MACHINE_OUTAGES ||--o{ RENTAL_EXTENSIONS : "được bù qua"
    SLOT_RENTALS ||--o{ RENTAL_EXTENSIONS : "được cộng ngày"
    MACHINES ||--o{ RENTAL_RELOCATIONS : "bị gỡ"
    SLOT_RENTALS ||--o{ RENTAL_RELOCATIONS : "chuyển slot hoặc hoàn tiền"
    SLOT_RENTALS ||--o{ SLOT_PRODUCT_PERIODS : "bán sản phẩm theo giai đoạn"
    MACHINE_SLOTS ||--o{ SLOT_PRODUCT_PERIODS : "đã bán"
    FRAGRANCE_PRODUCTS ||--o{ SLOT_PRODUCT_PERIODS : "được bán trong"
```

**Hợp đồng hai lớp** (ADR-0013, FR-SLT-48 ÷ 50): thương hiệu đồng ý `agreement_versions` hiện hành một
lần (`agreement_acceptances` kind `FRAMEWORK`), rồi mỗi phiên thanh toán đồng ý phụ lục tự sinh từ ảnh
chụp giá của các hóa đơn (kind `ANNEX`, một hàng mỗi phiên) trước khi trả tiền. `agreement_acceptances`
chỉ thêm mới — trigger và `REVOKE` như `audit_logs`. Kỳ chi trả `brand_payouts` (FR-SLT-52 ÷ 54) không có
khóa ngoại tới `orders`: số liệu tính lại từ đơn `BRAND` ở `DISPENSED`/`FORFEITED` trong tháng, khóa lại
lúc `CONFIRMED`. Lúc khóa, phí ân hạn (`rental_grace_fees`) được trừ từ khoản cũ nhất qua
`brand_payout_grace_fees`; phần chưa trừ hết chuyển sang kỳ sau (ADR-0037, FR-REV-08).

**`machines` có hai trục trạng thái độc lập.** `status` là kết nối, suy ra từ heartbeat (FR-MCH-08,
FR-IOT-01..03). `operating_mode` là chế độ do người vận hành đặt (FR-MCH-09, FR-MNT-05/12). Một máy
có thể vừa `ONLINE` vừa `MAINTENANCE`. `DRAINING` (ADR-0015) là chế độ trung gian chỉ có ở backend: không
nhận đơn mới, phục vụ nốt đơn đã trả tiền rồi tự sang `MAINTENANCE`. `machine_status_histories` ghi cả hai trục vào cùng một bảng
nhưng mỗi hàng chỉ điền một cặp.

**Luồng mua gói của Brand Admin** (ADR-0006, ADR-0008, FR-SLT-19, 24, 27, 30 ÷ 43): chọn một hoặc
nhiều slot có `monthly_rent_price`, mỗi slot một `rental_packages` và một `storage_plans` → một
`rental_checkouts` và một `slot_rentals` DRAFT cho mỗi slot, tạo trong cùng transaction, giữ chỗ tới
`rental_checkouts.hold_expires_at` (`excl_slot_rental_overlap` chặn thương hiệu thứ hai; một slot bị
chặn là cả giỏ bị từ chối) → một `payments` cho cả phiên → `paid_at` cho phiên và mọi hóa đơn, mỗi
hóa đơn một `invoice_number` → cấu hình sản phẩm và giá từng slot → lắp chai đầu tiên vào slot nào thì
hóa đơn của slot đó chuyển ACTIVE với `starts_at`/`ends_at` thật. Hết giờ giữ chỗ mà chưa thanh toán
thì phiên bị hủy và mọi hóa đơn của nó chuyển CANCELLED. Giá gói và điều khoản bảo quản được **chụp**
vào từng `slot_rentals` lúc tạo, không đọc lại từ bảng danh mục.

**`slot_rental_requests` đã DEPRECATED** (ADR-0006): luồng xin thuê và duyệt tay bị bãi bỏ, bảng giữ
lại vì xóa là thay đổi phá hủy. Hai bảng vẫn trỏ vào nhau (`request_id` ↔ `resulting_rental_id`), nên
`fk_request_resulting_rental` vẫn nằm ở `ALTER TABLE`.

---

## 4. Nhóm Inventory

```mermaid
erDiagram
    BRAND_SHIPMENT_DECLARATIONS {
        uuid id PK
        uuid brand_id FK
        uuid fragrance_product_id FK
        int declared_quantity
        int received_quantity
        date expiry_date
        shipment_declaration_status status
    }
    SHIPMENT_DECLARATION_PHOTOS {
        uuid id PK
        uuid declaration_id FK
        shipment_photo_kind kind
        text url
    }
    INVENTORY_BATCHES {
        uuid id PK
        uuid brand_id FK
        uuid fragrance_product_id FK
        uuid source_declaration_id FK
        varchar batch_number
        timestamptz expires_at
        int quantity_received
    }
    BOTTLES {
        uuid id PK
        uuid brand_id FK "thương hiệu gốc, bất biến"
        revenue_owner_type owner "chủ sở hữu hiện tại"
        uuid batch_id FK
        varchar identifier
        bottle_status status
        numeric current_estimated_ml
        uuid source_rental_id FK
        timestamptz liquidated_at
        uuid bottle_return_id FK "bắt buộc khi RETURNED_TO_BRAND"
    }
    BOTTLE_RETURNS {
        uuid id PK
        uuid slot_rental_id FK,UK "một phiếu mỗi hóa đơn"
        uuid brand_id FK
        bottle_return_method return_method
        timestamptz ready_at
        timestamptz pickup_deadline "+ RETURN_PICKUP_MAX_DAYS"
        timestamptz handed_over_at
        timestamptz forfeited_at "quá hạn nhận"
        jsonb packing_photos "khóa ảnh đóng gói (ADR-0037)"
        timestamptz received_at "thương hiệu đã nhận hàng gửi trả"
    }
    BOTTLE_RETURN_DAMAGE_REPORTS {
        uuid id PK
        uuid bottle_return_id FK
        uuid bottle_id FK "UK: mỗi chai báo một lần"
        uuid brand_id FK
        varchar evidence_url "https, máy chủ không tải"
        return_damage_report_status status
        uuid decided_by FK
    }
    REFILL_SESSIONS {
        uuid id PK
        uuid machine_id FK
        uuid slot_id FK
        uuid old_bottle_id FK
        uuid new_bottle_id FK "NULL khi mới mở phiếu"
        refill_status status
        boolean checklist_completed
    }
    INVENTORY_ADJUSTMENTS {
        uuid id PK
        uuid bottle_id FK
        numeric difference_ml
        text reason "bắt buộc"
    }
    STORAGE_COMPENSATIONS {
        uuid id PK
        uuid brand_id FK
        uuid bottle_id FK,UK "một chai bồi thường một lần"
        uuid slot_rental_id FK "hóa đơn có gói được áp"
        numeric amount
        storage_compensation_status status
        varchar payout_reference
    }

    BRAND_SHIPMENT_DECLARATIONS ||--o| INVENTORY_BATCHES : "sinh lô khi nhận"
    BRAND_SHIPMENT_DECLARATIONS ||--o{ SHIPMENT_DECLARATION_PHOTOS : "kèm ảnh"
    INVENTORY_BATCHES ||--o{ BOTTLES : "gồm"
    BOTTLES ||--o{ REFILL_SESSIONS : "được tháo/lắp qua"
    BOTTLES ||--o{ INVENTORY_ADJUSTMENTS : "được điều chỉnh"
    BOTTLES ||--o| STORAGE_COMPENSATIONS : "được bồi thường"
    BOTTLE_RETURNS ||--|{ BOTTLES : "trả về thương hiệu"
    BOTTLE_RETURNS ||--o{ BOTTLE_RETURN_DAMAGE_REPORTS : "bị báo hỏng"
    BOTTLES ||--o| BOTTLE_RETURN_DAMAGE_REPORTS : "bị báo hỏng một lần"
```

**`bottle_returns` là phiếu trả hàng** (ADR-0014, FR-EXP-26 ÷ 28) cho hóa đơn thương hiệu đã báo không
gia hạn: lập lúc tháo chai, chai sang `RETURNED_TO_BRAND`. Đóng bằng bàn giao, hoặc quá
`pickup_deadline` thì mọi chai trên phiếu chuyển sở hữu về nền tảng như thanh lý. Khóa ngoại kép
`(slot_rental_id, brand_id)` và `(bottles.bottle_return_id, brand_id)` chặn phiếu gom chai của thương
hiệu khác.

**`bottles` có hai cột chủ sở hữu, đừng nhầm.** `brand_id` là thương hiệu gốc, bất biến để phục vụ
kiểm toán. `owner` là chủ sở hữu hiện tại, lật sang `PLATFORM` khi thanh lý (FR-EXP-15). Câu hỏi
"chai này của ai" phải đọc `owner`.

**`refill_sessions` chính là phiếu nạp** (FR-INV-29..31), không phải một bảng riêng: `status=STARTED`
là phiếu đang mở, `status=COMPLETED` là phiếu đã đóng. Trong lúc phiếu mở, cảnh báo cửa mở quá hạn
(FR-ALR-03) bị tạm ngưng cho máy/slot đó.

**`storage_compensations` là bảo hiểm hàng hóa** (ADR-0006, FR-SLT-44 ÷ 46). Hai khóa ngoại cùng
thương hiệu — `(bottle_id, brand_id)` và `(slot_rental_id, brand_id)` — chặn ở tầng CSDL việc bồi
thường chai của thương hiệu này bằng hạn mức trên hóa đơn của thương hiệu khác.

---

## 5. Nhóm Orders và Payments

```mermaid
erDiagram
    ORDERS {
        uuid id PK
        uuid brand_id FK "luôn có giá trị"
        uuid slot_rental_id FK
        revenue_owner_type revenue_owner "BRAND hoặc PLATFORM"
        uuid machine_id FK
        uuid slot_id FK
        numeric amount "ảnh chụp"
        order_status status
        varchar payment_reference UK
        varchar idempotency_key UK
        timestamptz expires_at
        boolean needs_manual_review
    }
    ORDER_STATUS_HISTORIES {
        uuid id PK
        uuid order_id FK
        order_status from_status
        order_status to_status
    }
    PAYMENTS {
        uuid id PK
        uuid order_id FK "NULL với thanh toán thuê slot"
        uuid rental_checkout_id FK "NULL với thanh toán đơn kiosk"
        varchar provider
        varchar provider_transaction_id
        payment_status status
    }
    PAYMENT_EVENTS {
        uuid id PK
        uuid payment_id FK "NULL khi không khớp được"
        varchar provider_event_id
        boolean signature_valid
    }
    DISPENSE_COMMANDS {
        uuid id PK
        uuid order_id FK "NULL với lệnh DIAGNOSTIC"
        uuid machine_id FK
        uuid slot_id FK
        dispense_type command_type
        varchar command_token UK
        command_status status
        timestamptz expires_at
    }
    DISPENSE_RESULTS {
        uuid id PK
        uuid command_id FK,UK
        boolean success
        varchar failure_code
    }
    KIOSK_INTERACTION_EVENTS {
        uuid id PK
        varchar event_id UK
        kiosk_interaction_type event_type
        uuid kiosk_session_id "ẩn danh"
    }
    REFUND_CLAIMS {
        uuid id PK
        uuid order_id FK,UK "một phiếu mỗi đơn; NULL khi form không cần mã chưa nối đơn (ADR-0052)"
        uuid brand_id FK "cùng thương hiệu với đơn"
        refund_claim_source source
        refund_claim_status status
        boolean refund_order
        numeric amount
        bytea account_ciphertext "mã hóa, NULL khi đóng"
        bytea contact_ciphertext "mã hóa, xóa sau 30 ngày"
        uuid assigned_to FK
        varchar payout_reference
        char public_code UK "mã khiếu nại cho khách tra cứu (ADR-0031)"
        varchar locale "ngôn ngữ email gửi khách"
        uuid reported_machine_id FK "máy khách khai"
        refund_claim_incident reported_incident
        timestamptz reported_paid_at
        numeric reported_amount
        bytea statement_ciphertext "phần khách gõ tự do, mã hóa"
        bytea contact_digest "HMAC email, đếm phiếu đang mở"
        uuid linked_by FK
    }

    ORDERS ||--o{ ORDER_STATUS_HISTORIES : "ghi lịch sử"
    ORDERS ||--o{ PAYMENTS : "thanh toán"
    RENTAL_CHECKOUTS ||--o{ PAYMENTS : "thanh toán phiên thuê slot"
    PAYMENTS ||--o{ PAYMENT_EVENTS : "nhận webhook"
    ORDERS ||--o{ DISPENSE_COMMANDS : "sinh lệnh"
    DISPENSE_COMMANDS ||--|| DISPENSE_RESULTS : "trả kết quả"
    ORDERS |o--o| REFUND_CLAIMS : "khiếu nại hoàn tiền"
```

**Bốn ràng buộc duy nhất giữ cho BR-002 đúng:**

| Ràng buộc | Chặn điều gì |
|---|---|
| `uq_payment_event (provider, provider_event_id)` | Cổng thanh toán gửi lại webhook → xử lý hai lần (FR-ORD-15) |
| `uq_order_active_command (order_id)` partial | Một đơn có hai lệnh xịt cùng hiệu lực → xịt hai lần (FR-DSP-05) |
| `uq_machine_active_customer_command (machine_id)` partial | Hai nút sáng cùng lúc trên một máy → người sau bấm được lượt của người trước (FR-DSP-26, ADR-0007) |
| `uq_machine_open_order (machine_id)` partial trên `orders` | Hai khách cùng mở màn QR trên một máy → cả hai trả tiền, đèn sáng cho người đã bỏ đi (FR-ORD-35, ADR-0015) |
| `dispense_results.command_id` UNIQUE | Một lệnh ghi hai kết quả khác nhau (FR-IOT-07) |

**`payments` phục vụ hai loại giao dịch** (ADR-0006, ADR-0008): đơn kiosk (`order_id`) và phiên
thanh toán thuê slot (`rental_checkout_id`) — một thanh toán trả cho mọi hóa đơn trong phiên.
`chk_payment_single_target` bắt buộc đúng một trong hai có giá trị; `uq_checkout_payment_pending` giữ
mỗi phiên tối đa một thanh toán PENDING. Webhook dùng chung, nên `uq_payment_event` bảo vệ
idempotency cho cả hai. Constraint trigger ở §10d của `schema.sql` bảo đảm phiên đã trả tiền thì mọi
hóa đơn của nó cùng đã trả, và tổng phiên bằng tổng hóa đơn.

`payment_events.brand_id`/`payment_id` NULL khi webhook không khớp được với đơn nào (chữ ký sai, mã
tham chiếu lạ) — vẫn ghi lại để rà soát bảo mật (FR-ORD-13/14).

**`refund_claims` là chỗ duy nhất được lưu tài khoản ngân hàng của khách** (ADR-0012, NFR-DAT-04 viết
lại). Hoàn tiền làm tay vì PayOS không dùng API hoàn tiền tự động. Tài khoản và liên hệ mã hóa tầng ứng
dụng thành hai khối riêng; `chk_refund_claim_account_purged_on_close` bắt buộc khối tài khoản là NULL
khi phiếu đóng, còn khối liên hệ được job xóa sau `REFUND_CLAIM_CONTACT_RETENTION_DAYS`.
`fk_refund_claim_order_same_brand` (cần `uq_order_id_brand`) giữ phiếu cùng thương hiệu với đơn.
`refund_order = false` khi chỉ hoàn tiền chuyển khoản thừa — trạng thái đơn khi đó giữ nguyên.
`public_code` (ADR-0031) là mã khiếu nại ngẫu nhiên khách dùng để tra cứu tiến độ; không phải dữ liệu
cá nhân nên không bị xóa cùng hai khối mã hóa.

Phiếu `source = MANUAL_FORM` (ADR-0052) do khách điền form không cần mã, khi máy mất điện: `order_id` và
`brand_id` là NULL cho tới khi nhân viên nối đơn, `reported_*` giữ thông tin khách khai.
`chk_refund_claim_refunded_has_order` chặn ghi nhận hoàn tiền khi chưa nối đơn.

`kiosk_interaction_events` tách khỏi `orders` vì ghi cả lượt xem và lượt chọn không dẫn tới đơn hàng
— đây là nguồn dữ liệu cho xếp hạng sản phẩm (FR-RPT-06, BR-007). `kiosk_session_id` là phiên ẩn
danh xoay vòng, không chứa định danh khách hàng.

---

## 6. Nhóm Operations

```mermaid
erDiagram
    ALERTS {
        uuid id PK
        uuid brand_id FK "NULL với cảnh báo mức máy"
        uuid machine_id FK
        uuid slot_id FK
        varchar type
        alert_severity severity
        alert_status status
        varchar deduplication_key
        timestamptz escalated_at "nâng mức một lần (FR-ALR-14)"
    }
    MAINTENANCE_TICKETS {
        uuid id PK
        uuid machine_id FK
        uuid source_alert_id FK
        varchar ticket_number UK
        ticket_status status
        ticket_priority priority
        varchar post_test_result
    }
    MAINTENANCE_ACTIVITIES {
        uuid id PK
        uuid ticket_id FK
        uuid actor_id FK
        ticket_status from_status
        ticket_status to_status
    }
    REFILL_REQUESTS {
        uuid id PK
        uuid brand_id FK
        uuid slot_rental_id FK
        refill_request_reason reason
        refill_request_status status
        uuid refill_session_id FK
    }
    NOTIFICATIONS {
        uuid id PK
        uuid recipient_user_id FK
        varchar type
        notification_status status
    }
    AUDIT_LOGS {
        uuid id PK
        uuid brand_id FK "NULL với sự kiện nền tảng"
        varchar action
        varchar target_type
        jsonb before_data
        jsonb after_data
    }

    ALERTS ||--o| MAINTENANCE_TICKETS : "sinh phiếu"
    MAINTENANCE_TICKETS |o--o| MACHINES : "đưa máy vào bảo trì"
    MAINTENANCE_TICKETS ||--o{ MAINTENANCE_ACTIVITIES : "ghi hoạt động"
    REFILL_REQUESTS ||--o| REFILL_SESSIONS : "hoàn tất bằng"
```

**`alerts.brand_id` và `maintenance_tickets.brand_id` gần như luôn NULL.** Cảnh báo mức máy
(FR-ALR-01/03/05) và phiếu bảo trì ảnh hưởng nhiều thương hiệu cùng lúc; danh sách thương hiệu bị
ảnh hưởng được **suy ra lúc đọc** bằng cách join `slot_rentals` đang hiệu lực của máy (FR-ALR-09,
FR-MNT-07), không lưu ở cột này. Chỉ cảnh báo mức slot mới điền `brand_id`.

**`audit_logs` chỉ thêm mới.** Cưỡng chế bằng cả `REVOKE UPDATE, DELETE, TRUNCATE` cho role ứng dụng
lẫn trigger `trg_audit_logs_append_only` (FR-AUD-09, NFR-SEC-08).

---

## 7. Nhóm Device và IoT

```mermaid
erDiagram
    MACHINES {
        uuid id PK
        varchar serial_number UK
    }
    DEVICE_CREDENTIALS {
        uuid id PK
        uuid machine_id FK,UK
        varchar credential_identifier UK
        credential_status status
    }
    DEVICE_EVENTS {
        uuid id PK
        uuid machine_id FK
        varchar device_event_id "khử trùng khi gửi lại"
        varchar event_type
    }
    SENSOR_READINGS {
        uuid id PK
        uuid machine_id FK
        uuid slot_id FK
        varchar reading_type
        numeric numeric_value
    }

    MACHINES ||--|| DEVICE_CREDENTIALS : "có 1 bộ riêng"
    MACHINES ||--o{ DEVICE_EVENTS : "gửi sự kiện"
    MACHINES ||--o{ SENSOR_READINGS : "gửi telemetry"
```

Quan hệ `machines ↔ device_credentials` là **1-1**, cưỡng chế bằng `UNIQUE` trên `machine_id`: mỗi
máy một bộ thông tin xác thực riêng, không dùng chung (FR-MCH-02, NFR-SEC-07).

`uq_device_event (machine_id, device_event_id)` là cơ chế khử trùng khi thiết bị gửi lại sự kiện đã
lưu tạm sau lúc mất kết nối (FR-IOT-10, FR-IOT-11). Cấu trúc bản tin ở `spec/contracts/mqtt.md`.

---

## 7b. Bằng chứng camera an ninh (ADR-0032)

```mermaid
erDiagram
    CAMERA_EVIDENCE {
        uuid id PK
        uuid refund_claim_id FK "một trong hai"
        uuid refill_session_id FK "một trong hai"
        evidence_kind kind
        text storage_key "kho riêng tư, NULL khi gỡ hoặc xóa theo hạn"
        char sha256
        timestamptz recorded_from "giờ thật, đã trừ độ lệch"
        timestamptz recorded_to
        uuid uploaded_by FK
        timestamptz removed_at
        timestamptz purged_at
    }
    FOOTAGE_REQUESTS {
        uuid id PK
        uuid refill_session_id FK
        uuid brand_id FK "cùng thương hiệu với phiếu nạp"
        footage_request_status status
        text reason
        text response_note "bắt buộc khi UNAVAILABLE"
    }

    REFUND_CLAIMS ||--o{ CAMERA_EVIDENCE : "hình đối chiếu"
    REFILL_SESSIONS ||--o{ CAMERA_EVIDENCE : "hình lúc nạp"
    REFILL_SESSIONS ||--o{ FOOTAGE_REQUESTS : "thương hiệu yêu cầu trích hình"
```

Camera ghi độc lập với máy; hệ thống chỉ lưu đoạn trích người tải lên. `chk_evidence_one_target` bắt mỗi
bằng chứng gắn đúng một hồ sơ. Gỡ hay xóa theo hạn thì giữ dòng (SHA-256, ai tải, lúc nào), chỉ bỏ tệp —
`chk_evidence_file_present`. `uq_footage_request_open` giữ mỗi phiếu nạp tối đa một yêu cầu đang mở;
`fk_footage_request_session_same_brand` (cần `uq_refill_session_id_brand`) giữ yêu cầu cùng thương hiệu
với phiếu nạp.

---

## 8. Điều ERD không thể hiện được

Sơ đồ chỉ vẽ bảng và khóa ngoại. Những ràng buộc sau quan trọng ngang khóa ngoại nhưng không nhìn
thấy trên hình — đọc §10 và §13 của `spec/contracts/schema.sql`:

- 4 partial unique index bắt buộc + exclusion constraint chống chồng lấn kỳ hạn thuê.
- Trigger append-only cho `audit_logs`.
- Constraint trigger giữ phiên thanh toán và các hóa đơn của nó nhất quán (§10d, ADR-0008).
- Trigger chặn sửa cột ảnh chụp của `orders` (§10e, ADR-0009) và unique
  `payments (provider, provider_reference)` cho webhook tra đúng một payment.
- Các ràng buộc thuộc tầng domain service: chuyển trạng thái hợp lệ, ràng buộc same-brand
  (sản phẩm/chai phải thuộc thương hiệu đang thuê slot), tính bất biến của các cột ảnh chụp trên
  `orders`.
