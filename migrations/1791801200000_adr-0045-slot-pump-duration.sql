-- Up Migration
ALTER TABLE machine_slots
    ADD COLUMN actuator_run_ms int NOT NULL DEFAULT 100,
    ADD CONSTRAINT chk_slot_actuator_run_ms CHECK (actuator_run_ms > 0 AND actuator_run_ms < 3500);
COMMENT ON COLUMN machine_slots.actuator_run_ms IS
    'ADR-0045: thời gian bơm mỗi lượt của slot, mili giây; mặc định 100 ms, nhỏ hơn cutoff 3500 ms.';

-- Down Migration
ALTER TABLE machine_slots DROP CONSTRAINT chk_slot_actuator_run_ms, DROP COLUMN actuator_run_ms;
