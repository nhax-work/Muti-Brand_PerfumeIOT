-- Up Migration

-- ADR-0066 mục 1: mỗi máy một nhân viên vận hành và một nhân viên kho phụ trách. Người phụ trách bảo trì định
-- kỳ (ADR-0036) chính là người vận hành phụ trách, nên đổi tên cột thay vì thêm cột thứ hai.
ALTER TABLE machines RENAME COLUMN periodic_maintenance_staff_id TO operations_staff_id;
ALTER TABLE machines RENAME CONSTRAINT machines_periodic_maintenance_staff_id_fkey
    TO machines_operations_staff_id_fkey;
ALTER TABLE machines ADD COLUMN inventory_staff_id uuid REFERENCES users (id);

COMMENT ON COLUMN machines.operations_staff_id IS
    'Nhân viên vận hành phụ trách máy (ADR-0066 mục 1): tự nhận phiếu bảo trì, cảnh báo (trừ cảnh báo hàng), '
    'khiếu nại hoàn tiền và yêu cầu trích camera của máy. Cũng là người nhận phiếu kiểm tra định kỳ (ADR-0036).';
COMMENT ON COLUMN machines.inventory_staff_id IS
    'Nhân viên kho phụ trách máy (ADR-0066 mục 1): tự nhận cảnh báo LOW_STOCK, SLOT_EMPTY của máy.';

-- ADR-0066 mục 3: chỉ ghi sự kiện chai khi công tắc đổi trạng thái; UNKNOWN không đổi cột này.
ALTER TABLE machine_slots
    ADD COLUMN last_bottle_presence varchar(10),
    ADD CONSTRAINT chk_slot_last_bottle_presence
        CHECK (last_bottle_presence IS NULL OR last_bottle_presence IN ('PRESENT', 'ABSENT'));

COMMENT ON COLUMN machine_slots.last_bottle_presence IS
    'Trạng thái chắc chắn gần nhất của công tắc bình (PRESENT/ABSENT), để nhận ra lúc đổi (ADR-0066 mục 3). '
    'NULL khi máy chưa từng báo chắc chắn.';

CREATE TYPE slot_bottle_event_kind AS ENUM ('REMOVED', 'REINSERTED', 'UNLOCKED', 'REFILL_CLOSED');
CREATE TYPE bottle_event_attribution AS ENUM
    ('REFILL_SESSION', 'MAINTENANCE_TICKET', 'USER', 'UNATTRIBUTED');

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

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scent_app') THEN
        REVOKE UPDATE, DELETE, TRUNCATE ON slot_bottle_events FROM scent_app;
    END IF;
END;
$$;

-- ADR-0066 mục 5: bằng chứng và yêu cầu trích camera gắn được với một sự kiện chai.
ALTER TABLE camera_evidence
    ADD COLUMN slot_bottle_event_id uuid REFERENCES slot_bottle_events (id),
    DROP CONSTRAINT chk_evidence_one_target,
    ADD CONSTRAINT chk_evidence_one_target
        CHECK (num_nonnulls(refund_claim_id, refill_session_id, slot_bottle_event_id) = 1);

CREATE INDEX idx_evidence_bottle_event ON camera_evidence (slot_bottle_event_id)
    WHERE slot_bottle_event_id IS NOT NULL;

ALTER TABLE footage_requests
    ALTER COLUMN refill_session_id DROP NOT NULL,
    ALTER COLUMN brand_id DROP NOT NULL,
    ALTER COLUMN requested_by DROP NOT NULL,
    ADD COLUMN slot_bottle_event_id uuid REFERENCES slot_bottle_events (id),
    ADD COLUMN assigned_to uuid REFERENCES users (id),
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
COMMENT ON COLUMN footage_requests.assigned_to IS
    'Nhân viên vận hành phụ trách máy lúc tạo yêu cầu (ADR-0066 mục 2). NULL khi máy chưa có người phụ trách.';

-- ADR-0066 mục 7: CCCD của nhân viên vận hành và nhân viên kho.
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

-- Down Migration

DROP TABLE staff_identity_documents;

DROP INDEX uq_footage_request_event_open;
ALTER TABLE footage_requests
    DROP CONSTRAINT chk_footage_request_system_only_for_events,
    DROP CONSTRAINT chk_footage_request_refill_has_brand,
    DROP CONSTRAINT chk_footage_request_one_target,
    DROP COLUMN assigned_to,
    DROP COLUMN slot_bottle_event_id;
DELETE FROM footage_requests WHERE refill_session_id IS NULL;
ALTER TABLE footage_requests
    ALTER COLUMN requested_by SET NOT NULL,
    ALTER COLUMN brand_id SET NOT NULL,
    ALTER COLUMN refill_session_id SET NOT NULL;

DROP INDEX idx_evidence_bottle_event;
DELETE FROM camera_evidence WHERE slot_bottle_event_id IS NOT NULL;
ALTER TABLE camera_evidence
    DROP CONSTRAINT chk_evidence_one_target,
    DROP COLUMN slot_bottle_event_id,
    ADD CONSTRAINT chk_evidence_one_target
        CHECK (num_nonnulls(refund_claim_id, refill_session_id) = 1);

DROP TABLE slot_bottle_events;
DROP FUNCTION fn_slot_bottle_events_append_only();
DROP TYPE bottle_event_attribution;
DROP TYPE slot_bottle_event_kind;

ALTER TABLE machine_slots
    DROP CONSTRAINT chk_slot_last_bottle_presence,
    DROP COLUMN last_bottle_presence;

ALTER TABLE machines DROP COLUMN inventory_staff_id;
ALTER TABLE machines RENAME CONSTRAINT machines_operations_staff_id_fkey
    TO machines_periodic_maintenance_staff_id_fkey;
ALTER TABLE machines RENAME COLUMN operations_staff_id TO periodic_maintenance_staff_id;
