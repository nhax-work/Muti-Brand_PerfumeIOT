-- Up Migration
ALTER TABLE machine_slots ADD COLUMN admin_enabled boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN machine_slots.admin_enabled IS 'Công tắc bật/tắt thủ công, độc lập trạng thái còn hàng và hợp đồng. Tắt thì không chào thuê hoặc bán.';

-- Khôi phục công tắc đã tắt trước bản sửa từ thao tác cuối trong audit; không coi mọi slot trống là bị tắt.
UPDATE machine_slots s SET admin_enabled = false
WHERE EXISTS (
  SELECT 1 FROM (
    SELECT DISTINCT ON (target_id) target_id, action
    FROM audit_logs
    WHERE target_type = 'machine_slot' AND action IN ('mch.slot.enabled', 'mch.slot.disabled')
    ORDER BY target_id, occurred_at DESC, id DESC
  ) last_switch WHERE last_switch.target_id = s.id AND last_switch.action = 'mch.slot.disabled'
);

-- Uptime gần nhất giúp nhận ra ESP khởi động lại sau một khoảng mất liên lạc.
ALTER TABLE machines ADD COLUMN last_uptime_sec bigint;

ALTER TABLE maintenance_tickets DROP CONSTRAINT chk_ticket_warranty_provider;
ALTER TABLE maintenance_tickets ADD CONSTRAINT chk_ticket_warranty_provider
  CHECK (warranty_provider IS NULL OR category = 'WARRANTY');
COMMENT ON COLUMN maintenance_tickets.warranty_provider IS 'Nhà cung cấp bảo hành, tùy chọn khi tạo phiếu WARRANTY.';

-- Down Migration
ALTER TABLE maintenance_tickets DROP CONSTRAINT chk_ticket_warranty_provider;
-- Giữ nguyên phiếu mới chưa có nhà cung cấp; áp lại quy tắc cũ cho các lần ghi sau rollback.
ALTER TABLE maintenance_tickets ADD CONSTRAINT chk_ticket_warranty_provider
  CHECK ((category = 'WARRANTY') = (warranty_provider IS NOT NULL)) NOT VALID;
ALTER TABLE machines DROP COLUMN last_uptime_sec;
ALTER TABLE machine_slots DROP COLUMN admin_enabled;
