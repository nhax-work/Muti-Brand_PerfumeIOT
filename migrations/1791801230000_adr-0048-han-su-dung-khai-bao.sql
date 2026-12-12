-- Up Migration
--
-- Contract ADR-0048: hạn sử dụng do thương hiệu khai. Kho chỉ xem; lô và chai sinh lúc tiếp nhận lấy hạn
-- từ khai báo (FR-INV-22 AC5, FR-INV-26 AC7). Cột cho phép NULL vì khai báo tạo trước ADR-0048 chưa có hạn.
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

ALTER TABLE brand_shipment_declarations ADD COLUMN expiry_date date;

COMMENT ON COLUMN brand_shipment_declarations.expiry_date IS
    'Hạn sử dụng in trên chai, do thương hiệu khai (ADR-0048). Lúc tiếp nhận thành expires_at của lô và '
    'chai: hết ngày này theo giờ Việt Nam. NULL với khai báo tạo trước ADR-0048.';


-- Down Migration

ALTER TABLE brand_shipment_declarations DROP COLUMN expiry_date;
