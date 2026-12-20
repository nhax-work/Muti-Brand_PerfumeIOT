-- =====================================================================================
-- ScentStation — Lược đồ CSDL (PostgreSQL 16)
--
-- CONTRACT ĐÓNG BĂNG. Không sửa trực tiếp file này.
-- Muốn đổi: viết ADR trong spec/decisions/, TV1 duyệt, rồi mới sửa (spec/contracts/README.md).
--
-- Nguồn thiết kế : seed_document/DB_DIAGRAM_MERMAID.md
-- Chuẩn đặt tên  : spec/decisions/0002-chuan-dat-ten-va-kieu-du-lieu-csdl.md
-- Quy mô         : 31 enum · 46 bảng · 4 partial unique index bắt buộc · 1 exclusion constraint
-- Cập nhật       : ADR-0006 (thuê slot theo gói trả trước, hóa đơn, bảo hiểm hàng hóa) — áp bằng
--                  migrations/1790665900000_slot-rental-status-cancelled.sql và
--                  migrations/1790665960000_prepaid-rental-packages.sql. Cột thêm bằng ALTER TABLE
--                  được đặt CUỐI mỗi bảng dưới đây để khớp thứ tự cột thật trong CSDL.
--                  ADR-0007 (khách bấm nút vật lý) — order_status thêm FORFEITED, index
--                  uq_machine_active_customer_command; áp bằng migrations/1790752000000_* và
--                  migrations/1790752060000_*.
--                  ADR-0008 (thanh toán nhiều slot một lần) — bảng rental_checkouts,
--                  slot_rentals.checkout_id thay hold_expires_at, payments.rental_checkout_id thay
--                  slot_rental_id, constraint trigger §10d; áp bằng migrations/1790757100000_*.
--                  ADR-0009 (ảnh chụp đơn hàng bất biến, mã tham chiếu thanh toán duy nhất) —
--                  trigger §10e, uq_payment_provider_reference; áp bằng migrations/1790760300000_*.
--                  ADR-0012 (phiếu khiếu nại hoàn tiền, NFR-DAT-04 viết lại) — bảng refund_claims,
--                  uq_order_id_brand, §10f; áp bằng migrations/1790850000000_*.
--                  ADR-0016 (tích hợp PayOS) — COMMENT payments.provider_reference; áp bằng
--                  migrations/1790936400000_*.
--                  ADR-0013, 0014, 0015 (rà soát nghiệp vụ 2026-10-13) — machine_operating_mode
--                  thêm DRAINING, bottle_status thêm RETURNED_TO_BRAND, uq_machine_open_order, cột
--                  mới trên brands/rental_checkouts/slot_rentals/bottles, §10g; áp bằng
--                  migrations/1791100000000_* và migrations/1791100060000_*.
--                  ADR-0017 (hoàn thiện contract tuần 7) — enum batch_authenticity_status, cột giấy
--                  tờ chính hãng trên inventory_batches, uq_slot_open_refill_session,
--                  fk_shipment_product_same_brand, cột bằng chứng gửi email trên notifications; áp
--                  bằng migrations/1791200000000_*.
--                  ADR-0018 (hoàn thiện contract tuần 8) — bottles.damaged_at/damage_reason,
--                  refill_requests.note, chk_refill_request_completed_has_session; áp bằng
--                  migrations/1791300000000_*.
--                  ADR-0019 (đếm lượt xịt, bỏ load cell) — xóa cột khối lượng trên bottles,
--                  refill_sessions và dispense_results.measured_quantity_ml; áp bằng
--                  migrations/1791400000000_*.
--                  ADR-0024 (ảnh khai báo gửi hàng) — enum shipment_photo_kind, bảng
--                  shipment_declaration_photos; áp bằng migrations/1791600000000_*.
--                  ADR-0029 (thông báo không gắn thương hiệu) — notifications.brand_id bỏ NOT NULL;
--                  áp bằng migrations/1791700000000_*.
--                  ADR-0030 (quên mật khẩu qua email) — bảng password_reset_tokens; áp bằng
--                  migrations/1791700060000_*.
--                  ADR-0031 (khách theo dõi phiếu khiếu nại) — refund_claims.public_code, locale; áp
--                  bằng migrations/1791800000000_*.
--                  ADR-0032 (bằng chứng camera an ninh) — enum evidence_kind, footage_request_status;
--                  machines.camera_label; bảng camera_evidence, footage_requests;
--                  uq_refill_session_id_brand, §10h; áp bằng migrations/1791800060000_*.
--                  ADR-0038 (phiếu bảo trì tự tạo từ cảnh báo) — uq_ticket_source_alert; áp bằng
--                  migrations/1791800720000_*. ADR-0038 (phiếu bảo hành) —
--                  maintenance_tickets.warranty_provider, warranty_reference; áp bằng
--                  migrations/1791800780000_*. ADR-0038 (dung tích thực nhận) —
--                  brand_shipment_declarations.received_bottle_volume_ml; áp bằng
--                  migrations/1791800840000_*. ADR-0038 (chiết sang chai nền tảng, tem niêm phong) —
--                  enum bottle_kind, bottle_status thêm DECANTED, bảng decant_sessions,
--                  bottles.kind/decant_session_id/seal_code; áp bằng migrations/1791800900000_* và
--                  migrations/1791800960000_*.
--                  ADR-0039 (kênh khiếu nại của thương hiệu) — enum brand_complaint_*, bảng
--                  brand_complaints, brand_complaint_messages, §10i; áp bằng migrations/1791801020000_*.
--                  ADR-0040 (xác minh email chỉ dùng mã 6 số khi đăng ký) — cột code_hash,
--                  code_expires_at, code_failed_attempts, last_sent_at trên email_verifications,
--                  nới NULL cho token_hash/expires_at (legacy); áp bằng migrations/1791801080000_*.
--                  ADR-0041 (hủy phiếu chiết nhập sai) — cột cancelled_*, cancel_reason,
--                  cancelled_bottles trên decant_sessions, bottles.pre_decant_ml; áp bằng
--                  migrations/1791801140000_*.
--                  ADR-0048 (hạn sử dụng do thương hiệu khai) — cột
--                  brand_shipment_declarations.expiry_date; áp bằng migrations/1791801230000_*.
--                  ADR-0049 (ảnh chai hư hỏng) — cột bottles.damage_photos,
--                  chk_bottle_damage_photos; áp bằng migrations/1791801240000_*.
--                  ADR-0052 (khiếu nại không cần mã QR) — enum refund_claim_source,
--                  refund_claim_incident; refund_claims.order_id, brand_id nới NULL, thêm source,
--                  reported_*, statement_ciphertext, contact_digest, linked_*; áp bằng
--                  migrations/1797066010000_*.
--                  ADR-0062 mục 4 (khách xác nhận sẵn sàng rồi mới tạo lệnh xịt) —
--                  orders.ready_confirmed_at, chk_order_ready_after_paid; áp bằng
--                  migrations/1797580800000_*.
--                  ADR-0062 mục 5 (lịch sử sản phẩm theo slot) — bảng slot_product_periods,
--                  hàm fn_rental_sells_product, trigger trg_slot_rentals_product_period, §10j; áp
--                  bằng migrations/1797667200000_*.
--                  ADR-0062 mục 1, 2 (khóa slot khi rút bình, bằng chứng bình lúc đóng phiếu nạp) —
--                  machine_slots.bottle_check_required_at, refill_sessions.bottle_presence_at_close,
--                  bottle_swap_observed; áp bằng migrations/1797753600000_*.
--                  ADR-0065 mục 8 (dung tích từng chai) —
--                  brand_shipment_declarations.declared_bottle_volumes_ml; áp bằng
--                  migrations/1797840000000_*.
--                  ADR-0066 (truy vết chai, người phụ trách máy, CCCD nhân viên) —
--                  machines.operations_staff_id (đổi tên từ periodic_maintenance_staff_id),
--                  inventory_staff_id, machine_slots.last_bottle_presence, footage_requests.assigned_to,
--                  §10k; áp bằng migrations/1797926400000_*.
--
-- Bố cục file:
--   §1  Extension
--   §2  Enum
--   §3  Bảng — Identity và Brands
--   §4  Bảng — Catalog và Machines
--   §5  Bảng — Inventory
--   §6  Bảng — Orders và Payments
--   §7  Bảng — Operations
--   §8  Bảng — Device và IoT
--   §9  Khóa ngoại vòng (tách ra vì phụ thuộc hai chiều)
--   §10 Index và ràng buộc bắt buộc (spec/contracts/README.md)
--   §10b Ràng buộc cùng thương hiệu · §10c updated_at · §10d Bất biến phiên thanh toán (ADR-0008)
--   §10e Ảnh chụp đơn hàng bất biến (ADR-0009) · §10f Phiếu khiếu nại hoàn tiền (ADR-0012)
--   §10g Hợp đồng, kỳ chi trả, phiếu trả hàng (ADR-0013, ADR-0014)
--   §10h Bằng chứng camera an ninh (ADR-0032) · §10i Khiếu nại của thương hiệu (ADR-0039)
--   §10j Lịch sử sản phẩm theo slot (ADR-0062)
--   §10k Nhật ký chai của slot và CCCD nhân viên (ADR-0066)
--   §11 Audit log append-only (FR-AUD-09, NFR-SEC-08)
--   §12 Row-Level Security — mẫu, chưa bật
--   §13 Ràng buộc thuộc tầng domain service, KHÔNG nằm ở CSDL
--
-- Quy ước chung:
--   - Mọi thời điểm là timestamptz, lưu ở UTC (NFR-DAT-01).
--   - Mọi cột tiền là numeric(19,4), không dùng float (NFR-DAT-02, ADR-0002).
--   - Mọi khóa chính là uuid, mặc định gen_random_uuid().
-- =====================================================================================


-- =====================================================================================
-- §1. EXTENSION
-- =====================================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;    -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS citext;      -- users.email không phân biệt hoa thường
CREATE EXTENSION IF NOT EXISTS btree_gist;  -- exclusion constraint chống chồng lấn kỳ hạn thuê


-- =====================================================================================
-- §2. ENUM
-- =====================================================================================

CREATE TYPE brand_status AS ENUM ('ACTIVE', 'SUSPENDED', 'DISABLED');

CREATE TYPE user_status AS ENUM ('INVITED', 'ACTIVE', 'LOCKED', 'DISABLED');

CREATE TYPE machine_connection_status AS ENUM ('ONLINE', 'UNSTABLE', 'OFFLINE');

-- DRAINING thêm theo ADR-0015: đã yêu cầu bảo trì, phục vụ nốt đơn đã trả tiền rồi tự sang MAINTENANCE.
CREATE TYPE machine_operating_mode AS ENUM ('NORMAL', 'DRAINING', 'MAINTENANCE', 'DISABLED', 'TEST');

CREATE TYPE slot_status AS ENUM ('AVAILABLE', 'UNAVAILABLE', 'MAINTENANCE', 'DISABLED');

-- RETURNED_TO_BRAND thêm theo ADR-0014: chai đã tháo, nằm trên phiếu trả hàng chờ thương hiệu nhận.
-- DECANTED thêm theo ADR-0038: chai gốc đã mở và rót hết sang chai nền tảng — trạng thái cuối.
CREATE TYPE bottle_status AS ENUM (
    'IN_STOCK', 'INSTALLED', 'LOW', 'EMPTY', 'DAMAGED', 'EXPIRED', 'LIQUIDATED', 'RETURNED_TO_BRAND',
    'DECANTED'
);

CREATE TYPE refill_status AS ENUM ('STARTED', 'COMPLETED', 'CANCELLED');

-- FORFEITED thêm theo ADR-0007: khách không bấm nút trong DISPENSE_PRESS_WINDOW_SEC (FR-ORD-27).
CREATE TYPE order_status AS ENUM (
    'CREATED', 'PENDING_PAYMENT', 'PAID', 'DISPENSE_REQUESTED', 'DISPENSED',
    'FAILED', 'EXPIRED', 'REFUND_PENDING', 'REFUNDED', 'FORFEITED'
);

CREATE TYPE payment_status AS ENUM (
    'PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'EXPIRED',
    'REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'
);

-- ACKNOWLEDGED/SUCCEEDED thay cho ACKED/SUCCESS; REJECTED tách khỏi FAILED (ADR-0002)
CREATE TYPE command_status AS ENUM (
    'CREATED', 'SENT', 'ACKNOWLEDGED', 'SUCCEEDED', 'FAILED', 'REJECTED', 'EXPIRED', 'UNKNOWN'
);

CREATE TYPE dispense_type AS ENUM ('CUSTOMER', 'DIAGNOSTIC');

CREATE TYPE alert_severity AS ENUM ('INFO', 'WARNING', 'HIGH', 'CRITICAL');

CREATE TYPE alert_status AS ENUM ('OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED');

CREATE TYPE ticket_status AS ENUM (
    'OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_PART', 'POST_TEST', 'RESOLVED', 'CLOSED', 'REOPENED'
);

CREATE TYPE ticket_priority AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

CREATE TYPE credential_status AS ENUM ('ACTIVE', 'REVOKED', 'EXPIRED');

CREATE TYPE notification_status AS ENUM ('PENDING', 'SENT', 'FAILED', 'READ');

-- CANCELLED thêm theo ADR-0006: hóa đơn DRAFT hết giờ giữ chỗ mà chưa thanh toán (FR-SLT-39).
CREATE TYPE slot_rental_status AS ENUM (
    'DRAFT', 'ACTIVE', 'EXPIRING', 'GRACE', 'RENEWED', 'LIQUIDATED', 'CLOSED', 'TERMINATED',
    'CANCELLED'
);

CREATE TYPE revenue_owner_type AS ENUM ('BRAND', 'PLATFORM');

CREATE TYPE kiosk_interaction_type AS ENUM ('PRODUCT_IMPRESSION', 'PRODUCT_SELECTED');

CREATE TYPE refill_request_status AS ENUM (
    'SUBMITTED', 'ACCEPTED', 'REJECTED', 'SCHEDULED', 'COMPLETED', 'CANCELLED'
);

CREATE TYPE refill_request_reason AS ENUM ('LOW_STOCK', 'EXPIRING', 'PRODUCT_CHANGE');

CREATE TYPE slot_rental_request_status AS ENUM (
    'REQUESTED', 'APPROVED', 'REJECTED', 'CONVERTED', 'CANCELLED'
);

CREATE TYPE shipment_declaration_status AS ENUM (
    'DECLARED', 'RECEIVED', 'DISCREPANCY', 'CANCELLED'
);

CREATE TYPE shipment_photo_kind AS ENUM ('BEFORE_PACKING', 'PACKED');

CREATE TYPE storage_compensation_status AS ENUM ('PENDING', 'PAID');

CREATE TYPE refund_claim_status AS ENUM ('OPEN', 'REFUNDED', 'REJECTED', 'EXPIRED');
-- Phiếu mở từ QR sự cố hay từ form không cần mã, và sự cố khách khai (ADR-0052).
CREATE TYPE refund_claim_source AS ENUM ('KIOSK_QR', 'MANUAL_FORM');
CREATE TYPE refund_claim_incident AS ENUM ('POWER_LOSS', 'SCREEN_FROZEN', 'NO_SPRAY', 'OTHER');

-- ADR-0013: lần đồng ý hợp đồng khung hay phụ lục của một phiên thanh toán; kỳ chi trả doanh thu.
CREATE TYPE agreement_kind AS ENUM ('FRAMEWORK', 'ANNEX');

CREATE TYPE brand_payout_status AS ENUM ('DRAFT', 'CONFIRMED', 'PAID');

-- ADR-0014: cách thương hiệu nhận hàng trả về khi báo không gia hạn (FR-EXP-23).
CREATE TYPE bottle_return_method AS ENUM ('WAREHOUSE_PICKUP', 'SHIP_TO_BRAND');

-- ADR-0017: xác minh giấy tờ chính hãng của lô (FR-INV-33 ÷ 35).
CREATE TYPE batch_authenticity_status AS ENUM ('NOT_SUBMITTED', 'PENDING', 'APPROVED', 'REJECTED');

-- ADR-0032: bằng chứng camera an ninh độc lập với máy (FR-ORD-38, FR-INV-38, 39).
CREATE TYPE evidence_kind AS ENUM ('VIDEO', 'IMAGE');
CREATE TYPE footage_request_status AS ENUM ('OPEN', 'FULFILLED', 'UNAVAILABLE');

-- ADR-0037
CREATE TYPE machine_outage_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE rental_relocation_status AS ENUM ('PENDING', 'RELOCATED', 'REFUND_PENDING', 'REFUNDED');
CREATE TYPE return_damage_report_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- ADR-0038 mục 5: chai gốc thương hiệu gửi tới, hay chai nền tảng kho chiết ra để lắp vào máy.
CREATE TYPE bottle_kind AS ENUM ('ORIGINAL', 'PLATFORM');

-- ADR-0061: trạng thái phiếu cấp chai nền tảng rỗng cho thương hiệu.
CREATE TYPE empty_bottle_issue_status AS ENUM (
    'REQUESTED', 'ISSUED', 'RECEIVED', 'DISCREPANCY', 'CANCELLED'
);

-- ADR-0039: phiếu khiếu nại của thương hiệu gửi nền tảng.
CREATE TYPE brand_complaint_category AS ENUM
    ('SLOT_RENTAL', 'MACHINE', 'INVENTORY', 'ORDER', 'PAYOUT', 'ACCOUNT', 'OTHER');
CREATE TYPE brand_complaint_status AS ENUM ('OPEN', 'ANSWERED', 'CLOSED');
CREATE TYPE brand_complaint_author_side AS ENUM ('BRAND', 'PLATFORM');

-- ADR-0066 mục 3: nhật ký chai của slot (§10k).
CREATE TYPE slot_bottle_event_kind AS ENUM ('REMOVED', 'REINSERTED', 'UNLOCKED', 'REFILL_CLOSED');
CREATE TYPE bottle_event_attribution AS ENUM
    ('REFILL_SESSION', 'MAINTENANCE_TICKET', 'USER', 'UNATTRIBUTED');


-- =====================================================================================
-- §3. BẢNG — IDENTITY VÀ BRANDS
-- =====================================================================================

CREATE TABLE brands (
    id            uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    code          varchar(50)  NOT NULL UNIQUE,
    name          varchar(200) NOT NULL,
    logo_url      text,
    description   text,
    contact_info  jsonb,
    kiosk_content jsonb,
    status        brand_status NOT NULL DEFAULT 'ACTIVE',
    created_at    timestamptz  NOT NULL DEFAULT now(),
    updated_at    timestamptz  NOT NULL DEFAULT now(),

    -- ADR-0013: hồ sơ pháp nhân và tài khoản nhận doanh thu (FR-BND-09, 10). FK legal_verified_by
    -- khai ở §9 vì users tạo sau bảng này.
    tax_code                   varchar(20),
    business_license_number    varchar(100),
    payout_account_ciphertext  bytea,
    payout_account_key_version smallint,
    legal_verified_at          timestamptz,
    legal_verified_by          uuid,
    suspended_at               timestamptz,
    CONSTRAINT chk_brand_suspended_at CHECK ((status = 'ACTIVE') = (suspended_at IS NULL)),
    CONSTRAINT chk_brand_legal_verified_pair
        CHECK ((legal_verified_at IS NULL) = (legal_verified_by IS NULL)),
    CONSTRAINT chk_brand_legal_verified_has_tax_code
        CHECK (legal_verified_at IS NULL OR tax_code IS NOT NULL),
    CONSTRAINT chk_brand_payout_account_key
        CHECK ((payout_account_ciphertext IS NULL) = (payout_account_key_version IS NULL))
);

COMMENT ON COLUMN brands.suspended_at IS
    'Lúc rời ACTIVE. Đổi giữa SUSPENDED và DISABLED không làm mới mốc này; về ACTIVE thì xóa, sau khi đã '
    'dời các hạn đúng bằng thời gian bị giữ (FR-BND-11, ADR-0037 mục 3).';

COMMENT ON COLUMN brands.tax_code IS
    'Mã số thuế do Brand Admin khai (FR-BND-09). Bắt buộc trước khi Super Admin xác minh pháp nhân.';
COMMENT ON COLUMN brands.payout_account_ciphertext IS
    'Tài khoản doanh nghiệp nhận doanh thu (mã ngân hàng, số tài khoản, tên chủ tài khoản), mã hóa '
    'tầng ứng dụng (FR-BND-09, ADR-0013). Tài khoản của THƯƠNG HIỆU, không thuộc phạm vi NFR-DAT-04.';
COMMENT ON COLUMN brands.payout_account_key_version IS
    'Phiên bản khóa đã mã hóa payout_account_ciphertext — để xoay khóa mà vẫn đọc được bản cũ.';
COMMENT ON COLUMN brands.legal_verified_at IS
    'Super Admin ghi nhận đã xác minh pháp nhân (FR-BND-10). NULL thì kỳ chi trả không chuyển được '
    'sang PAID (BRAND_NOT_VERIFIED, FR-SLT-53). Không chặn việc thuê slot.';

