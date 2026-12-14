-- Up Migration

-- 1. Quy trình cấp chai nền tảng rỗng cho brand (ADR-0061).
CREATE TYPE empty_bottle_issue_status AS ENUM (
    'REQUESTED', 'ISSUED', 'RECEIVED', 'DISCREPANCY', 'CANCELLED'
);

CREATE TABLE empty_bottle_issues (
    id                 uuid                      PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id           uuid                      NOT NULL REFERENCES brands (id),
    requested_quantity int                       NOT NULL,
    issued_quantity    int,
    received_quantity  int,
    status             empty_bottle_issue_status NOT NULL DEFAULT 'REQUESTED',
    notes              text,
    discrepancy_notes  text,
    requested_by       uuid                      NOT NULL REFERENCES users (id),
    issued_by          uuid                      REFERENCES users (id),
    issued_at          timestamptz,
    received_by        uuid                      REFERENCES users (id),
    received_at        timestamptz,
    created_at         timestamptz               NOT NULL DEFAULT now(),
    updated_at         timestamptz               NOT NULL DEFAULT now(),

    CONSTRAINT chk_empty_issue_requested_positive CHECK (requested_quantity > 0),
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
        status <> 'DISCREPANCY' OR (discrepancy_notes IS NOT NULL AND length(trim(discrepancy_notes)) > 0))
);

CREATE INDEX idx_empty_bottle_issues_brand_status ON empty_bottle_issues (brand_id, status);

COMMENT ON TABLE empty_bottle_issues IS
    'ADR-0061: phiếu cấp chai nền tảng rỗng cho thương hiệu tự chiết (quản lý theo số lượng).';

-- 2. ADR-0061: chai nền tảng có thể do brand chiết (không có phiếu chiết của kho).
ALTER TABLE bottles DROP CONSTRAINT chk_bottle_platform_sealed;
ALTER TABLE bottles ADD CONSTRAINT chk_bottle_platform_sealed
    CHECK (kind = 'ORIGINAL'
           OR (seal_code IS NOT NULL AND status::text <> 'DECANTED'));

ALTER TABLE brand_shipment_declarations
    ADD COLUMN seal_codes jsonb NOT NULL DEFAULT '[]',
    ADD CONSTRAINT chk_shipment_seal_codes_array
        CHECK (jsonb_typeof(seal_codes) = 'array');

COMMENT ON COLUMN brand_shipment_declarations.seal_codes IS
    'ADR-0061: mảng mã tem hệ thống sinh cho brand in và dán lên từng chai nền tảng. Không trả cho '
    'Inventory Staff (chỉ thấy trên chai vật lý). Khai báo trước ADR-0061 là mảng rỗng.';
COMMENT ON COLUMN bottles.seal_code IS
    'Mã tem niêm phong trên chai nền tảng: 10 ký tự Crockford base32, lưu không dấu gạch. Hệ thống sinh '
    'khi kho chiết (ADR-0038) hoặc khi brand khai báo gửi hàng (ADR-0061). Không trả cho Inventory Staff, '
    'không ghi vào AuditLog hay thông báo.';
COMMENT ON COLUMN bottles.decant_session_id IS
    'Chai gốc: phiếu chiết đã mở nó. Chai nền tảng: phiếu chiết đã tạo ra nó; NULL nếu brand chiết (ADR-0061).';

-- Down Migration

ALTER TABLE brand_shipment_declarations
    DROP CONSTRAINT chk_shipment_seal_codes_array,
    DROP COLUMN seal_codes;
ALTER TABLE bottles DROP CONSTRAINT chk_bottle_platform_sealed;
ALTER TABLE bottles ADD CONSTRAINT chk_bottle_platform_sealed
    CHECK (kind = 'ORIGINAL'
           OR (decant_session_id IS NOT NULL AND seal_code IS NOT NULL
               AND status::text <> 'DECANTED'));
DROP TABLE empty_bottle_issues;
DROP TYPE empty_bottle_issue_status;
