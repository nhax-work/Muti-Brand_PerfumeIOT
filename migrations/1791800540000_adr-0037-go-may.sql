-- Up Migration
--
-- Contract ADR-0037 mục 6: gỡ máy giữa kỳ thuê, chuyển slot hoặc hoàn tiền (FR-SLT-59 ÷ 61).
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

ALTER TABLE machines
    ADD COLUMN decommissioned_at   timestamptz,
    ADD COLUMN decommission_reason varchar(30)
        CONSTRAINT chk_machine_decommission_reason
            CHECK (decommission_reason IN ('MACHINE_REMOVED', 'LOCATION_CLOSED')),
    ADD CONSTRAINT chk_machine_decommission
        CHECK ((decommissioned_at IS NULL) = (decommission_reason IS NULL)),
    -- Máy đã báo gỡ không bao giờ bán lại.
    ADD CONSTRAINT chk_machine_decommissioned_not_normal
        CHECK (decommissioned_at IS NULL OR operating_mode <> 'NORMAL');

COMMENT ON COLUMN machines.decommissioned_at IS
    'Lúc báo gỡ máy (FR-SLT-59). Không hủy được; slot của máy không cho thuê, gia hạn hay lắp chai.';

CREATE TYPE rental_relocation_status AS ENUM ('PENDING', 'RELOCATED', 'REFUND_PENDING', 'REFUNDED');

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


-- Down Migration

DROP TABLE rental_relocations;
DROP TYPE rental_relocation_status;

ALTER TABLE machines
    DROP CONSTRAINT chk_machine_decommissioned_not_normal,
    DROP CONSTRAINT chk_machine_decommission,
    DROP COLUMN decommission_reason,
    DROP COLUMN decommissioned_at;
