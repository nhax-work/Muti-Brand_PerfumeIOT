-- Up Migration
--
-- Contract ADR-0038 mục 2: phiếu bảo hành là phiếu bảo trì có category = 'WARRANTY' (FR-MNT-20). Phiếu
-- bảo hành bắt buộc có nhà cung cấp; mã phiếu bảo hành của nhà cung cấp nhập sau được. Phiếu khác không
-- có hai trường này. Trước file này không có phiếu nào mang category 'WARRANTY', nên dữ liệu cũ không vi
-- phạm ràng buộc.
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

ALTER TABLE maintenance_tickets
    ADD COLUMN warranty_provider  varchar(200),
    ADD COLUMN warranty_reference varchar(100),
    ADD CONSTRAINT chk_ticket_warranty_provider
        CHECK ((category = 'WARRANTY') = (warranty_provider IS NOT NULL)),
    ADD CONSTRAINT chk_ticket_warranty_reference
        CHECK (warranty_reference IS NULL OR category = 'WARRANTY');

COMMENT ON COLUMN maintenance_tickets.warranty_provider IS
    'Nhà cung cấp nhận sửa theo bảo hành. Bắt buộc với phiếu WARRANTY, NULL với phiếu khác (FR-MNT-20).';
COMMENT ON COLUMN maintenance_tickets.warranty_reference IS
    'Mã phiếu bảo hành của nhà cung cấp, nhập khi gửi bảo hành. Chỉ phiếu WARRANTY có (FR-MNT-20).';

-- Down Migration

ALTER TABLE maintenance_tickets
    DROP CONSTRAINT chk_ticket_warranty_reference,
    DROP CONSTRAINT chk_ticket_warranty_provider,
    DROP COLUMN warranty_reference,
    DROP COLUMN warranty_provider;
