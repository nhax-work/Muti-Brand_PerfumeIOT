-- Up Migration
--
-- Contract ADR-0037 mục 8: hàng trả bị hỏng khi vận chuyển (FR-EXP-29 ÷ 31).
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

ALTER TABLE bottle_returns
    ADD COLUMN packing_photos jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN received_at    timestamptz,
    ADD COLUMN received_by    uuid REFERENCES users (id),
    ADD CONSTRAINT chk_bottle_return_packing_photos
        CHECK (jsonb_typeof(packing_photos) = 'array'),
    ADD CONSTRAINT chk_bottle_return_received
        CHECK ((received_by IS NULL OR received_at IS NOT NULL)
               AND (received_at IS NULL
                    OR (return_method = 'SHIP_TO_BRAND' AND handed_over_at IS NOT NULL
                        AND received_at >= handed_over_at)));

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

CREATE TYPE return_damage_report_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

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


-- Down Migration

DROP TABLE bottle_return_damage_reports;
DROP TYPE return_damage_report_status;

DROP INDEX idx_bottle_returns_in_transit;
ALTER TABLE bottle_returns
    DROP CONSTRAINT chk_bottle_return_received,
    DROP CONSTRAINT chk_bottle_return_packing_photos,
    DROP COLUMN received_by,
    DROP COLUMN received_at,
    DROP COLUMN packing_photos;
