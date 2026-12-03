-- Up Migration
--
-- Contract ADR-0037 mục 5: bù ngày thuê khi máy ngừng bán quá 24 giờ (FR-SLT-57, 58).
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

-- Chỉ tính lần ngừng bắt đầu sau mốc này: máy đã có lấy lúc migration, máy mới lấy lúc tạo.
ALTER TABLE machines ADD COLUMN outage_tracked_since timestamptz NOT NULL DEFAULT now();

COMMENT ON COLUMN machines.outage_tracked_since IS
    'Chỉ tính lần ngừng bán bắt đầu sau mốc này (FR-SLT-57, ADR-0037 mục 5). Không sửa.';

CREATE TYPE machine_outage_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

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


-- Down Migration

DROP TABLE rental_extensions;
DROP TABLE machine_outages;
DROP TYPE machine_outage_status;
ALTER TABLE machines DROP COLUMN outage_tracked_since;
