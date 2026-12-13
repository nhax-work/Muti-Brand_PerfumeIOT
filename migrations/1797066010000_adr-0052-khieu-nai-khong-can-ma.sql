-- Up Migration
--
-- ADR-0052 — khách gửi khiếu nại hoàn tiền khi không có mã QR sự cố (máy mất điện). Phiếu MANUAL_FORM
-- được mở khi chưa biết đơn; nhân viên đối chiếu rồi nối đơn. spec/contracts/schema.sql đã được cập
-- nhật để mô tả trạng thái lược đồ sau file này.
--
-- Tạo enum MỚI rồi dùng ngay trong cùng file là an toàn (docs/MIGRATIONS.md).

CREATE TYPE refund_claim_source AS ENUM ('KIOSK_QR', 'MANUAL_FORM');
CREATE TYPE refund_claim_incident AS ENUM ('POWER_LOSS', 'SCREEN_FROZEN', 'NO_SPRAY', 'OTHER');

ALTER TABLE refund_claims
    ALTER COLUMN order_id DROP NOT NULL,
    ALTER COLUMN brand_id DROP NOT NULL,
    ADD COLUMN source               refund_claim_source NOT NULL DEFAULT 'KIOSK_QR',
    ADD COLUMN reported_machine_id  uuid                REFERENCES machines (id),
    ADD COLUMN reported_incident    refund_claim_incident,
    ADD COLUMN reported_paid_at     timestamptz,
    ADD COLUMN reported_amount      numeric(19,4),
    ADD COLUMN statement_ciphertext bytea,
    ADD COLUMN contact_digest       bytea,
    ADD COLUMN linked_by            uuid                REFERENCES users (id),
    ADD COLUMN linked_at            timestamptz,
    ADD CONSTRAINT chk_refund_claim_order_has_brand
        CHECK ((order_id IS NULL) = (brand_id IS NULL)),
    ADD CONSTRAINT chk_refund_claim_kiosk_has_order
        CHECK (source <> 'KIOSK_QR' OR order_id IS NOT NULL),
    ADD CONSTRAINT chk_refund_claim_refunded_has_order
        CHECK (status <> 'REFUNDED' OR order_id IS NOT NULL),
    ADD CONSTRAINT chk_refund_claim_manual_report
        CHECK (num_nonnulls(reported_machine_id, reported_incident, reported_paid_at, reported_amount)
               = CASE source WHEN 'MANUAL_FORM' THEN 4 ELSE 0 END),
    ADD CONSTRAINT chk_refund_claim_manual_link
        CHECK (num_nonnulls(linked_by, linked_at)
               = CASE WHEN source = 'MANUAL_FORM' AND order_id IS NOT NULL THEN 2 ELSE 0 END),
    ADD CONSTRAINT chk_refund_claim_statement_purge
        CHECK (contact_purged_at IS NULL OR (statement_ciphertext IS NULL AND contact_digest IS NULL));

CREATE INDEX idx_refund_claims_contact_digest ON refund_claims (contact_digest)
    WHERE status = 'OPEN' AND contact_digest IS NOT NULL;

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
COMMENT ON COLUMN refund_claims.amount IS
    'Số tiền phải hoàn: tiền đơn (nếu refund_order) cộng các khoản chuyển thừa, tính lúc tạo phiếu hoặc '
    'lúc nối đơn. Phiếu MANUAL_FORM chưa nối đơn thì là số khách khai (ADR-0052).';


-- Down Migration

-- Phiếu chưa nối đơn không biểu diễn được ở lược đồ cũ.
DELETE FROM refund_claims WHERE order_id IS NULL;
COMMENT ON COLUMN refund_claims.amount IS
    'Số tiền phải hoàn, tính lúc tạo phiếu: tiền đơn (nếu refund_order) cộng các khoản chuyển thừa.';
DROP INDEX idx_refund_claims_contact_digest;
ALTER TABLE refund_claims
    DROP CONSTRAINT chk_refund_claim_statement_purge,
    DROP CONSTRAINT chk_refund_claim_manual_link,
    DROP CONSTRAINT chk_refund_claim_manual_report,
    DROP CONSTRAINT chk_refund_claim_refunded_has_order,
    DROP CONSTRAINT chk_refund_claim_kiosk_has_order,
    DROP CONSTRAINT chk_refund_claim_order_has_brand,
    DROP COLUMN linked_at,
    DROP COLUMN linked_by,
    DROP COLUMN contact_digest,
    DROP COLUMN statement_ciphertext,
    DROP COLUMN reported_amount,
    DROP COLUMN reported_paid_at,
    DROP COLUMN reported_incident,
    DROP COLUMN reported_machine_id,
    DROP COLUMN source,
    ALTER COLUMN brand_id SET NOT NULL,
    ALTER COLUMN order_id SET NOT NULL;
DROP TYPE refund_claim_incident;
DROP TYPE refund_claim_source;