CREATE TABLE users (
    id                 uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id           uuid         REFERENCES brands (id),
    email              citext       NOT NULL UNIQUE,
    password_hash      text         NOT NULL,
    full_name          varchar(200) NOT NULL,
    status             user_status  NOT NULL DEFAULT 'INVITED',
    permission_version int          NOT NULL DEFAULT 1,
    last_login_at      timestamptz,
    created_at         timestamptz  NOT NULL DEFAULT now(),
    updated_at         timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX idx_users_brand_status ON users (brand_id, status);

COMMENT ON COLUMN users.brand_id IS
    'NULL với tài khoản mức nền tảng (Platform Super Admin, Operations Staff, Inventory Staff). '
    'Brand Admin bắt buộc có giá trị (FR-AUTH-05).';
COMMENT ON COLUMN users.permission_version IS
    'Tăng lên khi vai trò/quyền đổi, để vô hiệu hóa access token đang lưu hành (FR-AUTH-10).';

CREATE TABLE roles (
    id          uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id    uuid         REFERENCES brands (id),
    code        varchar(100) NOT NULL,
    name        varchar(150) NOT NULL,
    description text,
    is_system   boolean      NOT NULL DEFAULT false,
    created_at  timestamptz  NOT NULL DEFAULT now(),
    updated_at  timestamptz  NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_roles_brand_code ON roles (brand_id, code);

COMMENT ON COLUMN roles.brand_id IS 'NULL với vai trò mức nền tảng/hệ thống.';
COMMENT ON TABLE roles IS
    'Vai trò là dữ liệu, không phải enum — đổi tập vai trò chỉ cần sửa dữ liệu seed, không cần '
    'migration (DB_DIAGRAM implementation note #15). MVP có 4 vai trò hệ thống.';

CREATE TABLE permissions (
    id          uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    code        varchar(150) NOT NULL UNIQUE,
    description text,
    created_at  timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE user_roles (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid        NOT NULL REFERENCES users (id),
    role_id     uuid        NOT NULL REFERENCES roles (id),
    scope_type  varchar(30) NOT NULL DEFAULT 'BRAND',
    scope_id    uuid,
    assigned_by uuid        REFERENCES users (id),
    assigned_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT chk_user_role_scope_type
        CHECK (scope_type IN ('PLATFORM', 'BRAND', 'LOCATION', 'MACHINE'))
);

COMMENT ON COLUMN user_roles.scope_id IS
    'Id địa điểm hoặc máy khi scope_type yêu cầu (FR-AUTH-12). NULL với scope PLATFORM/BRAND.';

CREATE TABLE role_permissions (
    role_id       uuid        NOT NULL REFERENCES roles (id),
    permission_id uuid        NOT NULL REFERENCES permissions (id),
    created_at    timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE refresh_sessions (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      uuid        NOT NULL REFERENCES users (id),
    token_hash   text        NOT NULL UNIQUE,
    ip_address   inet,
    user_agent   text,
    expires_at   timestamptz NOT NULL,
    revoked_at   timestamptz,
    last_used_at timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_refresh_sessions_user_expiry ON refresh_sessions (user_id, expires_at);

COMMENT ON COLUMN refresh_sessions.token_hash IS
    'Chỉ lưu băm của refresh token, không lưu token gốc (NFR-SEC-05). TTL: REFRESH_TOKEN_TTL_DAYS.';


-- =====================================================================================
-- §4. BẢNG — CATALOG VÀ MACHINES
-- =====================================================================================

CREATE TABLE locations (
    id         uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    code       varchar(50)  NOT NULL UNIQUE,
    name       varchar(200) NOT NULL,
    address    text,
    timezone   varchar(50)  NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    status     varchar(30)  NOT NULL DEFAULT 'ACTIVE',
    created_at timestamptz  NOT NULL DEFAULT now(),
    updated_at timestamptz  NOT NULL DEFAULT now(),

    -- ADR-0037 mục 7: tọa độ trên bản đồ slot trống.
    latitude   numeric(9,6),
    longitude  numeric(9,6),
    CONSTRAINT chk_location_coordinates
        CHECK ((latitude IS NULL) = (longitude IS NULL)
               AND latitude BETWEEN -90 AND 90
               AND longitude BETWEEN -180 AND 180)
);

COMMENT ON COLUMN locations.latitude IS
    'Vĩ độ để hiện trên bản đồ slot trống (FR-SLT-62). NULL cùng longitude = chưa có tọa độ.';

CREATE TABLE fragrance_products (
    id                       uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id                 uuid          NOT NULL REFERENCES brands (id),
    sku                      varchar(100)  NOT NULL,
    name                     varchar(200)  NOT NULL,
    description              text,
    fragrance_notes          jsonb,
    image_url                text,
    product_url              text,
    default_price            numeric(19,4) NOT NULL,
    currency                 char(3)       NOT NULL DEFAULT 'VND',
    full_bottle_retail_price numeric(19,4),
    full_bottle_volume_ml    numeric(14,4),
    status                   varchar(30)   NOT NULL DEFAULT 'ACTIVE',
    created_at               timestamptz   NOT NULL DEFAULT now(),
    updated_at               timestamptz   NOT NULL DEFAULT now(),
    deleted_at               timestamptz,
    allergen_codes           text[]        NOT NULL DEFAULT '{}',
    other_allergens          varchar(500),

    CONSTRAINT chk_product_price_nonnegative
        CHECK (default_price >= 0),
    CONSTRAINT chk_product_retail_price_nonnegative
        CHECK (full_bottle_retail_price IS NULL OR full_bottle_retail_price >= 0),
    CONSTRAINT chk_product_volume_nonnegative
        CHECK (full_bottle_volume_ml IS NULL OR full_bottle_volume_ml >= 0)
);

CREATE UNIQUE INDEX uq_products_brand_sku ON fragrance_products (brand_id, sku);

COMMENT ON COLUMN fragrance_products.default_price IS
    'Giá gợi ý mỗi lượt xịt, dùng làm gợi ý khi Brand Admin đặt giá slot (FR-PRD-04). '
    'Giá thực tế nằm ở slot_rentals.price_per_spray.';
COMMENT ON COLUMN fragrance_products.full_bottle_retail_price IS
    'Giá bán lẻ một chai đầy, dùng tính phí lưu kho thời gian ân hạn (FR-PRD-05, FR-EXP-10).';

COMMENT ON COLUMN fragrance_products.allergen_codes IS
    'Mã chất dễ gây dị ứng do thương hiệu chọn, thuộc enum AllergenCode của openapi.yaml (API kiểm). Cùng '
    'other_allergens rỗng nghĩa là CHƯA KHAI, không phải là không có chất gây dị ứng (FR-PRD-07, ADR-0037).';
COMMENT ON COLUMN fragrance_products.other_allergens IS
    'Chất dễ gây dị ứng khác ngoài danh sách, thương hiệu tự nhập. Không lưu chuỗi rỗng (ADR-0037).';

CREATE TABLE machines (
    id                    uuid                      PRIMARY KEY DEFAULT gen_random_uuid(),
    location_id           uuid                      NOT NULL REFERENCES locations (id),
    serial_number         varchar(100)              NOT NULL UNIQUE,
    display_name          varchar(200)              NOT NULL,
    status                machine_connection_status NOT NULL DEFAULT 'OFFLINE',
    operating_mode        machine_operating_mode    NOT NULL DEFAULT 'NORMAL',
    last_seen_at          timestamptz,
    firmware_version      varchar(100),
    configuration_version int                       NOT NULL DEFAULT 1,
    simulator_enabled     boolean                   NOT NULL DEFAULT false,
    created_at            timestamptz               NOT NULL DEFAULT now(),
    updated_at            timestamptz               NOT NULL DEFAULT now(),
    camera_label          varchar(100),
    -- ADR-0066 mục 1: người vận hành phụ trách cũng là người nhận phiếu kiểm tra định kỳ (ADR-0036).
    operations_staff_id                 uuid        REFERENCES users (id),
    inventory_staff_id                  uuid        REFERENCES users (id),
    periodic_maintenance_interval_days  int         NOT NULL DEFAULT 30,
    next_periodic_maintenance_at        timestamptz NOT NULL DEFAULT now() + interval '30 days',
    last_periodic_maintenance_at        timestamptz,
    last_periodic_reminder_for          timestamptz,
    -- FK tới maintenance_tickets thêm ở dưới, sau khi bảng đó được tạo.
    maintenance_ticket_id               uuid,
    outage_tracked_since                timestamptz NOT NULL DEFAULT now(),
    decommissioned_at                   timestamptz,
    decommission_reason                 varchar(30),

    CONSTRAINT chk_machine_decommission_reason
        CHECK (decommission_reason IN ('MACHINE_REMOVED', 'LOCATION_CLOSED')),
    CONSTRAINT chk_machine_decommission
        CHECK ((decommissioned_at IS NULL) = (decommission_reason IS NULL)),
    -- Máy đã báo gỡ không bao giờ bán lại.
    CONSTRAINT chk_machine_decommissioned_not_normal
        CHECK (decommissioned_at IS NULL OR operating_mode <> 'NORMAL')
);

CREATE INDEX idx_machines_location_status ON machines (location_id, status);
CREATE INDEX idx_machines_periodic_due    ON machines (next_periodic_maintenance_at);

COMMENT ON COLUMN machines.operations_staff_id IS
    'Nhân viên vận hành phụ trách máy (ADR-0066 mục 1): tự nhận phiếu bảo trì, cảnh báo (trừ cảnh báo hàng), '
    'khiếu nại hoàn tiền và yêu cầu trích camera của máy. Cũng là người nhận phiếu kiểm tra định kỳ (ADR-0036).';
COMMENT ON COLUMN machines.inventory_staff_id IS
    'Nhân viên kho phụ trách máy (ADR-0066 mục 1): tự nhận cảnh báo LOW_STOCK, SLOT_EMPTY của máy.';
COMMENT ON COLUMN machines.maintenance_ticket_id IS
    'Phiếu đã đưa máy từ NORMAL vào bảo trì (ADR-0037 mục 1.1). NULL khi máy vào bảo trì theo đường khác '
    'hoặc đã về NORMAL. Chỉ phiếu này đạt PASS mới tự đưa máy về NORMAL.';
COMMENT ON COLUMN machines.next_periodic_maintenance_at IS
    'Mốc kiểm tra định kỳ tiếp theo, bắt buộc với mọi máy (FR-MNT-18).';
COMMENT ON COLUMN machines.outage_tracked_since IS
    'Chỉ tính lần ngừng bán bắt đầu sau mốc này (FR-SLT-57, ADR-0037 mục 5). Không sửa.';
COMMENT ON COLUMN machines.decommissioned_at IS
    'Lúc báo gỡ máy (FR-SLT-59). Không hủy được; slot của máy không cho thuê, gia hạn hay lắp chai.';
COMMENT ON COLUMN machines.last_periodic_reminder_for IS
    'Mốc kiểm tra đã nhắc gần nhất — mỗi mốc chỉ nhắc một lần trước hạn (FR-MNT-19).';
CREATE INDEX idx_machines_last_seen       ON machines (last_seen_at);

COMMENT ON TABLE machines IS
    'Máy thuộc nền tảng, KHÔNG có brand_id. Một máy chứa slot của nhiều thương hiệu; quan hệ '
    'thương hiệu ↔ máy đi qua slot_rentals (BR-003, BR-012, spec/PROJECT.md §3).';
COMMENT ON COLUMN machines.status IS
    'Trục kết nối, suy ra từ heartbeat (FR-MCH-08, FR-IOT-01..03). Độc lập với operating_mode.';
COMMENT ON COLUMN machines.operating_mode IS
    'Trục chế độ, do người vận hành đặt (FR-MCH-09, FR-MNT-05/12). Độc lập với status. DRAINING '
    '(ADR-0015): đã yêu cầu bảo trì, không nhận đơn mới nhưng phục vụ nốt đơn đã trả tiền, rồi tự sang '
    'MAINTENANCE; chỉ tồn tại ở backend — thiết bị vẫn nhận chế độ NORMAL.';
COMMENT ON COLUMN machines.camera_label IS
    'Nhãn camera an ninh quay máy này (ADR-0032, FR-MCH-20) — để người đi lấy hình biết tua đầu ghi nào.';

CREATE TABLE machine_slots (
    id                        uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    machine_id                uuid          NOT NULL REFERENCES machines (id),
    slot_number               int           NOT NULL,
    active_bottle_id          uuid,  -- FK thêm ở §9 (phụ thuộc vòng với bottles)
    calibrated_dosage_ml      numeric(10,4),
    actuator_run_ms           int, -- NULL dùng mặc định 100 ms trên bo (ADR-0045)
    low_stock_threshold_ml    numeric(14,4),
    estimated_remaining_ml    numeric(14,4) NOT NULL DEFAULT 0,
    estimated_remaining_sprays int          NOT NULL DEFAULT 0,
    status                    slot_status   NOT NULL DEFAULT 'DISABLED',
    version                   int           NOT NULL DEFAULT 1,
    created_at                timestamptz   NOT NULL DEFAULT now(),
    updated_at                timestamptz   NOT NULL DEFAULT now(),

    CONSTRAINT chk_slot_number_positive
        CHECK (slot_number > 0),
    CONSTRAINT chk_slot_actuator_run_ms
        CHECK (actuator_run_ms > 0 AND actuator_run_ms < 3500),
    CONSTRAINT chk_slot_remaining_ml_nonnegative
        CHECK (estimated_remaining_ml >= 0),
    CONSTRAINT chk_slot_remaining_sprays_nonnegative
        CHECK (estimated_remaining_sprays >= 0),

    -- ADR-0006
    monthly_rent_price        numeric(19,4),
    CONSTRAINT chk_slot_rent_price_nonnegative
        CHECK (monthly_rent_price IS NULL OR monthly_rent_price >= 0),

    -- ADR-0037 mục 4
    grace_fee_per_day         numeric(19,4) NOT NULL DEFAULT 0,
    CONSTRAINT chk_slot_grace_fee_nonnegative
        CHECK (grace_fee_per_day >= 0),

    -- ADR-0062 mục 1
    bottle_check_required_at  timestamptz,

    -- ADR-0066 mục 3
    last_bottle_presence      varchar(10),
    CONSTRAINT chk_slot_last_bottle_presence
        CHECK (last_bottle_presence IS NULL OR last_bottle_presence IN ('PRESENT', 'ABSENT'))
);

CREATE UNIQUE INDEX uq_slot_machine_number ON machine_slots (machine_id, slot_number);
CREATE INDEX idx_slots_machine_status      ON machine_slots (machine_id, status);

COMMENT ON COLUMN machine_slots.active_bottle_id IS
    'Chai đang lắp ở slot. Một slot tối đa một chai do chính cardinality của cột; chiều ngược lại '
    '(một chai không lắp ở hai slot) do uq_slot_active_bottle chặn (FR-MCH-07, ADR-0002).';
COMMENT ON COLUMN machine_slots.version IS
    'Optimistic locking cho thao tác đồng thời trên slot.';
COMMENT ON COLUMN machine_slots.monthly_rent_price IS
    'Giá thuê niêm yết mỗi tháng (FR-SLT-32). NULL = slot chưa mở cho thuê, không hiện trong danh '
    'sách slot trống (FR-SLT-19).';
COMMENT ON COLUMN machine_slots.grace_fee_per_day IS
    'Phí lưu kho mỗi ngày khi hóa đơn ở GRACE, Platform Super Admin đặt (FR-SLT-32, FR-EXP-11).';
COMMENT ON COLUMN machine_slots.bottle_check_required_at IS
    'Lúc máy báo bình bị rút khỏi slot đang có chai mà không có phiếu nạp mở (FR-MCH-21, ADR-0062). '
    'Khác NULL thì slot không nhận đơn mới. Gỡ khi đóng phiếu nạp của slot, hoặc khi nhân sự nền tảng '
    'nhập lại mã tem của chai đang lắp lúc công tắc không báo ABSENT.';
COMMENT ON COLUMN machine_slots.last_bottle_presence IS
    'Trạng thái chắc chắn gần nhất của công tắc bình (PRESENT/ABSENT), để nhận ra lúc đổi (ADR-0066 mục 3). '
    'NULL khi máy chưa từng báo chắc chắn.';

CREATE TABLE machine_status_histories (
    id                     uuid                      PRIMARY KEY DEFAULT gen_random_uuid(),
    machine_id             uuid                      NOT NULL REFERENCES machines (id),
    from_connection_status machine_connection_status,
    to_connection_status   machine_connection_status,
    from_operating_mode    machine_operating_mode,
    to_operating_mode      machine_operating_mode,
    reason                 text,
    source                 varchar(30)               NOT NULL,
    changed_by             uuid                      REFERENCES users (id),
    occurred_at            timestamptz               NOT NULL DEFAULT now()
);

CREATE INDEX idx_machine_status_hist ON machine_status_histories (machine_id, occurred_at);

COMMENT ON TABLE machine_status_histories IS
    'Một hàng cho mỗi lần chuyển. Thay đổi kết nối (FR-MCH-08, FR-IOT-02/03) điền cặp '
    '*_connection_status và để trống cặp *_operating_mode; thay đổi chế độ (FR-MCH-09, '
    'FR-MNT-05/12) làm ngược lại (FR-MCH-13).';

CREATE TABLE rental_packages (
    id               uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    name             varchar(100) NOT NULL,
    duration_months  smallint     NOT NULL,
    discount_percent numeric(5,2) NOT NULL DEFAULT 0,
    is_active        boolean      NOT NULL DEFAULT true,
    created_at       timestamptz  NOT NULL DEFAULT now(),
    updated_at       timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT chk_package_duration_positive
        CHECK (duration_months > 0),
    CONSTRAINT chk_package_discount_percent
        CHECK (discount_percent >= 0 AND discount_percent <= 100)
);

CREATE UNIQUE INDEX uq_rental_package_name ON rental_packages (name);

COMMENT ON TABLE rental_packages IS
    'Gói thuê niêm yết: thời hạn theo tháng và tỷ lệ ưu đãi (FR-SLT-30, ADR-0006). Ngừng mở bán '
    'bằng is_active = false; hóa đơn đã mua không bị ảnh hưởng vì giá đã được chụp (FR-SLT-33).';

CREATE TABLE storage_plans (
    id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    name             varchar(100)  NOT NULL,
    description      text,
    monthly_price    numeric(19,4) NOT NULL,
    currency         char(3)       NOT NULL DEFAULT 'VND',
    coverage_percent numeric(5,2)  NOT NULL,
    coverage_cap     numeric(19,4) NOT NULL,
    is_active        boolean       NOT NULL DEFAULT true,
    created_at       timestamptz   NOT NULL DEFAULT now(),
    updated_at       timestamptz   NOT NULL DEFAULT now(),

    CONSTRAINT chk_storage_plan_price_nonnegative
        CHECK (monthly_price >= 0),
    CONSTRAINT chk_storage_plan_coverage_percent
        CHECK (coverage_percent >= 0 AND coverage_percent <= 100),
    CONSTRAINT chk_storage_plan_cap_nonnegative
        CHECK (coverage_cap >= 0)
);

CREATE UNIQUE INDEX uq_storage_plan_name ON storage_plans (name);

COMMENT ON TABLE storage_plans IS
    'Gói bảo quản — bảo hiểm hàng hóa (FR-SLT-31, ADR-0006). Mỗi hóa đơn bắt buộc chọn đúng một gói. '
    'Domain service phải giữ ít nhất một gói is_active = true (FR-SLT-31 AC3).';
COMMENT ON COLUMN storage_plans.coverage_percent IS
    'Tỷ lệ bồi thường tính trên giá bán lẻ chai (fragrance_products.full_bottle_retail_price).';
COMMENT ON COLUMN storage_plans.coverage_cap IS
    'Hạn mức bồi thường tối đa cộng dồn cho MỘT hóa đơn.';

CREATE TABLE slot_rental_requests (
    id                  uuid                       PRIMARY KEY DEFAULT gen_random_uuid(),
    slot_id             uuid                       NOT NULL REFERENCES machine_slots (id),
    brand_id            uuid                       NOT NULL REFERENCES brands (id),
    requested_by        uuid                       NOT NULL REFERENCES users (id),
    desired_starts_at   timestamptz                NOT NULL,
    desired_ends_at     timestamptz                NOT NULL,
    status              slot_rental_request_status NOT NULL DEFAULT 'REQUESTED',
    reviewed_by         uuid                       REFERENCES users (id),
    reviewed_at         timestamptz,
    rejection_reason    text,
    resulting_rental_id uuid,  -- FK thêm ở §9 (phụ thuộc vòng với slot_rentals)
    created_at          timestamptz                NOT NULL DEFAULT now(),
    updated_at          timestamptz                NOT NULL DEFAULT now(),

    CONSTRAINT chk_request_period CHECK (desired_ends_at > desired_starts_at)
);

CREATE INDEX idx_rental_requests_brand ON slot_rental_requests (brand_id, status, created_at);
CREATE INDEX idx_rental_requests_slot  ON slot_rental_requests (slot_id, status);

COMMENT ON TABLE slot_rental_requests IS
    'DEPRECATED (ADR-0006): luồng Brand Admin gửi yêu cầu thuê, Super Admin duyệt (FR-SLT-20 ÷ 26) '
    'đã bãi bỏ. Không ghi thêm bản ghi mới. Giữ bảng vì xóa là thay đổi phá hủy.';
COMMENT ON COLUMN slot_rental_requests.resulting_rental_id IS
    'DEPRECATED (ADR-0006). Trước đây: đặt khi yêu cầu được duyệt và hóa đơn DRAFT được tạo tự động.';

-- Phiên thanh toán thuê slot (ADR-0008): gom các hóa đơn tạo trong cùng một lần chọn để trả tiền một
-- lần. Bất biến chéo bảng với slot_rentals (có hóa đơn, tổng khớp, trạng thái đồng bộ) ở §10d.
CREATE TABLE rental_checkouts (
    id              uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id        uuid          NOT NULL REFERENCES brands (id),
    currency        char(3)       NOT NULL DEFAULT 'VND',
    total_amount    numeric(19,4) NOT NULL,
    hold_expires_at timestamptz   NOT NULL,
    paid_at         timestamptz,
    cancelled_at    timestamptz,
    created_by      uuid          NOT NULL REFERENCES users (id),
    created_at      timestamptz   NOT NULL DEFAULT now(),
    updated_at      timestamptz   NOT NULL DEFAULT now(),

    CONSTRAINT chk_checkout_amount_nonnegative
        CHECK (total_amount >= 0),
    -- Đã thanh toán thì không hủy; tiền về sau khi đã hủy chỉ làm payment REFUND_PENDING (FR-SLT-38 AC5).
    CONSTRAINT chk_checkout_paid_or_cancelled
        CHECK (paid_at IS NULL OR cancelled_at IS NULL),

    -- ADR-0013. FK tới agreement_versions khai ở §10g.
    agreement_version_id uuid
);

CREATE INDEX idx_checkouts_brand ON rental_checkouts (brand_id, created_at);
-- Job hủy phiên hết giờ giữ chỗ (FR-SLT-39) quét đúng tập này mỗi lần chạy.
CREATE INDEX idx_checkouts_unpaid_hold ON rental_checkouts (hold_expires_at)
    WHERE paid_at IS NULL AND cancelled_at IS NULL;

COMMENT ON TABLE rental_checkouts IS
    'Phiên thanh toán thuê slot (ADR-0008): một lần Brand Admin chọn một hoặc nhiều slot rồi trả '
    'tiền một lần. Mỗi slot vẫn là một hóa đơn (slot_rentals) có số hóa đơn, ảnh chụp giá và vòng '
    'đời riêng; phiên chỉ gom giữ chỗ, tổng tiền và thanh toán. Trạng thái suy ra từ paid_at và '
    'cancelled_at: cả hai NULL = chờ thanh toán.';
COMMENT ON COLUMN rental_checkouts.total_amount IS
    'Tổng total_amount của mọi hóa đơn trong phiên (FR-SLT-36), chỉ ghi một lần lúc tạo. Số tiền '
    'webhook đối chiếu (FR-SLT-38). trg_rental_checkouts_consistency kiểm lúc COMMIT.';
COMMENT ON COLUMN rental_checkouts.hold_expires_at IS
    'Hết giờ giữ chỗ cho MỌI slot trong phiên: lúc tạo + RENTAL_CHECKOUT_HOLD_MIN (FR-SLT-35). Quá '
    'mốc mà paid_at NULL thì phiên và mọi hóa đơn của nó chuyển CANCELLED (FR-SLT-39).';
COMMENT ON COLUMN rental_checkouts.paid_at IS
    'Thời điểm thanh toán được xác nhận (FR-SLT-38). Cùng transaction: mọi hóa đơn của phiên nhận '
    'paid_at và mỗi hóa đơn một số hóa đơn riêng.';
COMMENT ON COLUMN rental_checkouts.cancelled_at IS
    'Hết giờ giữ chỗ mà chưa thanh toán (FR-SLT-39). Cùng transaction: mọi hóa đơn của phiên → '
    'CANCELLED và payment PENDING của phiên → EXPIRED.';
COMMENT ON COLUMN rental_checkouts.agreement_version_id IS
    'Hợp đồng khung hiện hành lúc tạo phiên — thương hiệu phải đã đồng ý phiên bản này '
    '(AGREEMENT_NOT_ACCEPTED). Phụ lục của phiên là phụ lục của phiên bản này. NULL với phiên tạo '
    'trước ADR-0013.';

CREATE TABLE slot_rentals (
    id                    uuid               PRIMARY KEY DEFAULT gen_random_uuid(),
    slot_id               uuid               NOT NULL REFERENCES machine_slots (id),
    brand_id              uuid               NOT NULL REFERENCES brands (id),
    fragrance_product_id  uuid               REFERENCES fragrance_products (id),
    product_assigned_at   timestamptz,
    request_id            uuid               REFERENCES slot_rental_requests (id),
    previous_rental_id    uuid               REFERENCES slot_rentals (id),
    status                slot_rental_status NOT NULL DEFAULT 'DRAFT',
    starts_at             timestamptz        NOT NULL,
    ends_at               timestamptz        NOT NULL,
    grace_ends_at         timestamptz,
    price_per_spray       numeric(19,4),
    currency              char(3)            NOT NULL DEFAULT 'VND',
    fixed_fee             numeric(19,4)      NOT NULL DEFAULT 0,
    revenue_share_percent numeric(5,2)       NOT NULL DEFAULT 0,
    terminated_reason     text,
    created_by            uuid               NOT NULL REFERENCES users (id),
    created_at            timestamptz        NOT NULL DEFAULT now(),
    updated_at            timestamptz        NOT NULL DEFAULT now(),

    CONSTRAINT chk_rental_period
        CHECK (ends_at > starts_at),
    CONSTRAINT chk_rental_price_nonnegative
        CHECK (price_per_spray >= 0),
    CONSTRAINT chk_rental_fee_nonnegative
        CHECK (fixed_fee >= 0),
    CONSTRAINT chk_revenue_share_percent
        CHECK (revenue_share_percent >= 0 AND revenue_share_percent <= 100),

    -- ADR-0006: gói thuê, ảnh chụp giá, hóa đơn. Nullable ở tầng cột vì hóa đơn tạo theo mô hình cũ
    -- không có gói; chk_rental_package_snapshot_complete bảo đảm có gói thì đủ bộ chụp giá.
    invoice_number           varchar(30)   CONSTRAINT uq_rental_invoice_number UNIQUE,
    rental_package_id        uuid          REFERENCES rental_packages (id),
    storage_plan_id          uuid          REFERENCES storage_plans (id),
    duration_months          smallint,
    monthly_rent_price       numeric(19,4),
    discount_percent         numeric(5,2),
    storage_monthly_price    numeric(19,4),
    storage_coverage_percent numeric(5,2),
    storage_coverage_cap     numeric(19,4),
    rent_amount              numeric(19,4),
    storage_amount           numeric(19,4),
    grace_fee_amount         numeric(19,4) NOT NULL DEFAULT 0,
    total_amount             numeric(19,4),
    paid_at                  timestamptz,
    cancelled_at             timestamptz,
    -- ADR-0008: phiên thanh toán sinh ra hóa đơn. Giờ giữ chỗ nằm trên phiên, không trên hóa đơn.
    checkout_id              uuid,

    -- Hóa đơn theo gói phải đủ bộ chụp giá VÀ thuộc một phiên thanh toán (ADR-0008).
    CONSTRAINT chk_rental_package_snapshot_complete
        CHECK (
            rental_package_id IS NULL
            OR num_nulls(
                storage_plan_id, duration_months, monthly_rent_price, discount_percent,
                storage_monthly_price, storage_coverage_percent, storage_coverage_cap,
                rent_amount, storage_amount, total_amount, checkout_id
            ) = 0
        ),
    CONSTRAINT chk_rental_amounts_nonnegative
        CHECK (
            (monthly_rent_price IS NULL OR monthly_rent_price >= 0)
            AND (storage_monthly_price IS NULL OR storage_monthly_price >= 0)
            AND (storage_coverage_cap IS NULL OR storage_coverage_cap >= 0)
            AND (rent_amount IS NULL OR rent_amount >= 0)
            AND (storage_amount IS NULL OR storage_amount >= 0)
            AND grace_fee_amount >= 0
            AND (total_amount IS NULL OR total_amount >= 0)
        ),
    CONSTRAINT chk_rental_percents
        CHECK (
            (discount_percent IS NULL OR (discount_percent >= 0 AND discount_percent <= 100))
            AND (storage_coverage_percent IS NULL
                 OR (storage_coverage_percent >= 0 AND storage_coverage_percent <= 100))
        ),
    CONSTRAINT chk_rental_duration_positive
        CHECK (duration_months IS NULL OR duration_months > 0),
    -- FR-SLT-36: tổng = phí thuê + phí bảo quản. grace_fee_amount chỉ khác 0 ở hóa đơn cũ (ADR-0037).
    CONSTRAINT chk_rental_total_amount
        CHECK (total_amount IS NULL OR total_amount = rent_amount + storage_amount + grace_fee_amount),
    -- FR-SLT-38: số hóa đơn cấp đúng lúc thanh toán thành công.
    CONSTRAINT chk_rental_invoice_on_payment
        CHECK ((paid_at IS NULL) = (invoice_number IS NULL)),
    -- FR-SLT-06 AC4: đã thanh toán thì không hủy. So sánh qua ::text — lý do ở migration
    -- 1790665960000 (enum mới thêm, chạy chung transaction).
    CONSTRAINT chk_rental_cancelled_unpaid
        CHECK (status::text <> 'CANCELLED' OR paid_at IS NULL),
    CONSTRAINT chk_rental_cancelled_at
        CHECK ((status::text = 'CANCELLED') = (cancelled_at IS NOT NULL)),

    -- ADR-0014: chủ động không gia hạn (FR-EXP-23 ÷ 25) và đổi slot khi mua nhầm (FR-SLT-55).
    non_renewal_requested_at timestamptz,
    non_renewal_requested_by uuid                 REFERENCES users (id),
    return_method            bottle_return_method,
    swapped_from_slot_id     uuid                 REFERENCES machine_slots (id),
    swapped_at               timestamptz,
    CONSTRAINT chk_rental_non_renewal_fields
        CHECK (num_nulls(non_renewal_requested_at, non_renewal_requested_by, return_method) IN (0, 3)),
    CONSTRAINT chk_rental_swap_fields
        CHECK ((swapped_from_slot_id IS NULL) = (swapped_at IS NULL)),
    CONSTRAINT chk_rental_swap_other_slot
        CHECK (swapped_from_slot_id IS NULL OR swapped_from_slot_id <> slot_id),

    -- ADR-0037 mục 4: phí lưu kho ân hạn mỗi ngày.
    grace_fee_per_day        numeric(19,4),
    CONSTRAINT chk_rental_grace_fee_per_day_nonnegative
        CHECK (grace_fee_per_day >= 0)
);

CREATE INDEX idx_rentals_brand   ON slot_rentals (brand_id, status, starts_at);
CREATE INDEX idx_rentals_slot    ON slot_rentals (slot_id, starts_at, ends_at);
CREATE INDEX idx_rentals_product ON slot_rentals (fragrance_product_id, status);

-- Job tự kích hoạt khi chờ nạp hàng quá lâu (FR-SLT-42) quét đúng tập này mỗi lần chạy. Job hủy khi
-- hết giờ giữ chỗ (FR-SLT-39) quét rental_checkouts (idx_checkouts_unpaid_hold), không quét bảng này.
CREATE INDEX idx_rentals_draft_awaiting_stock ON slot_rentals (paid_at)
    WHERE status = 'DRAFT' AND paid_at IS NOT NULL;
CREATE INDEX idx_rentals_checkout ON slot_rentals (checkout_id)
    WHERE checkout_id IS NOT NULL;

COMMENT ON TABLE slot_rentals IS
    'Hóa đơn thuê slot: một lần thương hiệu mua gói thuê một slot (ADR-0006). Một hóa đơn ứng với '
    'đúng một slot; thương hiệu thuê 3 slot có 3 hóa đơn độc lập (BR-009), có thể thanh toán chung '
    'trong một phiên (rental_checkouts, ADR-0008). Đây là đường duy nhất nối thương hiệu với máy.';
COMMENT ON COLUMN slot_rentals.fragrance_product_id IS
    'Nullable ở tầng CSDL CHỈ để phục vụ cửa sổ giữa lúc thanh toán (FR-SLT-38) và lúc Brand Admin '
    'cấu hình slot (FR-SLT-27). Domain service phải chặn tạo đơn khi cột này NULL (FR-SLT-29). Xem §13.';
COMMENT ON COLUMN slot_rentals.price_per_spray IS
    'Nullable từ ADR-0006: Brand Admin đặt giá ở bước cấu hình slot sau khi thanh toán (FR-SLT-08). '
    'Domain service phải chặn tạo đơn khi cột này NULL (FR-SLT-29).';
COMMENT ON COLUMN slot_rentals.previous_rental_id IS
    'Hóa đơn liền trước khi đây là hóa đơn gia hạn (FR-SLT-12).';
COMMENT ON COLUMN slot_rentals.starts_at IS
    'Hóa đơn DRAFT: mốc TẠM để excl_slot_rental_overlap giữ được slot. Ghi đè bằng thời điểm thật khi '
    'kích hoạt — lắp chai đầu tiên (FR-SLT-24), quá RENTAL_MAX_STOCKING_DAYS (FR-SLT-42), hoặc nối '
    'tiếp hóa đơn cũ (FR-SLT-12).';
COMMENT ON COLUMN slot_rentals.ends_at IS
    'Hóa đơn DRAFT: mốc TẠM = starts_at + RENTAL_MAX_STOCKING_DAYS + số tháng (hóa đơn mới) hoặc '
    'starts_at + số tháng (hóa đơn gia hạn). Khi kích hoạt: starts_at + duration_months.';
COMMENT ON COLUMN slot_rentals.invoice_number IS
    'Số hóa đơn, cấp đúng lúc thanh toán thành công và duy nhất toàn hệ thống (FR-SLT-38).';
COMMENT ON COLUMN slot_rentals.rental_package_id IS
    'Gói thuê đã mua. NULL với hóa đơn tạo theo mô hình cũ trước ADR-0006.';
COMMENT ON COLUMN slot_rentals.monthly_rent_price IS
    'Ảnh chụp giá niêm yết của slot lúc tạo hóa đơn (FR-SLT-33). Cùng với duration_months, '
    'discount_percent, storage_* , rent_amount, storage_amount, total_amount: chỉ ghi một lần.';
COMMENT ON COLUMN slot_rentals.grace_fee_per_day IS
    'Ảnh chụp phí lưu kho mỗi ngày của slot lúc tạo hóa đơn (FR-SLT-33). Chỉ ghi một lần. NULL = hóa đơn '
    'tạo trước ADR-0037, không phát sinh phí.';
COMMENT ON COLUMN slot_rentals.grace_fee_amount IS
    'Phí ân hạn chốt vào hóa đơn gia hạn (ADR-0058); phần đã thu qua kỳ chi trả không cộng lại.';
COMMENT ON COLUMN slot_rentals.paid_at IS
    'Thời điểm thanh toán được xác nhận (FR-SLT-38) — ghi cùng lúc với rental_checkouts.paid_at của '
    'phiên. DRAFT + paid_at NULL = chờ thanh toán; DRAFT + paid_at khác NULL = chờ nạp hàng.';
COMMENT ON COLUMN slot_rentals.checkout_id IS
    'Phiên thanh toán sinh ra hóa đơn (ADR-0008). Bắt buộc với hóa đơn theo gói '
    '(chk_rental_package_snapshot_complete); NULL với hóa đơn mô hình cũ trước ADR-0006.';
COMMENT ON COLUMN slot_rentals.fixed_fee IS
    'DEPRECATED (ADR-0006): mô hình phí cố định theo kỳ đã bỏ. Giữ cột để không phá migration và test '
    'hiện có; hóa đơn mới để mặc định 0.';
COMMENT ON COLUMN slot_rentals.revenue_share_percent IS
    'DEPRECATED (ADR-0006): không còn ăn chia doanh thu lượt xịt. Giữ cột để không phá migration và '
    'test hiện có; hóa đơn mới để mặc định 0.';
COMMENT ON COLUMN slot_rentals.request_id IS
    'DEPRECATED (ADR-0006): luồng yêu cầu thuê và duyệt tay đã bãi bỏ. Hóa đơn mới để NULL.';
COMMENT ON COLUMN slot_rentals.grace_ends_at IS
    'Ngày kết thúc ân hạn do Platform Super Admin ấn định (FR-EXP-07).';
COMMENT ON COLUMN slot_rentals.non_renewal_requested_at IS
    'Brand Admin báo không gia hạn (FR-EXP-23): hóa đơn không vào GRACE, không tính phí ân hạn, giữ '
    'ACTIVE/EXPIRING tới khi Inventory Staff tháo chai (FR-EXP-25). Rút lại trước ends_at thì về NULL '
    '(FR-EXP-24).';
COMMENT ON COLUMN slot_rentals.return_method IS
    'Cách nhận hàng trả về, chọn lúc báo không gia hạn (FR-EXP-23).';
COMMENT ON COLUMN slot_rentals.swapped_from_slot_id IS
    'Slot cũ khi hóa đơn đã đổi slot (FR-SLT-55). Khác NULL nghĩa là đã dùng lượt đổi duy nhất.';


-- =====================================================================================
-- §5. BẢNG — INVENTORY
-- =====================================================================================

CREATE TABLE empty_bottle_issues (
    id                 uuid                      PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id           uuid                      NOT NULL REFERENCES brands (id),
    requested_quantity int                       NOT NULL,
    planned_volume_ml  numeric(14,4),
    issued_quantity    int,
    received_quantity  int,
    status             empty_bottle_issue_status NOT NULL DEFAULT 'REQUESTED',
    notes              text,
    discrepancy_notes  text,
    shipping_address   text,
    packing_photo_urls jsonb                     NOT NULL DEFAULT '[]',
    seal_codes         jsonb                     NOT NULL DEFAULT '[]',
    box_seal_code      varchar(16),
    unboxing_evidence  jsonb                     NOT NULL DEFAULT '[]',
    requested_by       uuid                      NOT NULL REFERENCES users (id),
    issued_by          uuid                      REFERENCES users (id),
    issued_at          timestamptz,
    received_by        uuid                      REFERENCES users (id),
    received_at        timestamptz,
    created_at         timestamptz               NOT NULL DEFAULT now(),
    updated_at         timestamptz               NOT NULL DEFAULT now(),

    CONSTRAINT chk_empty_issue_requested_positive CHECK (requested_quantity > 0),
    CONSTRAINT chk_empty_issue_planned_volume_positive
        CHECK (planned_volume_ml IS NULL OR planned_volume_ml > 0),
    CONSTRAINT chk_empty_issue_issued_positive
        CHECK (issued_quantity IS NULL OR issued_quantity > 0),
    CONSTRAINT chk_empty_issue_received_nonnegative
        CHECK (received_quantity IS NULL OR received_quantity >= 0),
    CONSTRAINT chk_empty_issue_issued_fields CHECK (
        status IN ('REQUESTED', 'CANCELLED')
        OR (issued_quantity IS NOT NULL AND issued_by IS NOT NULL AND issued_at IS NOT NULL)),
    CONSTRAINT chk_empty_issue_received_fields CHECK (
        status NOT IN ('RECEIVED', 'DISCREPANCY')
        OR (received_quantity IS NOT NULL AND received_by IS NOT NULL AND received_at IS NOT NULL)),
    CONSTRAINT chk_empty_issue_discrepancy_notes CHECK (
        status <> 'DISCREPANCY' OR (discrepancy_notes IS NOT NULL AND length(trim(discrepancy_notes)) > 0)),
    CONSTRAINT chk_empty_issue_packing_photos
        CHECK (jsonb_typeof(packing_photo_urls) = 'array'),
    CONSTRAINT chk_empty_issue_seal_codes
        CHECK (jsonb_typeof(seal_codes) = 'array'),
    CONSTRAINT chk_empty_issue_unboxing_evidence
        CHECK (jsonb_typeof(unboxing_evidence) = 'array' AND jsonb_array_length(unboxing_evidence) <= 3)
);

CREATE INDEX idx_empty_bottle_issues_brand_status ON empty_bottle_issues (brand_id, status);

COMMENT ON TABLE empty_bottle_issues IS
    'ADR-0061: phiếu cấp chai nền tảng rỗng cho thương hiệu tự chiết (quản lý theo số lượng).';

CREATE TABLE brand_shipment_declarations (
    id                        uuid                        PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id                  uuid                        NOT NULL REFERENCES brands (id),
    fragrance_product_id      uuid                        NOT NULL REFERENCES fragrance_products (id),
    declared_quantity         int                         NOT NULL,
    declared_bottle_volume_ml numeric(14,4)               NOT NULL,
    expected_ship_date        date,
    status                    shipment_declaration_status NOT NULL DEFAULT 'DECLARED',
    received_quantity         int,
    discrepancy_notes         text,
    discrepancy_evidence      jsonb                       NOT NULL DEFAULT '[]',
    received_by               uuid                        REFERENCES users (id),
    received_at               timestamptz,
    declared_by               uuid                        NOT NULL REFERENCES users (id),
    created_at                timestamptz                 NOT NULL DEFAULT now(),
    updated_at                timestamptz                 NOT NULL DEFAULT now(),
    received_bottle_volume_ml numeric(14,4),
    expiry_date               date,
    seal_codes                jsonb                       NOT NULL DEFAULT '[]',
    declared_bottle_volumes_ml jsonb                      NOT NULL DEFAULT '[]',

    CONSTRAINT chk_declared_quantity_positive CHECK (declared_quantity > 0),
    CONSTRAINT chk_shipment_discrepancy_evidence
        CHECK (jsonb_typeof(discrepancy_evidence) = 'array' AND jsonb_array_length(discrepancy_evidence) <= 3),
    -- ADR-0038 mục 4.
    CONSTRAINT chk_received_bottle_volume_positive
        CHECK (received_bottle_volume_ml IS NULL OR received_bottle_volume_ml > 0),
    CONSTRAINT chk_shipment_seal_codes_array
        CHECK (jsonb_typeof(seal_codes) = 'array'),
    -- ADR-0065 mục 8.
    CONSTRAINT chk_shipment_bottle_volumes_array
        CHECK (jsonb_typeof(declared_bottle_volumes_ml) = 'array'),
    CONSTRAINT chk_shipment_bottle_volumes_match_seals
        CHECK (jsonb_array_length(declared_bottle_volumes_ml) = 0
               OR jsonb_array_length(declared_bottle_volumes_ml) = jsonb_array_length(seal_codes))
);

CREATE INDEX idx_shipment_decl_brand ON brand_shipment_declarations (brand_id, status, created_at);

COMMENT ON TABLE brand_shipment_declarations IS
    'Brand Admin khai báo lô hàng gửi đến kho nền tảng; Inventory Staff đối chiếu khi nhận '
    '(FR-INV-22 đến FR-INV-28). Lô sinh ra trỏ ngược về đây qua inventory_batches.source_declaration_id.';
COMMENT ON COLUMN brand_shipment_declarations.discrepancy_notes IS
    'Bắt buộc khi received_quantity khác declared_quantity, hoặc received_bottle_volume_ml khác '
    'declared_bottle_volume_ml (FR-INV-25, ADR-0038 mục 4).';
COMMENT ON COLUMN brand_shipment_declarations.received_bottle_volume_ml IS
    'Dung tích ghi trên nhãn chai kho thực nhận (ADR-0038 mục 4). Khác declared_bottle_volume_ml thì khai '
    'báo vào DISCREPANCY. Chai sinh lúc nhận lấy số này làm initial_volume_ml. NULL với phiếu chưa nhận, '
    'nhận 0 chai hoặc nhận trước ADR-0038.';
COMMENT ON COLUMN brand_shipment_declarations.declared_bottle_volume_ml IS
    'Ảnh chụp dung tích sản phẩm (fragrance_products.full_bottle_volume_ml) lúc khai báo — dung tích sản '
    'phẩm sửa được sau đó (ADR-0038 mục 4).';
COMMENT ON COLUMN brand_shipment_declarations.declared_bottle_volumes_ml IS
    'ADR-0065: dung tích khai của từng chai, cùng thứ tự với seal_codes. Rỗng khi khai một dung tích chung '
    '(declared_bottle_volume_ml). Khác rỗng thì declared_bottle_volume_ml là dung tích lớn nhất trong mảng.';
COMMENT ON COLUMN brand_shipment_declarations.expiry_date IS
    'Hạn sử dụng in trên chai, do thương hiệu khai (ADR-0048). Lúc tiếp nhận thành expires_at của lô và '
    'chai: hết ngày này theo giờ Việt Nam. NULL với khai báo tạo trước ADR-0048.';

CREATE TABLE shipment_declaration_photos (
    id              uuid                PRIMARY KEY DEFAULT gen_random_uuid(),
    declaration_id  uuid                NOT NULL REFERENCES brand_shipment_declarations (id)
                                            ON DELETE CASCADE,
    kind            shipment_photo_kind NOT NULL,
    url             text                NOT NULL,
    uploaded_by     uuid                NOT NULL REFERENCES users (id),
    created_at      timestamptz         NOT NULL DEFAULT now()
);

CREATE INDEX idx_shipment_photo_declaration
    ON shipment_declaration_photos (declaration_id, kind, created_at);

COMMENT ON TABLE shipment_declaration_photos IS
    'Ảnh lô hàng trước khi đóng gói và kiện hàng đã đóng gói của một khai báo gửi hàng (FR-INV-22, '
    'ADR-0024). Chỉ thêm/xóa khi khai báo còn DECLARED.';
COMMENT ON COLUMN shipment_declaration_photos.url IS
    'URL tuyệt đối trên kho ảnh, khóa shipments/{declaration_id}-{hash}.webp (ADR-0024).';

CREATE TABLE inventory_batches (
    id                    uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id              uuid         NOT NULL REFERENCES brands (id),
    fragrance_product_id  uuid         NOT NULL REFERENCES fragrance_products (id),
    source_declaration_id uuid         REFERENCES brand_shipment_declarations (id),
    batch_number          varchar(100) NOT NULL,
    received_at           timestamptz  NOT NULL,
    expires_at            timestamptz,
    quantity_received     int          NOT NULL,
    supplier_info         jsonb,
    created_by            uuid         NOT NULL REFERENCES users (id),
    created_at            timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT chk_batch_quantity_positive CHECK (quantity_received > 0),

    -- ADR-0017: giấy tờ chính hãng của lô (FR-INV-33 ÷ 35).
    authenticity_status           batch_authenticity_status NOT NULL DEFAULT 'NOT_SUBMITTED',
    authenticity_document_url     varchar(1000),
    authenticity_document_type    varchar(50),
    authenticity_submitted_by     uuid REFERENCES users (id),
    authenticity_submitted_at     timestamptz,
    authenticity_verified_by      uuid REFERENCES users (id),
    authenticity_verified_at      timestamptz,
    authenticity_rejection_reason text,

    CONSTRAINT chk_batch_authenticity_submitted CHECK (
        authenticity_status = 'NOT_SUBMITTED'
        OR (authenticity_document_url IS NOT NULL
            AND authenticity_submitted_by IS NOT NULL
            AND authenticity_submitted_at IS NOT NULL)),
    CONSTRAINT chk_batch_authenticity_verified CHECK (
        (authenticity_status IN ('APPROVED', 'REJECTED'))
        = (authenticity_verified_by IS NOT NULL AND authenticity_verified_at IS NOT NULL)),
    CONSTRAINT chk_batch_authenticity_rejection CHECK (
        (authenticity_status = 'REJECTED') = (authenticity_rejection_reason IS NOT NULL))
);

CREATE UNIQUE INDEX uq_batch_brand_product_number
    ON inventory_batches (brand_id, fragrance_product_id, batch_number);
CREATE INDEX idx_batches_authenticity ON inventory_batches (authenticity_status, brand_id);

COMMENT ON COLUMN inventory_batches.source_declaration_id IS
    'Đặt khi lô được tạo tự động từ khai báo gửi hàng đã nhận (FR-INV-26); NULL với lô nhập thủ công.';
COMMENT ON COLUMN inventory_batches.authenticity_status IS
    'Xác minh giấy tờ chính hãng của lô (FR-INV-33 ÷ 35, ADR-0013, ADR-0017). Chỉ chai thuộc lô '
    'APPROVED mới được lắp vào slot (BATCH_NOT_APPROVED).';

CREATE TABLE bottles (
    id                        uuid               PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id                  uuid               NOT NULL REFERENCES brands (id),
    owner                     revenue_owner_type NOT NULL DEFAULT 'BRAND',
    batch_id                  uuid               NOT NULL REFERENCES inventory_batches (id),
    fragrance_product_id      uuid               NOT NULL REFERENCES fragrance_products (id),
    identifier                varchar(150)       NOT NULL,
    status                    bottle_status      NOT NULL DEFAULT 'IN_STOCK',
    initial_volume_ml         numeric(14,4)      NOT NULL,
    current_estimated_ml      numeric(14,4)      NOT NULL,
    opened_at                 timestamptz,
    installed_at              timestamptz,
    removed_at                timestamptz,
    expires_at                timestamptz,
    source_rental_id          uuid               REFERENCES slot_rentals (id),
    liquidated_at             timestamptz,
    created_at                timestamptz        NOT NULL DEFAULT now(),
    updated_at                timestamptz        NOT NULL DEFAULT now(),

    CONSTRAINT chk_bottle_initial_nonnegative
        CHECK (initial_volume_ml >= 0),
    CONSTRAINT chk_bottle_current_nonnegative
        CHECK (current_estimated_ml >= 0),

    -- ADR-0014: phiếu trả hàng chứa chai. FK kép khai ở §10g (bottle_returns tạo sau).
    bottle_return_id          uuid,
    CONSTRAINT chk_bottle_returned_has_return
        CHECK (status::text <> 'RETURNED_TO_BRAND' OR bottle_return_id IS NOT NULL),

    -- ADR-0018: ghi nhận chai hư hỏng — căn cứ khoản bồi thường (FR-SLT-44).
    damaged_at                timestamptz,
    damage_reason             text,
    -- ADR-0049: ảnh bằng chứng hư hỏng do kho chụp.
    damage_photos             jsonb              NOT NULL DEFAULT '[]',
    CONSTRAINT chk_bottle_damage_photos
        CHECK (jsonb_typeof(damage_photos) = 'array'),

    -- ADR-0038 mục 5: chai gốc / chai nền tảng, phiếu chiết, tem niêm phong. Khóa ngoại kép tới
    -- decant_sessions khai ngay sau bảng đó.
    kind                      bottle_kind        NOT NULL DEFAULT 'ORIGINAL',
    decant_session_id         uuid,
    seal_code                 varchar(16),
    CONSTRAINT uq_bottle_seal_code UNIQUE (seal_code),
    CONSTRAINT chk_bottle_platform_sealed
        CHECK (kind = 'ORIGINAL'
               OR (seal_code IS NOT NULL AND status::text <> 'DECANTED')),
    CONSTRAINT chk_bottle_original_decanted
        CHECK (kind = 'PLATFORM'
               OR (seal_code IS NULL
                   AND (decant_session_id IS NOT NULL) = (status::text = 'DECANTED'))),

    -- ADR-0041: số ml chai gốc lúc chiết, để hủy phiếu chiết trả lại đúng số ml.
    pre_decant_ml             numeric(14,4),
    CONSTRAINT chk_bottle_pre_decant_ml
        CHECK (kind = 'PLATFORM'
               OR (pre_decant_ml IS NOT NULL) = (status::text = 'DECANTED'))
);

CREATE UNIQUE INDEX uq_bottle_brand_identifier ON bottles (brand_id, identifier);
CREATE INDEX idx_bottles_brand_status_expiry  ON bottles (brand_id, status, expires_at);
CREATE INDEX idx_bottles_batch                ON bottles (batch_id);
CREATE INDEX idx_bottles_decant_session       ON bottles (decant_session_id);

COMMENT ON COLUMN bottles.brand_id IS
    'Thương hiệu gốc, bất biến để phục vụ kiểm toán kể cả sau khi quyền sở hữu chuyển về nền tảng.';
COMMENT ON COLUMN bottles.owner IS
    'Chủ sở hữu hiện tại. Lật sang PLATFORM khi thanh lý (FR-EXP-15). Đây mới là cột quyết định '
    'quyền sở hữu, không phải brand_id.';
COMMENT ON COLUMN bottles.source_rental_id IS
    'Hóa đơn mà chai đang phục vụ tại thời điểm thanh lý (FR-EXP-16).';
COMMENT ON COLUMN bottles.bottle_return_id IS
    'Phiếu trả hàng chứa chai này (FR-EXP-26). Bắt buộc khi status = RETURNED_TO_BRAND.';
COMMENT ON COLUMN bottles.damaged_at IS
    'Thời điểm Inventory Staff ghi nhận chai hư hỏng (POST /bottles/{id}/mark-damaged, ADR-0018).';
COMMENT ON COLUMN bottles.damage_reason IS
    'Lý do hư hỏng do Inventory Staff nhập — căn cứ của khoản bồi thường (FR-SLT-44).';
COMMENT ON COLUMN bottles.damage_photos IS
    'Mảng URL ảnh hư hỏng trong MEDIA_STORAGE do Inventory Staff chụp lúc ghi nhận (ADR-0049). Ghi nhận qua '
    'POST /bottles/{id}/mark-damaged bắt buộc ít nhất một ảnh; rỗng với chai hỏng trước ADR-0049 hoặc hỏng '
    'khi vận chuyển trả hàng (bằng chứng nằm ở báo cáo hư hỏng của thương hiệu).';
COMMENT ON COLUMN bottles.kind IS
    'ORIGINAL: chai gốc thương hiệu gửi tới. PLATFORM: chai nền tảng kho chiết ra; chỉ chai này lắp được '
    'vào máy (FR-INV-41, ADR-0038 mục 5).';
COMMENT ON COLUMN bottles.decant_session_id IS
    'Chai gốc: phiếu chiết đã mở nó (chỉ khi DECANTED). Chai nền tảng: phiếu chiết đã tạo ra nó.';
COMMENT ON COLUMN bottles.seal_code IS
    'Mã tem niêm phong dán trên chai nền tảng: 10 ký tự Crockford base32, lưu không dấu gạch. Không trả cho '
    'thương hiệu, không ghi vào AuditLog hay thông báo (ADR-0038 mục 5.3).';
COMMENT ON COLUMN bottles.pre_decant_ml IS
    'Chai gốc đã chiết: current_estimated_ml ngay trước khi chiết, để hủy phiếu chiết trả lại đúng số ml '
    '(ADR-0041). NULL với chai chưa chiết và chai nền tảng.';

-- ADR-0038 mục 5.2: phiếu chiết. Không sửa, không xóa; nhập sai thì hủy (ADR-0041).
CREATE TABLE decant_sessions (
    id                uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id          uuid          NOT NULL REFERENCES brands (id),
    batch_id          uuid          NOT NULL REFERENCES inventory_batches (id),
    original_count    int           NOT NULL,
    volume_in_ml      numeric(14,4) NOT NULL,
    volume_out_ml     numeric(14,4) NOT NULL,
    loss_ml           numeric(14,4) NOT NULL,
    notes             text,
    photos            jsonb         NOT NULL DEFAULT '[]',
    performed_by      uuid          NOT NULL REFERENCES users (id),
    created_at        timestamptz   NOT NULL DEFAULT now(),
    -- ADR-0041: hủy phiếu nhập sai.
    cancelled_at      timestamptz,
    cancelled_by      uuid          REFERENCES users (id),
    cancel_reason     text,
    cancelled_bottles jsonb         NOT NULL DEFAULT '[]',

    CONSTRAINT chk_decant_original_count_positive CHECK (original_count > 0),
    CONSTRAINT chk_decant_volume_in_positive      CHECK (volume_in_ml > 0),
    CONSTRAINT chk_decant_volume_out_positive     CHECK (volume_out_ml > 0),
    CONSTRAINT chk_decant_loss_nonnegative        CHECK (loss_ml >= 0),
    CONSTRAINT chk_decant_volume_balance          CHECK (volume_in_ml = volume_out_ml + loss_ml),
    CONSTRAINT chk_decant_photos_array            CHECK (jsonb_typeof(photos) = 'array'),
    CONSTRAINT uq_decant_session_id_brand         UNIQUE (id, brand_id),
    CONSTRAINT fk_decant_batch_same_brand
        FOREIGN KEY (batch_id, brand_id) REFERENCES inventory_batches (id, brand_id),
    CONSTRAINT chk_decant_cancel_complete
        CHECK ((cancelled_at IS NULL) = (cancelled_by IS NULL)
               AND (cancelled_at IS NULL) = (cancel_reason IS NULL)),
    CONSTRAINT chk_decant_cancelled_bottles_array
        CHECK (jsonb_typeof(cancelled_bottles) = 'array')
);

CREATE INDEX idx_decant_sessions_brand_created ON decant_sessions (brand_id, created_at);
CREATE INDEX idx_decant_sessions_batch         ON decant_sessions (batch_id);

ALTER TABLE bottles
    ADD CONSTRAINT fk_bottle_decant_same_brand
        FOREIGN KEY (decant_session_id, brand_id) REFERENCES decant_sessions (id, brand_id);

COMMENT ON TABLE decant_sessions IS
    'Phiếu chiết (FR-INV-40, ADR-0038 mục 5.2): kho mở nguyên originalCount chai gốc của một lô, rót hết '
    'sang các chai nền tảng. Không sửa, không xóa; nhập sai thì hủy khi chai nền tảng chưa dùng (ADR-0041), '
    'còn lại ghi điều chỉnh tồn kho.';
COMMENT ON COLUMN decant_sessions.volume_in_ml IS
    'Tổng current_estimated_ml của các chai gốc đã mở, đọc lúc chiết.';
COMMENT ON COLUMN decant_sessions.volume_out_ml IS
    'Tổng dung tích thực rót vào các chai nền tảng sinh ra.';
COMMENT ON COLUMN decant_sessions.loss_ml IS
    'Hao hụt = volume_in_ml − volume_out_ml. Quá DECANT_LOSS_MAX_PERCENT phần trăm thì bắt buộc notes và '
    'thông báo cho thương hiệu.';
COMMENT ON COLUMN decant_sessions.photos IS
    'Mảng {"url": …}: ảnh chai gốc còn niêm phong của nhà sản xuất trước khi mở. Ít nhất một ảnh.';
COMMENT ON COLUMN decant_sessions.cancelled_at IS
    'Thời điểm hủy phiếu (ADR-0041). Ba cột cancelled_at, cancelled_by, cancel_reason cùng NULL hoặc cùng có '
    'giá trị.';
COMMENT ON COLUMN decant_sessions.cancelled_bottles IS
    'Mảng {"identifier", "kind", "volumeMl"}: các chai phiếu đã đổi, ghi lúc hủy (ADR-0041). Không chứa mã '
    'tem. Số chai PLATFORM trong mảng được cộng vào số thứ tự chai nền tảng để mã chai không dùng lại.';

CREATE TABLE refill_sessions (
    id                   uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id             uuid          NOT NULL REFERENCES brands (id),
    machine_id           uuid          NOT NULL REFERENCES machines (id),
    slot_id              uuid          NOT NULL REFERENCES machine_slots (id),
    old_bottle_id        uuid          REFERENCES bottles (id),
    new_bottle_id        uuid          REFERENCES bottles (id),
    performed_by         uuid          NOT NULL REFERENCES users (id),
    status               refill_status NOT NULL DEFAULT 'STARTED',
    checklist_completed  boolean       NOT NULL DEFAULT false,
    completion_photo_urls jsonb        NOT NULL DEFAULT '[]'::jsonb,
    notes                text,
    started_at           timestamptz   NOT NULL DEFAULT now(),
    completed_at         timestamptz,
    CONSTRAINT ck_refill_completion_photos CHECK (
      jsonb_typeof(completion_photo_urls) = 'array' AND jsonb_array_length(completion_photo_urls) <= 3
    ),

    -- ADR-0062 mục 2
    bottle_presence_at_close varchar(10),
    bottle_swap_observed     boolean,
    CONSTRAINT chk_refill_bottle_presence_at_close
        CHECK (bottle_presence_at_close IS NULL OR bottle_presence_at_close IN ('PRESENT', 'UNKNOWN')),
    CONSTRAINT chk_refill_bottle_evidence_together
        CHECK ((bottle_presence_at_close IS NULL) = (bottle_swap_observed IS NULL))
);

CREATE INDEX idx_refill_sessions_brand_machine ON refill_sessions (brand_id, machine_id, started_at);

-- ADR-0017: mỗi slot tối đa một phiếu nạp đang mở (FR-INV-29, REFILL_SESSION_OPEN).
CREATE UNIQUE INDEX uq_slot_open_refill_session ON refill_sessions (slot_id)
    WHERE status = 'STARTED';

COMMENT ON TABLE refill_sessions IS
    'Hàng này CHÍNH LÀ phiếu nạp. status=STARTED/started_at = mở phiếu (FR-INV-29); '
    'status=COMPLETED/completed_at = đóng phiếu (FR-INV-31). Trong lúc STARTED, cảnh báo cửa mở '
    'quá hạn (FR-ALR-03) phải bị tạm ngưng cho máy/slot này (FR-INV-30) — xem §13.';
COMMENT ON COLUMN refill_sessions.new_bottle_id IS
    'Nullable vì phiếu được mở trước khi chọn chai thay thế (FR-INV-29). Domain service phải bảo '
    'đảm NOT NULL trước khi status chuyển COMPLETED — xem §13.';
COMMENT ON COLUMN refill_sessions.checklist_completed IS
    'Cổng chặn của FR-INV-14: phải true trước khi đóng phiếu.';
COMMENT ON COLUMN refill_sessions.completion_photo_urls IS
    'Ảnh nhân viên chụp khi hoàn tất nạp (ADR-0056), tách khỏi camera giám sát.';
COMMENT ON COLUMN refill_sessions.bottle_presence_at_close IS
    'Công tắc bình lúc đóng phiếu (FR-INV-43, ADR-0062): PRESENT, hoặc UNKNOWN khi máy không xác nhận '
    'được bình. ABSENT không có vì phiếu bị từ chối đóng. NULL với phiếu đóng trước ADR-0062.';
COMMENT ON COLUMN refill_sessions.bottle_swap_observed IS
    'true khi trong lúc phiếu mở máy đã báo ABSENT rồi sau đó báo PRESENT — bằng chứng bình đã được '
    'rút ra và cắm lại (FR-INV-43, ADR-0062).';

CREATE TABLE device_test_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    machine_id uuid NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    context_kind varchar(20) NOT NULL CHECK (context_kind IN ('MACHINE','REFILL','MAINTENANCE')),
    context_id uuid,
    status varchar(20) NOT NULL DEFAULT 'PREPARING' CHECK (status IN ('PREPARING','STARTING','ACTIVE','STOPPING','ENDED','FAILED')),
    previous_mode machine_operating_mode NOT NULL,
    previous_ticket_id uuid,
    reason varchar(255),
    lease_until timestamptz NOT NULL,
    next_sequence int NOT NULL DEFAULT 0 CHECK (next_sequence >= 0),
    capability_confirmed boolean NOT NULL DEFAULT false,
    last_keepalive_at timestamptz,
    last_keepalive_token varchar(100),
    last_keepalive_sequence int,
    last_device_at timestamptz,
    device_state jsonb,
    stop_requested_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((context_kind = 'MACHINE') = (context_id IS NULL))
);
CREATE UNIQUE INDEX uq_device_test_machine_active ON device_test_sessions(machine_id)
    WHERE status IN ('PREPARING','STARTING','ACTIVE','STOPPING');
CREATE INDEX idx_device_test_lease ON device_test_sessions(status, lease_until);

CREATE TABLE device_test_commands (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES device_test_sessions(id) ON DELETE CASCADE,
    command_token varchar(100) NOT NULL UNIQUE,
    action varchar(30) NOT NULL,
    wire_action varchar(64) NOT NULL,
    arguments jsonb NOT NULL DEFAULT '{}',
    sequence int,
    status varchar(20) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','SENT','ACCEPTED','REJECTED','EXPIRED','FAILED')),
    expires_at timestamptz,
    responded_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_device_test_commands_queue ON device_test_commands(session_id, status, created_at);

CREATE TABLE inventory_adjustments (
    id                 uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id           uuid          NOT NULL REFERENCES brands (id),
    bottle_id          uuid          NOT NULL REFERENCES bottles (id),
    slot_id            uuid          REFERENCES machine_slots (id),
    before_quantity_ml numeric(14,4) NOT NULL,
    after_quantity_ml  numeric(14,4) NOT NULL,
    difference_ml      numeric(14,4) NOT NULL,
    reason             text          NOT NULL,
    adjusted_by        uuid          NOT NULL REFERENCES users (id),
    created_at         timestamptz   NOT NULL DEFAULT now(),

    CONSTRAINT chk_adjust_before_nonnegative CHECK (before_quantity_ml >= 0),
    CONSTRAINT chk_adjust_after_nonnegative  CHECK (after_quantity_ml >= 0)
);

CREATE INDEX idx_adjustments_brand_bottle ON inventory_adjustments (brand_id, bottle_id, created_at);

COMMENT ON COLUMN inventory_adjustments.reason IS
    'NOT NULL: lý do là bắt buộc (FR-INV-16, lỗi ADJUSTMENT_REASON_REQUIRED).';

-- ADR-0006. Hai khóa ngoại cùng thương hiệu (bottle, slot_rental) nằm ở §10b.
CREATE TABLE storage_compensations (
    id                   uuid                        PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id             uuid                        NOT NULL REFERENCES brands (id),
    bottle_id            uuid                        NOT NULL,
    slot_rental_id       uuid                        NOT NULL,
    bottle_retail_price  numeric(19,4)               NOT NULL,
    coverage_percent     numeric(5,2)                NOT NULL,
    amount               numeric(19,4)               NOT NULL,
    currency             char(3)                     NOT NULL DEFAULT 'VND',
    status               storage_compensation_status NOT NULL DEFAULT 'PENDING',
    payout_reference     varchar(200),
    paid_by              uuid                        REFERENCES users (id),
    paid_at              timestamptz,
    created_at           timestamptz                 NOT NULL DEFAULT now(),
    updated_at           timestamptz                 NOT NULL DEFAULT now(),

    CONSTRAINT chk_compensation_amounts_nonnegative
        CHECK (bottle_retail_price >= 0 AND amount >= 0),
    CONSTRAINT chk_compensation_coverage_percent
        CHECK (coverage_percent >= 0 AND coverage_percent <= 100),
    CONSTRAINT chk_compensation_paid_fields
        CHECK ((status = 'PAID') = (paid_at IS NOT NULL AND paid_by IS NOT NULL
                                    AND payout_reference IS NOT NULL))
);

-- Một chai hư hỏng chỉ được bồi thường một lần.
CREATE UNIQUE INDEX uq_compensation_bottle ON storage_compensations (bottle_id);
CREATE INDEX idx_compensations_brand_status ON storage_compensations (brand_id, status, created_at);
CREATE INDEX idx_compensations_rental       ON storage_compensations (slot_rental_id);

COMMENT ON TABLE storage_compensations IS
    'Khoản bồi thường khi chai của thương hiệu chuyển DAMAGED lúc nền tảng đang giữ (FR-SLT-44). '
    'Tiền chuyển ngoài hệ thống; Super Admin ghi nhận chi trả sau khi xác thực lại (FR-SLT-45).';
COMMENT ON COLUMN storage_compensations.slot_rental_id IS
    'Hóa đơn có gói bảo quản được áp: hóa đơn của slot chai đang lắp, hoặc — với chai trong kho — hóa '
    'đơn hiệu lực có coverage_percent cao nhất của thương hiệu. Hạn mức cộng dồn theo cột này.';
COMMENT ON COLUMN storage_compensations.bottle_retail_price IS
    'Giá trị hàng trong chai lúc hỏng = full_bottle_retail_price × current_estimated_ml / '
    'full_bottle_volume_ml, làm tròn nửa lên tới đồng (ADR-0038 mục 5.5). Với chai gốc chưa mở bằng giá bán '
    'lẻ. Giữ tên cột cũ.';
COMMENT ON COLUMN storage_compensations.amount IS
    'min(coverage_percent × bottle_retail_price, hạn mức còn lại của hóa đơn). Domain service tính.';


-- =====================================================================================
-- §6. BẢNG — ORDERS VÀ PAYMENTS
-- =====================================================================================

CREATE TABLE orders (
    id                        uuid               PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id                  uuid               NOT NULL REFERENCES brands (id),
    slot_rental_id            uuid               NOT NULL REFERENCES slot_rentals (id),
    revenue_owner             revenue_owner_type NOT NULL,
    machine_id                uuid               NOT NULL REFERENCES machines (id),
    slot_id                   uuid               NOT NULL REFERENCES machine_slots (id),
    fragrance_product_id      uuid               NOT NULL REFERENCES fragrance_products (id),
    product_name_snapshot     varchar(200)       NOT NULL,
    amount                    numeric(19,4)      NOT NULL,
    currency                  char(3)            NOT NULL,
    status                    order_status       NOT NULL DEFAULT 'CREATED',
    payment_reference         varchar(150)       NOT NULL UNIQUE,
    idempotency_key           varchar(150)       NOT NULL UNIQUE,
    expires_at                timestamptz        NOT NULL,
    paid_at                   timestamptz,
    dispensed_at              timestamptz,
    failure_code              varchar(100),
    needs_manual_review       boolean            NOT NULL DEFAULT false,
    manual_review_resolved_by uuid               REFERENCES users (id),
    manual_review_resolved_at timestamptz,
    created_at                timestamptz        NOT NULL DEFAULT now(),
    updated_at                timestamptz        NOT NULL DEFAULT now(),
    ready_confirmed_at        timestamptz,

    CONSTRAINT chk_order_amount_nonnegative CHECK (amount >= 0),
    CONSTRAINT chk_order_ready_after_paid
        CHECK (ready_confirmed_at IS NULL OR (paid_at IS NOT NULL AND ready_confirmed_at >= paid_at))
);

CREATE INDEX idx_orders_brand         ON orders (brand_id, created_at);
CREATE INDEX idx_orders_brand_status  ON orders (brand_id, status, created_at);
CREATE INDEX idx_orders_machine       ON orders (machine_id, created_at);

COMMENT ON COLUMN orders.brand_id IS
    'Thương hiệu sở hữu sản phẩm trong danh mục tại thời điểm tạo đơn — LUÔN có giá trị, kể cả với '
    'đơn phát sinh sau thanh lý (khi đó revenue_owner = PLATFORM). Quyền sở hữu tiền nằm ở '
    'revenue_owner, KHÔNG phải cột này. Màn hình của Brand Admin (FR-EXP-20, FR-REV-06) phải lọc '
    'theo revenue_owner = BRAND, không bao giờ chỉ theo brand_id.';
COMMENT ON COLUMN orders.revenue_owner IS
    'Ảnh chụp bất biến tại thời điểm tạo đơn: BRAND hoặc PLATFORM (FR-REV-01/02/03). Không có '
    'đường cập nhật (NFR-DAT-06).';
COMMENT ON COLUMN orders.amount IS
    'Giá đã chụp tại thời điểm tạo đơn; đổi giá slot sau đó không ảnh hưởng đơn này (FR-ORD-06, '
    'FR-SLT-09). Không có đường cập nhật (NFR-DAT-06).';
COMMENT ON COLUMN orders.expires_at IS 'created_at + ORDER_PAYMENT_TTL_SEC (FR-ORD-09).';
COMMENT ON COLUMN orders.needs_manual_review IS
    'Đặt true khi đã thanh toán nhưng lượt xịt thất bại, không xác định, bị thiết bị từ chối (kể cả '
    'trước khi đèn sáng) hoặc chờ lượt quá PAID_QUEUE_MAX_SEC (FR-ORD-19, FR-ORD-34, ADR-0015). Không '
    'đặt với đơn FORFEITED. Dẫn vào luồng hoàn tiền thủ công (FR-ORD-20, ADR-0012).';
COMMENT ON COLUMN orders.ready_confirmed_at IS
    'Lúc khách chạm "Tôi đã sẵn sàng" trên kiosk (FR-ORD-43, ADR-0062). NULL khi khách chưa chạm: '
    'đơn PAID chỉ được tạo lệnh khi đã có giá trị này hoặc đã quá paid_at + READY_CONFIRM_MAX_SEC.';

CREATE TABLE order_status_histories (
    id          uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id    uuid         NOT NULL REFERENCES brands (id),
    order_id    uuid         NOT NULL REFERENCES orders (id),
    from_status order_status,
    to_status   order_status NOT NULL,
    reason      text,
    metadata    jsonb,
    actor_type  varchar(30)  NOT NULL,
    actor_id    uuid,
    occurred_at timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX idx_order_status_hist ON order_status_histories (order_id, occurred_at);

COMMENT ON TABLE order_status_histories IS 'Toàn bộ lịch sử chuyển trạng thái đơn (FR-ORD-18).';

CREATE TABLE payments (
    id                      uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id                uuid           NOT NULL REFERENCES brands (id),
    order_id                uuid           REFERENCES orders (id),
    provider                varchar(50)    NOT NULL,
    provider_transaction_id varchar(200),
    provider_reference      varchar(200),
    amount                  numeric(19,4)  NOT NULL,
    currency                char(3)        NOT NULL,
    status                  payment_status NOT NULL DEFAULT 'PENDING',
    raw_response            jsonb,
    paid_at                 timestamptz,
    created_at              timestamptz    NOT NULL DEFAULT now(),
    updated_at              timestamptz    NOT NULL DEFAULT now(),

    CONSTRAINT chk_payment_amount_nonnegative CHECK (amount >= 0),

    -- ADR-0006, ADR-0008: thanh toán thuê slot đi chung bảng với đơn kiosk (FR-SLT-37) và trỏ tới
    -- PHIÊN thanh toán — một thanh toán cho mọi hóa đơn trong phiên. Khóa ngoại cùng thương hiệu
    -- fk_payment_checkout_same_brand nằm ở §10b.
    rental_checkout_id      uuid,
    CONSTRAINT chk_payment_single_target
        CHECK (num_nonnulls(order_id, rental_checkout_id) = 1)
);

CREATE INDEX idx_payments_order        ON payments (order_id);
CREATE INDEX idx_payments_brand_status ON payments (brand_id, status, created_at);

COMMENT ON TABLE payments IS
    'Không lưu thông tin thẻ của khách, và không lưu tài khoản ngân hàng của khách — tài khoản nhận '
    'hoàn tiền chỉ nằm trong refund_claims (NFR-DAT-04, ADR-0012). raw_response chỉ chứa phản hồi của '
    'cổng thanh toán đã loại dữ liệu nhạy cảm, kể cả tài khoản người chuyển.';
COMMENT ON COLUMN payments.order_id IS
    'Đơn kiosk được thanh toán. Đúng một trong order_id, rental_checkout_id có giá trị '
    '(chk_payment_single_target).';
COMMENT ON COLUMN payments.rental_checkout_id IS
    'Phiên thanh toán thuê slot được thanh toán (FR-SLT-37, ADR-0008) — một thanh toán cho mọi hóa '
    'đơn trong phiên. Mỗi phiên tối đa một payment PENDING (uq_checkout_payment_pending).';
COMMENT ON COLUMN payments.provider_reference IS
    'Mã tham chiếu cổng thanh toán gửi lại trong webhook (FR-ORD-14). Cổng có mã riêng thì lưu mã của '
    'cổng — PayOS: orderCode (số nguyên, ADR-0016); cổng không có (mock) thì lưu mã hệ thống: đơn kiosk '
    'bằng orders.payment_reference, phiên thuê slot mã riêng cho MỖI payment. Duy nhất theo provider '
    '(uq_payment_provider_reference, ADR-0009).';

CREATE TABLE payment_events (
    id                uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id          uuid          REFERENCES brands (id),
    payment_id        uuid          REFERENCES payments (id),
    provider          varchar(50)   NOT NULL,
    provider_event_id varchar(200)  NOT NULL,
    payload_hash      varchar(128)  NOT NULL,
    signature_valid   boolean       NOT NULL,
    payload           jsonb         NOT NULL,
    processing_result varchar(50),
    received_at       timestamptz   NOT NULL DEFAULT now(),
    processed_at      timestamptz
);

CREATE INDEX idx_payment_events_brand ON payment_events (brand_id, received_at);

COMMENT ON COLUMN payment_events.brand_id IS
    'NULL khi webhook không khớp được với payment/order nào (chữ ký sai, mã tham chiếu lạ) — vẫn '
    'ghi lại để rà soát bảo mật (FR-ORD-13/14).';

CREATE TABLE dispense_commands (
    id            uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id      uuid           REFERENCES brands (id),
    order_id      uuid           REFERENCES orders (id),
    machine_id    uuid           NOT NULL REFERENCES machines (id),
    slot_id       uuid           NOT NULL REFERENCES machine_slots (id),
    command_type  dispense_type  NOT NULL,
    command_token varchar(255)   NOT NULL UNIQUE,
    signature     text           NOT NULL,
    status        command_status NOT NULL DEFAULT 'CREATED',
    expires_at    timestamptz    NOT NULL,
    sent_at       timestamptz,
    acknowledged_at timestamptz,
    completed_at  timestamptz,
    retry_count   int            NOT NULL DEFAULT 0,
    created_by    uuid           REFERENCES users (id),
    created_at    timestamptz    NOT NULL DEFAULT now(),

    CONSTRAINT chk_command_retry_nonnegative CHECK (retry_count >= 0)
);

CREATE INDEX idx_commands_machine ON dispense_commands (machine_id, created_at);

COMMENT ON COLUMN dispense_commands.brand_id IS
    'Có giá trị với lệnh CUSTOMER (chép từ đơn). NULL với lệnh DIAGNOSTIC chạy trên slot chưa có '
    'hóa đơn nào.';
COMMENT ON COLUMN dispense_commands.command_token IS
    'Mã lệnh duy nhất toàn hệ thống (FR-DSP-02). Thiết bị lưu lại để từ chối lệnh trùng '
    '(FR-DSP-10, lỗi CMD_DUPLICATE).';
COMMENT ON COLUMN dispense_commands.expires_at IS
    'created_at + DISPENSE_CMD_TTL_SEC (FR-DSP-06): hạn để thiết bị NHẬN lệnh và sáng đèn nút. Thời '
    'gian khách được bấm là DISPENSE_PRESS_WINDOW_SEC, tính từ lúc sáng đèn (ADR-0007).';
COMMENT ON COLUMN dispense_commands.acknowledged_at IS
    'Lệnh CUSTOMER: lúc đèn nút của slot đích sáng, bắt đầu chờ khách bấm (FR-DSP-11, FR-DSP-21). '
    'Lệnh DIAGNOSTIC: lúc thiết bị nhận lệnh, kích hoạt ngay sau đó (FR-DSP-27).';

CREATE TABLE dispense_results (
    id                   uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id             uuid          REFERENCES brands (id),
    command_id           uuid          NOT NULL UNIQUE REFERENCES dispense_commands (id),
    success              boolean       NOT NULL,
    result_code          varchar(100),
    failure_code         varchar(100),
    executed_at          timestamptz,
    received_at          timestamptz   NOT NULL DEFAULT now(),
    sensor_snapshot      jsonb,
    raw_payload          jsonb,
    device_event_id      varchar(150)
);

CREATE INDEX idx_results_brand ON dispense_results (brand_id, received_at);

COMMENT ON COLUMN dispense_results.failure_code IS
    'Chỉ dùng mã trong spec/errors.md §"Lệnh xịt": CMD_INVALID_SIGNATURE, CMD_EXPIRED, '
    'CMD_WRONG_MACHINE, CMD_DUPLICATE, DOOR_OPEN, SLOT_EMPTY, ACTUATOR_FAULT, HARD_TIMEOUT, NO_CURRENT.';

CREATE TABLE kiosk_interaction_events (
    id                   uuid                   PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id             varchar(150)           NOT NULL UNIQUE,
    event_type           kiosk_interaction_type NOT NULL,
    brand_id             uuid                   NOT NULL REFERENCES brands (id),
    slot_rental_id       uuid                   NOT NULL REFERENCES slot_rentals (id),
    machine_id           uuid                   NOT NULL REFERENCES machines (id),
    slot_id              uuid                   NOT NULL REFERENCES machine_slots (id),
    fragrance_product_id uuid                   NOT NULL REFERENCES fragrance_products (id),
    kiosk_session_id     uuid                   NOT NULL,
    occurred_at          timestamptz            NOT NULL,
    received_at          timestamptz            NOT NULL DEFAULT now()
);

CREATE INDEX idx_kiosk_events_brand   ON kiosk_interaction_events (brand_id, occurred_at);
CREATE INDEX idx_kiosk_events_rental  ON kiosk_interaction_events (slot_rental_id, event_type, occurred_at);
CREATE INDEX idx_kiosk_events_product ON kiosk_interaction_events (fragrance_product_id, event_type, occurred_at);
CREATE INDEX idx_kiosk_events_machine ON kiosk_interaction_events (machine_id, event_type, occurred_at);

COMMENT ON TABLE kiosk_interaction_events IS
    'Nguồn dữ liệu cho xếp hạng sản phẩm theo mức độ quan tâm (FR-RPT-06, BR-007).';
COMMENT ON COLUMN kiosk_interaction_events.kiosk_session_id IS
    'Phiên ẩn danh, xoay vòng — KHÔNG chứa bất kỳ định danh khách hàng nào.';


-- =====================================================================================
-- §7. BẢNG — OPERATIONS
-- =====================================================================================

CREATE TABLE refill_requests (
    id                   uuid                  PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id             uuid                  NOT NULL REFERENCES brands (id),
    slot_rental_id       uuid                  NOT NULL REFERENCES slot_rentals (id),
    slot_id              uuid                  NOT NULL REFERENCES machine_slots (id),
    fragrance_product_id uuid                  NOT NULL REFERENCES fragrance_products (id),
    reason               refill_request_reason NOT NULL,
    status               refill_request_status NOT NULL DEFAULT 'SUBMITTED',
    requested_by         uuid                  NOT NULL REFERENCES users (id),
    reviewed_by          uuid                  REFERENCES users (id),
    rejection_reason     text,
    scheduled_at         timestamptz,
    refill_session_id    uuid                  REFERENCES refill_sessions (id),
    created_at           timestamptz           NOT NULL DEFAULT now(),
    updated_at           timestamptz           NOT NULL DEFAULT now(),

    -- ADR-0018: ghi chú khi tạo (RefillRequestCreate.note); COMPLETED phải có phiên nạp (FR-RFQ-09).
    note                 text,
    CONSTRAINT chk_refill_request_completed_has_session
        CHECK (status::text <> 'COMPLETED' OR refill_session_id IS NOT NULL)
);

CREATE INDEX idx_refill_requests_brand ON refill_requests (brand_id, status, created_at);
CREATE INDEX idx_refill_requests_slot  ON refill_requests (slot_id, status);

COMMENT ON COLUMN refill_requests.refill_session_id IS
    'Phiên nạp thực tế liên kết (FR-RFQ-08). Chỉ đặt được COMPLETED khi cột này có giá trị '
    '(FR-RFQ-09) — chk_refill_request_completed_has_session.';
COMMENT ON COLUMN refill_requests.note IS
    'Ghi chú của Brand Admin khi tạo yêu cầu (RefillRequestCreate.note).';

CREATE TABLE alerts (
    id                uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id          uuid           REFERENCES brands (id),
    machine_id        uuid           NOT NULL REFERENCES machines (id),
    slot_id           uuid           REFERENCES machine_slots (id),
    type              varchar(80)    NOT NULL,
    severity          alert_severity NOT NULL,
    status            alert_status   NOT NULL DEFAULT 'OPEN',
    deduplication_key varchar(255)   NOT NULL,
    title             varchar(250)   NOT NULL,
    description       text,
    first_occurred_at timestamptz    NOT NULL,
    last_occurred_at  timestamptz    NOT NULL,
    occurrence_count  int            NOT NULL DEFAULT 1,
    acknowledged_by   uuid           REFERENCES users (id),
    acknowledged_at   timestamptz,
    assigned_to       uuid           REFERENCES users (id),
    resolved_by       uuid           REFERENCES users (id),
    resolved_at       timestamptz,
    resolution        text,
    created_at        timestamptz    NOT NULL DEFAULT now(),
    escalated_at      timestamptz,

    CONSTRAINT chk_alert_occurrence_positive CHECK (occurrence_count > 0)
);

CREATE INDEX idx_alerts_brand ON alerts (brand_id, status, severity, created_at);
CREATE INDEX idx_alerts_escalation
    ON alerts (first_occurred_at)
    WHERE escalated_at IS NULL AND status IN ('OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS');

COMMENT ON COLUMN alerts.escalated_at IS
    'Lúc nâng mức vì quá ALERT_ESCALATE_AFTER_HOURS chưa xử lý. Mỗi cảnh báo chỉ nâng một lần (FR-ALR-14).';

COMMENT ON COLUMN alerts.brand_id IS
    'CHỈ có giá trị với cảnh báo mức slot, khi biết chắc một thương hiệu (vd FR-ALR-02). NULL với '
    'cảnh báo mức máy (FR-ALR-01/03/05) vì có thể ảnh hưởng nhiều thương hiệu cùng lúc — FR-ALR-09 '
    'suy ra danh sách thương hiệu bị ảnh hưởng lúc đọc, bằng cách join slot_rentals đang hiệu lực '
    'của máy, KHÔNG lấy từ cột này.';

CREATE TABLE maintenance_tickets (
    id                 uuid            PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id           uuid            REFERENCES brands (id),
    machine_id         uuid            NOT NULL REFERENCES machines (id),
    source_alert_id    uuid            REFERENCES alerts (id),
    ticket_number      varchar(80)     NOT NULL,
    category           varchar(100)    NOT NULL,
    severity           alert_severity  NOT NULL,
    priority           ticket_priority NOT NULL,
    status             ticket_status   NOT NULL DEFAULT 'OPEN',
    assigned_to        uuid            REFERENCES users (id),
    due_at             timestamptz,
    started_at         timestamptz,
    resolved_at        timestamptz,
    closed_at          timestamptz,
    diagnosis          text,
    corrective_action  text,
    replacement_parts  jsonb,
    cost               numeric(19,4),
    post_test_result   varchar(30),
    post_tested_by     uuid            REFERENCES users (id),
    post_tested_at     timestamptz,
    downtime_minutes   int,
    warranty_provider  varchar(200),
    warranty_reference varchar(100),
    created_at         timestamptz     NOT NULL DEFAULT now(),
    updated_at         timestamptz     NOT NULL DEFAULT now(),

    CONSTRAINT chk_ticket_cost_nonnegative CHECK (cost IS NULL OR cost >= 0),
    CONSTRAINT chk_downtime_nonnegative    CHECK (downtime_minutes IS NULL OR downtime_minutes >= 0),
    -- ADR-0038 mục 2: phiếu bảo hành bắt buộc có nhà cung cấp; phiếu khác không có trường bảo hành.
    CONSTRAINT chk_ticket_warranty_provider
        CHECK ((category = 'WARRANTY') = (warranty_provider IS NOT NULL)),
    CONSTRAINT chk_ticket_warranty_reference
        CHECK (warranty_reference IS NULL OR category = 'WARRANTY')
);

CREATE UNIQUE INDEX uq_ticket_number ON maintenance_tickets (ticket_number);
CREATE INDEX idx_tickets_machine    ON maintenance_tickets (machine_id, status, assigned_to, due_at);
CREATE INDEX idx_tickets_unfinished_due
    ON maintenance_tickets (due_at)
    WHERE status <> 'CLOSED' AND post_test_result IS DISTINCT FROM 'PASS';
-- ADR-0038 mục 1: mỗi cảnh báo tối đa một phiếu tự tạo (FR-ALR-13).
CREATE UNIQUE INDEX uq_ticket_source_alert ON maintenance_tickets (source_alert_id)
    WHERE source_alert_id IS NOT NULL;

ALTER TABLE machines
    ADD CONSTRAINT fk_machines_maintenance_ticket
        FOREIGN KEY (maintenance_ticket_id) REFERENCES maintenance_tickets (id);

COMMENT ON COLUMN maintenance_tickets.brand_id IS
    'Hầu như luôn NULL: phiếu bảo trì là tài nguyên của nền tảng/máy, không thuộc thương hiệu nào. '
    'FR-MNT-07 thông báo cho mọi Brand Admin có slot trên máy, suy ra bằng join slot_rentals đang '
    'hiệu lực — không lưu ở đây.';
COMMENT ON INDEX uq_ticket_number IS
    'Duy nhất toàn cục — phiếu bảo trì là tài nguyên nền tảng, không phân phạm vi theo thương hiệu.';
COMMENT ON INDEX uq_ticket_source_alert IS
    'Mỗi cảnh báo tối đa một phiếu bảo trì tự tạo (FR-ALR-13, ADR-0038 mục 1).';
COMMENT ON COLUMN maintenance_tickets.warranty_provider IS
    'Nhà cung cấp nhận sửa theo bảo hành. Bắt buộc với phiếu WARRANTY, NULL với phiếu khác (FR-MNT-20).';
COMMENT ON COLUMN maintenance_tickets.warranty_reference IS
    'Mã phiếu bảo hành của nhà cung cấp, nhập khi gửi bảo hành. Chỉ phiếu WARRANTY có (FR-MNT-20).';

CREATE TABLE maintenance_activities (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id     uuid          NOT NULL REFERENCES maintenance_tickets (id),
    actor_id      uuid          NOT NULL REFERENCES users (id),
    activity_type varchar(80)   NOT NULL,
    from_status   ticket_status,
    to_status     ticket_status,
    notes         text,
    attachments   jsonb,
    created_at    timestamptz   NOT NULL DEFAULT now()
);

CREATE INDEX idx_maintenance_activities ON maintenance_activities (ticket_id, created_at);

CREATE TABLE notifications (
    id                uuid                PRIMARY KEY DEFAULT gen_random_uuid(),
    -- ADR-0029: NULL = thông báo nội bộ nền tảng (phân công cảnh báo mức máy, phiếu bảo trì).
    brand_id          uuid                REFERENCES brands (id),
    recipient_user_id uuid                NOT NULL REFERENCES users (id),
    type              varchar(80)         NOT NULL,
    channel           varchar(30)         NOT NULL,
    subject           varchar(250),
    content           text                NOT NULL,
    status            notification_status NOT NULL DEFAULT 'PENDING',
    sent_at           timestamptz,
    read_at           timestamptz,
    created_at        timestamptz         NOT NULL DEFAULT now(),

    -- ADR-0017: bằng chứng gửi email (FR-ALR-16 AC2, AC3).
    recipient_address   varchar(320),
    reference_id        varchar(100),
    provider_message_id varchar(255),
    delivery_attempts   int                 NOT NULL DEFAULT 0,
    last_attempt_at     timestamptz,
    last_error          text,

    CONSTRAINT chk_notification_attempts_nonnegative CHECK (delivery_attempts >= 0)
);

CREATE INDEX idx_notifications_recipient ON notifications (recipient_user_id, status, created_at);
-- ADR-0017: hàng đợi gửi email — job ALR quét PENDING và FAILED còn lượt thử.
CREATE INDEX idx_notifications_email_outbox ON notifications (status, last_attempt_at)
    WHERE channel = 'EMAIL' AND status IN ('PENDING', 'FAILED');

COMMENT ON COLUMN notifications.brand_id IS
    'Thương hiệu của sự kiện — để Super Admin lọc bằng chứng gửi (ADR-0017). NULL = thông báo nội bộ '
    'nền tảng, ví dụ phân công cảnh báo mức máy hay phiếu bảo trì (ADR-0029).';
COMMENT ON COLUMN notifications.recipient_address IS
    'Hòm thư nhận tại thời điểm gửi (FR-ALR-16 AC2) — chụp lại, không đọc lại từ users.';
COMMENT ON COLUMN notifications.reference_id IS
    'Mã sự kiện nghiệp vụ sinh ra thông báo, ví dụ id phiên thanh toán thuê slot (FR-ALR-16 AC2).';
COMMENT ON COLUMN notifications.provider_message_id IS
    'Mã thư do dịch vụ email trả về khi nhận gửi (FR-ALR-16 AC2).';
COMMENT ON COLUMN notifications.delivery_attempts IS
    'Số lần đã thử gửi email. Job dừng tự thử khi đạt EMAIL_MAX_ATTEMPTS (FR-ALR-16 AC3).';
COMMENT ON COLUMN notifications.last_error IS
    'Phản hồi lỗi của dịch vụ email ở lần thử gần nhất (FR-ALR-16 AC2).';

CREATE TABLE audit_logs (
    id          uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id    uuid         REFERENCES brands (id),
    actor_type  varchar(30)  NOT NULL,
    actor_id    uuid,
    action      varchar(150) NOT NULL,
    target_type varchar(100) NOT NULL,
    target_id   uuid,
    source_ip   inet,
    user_agent  text,
    severity    varchar(30)  NOT NULL DEFAULT 'INFO',
    before_data jsonb,
    after_data  jsonb,
    metadata    jsonb,
    occurred_at timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_brand  ON audit_logs (brand_id, occurred_at);
CREATE INDEX idx_audit_actor  ON audit_logs (actor_id, occurred_at);
CREATE INDEX idx_audit_target ON audit_logs (target_type, target_id);

COMMENT ON TABLE audit_logs IS
    'CHỈ THÊM MỚI. Không sửa, không xóa — được cưỡng chế ở §11 bằng cả quyền lẫn trigger '
    '(FR-AUD-09, NFR-SEC-08).';
COMMENT ON COLUMN audit_logs.brand_id IS 'NULL với sự kiện mức nền tảng.';


-- =====================================================================================
-- §8. BẢNG — DEVICE VÀ IOT
-- =====================================================================================

CREATE TABLE device_credentials (
    id                       uuid              PRIMARY KEY DEFAULT gen_random_uuid(),
    machine_id               uuid              NOT NULL UNIQUE REFERENCES machines (id),
    credential_identifier    varchar(200)      NOT NULL UNIQUE,
    public_key_or_secret_hash text             NOT NULL,
    certificate_fingerprint  varchar(255),
    status                   credential_status NOT NULL DEFAULT 'ACTIVE',
    issued_at                timestamptz       NOT NULL,
    expires_at               timestamptz,
    revoked_at               timestamptz,
    last_authenticated_at    timestamptz
);

COMMENT ON TABLE device_credentials IS
    'Mỗi máy một bộ thông tin xác thực riêng, không dùng chung (FR-MCH-02, NFR-SEC-07). '
    'Chỉ lưu băm/khóa công khai, không lưu bí mật gốc (NFR-SEC-05).';

CREATE TABLE device_events (
    id              uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    machine_id      uuid         NOT NULL REFERENCES machines (id),
    device_event_id varchar(150) NOT NULL,
    event_type      varchar(100) NOT NULL,
    occurred_at     timestamptz  NOT NULL,
    received_at     timestamptz  NOT NULL DEFAULT now(),
    payload         jsonb
);

CREATE UNIQUE INDEX uq_device_event ON device_events (machine_id, device_event_id);
CREATE INDEX idx_device_events_time ON device_events (machine_id, occurred_at);

COMMENT ON INDEX uq_device_event IS
    'Khử trùng sự kiện thiết bị gửi lại sau khi kết nối lại (FR-IOT-10, FR-IOT-11).';

CREATE TABLE sensor_readings (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    machine_id    uuid          NOT NULL REFERENCES machines (id),
    slot_id       uuid          REFERENCES machine_slots (id),
    reading_type  varchar(100)  NOT NULL,
    numeric_value numeric(18,6),
    unit          varchar(30),
    payload       jsonb,
    measured_at   timestamptz   NOT NULL,
    received_at   timestamptz   NOT NULL DEFAULT now()
);

CREATE INDEX idx_sensor_readings ON sensor_readings (machine_id, slot_id, measured_at);

COMMENT ON TABLE sensor_readings IS
    'Telemetry theo FR-IOT-04, lưu lịch sử phục vụ báo cáo và phân tích (FR-IOT-14).';


-- =====================================================================================
-- §9. KHÓA NGOẠI VÒNG
-- Hai cặp bảng phụ thuộc hai chiều, không khai báo inline được.
-- =====================================================================================

ALTER TABLE machine_slots
    ADD CONSTRAINT fk_slot_active_bottle
    FOREIGN KEY (active_bottle_id) REFERENCES bottles (id);

ALTER TABLE slot_rental_requests
    ADD CONSTRAINT fk_request_resulting_rental
    FOREIGN KEY (resulting_rental_id) REFERENCES slot_rentals (id);

-- ADR-0013: người xác minh pháp nhân là Super Admin — users tạo sau brands.
ALTER TABLE brands
    ADD CONSTRAINT brands_legal_verified_by_fkey
    FOREIGN KEY (legal_verified_by) REFERENCES users (id);


-- =====================================================================================
-- §10. INDEX VÀ RÀNG BUỘC BẮT BUỘC
-- Bốn index đầu là yêu cầu cứng của spec/contracts/README.md — toàn bộ cơ chế bảo đảm
-- idempotency và ràng buộc slot của dự án nằm ở đây.
-- =====================================================================================

-- (1) Một hóa đơn hiệu lực trên mỗi slot (FR-SLT-02, NFR-DAT-07)
CREATE UNIQUE INDEX uq_slot_active_rental ON slot_rentals (slot_id)
    WHERE status IN ('ACTIVE', 'EXPIRING', 'GRACE', 'LIQUIDATED');

-- (2) Chống xử lý webhook trùng (FR-ORD-15)
CREATE UNIQUE INDEX uq_payment_event ON payment_events (provider, provider_event_id);

-- (3) Một lệnh xịt hiệu lực trên mỗi đơn (FR-DSP-05)
--     Chỉ áp cho lệnh CUSTOMER: lệnh DIAGNOSTIC không gắn đơn nên order_id NULL.
CREATE UNIQUE INDEX uq_order_active_command ON dispense_commands (order_id)
    WHERE order_id IS NOT NULL
      AND command_type = 'CUSTOMER'
      AND status IN ('CREATED', 'SENT', 'ACKNOWLEDGED');

-- (3b) Một lệnh xịt khách hàng hiệu lực trên mỗi MÁY (FR-DSP-26, ADR-0007). Lệnh ACKNOWLEDGED nghĩa là
--      đèn nút đang sáng chờ khách bấm; hai lệnh cùng hiệu lực là hai nút sáng cùng lúc và người sau
--      bấm được lượt của người trước. Đơn thanh toán sau giữ ở PAID ("chờ lượt") tới khi lệnh trước
--      kết thúc. DIAGNOSTIC không chờ bấm nên không tính.
CREATE UNIQUE INDEX uq_machine_active_customer_command ON dispense_commands (machine_id)
    WHERE command_type = 'CUSTOMER'
      AND status IN ('CREATED', 'SENT', 'ACKNOWLEDGED');

-- (3c) Một đơn chờ thanh toán trên mỗi MÁY (FR-ORD-35, ADR-0015). Khách thứ hai tới khi màn QR của
--      khách trước còn mở bị từ chối MACHINE_BUSY; kiosk hủy đơn ở mọi lối thoát màn QR (FR-ORD-33).
--      Không có index này thì hai khách cùng trả tiền, đèn sáng cho người đã bỏ đi.
CREATE UNIQUE INDEX uq_machine_open_order ON orders (machine_id)
    WHERE status IN ('CREATED', 'PENDING_PAYMENT');

-- Job chờ lượt tối đa (FR-ORD-34) quét đúng tập này mỗi nhịp DSP.
CREATE INDEX idx_orders_paid_queue ON orders (paid_at)
    WHERE status = 'PAID';
-- Đếm đơn theo slot để chia mức quan tâm.
CREATE INDEX idx_orders_slot_counted ON orders (slot_id, status)
    WHERE paid_at IS NOT NULL;

-- Đếm lệnh khách hàng lỗi liên tiếp trên một slot (FR-ALR-04, FR-MCH-18).
CREATE INDEX idx_commands_slot_customer ON dispense_commands (slot_id, created_at)
    WHERE command_type = 'CUSTOMER';

-- (4) Một chai hoạt động trên mỗi slot (FR-MCH-07)
--     Chiều "một slot một chai" đã do cardinality của cột bảo đảm; index này chặn chiều còn lại:
--     một chai không thể đồng thời lắp ở hai slot (ADR-0002).
CREATE UNIQUE INDEX uq_slot_active_bottle ON machine_slots (active_bottle_id)
    WHERE active_bottle_id IS NOT NULL;

-- Kỳ hạn hai hóa đơn trên cùng slot không được chồng lấn (FR-SLT-05, lỗi RENTAL_OVERLAP).
--
-- Tập trạng thái ở đây RỘNG HƠN uq_slot_active_rental đúng một giá trị: DRAFT. Đó là toàn bộ giá
-- trị của ràng buộc này. uq_slot_active_rental đã bảo đảm mỗi slot chỉ có một hóa đơn đang chiếm
-- dụng, nên với riêng 4 trạng thái chiếm dụng thì exclusion constraint không bao giờ kích hoạt
-- độc lập. Hóa đơn DRAFT — đang giữ chỗ chờ thanh toán, hoặc đã thanh toán chờ nạp hàng — lọt qua
-- unique index, và chỉ ràng buộc này chặn được hai thương hiệu cùng giữ chỗ một slot (FR-SLT-35
-- AC3, ADR-0006). Hóa đơn DRAFT mang kỳ hạn tạm đủ dài để phủ thời gian chờ nạp hàng.
--
-- RENEWED/CLOSED/TERMINATED/CANCELLED không nằm trong tập: hóa đơn đã kết thúc hoặc đã hủy thì slot
-- được cho thuê lại (spec/glossary.md). Dùng '[)' để hóa đơn gia hạn nối tiếp đúng ngày cũ hết hạn
-- không bị coi là chồng lấn (FR-SLT-12).
ALTER TABLE slot_rentals
    ADD CONSTRAINT excl_slot_rental_overlap
    EXCLUDE USING gist (
        slot_id WITH =,
        tstzrange(starts_at, ends_at, '[)') WITH &&
    )
    WHERE (status IN ('DRAFT', 'ACTIVE', 'EXPIRING', 'GRACE', 'LIQUIDATED'));

-- Một giao dịch nhà cung cấp chỉ ứng với một payment (DB_DIAGRAM note #2)
CREATE UNIQUE INDEX uq_payment_provider_txn ON payments (provider, provider_transaction_id)
    WHERE provider_transaction_id IS NOT NULL;

-- Một mã tham chiếu gửi cổng thanh toán ứng với đúng một payment (FR-ORD-14, FR-SLT-38, ADR-0009).
-- Webhook tìm payment bằng chính mã này; hai payment cùng mã thì không biết ghi nhận tiền cho cái nào.
CREATE UNIQUE INDEX uq_payment_provider_reference ON payments (provider, provider_reference)
    WHERE provider_reference IS NOT NULL;

-- Không sinh cảnh báo mới cùng loại trên cùng đối tượng khi còn cảnh báo chưa xử lý (FR-ALR-07)
CREATE UNIQUE INDEX uq_alert_dedup_unresolved ON alerts (deduplication_key)
    WHERE status IN ('OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS');

-- Một vai trò chỉ gán một lần cho một người trong cùng phạm vi (DB_DIAGRAM note #7).
-- COALESCE vì NULL không bằng NULL trong unique index thông thường.
CREATE UNIQUE INDEX uq_user_role_scope ON user_roles (
    user_id,
    role_id,
    scope_type,
    COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid)
);

-- Không tạo yêu cầu bổ sung mới khi slot còn yêu cầu chưa hoàn tất (FR-RFQ-12,
-- lỗi REFILL_REQUEST_PENDING)
CREATE UNIQUE INDEX uq_refill_request_open ON refill_requests (slot_id)
    WHERE status IN ('SUBMITTED', 'ACCEPTED', 'SCHEDULED');

-- DEPRECATED (ADR-0006): bảng slot_rental_requests không còn nhận bản ghi mới. Giữ index cho tới khi
-- bảng bị xóa. Trước đây: không gửi yêu cầu thuê mới khi slot còn yêu cầu chưa xử lý xong (FR-SLT-26).
CREATE UNIQUE INDEX uq_slot_rental_request_open ON slot_rental_requests (slot_id)
    WHERE status IN ('REQUESTED', 'APPROVED');

-- Index cho khóa ngoại nằm trên đường truy vấn nóng.
-- PostgreSQL KHÔNG tự tạo index cho khóa ngoại. Năm cột dưới đây được join thường xuyên; các
-- khóa ngoại còn lại (created_by, reviewed_by, assigned_to…) cố tình để trống vì gần như không
-- bao giờ join, thêm index chỉ làm chậm INSERT.
CREATE INDEX idx_orders_rental          ON orders (slot_rental_id);          -- FR-SLT-17/18, NFR-PER-06
CREATE INDEX idx_orders_slot            ON orders (slot_id);                 -- FR-RPT-08
CREATE INDEX idx_alerts_machine         ON alerts (machine_id);              -- FR-ALR-09
CREATE INDEX idx_refill_requests_rental ON refill_requests (slot_rental_id); -- FR-RFQ-10
CREATE INDEX idx_payment_events_payment ON payment_events (payment_id);      -- FR-AUD-11

-- Mỗi phiên thanh toán thuê slot tối đa một thanh toán đang chờ (FR-SLT-37 AC3, ADR-0008).
CREATE UNIQUE INDEX uq_checkout_payment_pending ON payments (rental_checkout_id)
    WHERE rental_checkout_id IS NOT NULL AND status = 'PENDING';
CREATE INDEX idx_payments_checkout ON payments (rental_checkout_id)
    WHERE rental_checkout_id IS NOT NULL;


-- =====================================================================================
-- §10b. RÀNG BUỘC CÙNG THƯƠNG HIỆU (composite foreign key)
--
-- Chặn ở tầng CSDL đúng loại lỗi mà BR-012 sợ nhất: ghi brand_id của thương hiệu này lên bản ghi
-- trỏ tới tài nguyên của thương hiệu khác. Ứng dụng có thể quên kiểm; khóa ngoại thì không.
--
-- Cách làm: thêm UNIQUE (id, brand_id) lên bảng cha — dư thừa về mặt tính duy nhất vì id đã là
-- khóa chính, nhưng PostgreSQL bắt buộc cột được tham chiếu phải có ràng buộc duy nhất.
-- =====================================================================================

ALTER TABLE slot_rentals
    ADD CONSTRAINT uq_rental_id_brand UNIQUE (id, brand_id);
ALTER TABLE fragrance_products
    ADD CONSTRAINT uq_product_id_brand UNIQUE (id, brand_id);
ALTER TABLE inventory_batches
    ADD CONSTRAINT uq_batch_id_brand UNIQUE (id, brand_id);
ALTER TABLE bottles
    ADD CONSTRAINT uq_bottle_id_brand UNIQUE (id, brand_id);
ALTER TABLE rental_checkouts
    ADD CONSTRAINT uq_checkout_id_brand UNIQUE (id, brand_id);

-- (1) Đơn hàng phải cùng thương hiệu với hóa đơn thuê sinh ra nó.
--     Vẫn đúng sau thanh lý: hóa đơn LIQUIDATED giữ nguyên brand_id của thương hiệu thuê, chỉ
--     orders.revenue_owner lật sang PLATFORM (FR-REV-02).
ALTER TABLE orders
    ADD CONSTRAINT fk_order_rental_same_brand
    FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals (id, brand_id);

-- (2) Sự kiện tương tác kiosk phải cùng thương hiệu với hóa đơn.
ALTER TABLE kiosk_interaction_events
    ADD CONSTRAINT fk_kiosk_event_rental_same_brand
    FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals (id, brand_id);

-- (3) Yêu cầu bổ sung phải cùng thương hiệu với hóa đơn.
ALTER TABLE refill_requests
    ADD CONSTRAINT fk_refill_request_rental_same_brand
    FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals (id, brand_id);

-- (4) Sản phẩm gán vào slot phải thuộc thương hiệu thuê slot đó (FR-SLT-07, PRODUCT_NOT_OWNED).
--     fragrance_product_id nullable + MATCH SIMPLE (mặc định) nghĩa là ràng buộc tự bỏ qua khi
--     cột NULL — đúng hành vi cần cho cửa sổ giữa lúc thanh toán và lúc cấu hình slot (ADR-0006).
ALTER TABLE slot_rentals
    ADD CONSTRAINT fk_rental_product_same_brand
    FOREIGN KEY (fragrance_product_id, brand_id) REFERENCES fragrance_products (id, brand_id);

-- (5) Lô nhập phải cùng thương hiệu với sản phẩm trong lô.
ALTER TABLE inventory_batches
    ADD CONSTRAINT fk_batch_product_same_brand
    FOREIGN KEY (fragrance_product_id, brand_id) REFERENCES fragrance_products (id, brand_id);

-- (5b) Khai báo gửi hàng phải cùng thương hiệu với sản phẩm khai báo (FR-INV-22 AC2, ADR-0017).
ALTER TABLE brand_shipment_declarations
    ADD CONSTRAINT fk_shipment_product_same_brand
    FOREIGN KEY (fragrance_product_id, brand_id) REFERENCES fragrance_products (id, brand_id);

-- (6) Chai phải cùng thương hiệu với lô sinh ra nó.
--     Dùng brand_id (thương hiệu gốc, bất biến), KHÔNG dùng owner — owner lật sang PLATFORM khi
--     thanh lý trong khi chai vẫn thuộc lô cũ (FR-EXP-15, FR-EXP-16).
ALTER TABLE bottles
    ADD CONSTRAINT fk_bottle_batch_same_brand
    FOREIGN KEY (batch_id, brand_id) REFERENCES inventory_batches (id, brand_id);

-- (7) Thanh toán thuê slot phải cùng thương hiệu với phiên thanh toán (ADR-0006, ADR-0008).
ALTER TABLE payments
    ADD CONSTRAINT fk_payment_checkout_same_brand
    FOREIGN KEY (rental_checkout_id, brand_id) REFERENCES rental_checkouts (id, brand_id);

-- (7b) Mọi hóa đơn trong một phiên thanh toán phải cùng thương hiệu với phiên (ADR-0008). Kết hợp với
--      (7): một thương hiệu không bao giờ trả tiền cho slot mà thương hiệu khác giữ chỗ.
ALTER TABLE slot_rentals
    ADD CONSTRAINT fk_rental_checkout_same_brand
    FOREIGN KEY (checkout_id, brand_id) REFERENCES rental_checkouts (id, brand_id);

-- (8) Khoản bồi thường phải cùng thương hiệu với chai hư hỏng và với hóa đơn có gói bảo quản được
--     áp (FR-SLT-44, ADR-0006). Chặn đúng lỗi "bồi thường chai của B bằng hạn mức hóa đơn của A".
ALTER TABLE storage_compensations
    ADD CONSTRAINT fk_compensation_bottle_same_brand
    FOREIGN KEY (bottle_id, brand_id) REFERENCES bottles (id, brand_id);
ALTER TABLE storage_compensations
    ADD CONSTRAINT fk_compensation_rental_same_brand
    FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals (id, brand_id);


-- =====================================================================================
-- §10c. TỰ CẬP NHẬT updated_at
--
-- DEFAULT now() chỉ chạy lúc INSERT. Không có trigger thì updated_at đứng im mãi sau đó, và
-- không ai phát hiện cho tới lúc cần biết "bản ghi này sửa lần cuối khi nào".
-- Đặt ở tầng CSDL chứ không phó mặc tầng ứng dụng, để sửa tay bằng psql hay Adminer lúc dev cũng đúng.
-- =====================================================================================

CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'bottles', 'brand_shipment_declarations', 'brands', 'fragrance_products', 'locations',
        'machine_slots', 'machines', 'maintenance_tickets', 'orders', 'payments',
        'refill_requests', 'rental_checkouts', 'rental_packages', 'roles', 'slot_rental_requests',
        'slot_rentals',
        'storage_compensations', 'storage_plans', 'users'
    ]
    LOOP
        EXECUTE format(
            'CREATE TRIGGER trg_%1$s_set_updated_at
                 BEFORE UPDATE ON %1$I
                 FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at()', t
        );
    END LOOP;
END;
$$;


-- =====================================================================================
-- §10d. BẤT BIẾN PHIÊN THANH TOÁN THUÊ SLOT (ADR-0008)
--
-- CHECK không nhìn sang bảng khác được, nên dùng constraint trigger HOÃN tới lúc COMMIT: trong
-- transaction, domain service tạo phiên rồi mới tạo hóa đơn (hoặc cập nhật phiên rồi mới cập nhật
-- hóa đơn), chỉ trạng thái cuối cùng bị kiểm. Ba điều được bảo đảm:
--   1. Phiên có ít nhất một hóa đơn.
--   2. total_amount của phiên = tổng total_amount các hóa đơn (FR-SLT-36) — số tiền webhook đối
--      chiếu là số của phiên, nên lệch ở đây là thu sai tiền.
--   3. Phiên và mọi hóa đơn của nó cùng đã thanh toán hoặc cùng chưa (FR-SLT-38), cùng đã hủy hoặc
--      cùng chưa (FR-SLT-39) — không có phiên đã trả tiền mà còn hóa đơn "chờ thanh toán".
-- Lỗi mang ERRCODE check_violation và tên ràng buộc chk_checkout_* để tầng ứng dụng phân loại như
-- một CHECK thường.
-- =====================================================================================

CREATE FUNCTION fn_check_rental_checkout(p_checkout_id uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
    v_checkout    rental_checkouts%ROWTYPE;
    v_count       integer;
    v_total       numeric(19,4);
    v_out_of_sync integer;
BEGIN
    IF p_checkout_id IS NULL THEN
        RETURN;
    END IF;

    SELECT * INTO v_checkout FROM rental_checkouts WHERE id = p_checkout_id;
    IF NOT FOUND THEN
        -- Phiên đã bị xóa cùng transaction; khóa ngoại của hóa đơn tự chặn nếu còn hóa đơn trỏ tới.
        RETURN;
    END IF;

    SELECT count(*),
           coalesce(sum(total_amount), 0),
           count(*) FILTER (
               WHERE (paid_at IS NULL) <> (v_checkout.paid_at IS NULL)
                  OR (cancelled_at IS NULL) <> (v_checkout.cancelled_at IS NULL)
           )
      INTO v_count, v_total, v_out_of_sync
      FROM slot_rentals
     WHERE checkout_id = p_checkout_id;

    IF v_count = 0 THEN
        RAISE EXCEPTION 'Phiên thanh toán % không có hóa đơn nào (ADR-0008)', p_checkout_id
            USING ERRCODE = 'check_violation', CONSTRAINT = 'chk_checkout_has_invoices';
    END IF;
    IF v_total <> v_checkout.total_amount THEN
        RAISE EXCEPTION 'Phiên thanh toán %: tổng tiền % khác tổng các hóa đơn % (FR-SLT-36)',
            p_checkout_id, v_checkout.total_amount, v_total
            USING ERRCODE = 'check_violation', CONSTRAINT = 'chk_checkout_total_matches_invoices';
    END IF;
    IF v_out_of_sync > 0 THEN
        RAISE EXCEPTION 'Phiên thanh toán %: % hóa đơn lệch trạng thái thanh toán/hủy với phiên '
            '(FR-SLT-38, FR-SLT-39)', p_checkout_id, v_out_of_sync
            USING ERRCODE = 'check_violation', CONSTRAINT = 'chk_checkout_invoice_state_sync';
    END IF;
END;
$$;

CREATE FUNCTION fn_rental_checkout_consistency()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_TABLE_NAME = 'rental_checkouts' THEN
        PERFORM fn_check_rental_checkout(NEW.id);
        RETURN NULL;
    END IF;

    -- slot_rentals: kiểm phiên mới, và cả phiên cũ khi hóa đơn rời khỏi nó (đổi checkout_id, xóa).
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
        PERFORM fn_check_rental_checkout(NEW.checkout_id);
    END IF;
    IF TG_OP = 'DELETE'
       OR (TG_OP = 'UPDATE' AND OLD.checkout_id IS DISTINCT FROM NEW.checkout_id) THEN
        PERFORM fn_check_rental_checkout(OLD.checkout_id);
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_rental_checkouts_consistency
    AFTER INSERT OR UPDATE OF total_amount, paid_at, cancelled_at ON rental_checkouts
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION fn_rental_checkout_consistency();

CREATE CONSTRAINT TRIGGER trg_slot_rentals_checkout_consistency
    AFTER INSERT OR DELETE OR UPDATE OF checkout_id, total_amount, paid_at, cancelled_at
    ON slot_rentals
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION fn_rental_checkout_consistency();


-- =====================================================================================
-- §10e. ẢNH CHỤP ĐƠN HÀNG BẤT BIẾN (ADR-0009)
--
-- FR-REV-03 AC2 đòi "tầng ứng dụng VÀ trigger CSDL từ chối cập nhật" revenue_owner. Trigger chặn mọi
-- cột ảnh chụp chụp lúc tạo đơn (FR-ORD-05, FR-ORD-06, NFR-DAT-06), không riêng revenue_owner: đổi
-- amount hay slot_rental_id cũng làm sai đối soát y như vậy. Cột trạng thái (status, paid_at,
-- needs_manual_review…) vẫn cập nhật bình thường.
-- =====================================================================================

CREATE FUNCTION fn_orders_snapshot_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.brand_id              IS DISTINCT FROM OLD.brand_id
       OR NEW.slot_rental_id        IS DISTINCT FROM OLD.slot_rental_id
       OR NEW.revenue_owner         IS DISTINCT FROM OLD.revenue_owner
       OR NEW.machine_id            IS DISTINCT FROM OLD.machine_id
       OR NEW.slot_id               IS DISTINCT FROM OLD.slot_id
       OR NEW.fragrance_product_id  IS DISTINCT FROM OLD.fragrance_product_id
       OR NEW.product_name_snapshot IS DISTINCT FROM OLD.product_name_snapshot
       OR NEW.amount                IS DISTINCT FROM OLD.amount
       OR NEW.currency              IS DISTINCT FROM OLD.currency
       OR NEW.payment_reference     IS DISTINCT FROM OLD.payment_reference
       OR NEW.idempotency_key       IS DISTINCT FROM OLD.idempotency_key
    THEN
        RAISE EXCEPTION 'Đơn hàng %: cột ảnh chụp chỉ ghi một lần lúc tạo đơn (FR-REV-03, NFR-DAT-06)',
            OLD.id
            USING ERRCODE = 'check_violation', CONSTRAINT = 'chk_order_snapshot_immutable';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_orders_snapshot_immutable
    BEFORE UPDATE ON orders
    FOR EACH ROW EXECUTE FUNCTION fn_orders_snapshot_immutable();


-- =====================================================================================
-- §10f. PHIẾU KHIẾU NẠI HOÀN TIỀN (ADR-0012)
--
-- PayOS không dùng API hoàn tiền tự động: khách quét QR sự cố trên kiosk, nhân viên chuyển khoản
-- hoàn tay. refund_claims là chỗ DUY NHẤT được lưu tài khoản ngân hàng của khách (NFR-DAT-04 viết
-- lại): mã hóa tầng ứng dụng, chỉ nhân viên được phân công giải mã, xóa ngay khi phiếu đóng — các
-- CHECK dưới đây biến điều đó thành bất biến CSDL.
-- =====================================================================================

-- Khóa ngoại kép cần UNIQUE (id, brand_id) ở bảng cha (§10b).
ALTER TABLE orders
    ADD CONSTRAINT uq_order_id_brand UNIQUE (id, brand_id);

CREATE TABLE refund_claims (
    id                  uuid                PRIMARY KEY DEFAULT gen_random_uuid(),
    -- NULL khi phiếu MANUAL_FORM chưa được nối đơn (ADR-0052).
    order_id            uuid,
    brand_id            uuid                REFERENCES brands (id),
    status              refund_claim_status NOT NULL DEFAULT 'OPEN',
    refund_order        boolean             NOT NULL,
    amount              numeric(19,4)       NOT NULL,
    currency            char(3)             NOT NULL,
    account_ciphertext  bytea,
    contact_ciphertext  bytea,
    pii_key_version     smallint            NOT NULL,
    consented_at        timestamptz         NOT NULL,
    assigned_to         uuid                REFERENCES users (id),
    assigned_at         timestamptz,
    payout_reference    varchar(100),
    resolution_note     text,
    resolved_by         uuid                REFERENCES users (id),
    created_at          timestamptz         NOT NULL DEFAULT now(),
    updated_at          timestamptz         NOT NULL DEFAULT now(),
    closed_at           timestamptz,
    account_purged_at   timestamptz,
    contact_purged_at   timestamptz,
    public_code         char(10)            NOT NULL,
    locale              varchar(5)          NOT NULL DEFAULT 'vi',
    source              refund_claim_source NOT NULL DEFAULT 'KIOSK_QR',
    reported_machine_id uuid                REFERENCES machines (id),
    reported_incident   refund_claim_incident,
    reported_paid_at    timestamptz,
    reported_amount     numeric(19,4),
    statement_ciphertext bytea,
    contact_digest      bytea,
    linked_by           uuid                REFERENCES users (id),
    linked_at           timestamptz,

    CONSTRAINT uq_refund_claim_order UNIQUE (order_id),
    CONSTRAINT uq_refund_claim_public_code UNIQUE (public_code),
    CONSTRAINT chk_refund_claim_public_code
        CHECK (public_code ~ '^[0-9A-HJKMNP-TV-Z]{10}$'),
    CONSTRAINT chk_refund_claim_locale
        CHECK (locale IN ('vi', 'en')),
    CONSTRAINT fk_refund_claim_order_same_brand
        FOREIGN KEY (order_id, brand_id) REFERENCES orders (id, brand_id),
    CONSTRAINT chk_refund_claim_amount_positive
        CHECK (amount > 0),
    CONSTRAINT chk_refund_claim_open_has_account
        CHECK (status <> 'OPEN' OR account_ciphertext IS NOT NULL),
    CONSTRAINT chk_refund_claim_account_purged_on_close
        CHECK (status = 'OPEN' OR (account_ciphertext IS NULL AND account_purged_at IS NOT NULL)),
    CONSTRAINT chk_refund_claim_contact_purge
        CHECK (contact_purged_at IS NULL OR contact_ciphertext IS NULL),
    CONSTRAINT chk_refund_claim_closed_at
        CHECK ((status = 'OPEN') = (closed_at IS NULL)),
    CONSTRAINT chk_refund_claim_refunded_has_payout
        CHECK (status <> 'REFUNDED' OR payout_reference IS NOT NULL),
    CONSTRAINT chk_refund_claim_rejected_has_note
        CHECK (status <> 'REJECTED' OR resolution_note IS NOT NULL),
    CONSTRAINT chk_refund_claim_assignment
        CHECK ((assigned_to IS NULL) = (assigned_at IS NULL)),
    CONSTRAINT chk_refund_claim_order_has_brand
        CHECK ((order_id IS NULL) = (brand_id IS NULL)),
    CONSTRAINT chk_refund_claim_kiosk_has_order
        CHECK (source <> 'KIOSK_QR' OR order_id IS NOT NULL),
    CONSTRAINT chk_refund_claim_refunded_has_order
        CHECK (status <> 'REFUNDED' OR order_id IS NOT NULL),
    CONSTRAINT chk_refund_claim_manual_report
        CHECK (num_nonnulls(reported_machine_id, reported_incident, reported_paid_at, reported_amount)
               = CASE source WHEN 'MANUAL_FORM' THEN 4 ELSE 0 END),
    CONSTRAINT chk_refund_claim_manual_link
        CHECK (num_nonnulls(linked_by, linked_at)
               = CASE WHEN source = 'MANUAL_FORM' AND order_id IS NOT NULL THEN 2 ELSE 0 END),
    CONSTRAINT chk_refund_claim_statement_purge
        CHECK (contact_purged_at IS NULL OR (statement_ciphertext IS NULL AND contact_digest IS NULL))
);

CREATE INDEX idx_refund_claims_status ON refund_claims (status, created_at);
CREATE INDEX idx_refund_claims_assigned ON refund_claims (assigned_to, status);
CREATE INDEX idx_refund_claims_contact_purge ON refund_claims (closed_at)
    WHERE contact_ciphertext IS NOT NULL;
CREATE INDEX idx_refund_claims_contact_digest ON refund_claims (contact_digest)
    WHERE status = 'OPEN' AND contact_digest IS NOT NULL;

CREATE TRIGGER trg_refund_claims_set_updated_at
    BEFORE UPDATE ON refund_claims
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

COMMENT ON TABLE refund_claims IS
    'Phiếu khiếu nại hoàn tiền thủ công (ADR-0012). Chỗ DUY NHẤT được lưu tài khoản ngân hàng của '
    'khách (NFR-DAT-04): mã hóa tầng ứng dụng, xóa khi phiếu đóng. Không ghi dữ liệu tài khoản vào '
    'audit_logs, log, payment_events hay notifications.';
COMMENT ON COLUMN refund_claims.refund_order IS
    'TRUE: hoàn cả tiền đơn (khách không nhận được lượt xịt) — ghi nhận hoàn thì đơn chuyển REFUNDED. '
    'FALSE: chỉ hoàn tiền chuyển khoản thừa (EXTRA_TRANSFER), trạng thái đơn giữ nguyên.';
COMMENT ON COLUMN refund_claims.amount IS
    'Số tiền phải hoàn: tiền đơn (nếu refund_order) cộng các khoản chuyển thừa, tính lúc tạo phiếu hoặc '
    'lúc nối đơn. Phiếu MANUAL_FORM chưa nối đơn thì là số khách khai (ADR-0052).';
COMMENT ON COLUMN refund_claims.account_ciphertext IS
    'Tài khoản nhận hoàn tiền (mã ngân hàng, số tài khoản, tên chủ tài khoản), AES-256-GCM tầng ứng '
    'dụng. Chỉ Operations Staff được phân công giải mã, sau khi xác thực lại. NULL ngay khi phiếu đóng.';
COMMENT ON COLUMN refund_claims.contact_ciphertext IS
    'Email liên hệ (phiếu trước ADR-0031 có thể là số điện thoại), mã hóa riêng. Giữ thêm '
    'REFUND_CLAIM_CONTACT_RETENTION_DAYS ngày sau khi đóng phiếu rồi job xóa.';
COMMENT ON COLUMN refund_claims.pii_key_version IS
    'Phiên bản khóa đã mã hóa hai khối trên — để xoay khóa mà vẫn đọc được phiếu cũ.';
COMMENT ON COLUMN refund_claims.consented_at IS
    'Thời điểm khách tick đồng ý xử lý dữ liệu cá nhân trên trang khiếu nại.';
COMMENT ON COLUMN refund_claims.payout_reference IS
    'Mã giao dịch chuyển khoản hoàn tiền nhân viên nhập khi ghi nhận đã hoàn. Bắt buộc khi REFUNDED.';
COMMENT ON COLUMN refund_claims.public_code IS
    'Mã khiếu nại khách dùng để tra cứu (ADR-0031): 10 ký tự Crockford Base32 ngẫu nhiên, hiển thị '
    'dạng KN-XXXXX-XXXXX. Không phải dữ liệu cá nhân — không bị xóa khi xóa khối tài khoản hay liên hệ.';
COMMENT ON COLUMN refund_claims.locale IS
    'Ngôn ngữ trang khiếu nại lúc khách gửi — email gửi khách theo ngôn ngữ này (FR-ORD-37).';
COMMENT ON COLUMN refund_claims.source IS
    'KIOSK_QR: khách quét QR sự cố trên máy, phiếu có đơn ngay. MANUAL_FORM: khách điền form không cần '
    'mã (ADR-0052), order_id và brand_id NULL cho tới khi nhân viên nối đơn.';
COMMENT ON COLUMN refund_claims.reported_machine_id IS
    'Máy khách khai trong form không cần mã (ADR-0052).';
COMMENT ON COLUMN refund_claims.reported_incident IS
    'Sự cố khách chọn trong form không cần mã (ADR-0052).';
COMMENT ON COLUMN refund_claims.reported_paid_at IS
    'Thời điểm trả tiền khách khai — dùng để tìm đơn có khả năng khớp (ADR-0052).';
COMMENT ON COLUMN refund_claims.reported_amount IS
    'Số tiền khách khai đã chuyển. Số tiền phải hoàn là amount, lấy theo đơn khi nối (ADR-0052).';
COMMENT ON COLUMN refund_claims.statement_ciphertext IS
    'Phần khách gõ tự do (nội dung chuyển khoản, nước hoa, mô tả), AES-256-GCM tầng ứng dụng vì có thể '
    'chứa họ tên. Xóa cùng lúc với contact_ciphertext (ADR-0052).';
COMMENT ON COLUMN refund_claims.contact_digest IS
    'HMAC của email viết thường — đếm phiếu đang mở của một email mà không cần giải mã. Xóa cùng lúc với '
    'contact_ciphertext (ADR-0052).';
COMMENT ON COLUMN refund_claims.linked_by IS
    'Nhân viên đã đối chiếu và nối phiếu với đơn (ADR-0052).';


-- =====================================================================================
-- §10g. HỢP ĐỒNG, KỲ CHI TRẢ, PHIẾU TRẢ HÀNG (ADR-0013, ADR-0014)
--
-- ADR-0013: thương hiệu tự đăng ký và xác minh email; hợp đồng khung có phiên bản + phụ lục tự sinh
-- cho mỗi phiên thanh toán, lưu bằng chứng đồng ý chỉ thêm mới; kỳ chi trả doanh thu hằng tháng.
-- ADR-0014: phiếu trả hàng khi thương hiệu chủ động không gia hạn.
-- =====================================================================================

-- Xác minh email của tài khoản tự đăng ký (FR-USR-06, 07, ADR-0013, ADR-0040). Một dòng mỗi tài khoản:
-- gửi lại mã thì ghi đè code_hash và code_expires_at. Tài khoản do Super Admin tạo KHÔNG có dòng nào ở đây
-- và không phải xác minh; có dòng mà verified_at NULL thì POST /auth/login và POST /rental-checkouts trả
-- EMAIL_NOT_VERIFIED. Cột token_hash/expires_at chỉ còn giữ NULL cho bản ghi mới (legacy trước ADR-0040).
CREATE TABLE email_verifications (
    id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id              uuid        NOT NULL REFERENCES users (id),
    email                citext      NOT NULL,
    token_hash           char(64),
    expires_at           timestamptz,
    verified_at          timestamptz,
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now(),
    code_hash            char(64),
    code_expires_at      timestamptz,
    code_failed_attempts smallint    NOT NULL DEFAULT 0,
    last_sent_at         timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT uq_email_verification_user UNIQUE (user_id),
    CONSTRAINT uq_email_verification_token UNIQUE (token_hash),
    CONSTRAINT chk_email_verification_expiry CHECK (expires_at IS NULL OR expires_at > created_at),
    CONSTRAINT chk_email_verification_code CHECK ((code_hash IS NULL) = (code_expires_at IS NULL)),
    CONSTRAINT chk_email_verification_code_attempts CHECK (code_failed_attempts >= 0)
);

COMMENT ON TABLE email_verifications IS
    'Xác minh email của tài khoản Brand Admin tự đăng ký (FR-USR-07, ADR-0013, ADR-0040). Không có dòng = tài '
    'khoản do Super Admin tạo, không cần xác minh. Có dòng, verified_at NULL = chưa xác minh.';
COMMENT ON COLUMN email_verifications.token_hash IS
    'SHA-256 (hex) của token liên kết cũ (legacy trước ADR-0040). NULL với bản ghi chỉ dùng mã 6 số.';
COMMENT ON COLUMN email_verifications.expires_at IS
    'Thời điểm hết hạn của token liên kết cũ (legacy trước ADR-0040). NULL với bản ghi chỉ dùng mã 6 số.';
COMMENT ON COLUMN email_verifications.email IS
    'Địa chỉ đã gửi mã — đổi email thì phải xác minh lại địa chỉ mới.';
COMMENT ON COLUMN email_verifications.code_hash IS
    'SHA-256 (hex) của `${id}:${code}` cho mã 6 số gửi qua email (ADR-0040). NULL = không có mã hiệu lực.';
COMMENT ON COLUMN email_verifications.code_expires_at IS
    'Thời điểm hết hạn của mã 6 số (EMAIL_VERIFICATION_CODE_TTL_MIN phút). NULL cùng lúc với code_hash.';
COMMENT ON COLUMN email_verifications.code_failed_attempts IS
    'Số lần nhập sai mã 6 số liên tiếp; đạt EMAIL_VERIFICATION_CODE_MAX_ATTEMPTS thì hủy mã (code_hash = NULL).';
COMMENT ON COLUMN email_verifications.last_sent_at IS
    'Thời điểm gửi mã xác minh gần nhất — dùng kiểm tra cooldown EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC.';

-- ADR-0030: mã đặt lại mật khẩu qua email (FR-AUTH-13).
CREATE TABLE password_reset_tokens (
    id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash char(64)    NOT NULL,
    expires_at timestamptz NOT NULL,
    used_at    timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT uq_password_reset_user UNIQUE (user_id),
    CONSTRAINT uq_password_reset_token UNIQUE (token_hash),
    CONSTRAINT chk_password_reset_expiry CHECK (expires_at > created_at)
);

COMMENT ON TABLE password_reset_tokens IS
    'Mã đặt lại mật khẩu gửi qua email (FR-AUTH-13, ADR-0030). Mỗi tài khoản một dòng: yêu cầu mới '
    'thay mã cũ. used_at khác NULL = mã đã dùng.';
COMMENT ON COLUMN password_reset_tokens.token_hash IS
    'SHA-256 (hex) của mã gửi trong email. Không lưu mã gốc (NFR-SEC-05).';

-- Hợp đồng khung có phiên bản (FR-SLT-48).
CREATE TABLE agreement_versions (
    id           uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    version      varchar(20)  NOT NULL,
    title        varchar(200) NOT NULL,
    content      text         NOT NULL,
    content_hash char(64)     NOT NULL,
    is_current   boolean      NOT NULL DEFAULT false,
    published_at timestamptz,
    created_by   uuid         NOT NULL REFERENCES users (id),
    created_at   timestamptz  NOT NULL DEFAULT now(),
    updated_at   timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT uq_agreement_version UNIQUE (version),
    CONSTRAINT chk_agreement_current_published
        CHECK (NOT is_current OR published_at IS NOT NULL)
);

-- Mỗi thời điểm đúng một phiên bản hiện hành (FR-SLT-48).
CREATE UNIQUE INDEX uq_agreement_version_current ON agreement_versions (is_current)
    WHERE is_current;

-- Đã công bố thì nội dung đứng yên: thương hiệu đồng ý trên mã băm của chính nội dung này (FR-SLT-49).
CREATE FUNCTION fn_agreement_versions_published_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.published_at IS NOT NULL
       AND (NEW.version      IS DISTINCT FROM OLD.version
            OR NEW.title        IS DISTINCT FROM OLD.title
            OR NEW.content      IS DISTINCT FROM OLD.content
            OR NEW.content_hash IS DISTINCT FROM OLD.content_hash
            OR NEW.published_at IS DISTINCT FROM OLD.published_at)
    THEN
        RAISE EXCEPTION 'Hợp đồng khung % đã công bố, không sửa nội dung được (FR-SLT-48, ADR-0013)',
            OLD.version
            USING ERRCODE = 'check_violation', CONSTRAINT = 'chk_agreement_published_immutable';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_agreement_versions_published_immutable
    BEFORE UPDATE ON agreement_versions
    FOR EACH ROW EXECUTE FUNCTION fn_agreement_versions_published_immutable();

COMMENT ON TABLE agreement_versions IS
    'Hợp đồng khung do nền tảng soạn, giống nhau cho mọi thương hiệu (ADR-0013). Bản nháp sửa được; '
    'đã công bố (published_at) thì nội dung bất biến. Đổi điều khoản = công bố phiên bản mới.';
COMMENT ON COLUMN agreement_versions.content_hash IS
    'SHA-256 (hex) của content — thứ được lưu lại trong agreement_acceptances làm bằng chứng.';

-- Bằng chứng đồng ý (FR-SLT-49, 50). CHỈ THÊM MỚI, như audit_logs — REVOKE ở §11.
CREATE TABLE agreement_acceptances (
    id                   uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id             uuid           NOT NULL REFERENCES brands (id),
    accepted_by          uuid           NOT NULL REFERENCES users (id),
    kind                 agreement_kind NOT NULL,
    agreement_version_id uuid           NOT NULL REFERENCES agreement_versions (id),
    rental_checkout_id   uuid,
    content_hash         char(64)       NOT NULL,
    ip_address           inet           NOT NULL,
    user_agent           text,
    accepted_at          timestamptz    NOT NULL DEFAULT now(),

    CONSTRAINT chk_acceptance_annex_has_checkout
        CHECK ((kind = 'ANNEX') = (rental_checkout_id IS NOT NULL)),
    CONSTRAINT fk_acceptance_checkout_same_brand
        FOREIGN KEY (rental_checkout_id, brand_id) REFERENCES rental_checkouts (id, brand_id)
);

-- Một thương hiệu đồng ý mỗi phiên bản hợp đồng khung một lần; mỗi phiên thanh toán một phụ lục.
CREATE UNIQUE INDEX uq_acceptance_framework ON agreement_acceptances (brand_id, agreement_version_id)
    WHERE kind = 'FRAMEWORK';
CREATE UNIQUE INDEX uq_acceptance_annex ON agreement_acceptances (rental_checkout_id)
    WHERE kind = 'ANNEX';

CREATE FUNCTION fn_agreement_acceptances_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'agreement_acceptances chỉ cho phép thêm mới (FR-SLT-49, ADR-0013); % bị từ chối',
        TG_OP;
END;
$$;

CREATE TRIGGER trg_agreement_acceptances_append_only
    BEFORE UPDATE OR DELETE ON agreement_acceptances
    FOR EACH ROW EXECUTE FUNCTION fn_agreement_acceptances_append_only();

COMMENT ON TABLE agreement_acceptances IS
    'Bằng chứng thương hiệu đồng ý hợp đồng khung (FRAMEWORK) hoặc phụ lục của một phiên thanh toán '
    '(ANNEX) — ADR-0013. Chỉ thêm mới: trigger và REVOKE như audit_logs.';
COMMENT ON COLUMN agreement_acceptances.agreement_version_id IS
    'FRAMEWORK: phiên bản được đồng ý. ANNEX: phiên bản hợp đồng khung mà phụ lục thuộc về '
    '(= rental_checkouts.agreement_version_id).';
COMMENT ON COLUMN agreement_acceptances.content_hash IS
    'SHA-256 (hex) của đúng văn bản người dùng đã thấy: nội dung hợp đồng khung, hoặc phụ lục sinh '
    'từ ảnh chụp giá của các hóa đơn trong phiên (FR-SLT-50).';

ALTER TABLE rental_checkouts
    ADD CONSTRAINT rental_checkouts_agreement_version_id_fkey
    FOREIGN KEY (agreement_version_id) REFERENCES agreement_versions (id);

-- Kỳ chi trả doanh thu hằng tháng (FR-SLT-52 ÷ 54).
CREATE TABLE brand_payouts (
    id                  uuid                PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id            uuid                NOT NULL REFERENCES brands (id),
    period_month        date                NOT NULL,
    status              brand_payout_status NOT NULL DEFAULT 'DRAFT',
    currency            char(3)             NOT NULL DEFAULT 'VND',
    order_count         int                 NOT NULL DEFAULT 0,
    amount              numeric(19,4)       NOT NULL DEFAULT 0,
    confirmed_at        timestamptz,
    paid_at             timestamptz,
    paid_by             uuid                REFERENCES users (id),
    transfer_reference  varchar(100),
    dispute_note        text,
    disputed_at         timestamptz,
    disputed_by         uuid                REFERENCES users (id),
    dispute_response    text,
    dispute_resolved_at timestamptz,
    dispute_resolved_by uuid                REFERENCES users (id),
    created_at          timestamptz         NOT NULL DEFAULT now(),
    updated_at          timestamptz         NOT NULL DEFAULT now(),
    -- ADR-0037 mục 4: số thực nhận = amount - grace_fee_amount.
    grace_fee_amount    numeric(19,4)       NOT NULL DEFAULT 0,

    CONSTRAINT uq_brand_payout_brand UNIQUE (id, brand_id),
    CONSTRAINT chk_payout_grace_fee_amount
        CHECK (grace_fee_amount >= 0 AND grace_fee_amount <= amount),
    CONSTRAINT uq_brand_payout_period UNIQUE (brand_id, period_month),
    CONSTRAINT chk_payout_period_first_day
        CHECK (extract(day FROM period_month) = 1),
    CONSTRAINT chk_payout_amounts_nonnegative
        CHECK (amount >= 0 AND order_count >= 0),
    CONSTRAINT chk_payout_confirmed_at
        CHECK ((status = 'DRAFT') = (confirmed_at IS NULL)),
    CONSTRAINT chk_payout_paid
        CHECK ((status = 'PAID') = (paid_at IS NOT NULL)
               AND (status <> 'PAID' OR (paid_by IS NOT NULL AND transfer_reference IS NOT NULL))),
    CONSTRAINT chk_payout_dispute_fields
        CHECK (num_nulls(dispute_note, disputed_at, disputed_by) IN (0, 3)
               AND num_nulls(dispute_response, dispute_resolved_at, dispute_resolved_by) IN (0, 3)),
    CONSTRAINT chk_payout_dispute_on_confirmed
        CHECK (disputed_at IS NULL OR status <> 'DRAFT'),
    CONSTRAINT chk_payout_dispute_resolution_after_dispute
        CHECK (dispute_resolved_at IS NULL OR disputed_at IS NOT NULL),
    -- FR-SLT-54: khiếu nại chưa được trả lời thì không chuyển PAID.
    CONSTRAINT chk_payout_paid_dispute_resolved
        CHECK (status <> 'PAID' OR disputed_at IS NULL OR dispute_resolved_at IS NOT NULL)
);

CREATE INDEX idx_brand_payouts_status ON brand_payouts (status, period_month);

COMMENT ON TABLE brand_payouts IS
    'Kỳ chi trả doanh thu lượt xịt hằng tháng cho một thương hiệu (ADR-0013): DRAFT → CONFIRMED → '
    'PAID. Tính đơn revenue_owner = BRAND ở DISPENSED hoặc FORFEITED; không trừ phí cổng hay khoản đã '
    'hoàn cho khách (FR-SLT-18).';
COMMENT ON COLUMN brand_payouts.period_month IS
    'Ngày đầu tháng dương lịch của kỳ, theo giờ Việt Nam (Asia/Ho_Chi_Minh).';
COMMENT ON COLUMN brand_payouts.amount IS
    'Doanh thu trước khi trừ phí ân hạn; số thực nhận = amount - grace_fee_amount (ADR-0037). DRAFT: số '
    'cộng dồn tạm, tính lại mỗi lần cập nhật. Từ CONFIRMED trở đi: số đã khóa, không đổi.';
COMMENT ON COLUMN brand_payouts.grace_fee_amount IS
    'Phí ân hạn đã trừ, bằng tổng brand_payout_grace_fees của kỳ. Ghi lúc chốt; kỳ DRAFT luôn 0.';
COMMENT ON COLUMN brand_payouts.transfer_reference IS
    'Mã giao dịch chuyển khoản Super Admin nhập khi chuyển PAID, sau khi xác thực lại (FR-SLT-53).';
COMMENT ON COLUMN brand_payouts.dispute_note IS
    'Khiếu nại số liệu của Brand Admin trên kỳ CONFIRMED (FR-SLT-54) — mỗi kỳ một khiếu nại.';

-- SLT sở hữu: mỗi khoảng 24 giờ trong ân hạn là một dòng.
CREATE TABLE rental_grace_fees (
    id             uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    slot_rental_id uuid          NOT NULL,
    brand_id       uuid          NOT NULL,
    period_start   timestamptz   NOT NULL,
    amount         numeric(19,4) NOT NULL,
    renewal_checkout_id uuid,
    renewal_amount numeric(19,4) NOT NULL DEFAULT 0,
    waived_at      timestamptz,
    waived_reason  varchar(30),
    created_at     timestamptz   NOT NULL DEFAULT now(),

    CONSTRAINT uq_rental_grace_fee_period UNIQUE (slot_rental_id, period_start),
    CONSTRAINT uq_rental_grace_fee_brand UNIQUE (id, brand_id),
    CONSTRAINT fk_rental_grace_fee_rental_brand
        FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals (id, brand_id),
    CONSTRAINT chk_rental_grace_fee_amount CHECK (amount >= 0),
    CONSTRAINT ck_grace_fee_renewal_amount CHECK (
      renewal_amount >= 0 AND renewal_amount <= amount AND
      ((renewal_checkout_id IS NULL AND renewal_amount = 0) OR (renewal_checkout_id IS NOT NULL AND renewal_amount > 0))
    ),
    CONSTRAINT chk_rental_grace_fee_waived_reason
        CHECK (waived_reason IN ('SUSPENDED', 'COMPENSATED', 'LIQUIDATED')),
    CONSTRAINT chk_rental_grace_fee_waived
        CHECK ((waived_at IS NULL) = (waived_reason IS NULL))
);

CREATE INDEX idx_rental_grace_fees_open
    ON rental_grace_fees (brand_id, period_start) WHERE waived_at IS NULL;
ALTER TABLE rental_grace_fees ADD CONSTRAINT fk_grace_fee_checkout_brand
  FOREIGN KEY (renewal_checkout_id, brand_id) REFERENCES rental_checkouts (id, brand_id);
CREATE INDEX idx_grace_fee_renewal_checkout ON rental_grace_fees (renewal_checkout_id) WHERE renewal_checkout_id IS NOT NULL;
COMMENT ON COLUMN rental_grace_fees.renewal_checkout_id IS 'ADR-0058: phiên gia hạn giữ phần phí chưa thu; paid_at của phiên xác định đã thu. Phiên hết hạn/hủy giải phóng phần giữ.';
COMMENT ON COLUMN rental_grace_fees.renewal_amount IS 'ADR-0058: phí thu qua gia hạn, không trừ lại vào chi trả. Có thể nhỏ hơn amount vì đã trừ một phần qua chi trả.';

COMMENT ON TABLE rental_grace_fees IS
    'Sổ phí lưu kho ân hạn (FR-EXP-10, ADR-0037): mỗi khoảng 24 giờ tính từ ends_at là một dòng, ghi khi '
    'khoảng bắt đầu và trước grace_ends_at. Dư nợ = amount trừ tổng đã phân bổ ở brand_payout_grace_fees và renewal_amount khi checkout đã trả; '
    'khoản đã miễn có dư nợ 0.';
COMMENT ON COLUMN rental_grace_fees.waived_reason IS
    'SUSPENDED: khoảng bắt đầu lúc thương hiệu bị giữ. COMPENSATED: được bù ngày thuê. LIQUIDATED: còn dư '
    'sau khi chốt tháng hết ân hạn của hóa đơn đã thanh lý.';

-- REV sở hữu.
CREATE TABLE brand_payout_grace_fees (
    payout_id           uuid          NOT NULL,
    rental_grace_fee_id uuid          NOT NULL,
    brand_id            uuid          NOT NULL,
    amount              numeric(19,4) NOT NULL,

    PRIMARY KEY (payout_id, rental_grace_fee_id),
    CONSTRAINT fk_payout_grace_fee_payout_brand
        FOREIGN KEY (payout_id, brand_id) REFERENCES brand_payouts (id, brand_id),
    CONSTRAINT fk_payout_grace_fee_fee_brand
        FOREIGN KEY (rental_grace_fee_id, brand_id) REFERENCES rental_grace_fees (id, brand_id),
    CONSTRAINT chk_payout_grace_fee_amount_positive CHECK (amount > 0)
);

CREATE INDEX idx_payout_grace_fees_fee ON brand_payout_grace_fees (rental_grace_fee_id);

COMMENT ON TABLE brand_payout_grace_fees IS
    'Phần phí ân hạn đã trừ vào từng kỳ chi trả (FR-REV-08). Chỉ REV ghi, lúc chốt kỳ. Một khoản phí có '
    'thể chia cho nhiều kỳ; tổng không vượt khoản phí.';

-- SLT sở hữu; chỉ đọc lịch sử trạng thái của MCH.
CREATE TABLE machine_outages (
    id            uuid                  PRIMARY KEY DEFAULT gen_random_uuid(),
    machine_id    uuid                  NOT NULL REFERENCES machines (id),
    started_at    timestamptz           NOT NULL,
    ended_at      timestamptz,
    status        machine_outage_status NOT NULL DEFAULT 'PENDING',
    decided_by    uuid                  REFERENCES users (id),
    decided_at    timestamptz,
    decision_note text,
    created_at    timestamptz           NOT NULL DEFAULT now(),
    updated_at    timestamptz           NOT NULL DEFAULT now(),

    CONSTRAINT uq_machine_outage_start UNIQUE (machine_id, started_at),
    CONSTRAINT chk_outage_ended_after_start CHECK (ended_at IS NULL OR ended_at > started_at),
    CONSTRAINT chk_outage_decision
        CHECK ((status = 'PENDING') = (decided_at IS NULL)
               AND (decided_at IS NULL) = (decided_by IS NULL)),
    -- Chỉ quyết định khi máy đã bán lại, hoặc bị gỡ.
    CONSTRAINT chk_outage_decided_after_end CHECK (status = 'PENDING' OR ended_at IS NOT NULL),
    CONSTRAINT chk_outage_reject_reason
        CHECK (status <> 'REJECTED' OR coalesce(btrim(decision_note), '') <> '')
);

CREATE UNIQUE INDEX uq_machine_outage_ongoing ON machine_outages (machine_id)
    WHERE ended_at IS NULL;
CREATE INDEX idx_machine_outages_status ON machine_outages (status, started_at);

CREATE TRIGGER trg_machine_outages_set_updated_at
    BEFORE UPDATE ON machine_outages
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

COMMENT ON TABLE machine_outages IS
    'Một lần máy ngừng bán dài hơn OUTAGE_COMPENSATION_MIN_HOURS (FR-SLT-57). Ngừng bán là kết nối khác '
    'ONLINE hoặc chế độ khác NORMAL; các nguyên nhân nối tiếp hoặc chồng nhau là một lần. Không gồm đoạn '
    'đang làm phiếu PERIODIC_INSPECTION.';
COMMENT ON COLUMN machine_outages.ended_at IS
    'NULL khi máy còn ngừng bán.';

CREATE TABLE rental_extensions (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    outage_id        uuid        NOT NULL REFERENCES machine_outages (id),
    slot_rental_id   uuid        NOT NULL,
    brand_id         uuid        NOT NULL,
    days             int         NOT NULL,
    previous_ends_at timestamptz NOT NULL,
    new_ends_at      timestamptz NOT NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT uq_rental_extension_outage UNIQUE (outage_id, slot_rental_id),
    CONSTRAINT fk_rental_extension_rental_brand
        FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals (id, brand_id),
    CONSTRAINT chk_rental_extension_days CHECK (days > 0),
    CONSTRAINT chk_rental_extension_later CHECK (new_ends_at > previous_ends_at)
);

CREATE INDEX idx_rental_extensions_rental ON rental_extensions (slot_rental_id);

COMMENT ON TABLE rental_extensions IS
    'Ngày bù đã cộng cho từng hóa đơn khi duyệt một lần ngừng bán (FR-SLT-58). Chỉ thêm mới.';

-- SLT sở hữu: một hóa đơn bị ảnh hưởng khi gỡ máy.
CREATE TABLE rental_relocations (
    id               uuid                     PRIMARY KEY DEFAULT gen_random_uuid(),
    slot_rental_id   uuid                     NOT NULL,
    brand_id         uuid                     NOT NULL,
    machine_id       uuid                     NOT NULL REFERENCES machines (id),
    from_slot_id     uuid                     NOT NULL REFERENCES machine_slots (id),
    status           rental_relocation_status NOT NULL DEFAULT 'PENDING',
    notified_at      timestamptz              NOT NULL,
    notified_by      uuid                     NOT NULL REFERENCES users (id),
    respond_by       timestamptz              NOT NULL,
    remaining_days   int                      NOT NULL,
    remaining_value  numeric(19,4)            NOT NULL,
    to_slot_id       uuid                     REFERENCES machine_slots (id),
    return_method    bottle_return_method,
    shipping_address text,
    decided_at       timestamptz,
    decided_by       uuid                     REFERENCES users (id),
    resumed_at       timestamptz,
    superseded_at    timestamptz,
    refund_reference varchar(100),
    refunded_by      uuid                     REFERENCES users (id),
    refunded_at      timestamptz,
    created_at       timestamptz              NOT NULL DEFAULT now(),
    updated_at       timestamptz              NOT NULL DEFAULT now(),

    CONSTRAINT fk_relocation_rental_brand
        FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals (id, brand_id),
    CONSTRAINT chk_relocation_remaining
        CHECK (remaining_days >= 0 AND remaining_value >= 0),
    CONSTRAINT chk_relocation_respond_by CHECK (respond_by > notified_at),
    CONSTRAINT chk_relocation_decided
        CHECK ((status = 'PENDING') = (decided_at IS NULL)
               AND (decided_by IS NULL OR decided_at IS NOT NULL)),
    CONSTRAINT chk_relocation_target
        CHECK ((status = 'RELOCATED') = (to_slot_id IS NOT NULL)),
    CONSTRAINT chk_relocation_return
        CHECK ((status IN ('REFUND_PENDING', 'REFUNDED')) = (return_method IS NOT NULL)
               AND (return_method IS DISTINCT FROM 'SHIP_TO_BRAND'
                    OR coalesce(btrim(shipping_address), '') <> '')),
    CONSTRAINT chk_relocation_resumed
        CHECK ((resumed_at IS NULL AND superseded_at IS NULL)
               OR (status = 'RELOCATED' AND num_nonnulls(resumed_at, superseded_at) = 1)),
    CONSTRAINT chk_relocation_refunded
        CHECK ((status = 'REFUNDED') = (refunded_at IS NOT NULL)
               AND num_nulls(refund_reference, refunded_by, refunded_at) IN (0, 3))
);

CREATE UNIQUE INDEX uq_rental_relocation_active ON rental_relocations (slot_rental_id)
    WHERE status = 'PENDING'
       OR (status = 'RELOCATED' AND resumed_at IS NULL AND superseded_at IS NULL);
CREATE INDEX idx_rental_relocations_rental ON rental_relocations (slot_rental_id, decided_at);
CREATE INDEX idx_rental_relocations_brand ON rental_relocations (brand_id, status);
CREATE INDEX idx_rental_relocations_due ON rental_relocations (respond_by)
    WHERE status = 'PENDING';

CREATE TRIGGER trg_rental_relocations_set_updated_at
    BEFORE UPDATE ON rental_relocations
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

COMMENT ON TABLE rental_relocations IS
    'Lựa chọn của thương hiệu khi nền tảng gỡ máy giữa kỳ thuê (FR-SLT-59 ÷ 61). Hóa đơn gia hạn DRAFT đi '
    'cùng hóa đơn trước nó nên không có bản ghi riêng.';
COMMENT ON COLUMN rental_relocations.remaining_days IS
    'Số ngày thuê còn lại, chụp lúc báo gỡ. Không sửa.';
COMMENT ON COLUMN rental_relocations.remaining_value IS
    'Số tiền hoàn nếu không chuyển slot, chụp lúc báo gỡ và gồm cả hóa đơn gia hạn đã trả. Không sửa.';
COMMENT ON COLUMN rental_relocations.decided_by IS
    'NULL khi hệ thống tự chọn hoàn tiền vì quá hạn trả lời.';
COMMENT ON COLUMN rental_relocations.resumed_at IS
    'Lúc kỳ thuê chạy tiếp ở slot mới: lắp chai đầu tiên, hoặc quá RENTAL_MAX_STOCKING_DAYS từ lúc chọn.';
COMMENT ON COLUMN rental_relocations.superseded_at IS
    'Máy mới cũng bị gỡ trước khi kỳ thuê chạy tiếp; lần chuyển sau thay lần này.';

-- Phiếu trả hàng (FR-EXP-26 ÷ 28). Một hóa đơn tối đa một phiếu.
CREATE TABLE bottle_returns (
    id               uuid                 PRIMARY KEY DEFAULT gen_random_uuid(),
    slot_rental_id   uuid                 NOT NULL,
    brand_id         uuid                 NOT NULL REFERENCES brands (id),
    return_method    bottle_return_method NOT NULL,
    shipping_address text,
    ready_at         timestamptz          NOT NULL,
    pickup_deadline  timestamptz          NOT NULL,
    reminder_sent_at timestamptz,
    handed_over_at   timestamptz,
    handed_over_by   uuid                 REFERENCES users (id),
    recipient_name   varchar(200),
    tracking_number  varchar(100),
    forfeited_at     timestamptz,
    created_by       uuid                 NOT NULL REFERENCES users (id),
    created_at       timestamptz          NOT NULL DEFAULT now(),
    updated_at       timestamptz          NOT NULL DEFAULT now(),

    CONSTRAINT uq_bottle_return_rental UNIQUE (slot_rental_id),
    CONSTRAINT uq_bottle_return_id_brand UNIQUE (id, brand_id),
    CONSTRAINT fk_bottle_return_rental_same_brand
        FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals (id, brand_id),
    CONSTRAINT chk_bottle_return_deadline
        CHECK (pickup_deadline > ready_at),
    CONSTRAINT chk_bottle_return_ship_address
        CHECK (return_method <> 'SHIP_TO_BRAND' OR shipping_address IS NOT NULL),
    CONSTRAINT chk_bottle_return_handover_fields
        CHECK (num_nulls(handed_over_at, handed_over_by, recipient_name) IN (0, 3)),
    CONSTRAINT chk_bottle_return_shipped_has_tracking
        CHECK (return_method <> 'SHIP_TO_BRAND' OR handed_over_at IS NULL
               OR tracking_number IS NOT NULL),
    CONSTRAINT chk_bottle_return_closed_once
        CHECK (handed_over_at IS NULL OR forfeited_at IS NULL),

    -- ADR-0037 mục 8: ảnh đóng gói và xác nhận đã nhận hàng gửi trả.
    packing_photos   jsonb                NOT NULL DEFAULT '[]',
    received_at      timestamptz,
    received_by      uuid                 REFERENCES users (id),
    CONSTRAINT chk_bottle_return_packing_photos
        CHECK (jsonb_typeof(packing_photos) = 'array'),
    CONSTRAINT chk_bottle_return_received
        CHECK ((received_by IS NULL OR received_at IS NOT NULL)
               AND (received_at IS NULL
                    OR (return_method = 'SHIP_TO_BRAND' AND handed_over_at IS NOT NULL
                        AND received_at >= handed_over_at)))
);

-- Job quá hạn nhận hàng (FR-EXP-28) quét đúng tập này.
CREATE INDEX idx_bottle_returns_pending ON bottle_returns (pickup_deadline)
    WHERE handed_over_at IS NULL AND forfeited_at IS NULL;
CREATE INDEX idx_bottle_returns_brand ON bottle_returns (brand_id, created_at);
-- Job tự xác nhận đã nhận quét đúng tập này. Phiếu không có ảnh là phiếu bàn giao trước ADR-0037.
CREATE INDEX idx_bottle_returns_in_transit ON bottle_returns (handed_over_at)
    WHERE return_method = 'SHIP_TO_BRAND' AND handed_over_at IS NOT NULL
      AND received_at IS NULL AND packing_photos <> '[]'::jsonb;

COMMENT ON COLUMN bottle_returns.packing_photos IS
    'Mảng khóa ảnh đóng gói trong MEDIA_STORAGE (FR-EXP-29). Phiếu SHIP_TO_BRAND phải có ít nhất một ảnh '
    'trước khi bàn giao; sau bàn giao không sửa.';
COMMENT ON COLUMN bottle_returns.received_at IS
    'Lúc thương hiệu nhận được hàng gửi trả (FR-EXP-30). Không xác nhận thì bằng handed_over_at + '
    'RETURN_AUTO_RECEIVE_DAYS và received_by NULL.';
COMMENT ON TABLE bottle_returns IS
    'Phiếu trả hàng khi thương hiệu chủ động không gia hạn (ADR-0014). Lập lúc Inventory Staff tháo '
    'chai (FR-EXP-26); đóng bằng bàn giao (FR-EXP-27) hoặc quá hạn nhận → chuyển sở hữu về nền tảng '
    'như thanh lý (FR-EXP-28). Chai trên phiếu trỏ về đây qua bottles.bottle_return_id.';
COMMENT ON COLUMN bottle_returns.pickup_deadline IS
    'ready_at + RETURN_PICKUP_MAX_DAYS. Báo trước cho Brand Admin 3 ngày (reminder_sent_at).';
COMMENT ON COLUMN bottle_returns.shipping_address IS
    'Địa chỉ gửi hàng khi SHIP_TO_BRAND — ảnh chụp lúc lập phiếu; phí vận chuyển thu ngoài hệ thống.';
COMMENT ON COLUMN bottle_returns.forfeited_at IS
    'Quá hạn nhận hàng: mọi chai trên phiếu chuyển owner = PLATFORM, status LIQUIDATED (FR-EXP-28).';

ALTER TABLE bottles
    ADD CONSTRAINT fk_bottle_return_same_brand
    FOREIGN KEY (bottle_return_id, brand_id) REFERENCES bottle_returns (id, brand_id);

CREATE INDEX idx_bottles_return ON bottles (bottle_return_id)
    WHERE bottle_return_id IS NOT NULL;

-- EXP sở hữu.
CREATE TABLE bottle_return_damage_reports (
    id               uuid                        PRIMARY KEY DEFAULT gen_random_uuid(),
    bottle_return_id uuid                        NOT NULL,
    bottle_id        uuid                        NOT NULL,
    brand_id         uuid                        NOT NULL,
    description      text                        NOT NULL,
    evidence_url     varchar(2048)               NOT NULL,
    status           return_damage_report_status NOT NULL DEFAULT 'PENDING',
    decided_by       uuid                        REFERENCES users (id),
    decided_at       timestamptz,
    decision_note    text,
    created_by       uuid                        NOT NULL REFERENCES users (id),
    created_at       timestamptz                 NOT NULL DEFAULT now(),

    CONSTRAINT uq_return_damage_report_bottle UNIQUE (bottle_id),
    CONSTRAINT fk_damage_report_return_brand
        FOREIGN KEY (bottle_return_id, brand_id) REFERENCES bottle_returns (id, brand_id),
    CONSTRAINT fk_damage_report_bottle_brand
        FOREIGN KEY (bottle_id, brand_id) REFERENCES bottles (id, brand_id),
    CONSTRAINT chk_damage_report_description CHECK (btrim(description) <> ''),
    CONSTRAINT chk_damage_report_evidence_https CHECK (evidence_url LIKE 'https://%'),
    CONSTRAINT chk_damage_report_decision
        CHECK ((status = 'PENDING') = (decided_at IS NULL)
               AND (decided_at IS NULL) = (decided_by IS NULL)),
    CONSTRAINT chk_damage_report_reject_reason
        CHECK (status <> 'REJECTED' OR coalesce(btrim(decision_note), '') <> '')
);

CREATE INDEX idx_return_damage_reports_return ON bottle_return_damage_reports (bottle_return_id);
CREATE INDEX idx_return_damage_reports_pending ON bottle_return_damage_reports (created_at)
    WHERE status = 'PENDING';

COMMENT ON TABLE bottle_return_damage_reports IS
    'Thương hiệu báo chai hỏng khi vận chuyển trả hàng (FR-EXP-31). Mỗi chai chỉ báo một lần. Duyệt thì '
    'chai sang DAMAGED và tính bồi thường trong cùng transaction.';
COMMENT ON COLUMN bottle_return_damage_reports.evidence_url IS
    'Link https do thương hiệu cung cấp. Máy chủ không tải link này (tránh SSRF).';

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['email_verifications', 'agreement_versions', 'brand_payouts', 'bottle_returns']
    LOOP
        EXECUTE format(
            'CREATE TRIGGER trg_%1$s_set_updated_at
                 BEFORE UPDATE ON %1$I
                 FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at()', t
        );
    END LOOP;
END;
$$;


-- =====================================================================================
-- §10h. BẰNG CHỨNG CAMERA AN NINH (ADR-0032)
--
-- Camera ghi độc lập với máy; hệ thống chỉ chỉ ra khung giờ, nhận đoạn trích do người tải lên và cho
-- đúng người xem. Module EVD sở hữu camera_evidence và footage_requests.
-- =====================================================================================

-- Khóa ngoại kép của footage_requests cần UNIQUE (id, brand_id) ở bảng cha (§10b).
ALTER TABLE refill_sessions
    ADD CONSTRAINT uq_refill_session_id_brand UNIQUE (id, brand_id);

CREATE TABLE camera_evidence (
    id                 uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    refund_claim_id    uuid          REFERENCES refund_claims (id),
    refill_session_id  uuid          REFERENCES refill_sessions (id),
    kind               evidence_kind NOT NULL,
    storage_key        text,
    content_type       varchar(50)   NOT NULL,
    size_bytes         integer       NOT NULL,
    sha256             char(64)      NOT NULL,
    camera_label       varchar(100)  NOT NULL,
    recorded_from      timestamptz   NOT NULL,
    recorded_to        timestamptz   NOT NULL,
    clock_offset_sec   integer       NOT NULL DEFAULT 0,
    note               text,
    uploaded_by        uuid          NOT NULL REFERENCES users (id),
    uploaded_at        timestamptz   NOT NULL DEFAULT now(),
    removed_by         uuid          REFERENCES users (id),
    removed_at         timestamptz,
    removed_reason     text,
    purged_at          timestamptz,

    CONSTRAINT chk_evidence_one_target
        CHECK (num_nonnulls(refund_claim_id, refill_session_id) = 1),
    CONSTRAINT chk_evidence_recorded_range
        CHECK (recorded_to > recorded_from),
    CONSTRAINT chk_evidence_size_positive
        CHECK (size_bytes > 0),
    CONSTRAINT chk_evidence_sha256
        CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    CONSTRAINT chk_evidence_removed
        CHECK ((removed_by IS NULL) = (removed_at IS NULL)
               AND (removed_by IS NULL) = (removed_reason IS NULL)),
    CONSTRAINT chk_evidence_file_present
        CHECK ((storage_key IS NULL) = (purged_at IS NOT NULL OR removed_by IS NOT NULL))
);

CREATE INDEX idx_evidence_claim ON camera_evidence (refund_claim_id)
    WHERE refund_claim_id IS NOT NULL;
CREATE INDEX idx_evidence_refill ON camera_evidence (refill_session_id)
    WHERE refill_session_id IS NOT NULL;
CREATE INDEX idx_evidence_stored ON camera_evidence (uploaded_at)
    WHERE storage_key IS NOT NULL;

COMMENT ON TABLE camera_evidence IS
    'Đoạn video hoặc ảnh trích từ camera an ninh độc lập với máy, gắn vào phiếu khiếu nại hoặc phiếu nạp '
    '(ADR-0032). Tệp nằm ở kho riêng tư, chỉ đọc qua đường dẫn ký có hạn. Xóa tệp thì giữ dòng: ai tải, lúc '
    'nào, SHA-256, purged_at.';
COMMENT ON COLUMN camera_evidence.storage_key IS
    'Khóa đối tượng ở kho riêng tư. NULL khi tệp đã bị gỡ (removed_*) hoặc job xóa theo hạn (purged_at).';
COMMENT ON COLUMN camera_evidence.sha256 IS
    'SHA-256 (hex) của đúng tệp đã lưu, tính lúc tải lên — chứng minh hình không bị sửa sau đó.';
COMMENT ON COLUMN camera_evidence.recorded_from IS
    'Đầu khoảng ghi, theo giờ hệ thống (đã trừ clock_offset_sec). Phải giao khung giờ hệ thống đề xuất.';
COMMENT ON COLUMN camera_evidence.clock_offset_sec IS
    'Giờ trên hình trừ giờ thật, giây — người tải đọc dấu giờ trên hình và đối chiếu khi tải lên.';

CREATE TABLE footage_requests (
    id                 uuid                   PRIMARY KEY DEFAULT gen_random_uuid(),
    -- ADR-0066 mục 5: yêu cầu hệ thống tự tạo cho sự kiện chai không có phiếu nạp, thương hiệu, người gửi.
    refill_session_id  uuid,
    brand_id           uuid,
    status             footage_request_status NOT NULL DEFAULT 'OPEN',
    reason             text                   NOT NULL,
    requested_by       uuid                   REFERENCES users (id),
    assigned_to        uuid                   REFERENCES users (id),
    response_note      text,
    resolved_by        uuid                   REFERENCES users (id),
    created_at         timestamptz            NOT NULL DEFAULT now(),
    resolved_at        timestamptz,

    CONSTRAINT fk_footage_request_session_same_brand
        FOREIGN KEY (refill_session_id, brand_id) REFERENCES refill_sessions (id, brand_id),
    CONSTRAINT chk_footage_request_unavailable_has_note
        CHECK (status <> 'UNAVAILABLE' OR response_note IS NOT NULL),
    CONSTRAINT chk_footage_request_resolved
        CHECK ((status = 'OPEN') = (resolved_at IS NULL)
               AND (status = 'OPEN') = (resolved_by IS NULL))
);

CREATE UNIQUE INDEX uq_footage_request_open
    ON footage_requests (refill_session_id) WHERE status = 'OPEN';
CREATE INDEX idx_footage_requests_brand ON footage_requests (brand_id, created_at);

COMMENT ON TABLE footage_requests IS
    'Yêu cầu trích hình camera cho một phiếu nạp, do Brand Admin gửi (ADR-0032, FR-INV-39). Đóng FULFILLED '
    'khi đã gắn bằng chứng, UNAVAILABLE khi không có hình (bắt buộc response_note).';
COMMENT ON COLUMN footage_requests.assigned_to IS
    'Nhân viên vận hành phụ trách máy lúc tạo yêu cầu (ADR-0066 mục 2). NULL khi máy chưa có người phụ trách.';


-- =====================================================================================
-- §10i. KHIẾU NẠI CỦA THƯƠNG HIỆU (ADR-0039)
--
-- Brand Admin mở phiếu, hai bên nhắn qua lại tới khi một bên đóng phiếu (FR-BND-12, 13, 14). Module BND
-- sở hữu brand_complaints và brand_complaint_messages. Tin nhắn chỉ thêm, không có đường sửa hay xóa.
-- =====================================================================================

CREATE TABLE brand_complaints (
    id               uuid                     PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_number bigint                   GENERATED ALWAYS AS IDENTITY,
    brand_id         uuid                     NOT NULL REFERENCES brands (id),
    created_by       uuid                     NOT NULL REFERENCES users (id),
    category         brand_complaint_category NOT NULL,
    subject          varchar(200)             NOT NULL,
    reference_text   varchar(100),
    status           brand_complaint_status   NOT NULL DEFAULT 'OPEN',
    last_message_at  timestamptz              NOT NULL,
    closed_at        timestamptz,
    closed_by        uuid                     REFERENCES users (id),
    created_at       timestamptz              NOT NULL DEFAULT now(),
    updated_at       timestamptz              NOT NULL DEFAULT now(),

    CONSTRAINT uq_brand_complaint_number UNIQUE (complaint_number),
    CONSTRAINT chk_brand_complaint_subject_not_blank CHECK (btrim(subject) <> ''),
    CONSTRAINT chk_brand_complaint_closed
        CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL)
               AND (status = 'CLOSED') = (closed_by IS NOT NULL))
);

CREATE INDEX idx_brand_complaints_brand
    ON brand_complaints (brand_id, status, last_message_at DESC);
CREATE INDEX idx_brand_complaints_status ON brand_complaints (status, last_message_at DESC);

CREATE TRIGGER trg_brand_complaints_set_updated_at
    BEFORE UPDATE ON brand_complaints
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

COMMENT ON TABLE brand_complaints IS
    'Phiếu khiếu nại Brand Admin gửi nền tảng về slot, máy, kho, đơn, chi trả hay tài khoản (ADR-0039, '
    'FR-BND-12). OPEN = chờ nền tảng, ANSWERED = chờ thương hiệu, CLOSED = kết thúc, không mở lại. '
    'Khiếu nại số liệu kỳ chi trả đã chốt vẫn đi theo brand_payouts.dispute_* (FR-SLT-54).';
COMMENT ON COLUMN brand_complaints.complaint_number IS
    'Số phiếu hiển thị (#123), tăng dần trên toàn nền tảng.';
COMMENT ON COLUMN brand_complaints.reference_text IS
    'Mã hóa đơn, đơn hàng, lô hay số phiếu cũ do thương hiệu tự ghi để nền tảng tra cứu; không phải khóa ngoại.';
COMMENT ON COLUMN brand_complaints.last_message_at IS
    'Thời điểm tin nhắn mới nhất — dùng để sắp danh sách phiếu.';

CREATE TABLE brand_complaint_messages (
    id             uuid                        PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_id   uuid                        NOT NULL REFERENCES brand_complaints (id),
    author_user_id uuid                        NOT NULL REFERENCES users (id),
    author_side    brand_complaint_author_side NOT NULL,
    body           text                        NOT NULL,
    created_at     timestamptz                 NOT NULL DEFAULT now(),

    CONSTRAINT chk_brand_complaint_message_length
        CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000)
);

CREATE INDEX idx_brand_complaint_messages_complaint
    ON brand_complaint_messages (complaint_id, created_at);

COMMENT ON TABLE brand_complaint_messages IS
    'Tin nhắn trên phiếu khiếu nại của thương hiệu (FR-BND-13). Chỉ thêm, không sửa hay xóa; tin đầu tiên '
    'là nội dung thương hiệu mô tả khi mở phiếu.';
COMMENT ON COLUMN brand_complaint_messages.author_side IS
    'Bên gửi, ghi lúc tạo theo phạm vi người gửi: BRAND (tài khoản thuộc thương hiệu) hoặc PLATFORM.';


-- =====================================================================================
-- §10j. LỊCH SỬ SẢN PHẨM THEO SLOT (ADR-0062 mục 5, FR-SLT-63)
--
-- Bảng do trigger trên slot_rentals ghi, không module nào ghi tay. Migration còn nạp lại dữ liệu cũ
-- từ nhật ký slt.slot_rental.product_assigned; phần đó chỉ chạy một lần nên không nằm ở đây.
-- =====================================================================================

CREATE TABLE slot_product_periods (
    id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    -- CASCADE từ hóa đơn và sản phẩm chỉ phục vụ dọn dữ liệu test: nghiệp vụ không xóa cứng hai bảng đó
    -- (sản phẩm ngừng bán chỉ chuyển DISCONTINUED). Từ slot thì không CASCADE: xóa slot đã có lịch sử
    -- phải bị từ chối (FR-SLT-02, test_FR_SLT_02_no_foreign_key_cascades_from_slot).
    slot_rental_id       uuid        NOT NULL REFERENCES slot_rentals (id) ON DELETE CASCADE,
    slot_id              uuid        NOT NULL REFERENCES machine_slots (id),
    fragrance_product_id uuid        NOT NULL REFERENCES fragrance_products (id) ON DELETE CASCADE,
    started_at           timestamptz NOT NULL,
    ended_at             timestamptz,

    CONSTRAINT chk_slot_product_period_range
        CHECK (ended_at IS NULL OR ended_at > started_at)
);

-- Mỗi hóa đơn có nhiều nhất một giai đoạn đang mở.
CREATE UNIQUE INDEX uq_slot_product_period_open
    ON slot_product_periods (slot_rental_id) WHERE ended_at IS NULL;
CREATE INDEX idx_slot_product_periods_rental ON slot_product_periods (slot_rental_id, started_at);
CREATE INDEX idx_slot_product_periods_slot   ON slot_product_periods (slot_id, started_at);

COMMENT ON TABLE slot_product_periods IS
    'Lịch sử sản phẩm theo slot (ADR-0062 mục 5, FR-SLT-63): mỗi dòng là một giai đoạn hóa đơn bán một '
    'sản phẩm trên một slot. Chỉ trigger trg_slot_rentals_product_period ghi; người gán nằm trong nhật '
    'ký slt.slot_rental.product_assigned.';
COMMENT ON COLUMN slot_product_periods.started_at IS
    'Lúc bắt đầu bán: gán sản phẩm, kích hoạt hóa đơn gia hạn, hoặc chuyển sang slot mới.';
COMMENT ON COLUMN slot_product_periods.ended_at IS
    'NULL khi đang bán. Đóng khi đổi sản phẩm, đổi slot, hoặc hóa đơn RENEWED, CLOSED, TERMINATED.';

-- Hóa đơn đang bán sản phẩm: có sản phẩm, và ở trạng thái bán được hoặc DRAFT chờ nạp hàng của lần thuê
-- đầu. Hóa đơn gia hạn còn DRAFT chưa tính, vì hóa đơn cũ vẫn đang bán trên slot đó. So sánh qua ::text như
-- các ràng buộc khác trên slot_rentals.
CREATE FUNCTION fn_rental_sells_product(
    p_status     slot_rental_status,
    p_product_id uuid,
    p_paid_at    timestamptz,
    p_previous   uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
    SELECT p_product_id IS NOT NULL
       AND (p_status::text IN ('ACTIVE', 'EXPIRING', 'GRACE', 'LIQUIDATED')
            OR (p_status::text = 'DRAFT' AND p_paid_at IS NOT NULL AND p_previous IS NULL));
$$;

CREATE FUNCTION fn_slot_rentals_product_period()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    was_open boolean := false;
    is_open  boolean := fn_rental_sells_product(
        NEW.status, NEW.fragrance_product_id, NEW.paid_at, NEW.previous_rental_id);
    v_at     timestamptz := now();
BEGIN
    IF TG_OP = 'UPDATE' THEN
        was_open := fn_rental_sells_product(
            OLD.status, OLD.fragrance_product_id, OLD.paid_at, OLD.previous_rental_id);
        IF was_open AND is_open
           AND OLD.slot_id = NEW.slot_id
           AND OLD.fragrance_product_id = NEW.fragrance_product_id THEN
            RETURN NULL;
        END IF;
        -- Giai đoạn mở ngay trong transaction này thì không dài chút nào: xóa thay vì đóng.
        DELETE FROM slot_product_periods
         WHERE slot_rental_id = NEW.id AND ended_at IS NULL AND started_at >= v_at;
        UPDATE slot_product_periods
           SET ended_at = v_at
         WHERE slot_rental_id = NEW.id AND ended_at IS NULL;
    ELSIF is_open THEN
        -- Hóa đơn tạo thẳng ở trạng thái đang bán (dữ liệu mẫu, hóa đơn cũ): bán từ mốc sớm hơn giữa lúc gán
        -- sản phẩm và starts_at.
        v_at := least(NEW.product_assigned_at, NEW.starts_at, now());
    END IF;

    IF is_open THEN
        INSERT INTO slot_product_periods (slot_rental_id, slot_id, fragrance_product_id, started_at)
        VALUES (NEW.id, NEW.slot_id, NEW.fragrance_product_id, v_at);
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER trg_slot_rentals_product_period
    AFTER INSERT OR UPDATE OF status, slot_id, fragrance_product_id, paid_at ON slot_rentals
    FOR EACH ROW EXECUTE FUNCTION fn_slot_rentals_product_period();


-- =====================================================================================
-- §10k. NHẬT KÝ CHAI CỦA SLOT VÀ CCCD NHÂN VIÊN (ADR-0066)
--
-- Phần mềm không chặn được việc tráo chai, nên mỗi lần chai rời hoặc vào lại slot phải trả lời được ai,
-- lúc nào, phiếu nào, ảnh gì, camera đoạn nào. slot_bottle_events chỉ thêm mới, như audit_logs (§11).
-- =====================================================================================

CREATE TABLE slot_bottle_events (
    id                    uuid                     PRIMARY KEY DEFAULT gen_random_uuid(),
    machine_id            uuid                     NOT NULL REFERENCES machines (id),
    slot_id               uuid                     NOT NULL REFERENCES machine_slots (id),
    bottle_id             uuid                     REFERENCES bottles (id),
    slot_rental_id        uuid                     REFERENCES slot_rentals (id),
    brand_id              uuid                     REFERENCES brands (id),
    kind                  slot_bottle_event_kind   NOT NULL,
    occurred_at           timestamptz              NOT NULL,
    attribution           bottle_event_attribution NOT NULL,
    responsible_user_id   uuid                     REFERENCES users (id),
    refill_session_id     uuid                     REFERENCES refill_sessions (id),
    maintenance_ticket_id uuid                     REFERENCES maintenance_tickets (id),
    operations_staff_id   uuid                     REFERENCES users (id),
    inventory_staff_id    uuid                     REFERENCES users (id),
    seal_photo_key        text,
    note                  text,
    self_confirmed        boolean,
    created_at            timestamptz              NOT NULL DEFAULT now(),

    CONSTRAINT chk_bottle_event_attributed
        CHECK ((attribution = 'UNATTRIBUTED') = (responsible_user_id IS NULL)),
    CONSTRAINT chk_bottle_event_refill
        CHECK ((attribution = 'REFILL_SESSION') = (refill_session_id IS NOT NULL)),
    CONSTRAINT chk_bottle_event_ticket
        CHECK ((attribution = 'MAINTENANCE_TICKET') = (maintenance_ticket_id IS NOT NULL)),
    CONSTRAINT chk_bottle_event_unlock
        CHECK ((kind = 'UNLOCKED') = (seal_photo_key IS NOT NULL)
               AND (kind = 'UNLOCKED') = (self_confirmed IS NOT NULL)
               AND (kind <> 'UNLOCKED' OR attribution = 'USER'))
);

CREATE INDEX idx_bottle_events_slot    ON slot_bottle_events (slot_id, occurred_at);
CREATE INDEX idx_bottle_events_machine ON slot_bottle_events (machine_id, occurred_at);
CREATE INDEX idx_bottle_events_rental  ON slot_bottle_events (slot_rental_id, occurred_at)
    WHERE slot_rental_id IS NOT NULL;

COMMENT ON TABLE slot_bottle_events IS
    'Nhật ký chai của slot (ADR-0066 mục 3): rút, cắm lại, mở khóa bằng mã tem, đóng phiếu nạp. Chỉ thêm mới. '
    'Người chịu trách nhiệm suy ra từ phiếu nạp đang mở, rồi phiếu bảo trì đang xử lý; không có thì UNATTRIBUTED '
    'kèm hai người phụ trách máy lúc đó.';
COMMENT ON COLUMN slot_bottle_events.slot_rental_id IS
    'Hóa đơn đang giữ slot lúc xảy ra, để Brand Admin của hóa đơn xem lịch sử chai (ADR-0066 mục 6).';
COMMENT ON COLUMN slot_bottle_events.seal_photo_key IS
    'Khóa ảnh tem trên chai trong kho tệp riêng tư; chỉ sự kiện UNLOCKED có (ADR-0066 mục 4).';
COMMENT ON COLUMN slot_bottle_events.self_confirmed IS
    'Người mở khóa cũng là người chịu trách nhiệm của lần rút hoặc cắm lại gần nhất. Không chặn, chỉ gắn cờ.';

CREATE FUNCTION fn_slot_bottle_events_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'slot_bottle_events chỉ cho phép thêm mới (ADR-0066); % bị từ chối', TG_OP;
END;
$$;

CREATE TRIGGER trg_slot_bottle_events_append_only
    BEFORE UPDATE OR DELETE ON slot_bottle_events
    FOR EACH ROW EXECUTE FUNCTION fn_slot_bottle_events_append_only();

-- Bằng chứng và yêu cầu trích camera gắn được với một sự kiện chai (ADR-0066 mục 5).
ALTER TABLE camera_evidence
    ADD COLUMN slot_bottle_event_id uuid REFERENCES slot_bottle_events (id),
    DROP CONSTRAINT chk_evidence_one_target,
    ADD CONSTRAINT chk_evidence_one_target
        CHECK (num_nonnulls(refund_claim_id, refill_session_id, slot_bottle_event_id) = 1);

CREATE INDEX idx_evidence_bottle_event ON camera_evidence (slot_bottle_event_id)
    WHERE slot_bottle_event_id IS NOT NULL;

ALTER TABLE footage_requests
    ADD COLUMN slot_bottle_event_id uuid REFERENCES slot_bottle_events (id),
    ADD CONSTRAINT chk_footage_request_one_target
        CHECK (num_nonnulls(refill_session_id, slot_bottle_event_id) = 1),
    ADD CONSTRAINT chk_footage_request_refill_has_brand
        CHECK (refill_session_id IS NULL OR (brand_id IS NOT NULL AND requested_by IS NOT NULL)),
    ADD CONSTRAINT chk_footage_request_system_only_for_events
        CHECK (requested_by IS NOT NULL OR slot_bottle_event_id IS NOT NULL);

CREATE UNIQUE INDEX uq_footage_request_event_open
    ON footage_requests (slot_bottle_event_id) WHERE status = 'OPEN' AND slot_bottle_event_id IS NOT NULL;

COMMENT ON COLUMN footage_requests.slot_bottle_event_id IS
    'Yêu cầu trích hình cho một sự kiện chai (ADR-0066 mục 5); hệ thống tự tạo thì requested_by rỗng.';

-- CCCD của nhân viên vận hành và nhân viên kho (ADR-0066 mục 7, NFR-SEC-09).
CREATE TABLE staff_identity_documents (
    user_id              uuid          PRIMARY KEY REFERENCES users (id),
    id_number_ciphertext bytea,
    id_number_last4      char(4)       NOT NULL,
    full_name_ciphertext bytea,
    front_image_key      text,
    back_image_key       text,
    front_content_type   varchar(50)   NOT NULL,
    back_content_type    varchar(50)   NOT NULL,
    pii_key_version      smallint      NOT NULL,
    consented_at         timestamptz   NOT NULL,
    recorded_by          uuid          NOT NULL REFERENCES users (id),
    created_at           timestamptz   NOT NULL DEFAULT now(),
    updated_at           timestamptz   NOT NULL DEFAULT now(),
    purge_after          timestamptz,
    purged_at            timestamptz,

    CONSTRAINT chk_identity_last4 CHECK (id_number_last4 ~ '^[0-9]{4}$'),
    CONSTRAINT chk_identity_present_until_purged
        CHECK ((purged_at IS NULL) = (id_number_ciphertext IS NOT NULL AND full_name_ciphertext IS NOT NULL
                                      AND front_image_key IS NOT NULL AND back_image_key IS NOT NULL))
);

CREATE INDEX idx_identity_purge_due ON staff_identity_documents (purge_after)
    WHERE purge_after IS NOT NULL AND purged_at IS NULL;

CREATE TRIGGER trg_staff_identity_documents_set_updated_at
    BEFORE UPDATE ON staff_identity_documents
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

COMMENT ON TABLE staff_identity_documents IS
    'CCCD của nhân viên vận hành và nhân viên kho (ADR-0066 mục 7). Số và họ tên mã hóa bằng khóa PII; hai ảnh '
    'mã hóa rồi lưu kho tệp riêng tư. Chỉ Platform Super Admin xem, mỗi lần xem ghi AuditLog.';
COMMENT ON COLUMN staff_identity_documents.consented_at IS
    'Lúc Super Admin xác nhận nhân viên đã đồng ý cho lưu CCCD (Nghị định 13/2023/NĐ-CP).';
COMMENT ON COLUMN staff_identity_documents.purge_after IS
    'Đặt khi tài khoản bị vô hiệu hóa: lúc đó + STAFF_IDENTITY_RETENTION_DAYS. Kích hoạt lại thì về NULL.';



-- =====================================================================================
-- §11. AUDIT LOG APPEND-ONLY (FR-AUD-09, NFR-SEC-08)
--
-- Hai lớp: quyền cho role ứng dụng, và trigger chặn kể cả khi chạy bằng superuser lúc dev.
-- =====================================================================================

CREATE OR REPLACE FUNCTION fn_audit_logs_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs chỉ cho phép thêm mới (FR-AUD-09, NFR-SEC-08); % bị từ chối',
        TG_OP;
END;
$$;

CREATE TRIGGER trg_audit_logs_append_only
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION fn_audit_logs_append_only();

-- Role ứng dụng. Backend phải kết nối bằng role này, KHÔNG dùng role sở hữu schema:
-- trigger ở trên chặn được thao tác, nhưng chỉ REVOKE mới chặn được cả TRUNCATE.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scent_app') THEN
        CREATE ROLE scent_app NOLOGIN;
    END IF;
END;
$$;

GRANT USAGE ON SCHEMA public TO scent_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO scent_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM scent_app;
-- Bằng chứng đồng ý hợp đồng (ADR-0013) chịu cùng chế độ chỉ thêm mới (§10g).
REVOKE UPDATE, DELETE, TRUNCATE ON agreement_acceptances FROM scent_app;
-- Nhật ký chai của slot (ADR-0066) chịu cùng chế độ chỉ thêm mới (§10k).
REVOKE UPDATE, DELETE, TRUNCATE ON slot_bottle_events FROM scent_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO scent_app;


-- =====================================================================================
-- §12. ROW-LEVEL SECURITY — MẪU, CHƯA BẬT
--
-- DB_DIAGRAM implementation note #5. Chưa bật trong đợt này: cô lập dữ liệu hiện do tầng ứng
-- dụng bảo đảm (FR-BND-05, FR-AUTH-07). Đây là NỢ KỸ THUẬT đã ghi nhận trong ADR-0002 —
-- NFR-SEC-04 yêu cầu 100% endpoint có dữ liệu thương hiệu vượt test truy cập chéo.
-- Bật RLS phải đi kèm một ADR riêng.
--
-- Mẫu cho bảng orders:
--
--   ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
--   CREATE POLICY brand_isolation ON orders
--       USING (brand_id = current_setting('app.current_brand_id')::uuid);
--
-- Lưu ý khi bật: chính sách phải lọc qua orders/slot_rentals, KHÔNG qua machines — machines
-- không có brand_id (BR-003, BR-012, spec/PROJECT.md §3).
-- =====================================================================================


-- =====================================================================================
-- §13. RÀNG BUỘC THUỘC TẦNG DOMAIN SERVICE, KHÔNG NẰM Ở CSDL
--
-- Những điều sau KHÔNG được CSDL cưỡng chế. Đọc schema này rồi tưởng DB đã lo hết là sai.
-- Nguồn: DB_DIAGRAM_MERMAID.md implementation notes #6, #9, #12, #13, #14, #16.
--
--  1. Chuyển trạng thái hợp lệ của order, slot_rental, dispense_command, ticket, alert —
--     cưỡng chế ở domain service và ghi vào bảng lịch sử tương ứng (spec/glossary.md).
--
--  2. refill_sessions.new_bottle_id phải NOT NULL tại thời điểm status chuyển COMPLETED.
--     Cột để nullable vì FR-INV-29 cho phép mở phiếu nạp trước khi chọn chai thay thế.
--
--  3. slot_rentals.fragrance_product_id và price_per_spray phải NOT NULL trước khi slot nhận đơn
--     (FR-SLT-29). Hai cột để nullable chỉ để phục vụ cửa sổ giữa lúc thanh toán và lúc cấu hình
--     slot (ADR-0006).
--
--  4. (Đã chuyển xuống CSDL theo ADR-0018: chk_refill_request_completed_has_session — yêu cầu bổ
--     sung chỉ COMPLETED khi refill_session_id có giá trị, FR-RFQ-09.)
--
--  5. FR-ALR-03 (cửa mở quá DOOR_OPEN_ALERT_MIN) phải tạm ngưng khi tồn tại refill_sessions
--     với status = STARTED cho cùng máy/slot (FR-INV-30), BỔ SUNG cho ngoại lệ chế độ
--     MAINTENANCE vốn có.
--
--  6. Ràng buộc cùng thương hiệu: 6 quan hệ ĐÃ được cưỡng chế bằng composite FK ở §10b. Hai chỗ
--     còn lại vẫn thuộc domain service vì không diễn đạt được bằng khóa ngoại:
--       - Chai gán vào slot phải thuộc thương hiệu ĐANG THUÊ slot đó (FR-INV-06, lỗi
--         BOTTLE_NOT_OWNED). Không làm bằng FK được vì phải so bottles.brand_id với brand_id của
--         hóa đơn đang hiệu lực trên slot — một giá trị thay đổi theo thời gian, không phải cột
--         cố định trên bảng nào.
--       - bottles.fragrance_product_id phải khớp sản phẩm của lô sinh ra chai (FR-INV-07, lỗi
--         PRODUCT_MISMATCH). Siết được bằng FK (batch_id, fragrance_product_id) → inventory_batches
--         nếu cần, nhưng chưa làm trong đợt này.
--
--  7. Các cột ảnh chụp trên orders (brand_id, slot_rental_id, revenue_owner, amount) không có
--     đường cập nhật sau khi tạo (NFR-DAT-06, spec/contracts/README.md). Từ ADR-0009, CSDL cũng chặn
--     (trg_orders_snapshot_immutable, §10e) — tầng ứng dụng vẫn không được viết đường cập nhật.
--
--  8. Khi thanh lý theo FR-EXP-15: với mọi chai đang lắp hoặc còn giữ cho slot của hóa đơn đó,
--     đặt bottles.owner = PLATFORM, bottles.status = LIQUIDATED, bottles.liquidated_at = now(),
--     bottles.source_rental_id = id hóa đơn bị thanh lý (FR-EXP-16).
--
--  9. Mọi ngưỡng số (TTL, timeout, giới hạn) đọc từ cấu hình theo tên hằng trong
--     spec/constraints.md — không hardcode, và cũng không đặt làm DEFAULT trong schema này.
--
--  10. Hóa đơn thuê slot theo gói (ADR-0006):
--       - Các cột ảnh chụp giá trên slot_rentals (duration_months, monthly_rent_price,
--         discount_percent, storage_*, rent_amount, storage_amount, grace_fee_amount,
--         grace_fee_per_day, total_amount)
--         chỉ ghi một lần lúc tạo hóa đơn (FR-SLT-33), như cột ảnh chụp trên orders ở mục 7.
--       - rental_checkouts.hold_expires_at = lúc tạo phiên + RENTAL_CHECKOUT_HOLD_MIN; job
--         FR-SLT-39 quét phiên chưa thanh toán quá mốc và trong CÙNG transaction: đặt
--         cancelled_at của phiên, chuyển mọi hóa đơn của phiên sang CANCELLED, đặt payment PENDING
--         của phiên sang EXPIRED (ADR-0008; §10d chặn trường hợp sót hóa đơn).
--       - Lắp chai đầu tiên (FR-SLT-24) hoặc quá RENTAL_MAX_STOCKING_DAYS kể từ paid_at (FR-SLT-42)
--         chuyển DRAFT đã thanh toán sang ACTIVE và ghi đè starts_at/ends_at bằng kỳ hạn thật.
--       - Hóa đơn gia hạn: hóa đơn cũ → RENEWED và hóa đơn mới → ACTIVE trong CÙNG transaction,
--         đúng lúc hóa đơn mới bắt đầu hiệu lực (FR-SLT-12, FR-EXP-13).
--       - storage_compensations.amount không vượt hạn mức còn lại =
--         slot_rentals.storage_coverage_cap − tổng amount đã có của cùng slot_rental_id (FR-SLT-44).
--
--  11. Nút bấm vật lý (ADR-0007):
--       - Webhook PAID chỉ tạo lệnh CUSTOMER khi máy không còn lệnh CUSTOMER hiệu lực (index 3b);
--         nếu còn, đơn giữ PAID và được tạo lệnh ngay khi lệnh trước kết thúc (FR-DSP-26).
--       - Tạo đơn mới trên máy có lệnh CUSTOMER hiệu lực trả MACHINE_BUSY (FR-ORD-24).
--       - REJECT với failure_code = PRESS_TIMEOUT → lệnh REJECTED, đơn FORFEITED, KHÔNG đặt
--         needs_manual_review (FR-ORD-27). Mọi mã từ chối khác sau ACK → đơn FAILED + needs_manual_review.
--       - Mốc UNKNOWN sau ACK = acknowledged_at + DISPENSE_PRESS_WINDOW_SEC + DISPENSE_RESULT_TIMEOUT_SEC
--         (FR-DSP-18).
--
--  12. Phiên thanh toán nhiều slot (ADR-0008):
--       - Mọi hóa đơn của một phiên tạo trong CÙNG transaction với phiên. Một slot bị giữ chỗ hoặc
--         đã có hóa đơn làm excl_slot_rental_overlap từ chối, transaction rollback, không hóa đơn
--         nào của giỏ được tạo (tất cả hoặc không có gì, FR-SLT-35).
--       - Một slot xuất hiện hai lần trong cùng giỏ trả VALIDATION_ERROR trước khi ghi CSDL.
--       - Webhook thành công (FR-SLT-38): payment SUCCEEDED, rental_checkouts.paid_at, và với MỖI
--         hóa đơn của phiên: paid_at cùng giá trị + một invoice_number riêng — cùng transaction.
--       - rental_checkouts.total_amount chỉ ghi một lần lúc tạo, như cột ảnh chụp ở mục 10.
--
--  13. Rà soát nghiệp vụ 2026-10-13 (ADR-0013, 0014, 0015):
--       - Tạo phiên thanh toán: tài khoản có dòng email_verifications chưa xác minh → EMAIL_NOT_VERIFIED;
--         thương hiệu chưa đồng ý agreement_versions hiện hành → AGREEMENT_NOT_ACCEPTED; tổng slot chưa
--         thanh toán đang giữ vượt BRAND_MAX_HELD_SLOTS → HOLD_LIMIT_REACHED. Thanh toán phiên khi
--         chưa có agreement_acceptances ANNEX của phiên → AGREEMENT_NOT_ACCEPTED.
--       - brand_payouts chuyển PAID chỉ khi brands.legal_verified_at và payout_account_ciphertext đều
--         có giá trị (BRAND_NOT_VERIFIED), sau khi xác thực lại (FR-AUTH-09).
--       - Đổi slot (FR-SLT-55): trong SLOT_SWAP_WINDOW_HOURS kể từ paid_at, hóa đơn còn DRAFT, slot
--         đích cùng monthly_rent_price, swapped_from_slot_id còn NULL — ngược lại SLOT_SWAP_NOT_ALLOWED.
--       - Job chờ lượt (FR-ORD-34): đơn PAID quá PAID_QUEUE_MAX_SEC kể từ paid_at mà chưa ghi lệnh →
--         FAILED, failure_code QUEUE_TIMEOUT, needs_manual_review.
--       - Lệnh CUSTOMER bị thiết bị từ chối TRƯỚC ACK cũng đặt needs_manual_review (FR-ORD-19).
--       - CONSECUTIVE_FAIL_ALERT lệnh CUSTOMER liên tiếp trên một slot kết thúc FAILED, UNKNOWN hoặc
--         REJECTED (trừ PRESS_TIMEOUT) → cảnh báo + slot MAINTENANCE + AuditLog (FR-ALR-04, FR-MCH-18).
--       - Máy DRAINING/MAINTENANCE hoặc có refill_sessions STARTED: không nhận đơn mới, không ghi
--         lệnh cho đơn chờ lượt; DRAINING tự sang MAINTENANCE khi hết lệnh CUSTOMER hiệu lực, đơn chờ
--         thanh toán và đơn chờ lượt (FR-MNT-05, FR-INV-30).
-- =====================================================================================
