-- Up Migration
--
-- Contract ADR-0038 mục 1: phiếu bảo trì tự tạo từ cảnh báo nghiêm trọng (FR-ALR-13). Mỗi cảnh báo tối
-- đa một phiếu, cưỡng chế ở CSDL. Trước file này không có đường nào ghi source_alert_id, nên dữ liệu
-- cũ không vi phạm.
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

CREATE UNIQUE INDEX uq_ticket_source_alert ON maintenance_tickets (source_alert_id)
    WHERE source_alert_id IS NOT NULL;

COMMENT ON INDEX uq_ticket_source_alert IS
    'Mỗi cảnh báo tối đa một phiếu bảo trì tự tạo (FR-ALR-13, ADR-0038 mục 1).';

-- Down Migration

DROP INDEX uq_ticket_source_alert;
