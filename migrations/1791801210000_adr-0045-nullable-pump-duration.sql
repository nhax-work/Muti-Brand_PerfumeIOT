-- Up Migration
-- Giữ nguyên các số đã cấu hình; NULL mới có nghĩa kế thừa mặc định trên firmware.
ALTER TABLE machine_slots
    ALTER COLUMN actuator_run_ms DROP NOT NULL,
    ALTER COLUMN actuator_run_ms DROP DEFAULT;
COMMENT ON COLUMN machine_slots.actuator_run_ms IS
    'ADR-0045: thời gian bơm theo ms; NULL dùng mặc định trên bo (100 ms), giá trị riêng từ 1 đến 3499 ms.';

-- Down Migration
UPDATE machine_slots SET actuator_run_ms = 100 WHERE actuator_run_ms IS NULL;
ALTER TABLE machine_slots
    ALTER COLUMN actuator_run_ms SET DEFAULT 100,
    ALTER COLUMN actuator_run_ms SET NOT NULL;
COMMENT ON COLUMN machine_slots.actuator_run_ms IS
    'ADR-0045: thời gian bơm mỗi lượt của slot, mili giây; mặc định 100 ms, nhỏ hơn cutoff 3500 ms.';
