-- Up Migration
--
-- Contract ADR-0037 mục 1: bảo trì định kỳ cho mọi máy, phiếu đã đưa máy vào bảo trì, nâng mức cảnh
-- báo quá hạn (FR-MNT-05, 12, 18, 19, FR-ALR-14).
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

ALTER TABLE machines
    ADD COLUMN maintenance_ticket_id uuid,
    ADD CONSTRAINT fk_machines_maintenance_ticket
        FOREIGN KEY (maintenance_ticket_id) REFERENCES maintenance_tickets (id);

-- Mọi máy đều có mốc kiểm tra, kể cả máy chưa gán nhân viên. Máy chưa có mốc tính từ lúc migration.
UPDATE machines
   SET next_periodic_maintenance_at =
           now() + make_interval(days => periodic_maintenance_interval_days)
 WHERE next_periodic_maintenance_at IS NULL;

-- 30 ngày = PERIODIC_MAINTENANCE_DEFAULT_DAYS (spec/constraints.md), cùng giá trị với mặc định của
-- periodic_maintenance_interval_days.
ALTER TABLE machines
    ALTER COLUMN next_periodic_maintenance_at SET DEFAULT now() + interval '30 days',
    ALTER COLUMN next_periodic_maintenance_at SET NOT NULL;

-- Index cũ bỏ qua máy chưa gán nhân viên.
DROP INDEX idx_machines_periodic_due;
CREATE INDEX idx_machines_periodic_due ON machines (next_periodic_maintenance_at);

COMMENT ON COLUMN machines.maintenance_ticket_id IS
    'Phiếu đã đưa máy từ NORMAL vào bảo trì (ADR-0037 mục 1.1). NULL khi máy vào bảo trì theo đường khác '
    'hoặc đã về NORMAL. Chỉ phiếu này đạt PASS mới tự đưa máy về NORMAL.';
COMMENT ON COLUMN machines.next_periodic_maintenance_at IS
    'Mốc kiểm tra định kỳ tiếp theo, bắt buộc với mọi máy (FR-MNT-18).';
COMMENT ON COLUMN machines.last_periodic_reminder_for IS
    'Mốc kiểm tra đã nhắc gần nhất — mỗi mốc chỉ nhắc một lần trước hạn (FR-MNT-19).';

CREATE INDEX idx_tickets_unfinished_due
    ON maintenance_tickets (due_at)
    WHERE status <> 'CLOSED' AND post_test_result IS DISTINCT FROM 'PASS';

ALTER TABLE alerts ADD COLUMN escalated_at timestamptz;

CREATE INDEX idx_alerts_escalation
    ON alerts (first_occurred_at)
    WHERE escalated_at IS NULL AND status IN ('OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS');

COMMENT ON COLUMN alerts.escalated_at IS
    'Lúc nâng mức vì quá ALERT_ESCALATE_AFTER_HOURS chưa xử lý. Mỗi cảnh báo chỉ nâng một lần (FR-ALR-14).';


-- Down Migration

DROP INDEX idx_alerts_escalation;
ALTER TABLE alerts DROP COLUMN escalated_at;
DROP INDEX idx_tickets_unfinished_due;
DROP INDEX idx_machines_periodic_due;
CREATE INDEX idx_machines_periodic_due
    ON machines (next_periodic_maintenance_at)
    WHERE periodic_maintenance_staff_id IS NOT NULL AND next_periodic_maintenance_at IS NOT NULL;
ALTER TABLE machines
    ALTER COLUMN next_periodic_maintenance_at DROP NOT NULL,
    ALTER COLUMN next_periodic_maintenance_at DROP DEFAULT;
ALTER TABLE machines
    DROP CONSTRAINT fk_machines_maintenance_ticket,
    DROP COLUMN maintenance_ticket_id;
