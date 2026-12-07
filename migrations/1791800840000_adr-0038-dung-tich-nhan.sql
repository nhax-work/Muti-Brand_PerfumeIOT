-- Up Migration
--
-- Contract ADR-0038 mục 4: kho ghi dung tích thực nhận của chai thương hiệu gửi tới (FR-INV-24, 25, 26).
-- Lệch dung tích với khai báo thì khai báo vào DISCREPANCY như lệch số lượng. NULL với phiếu nhận trước
-- file này và phiếu chưa nhận hay nhận 0 chai.
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

ALTER TABLE brand_shipment_declarations
    ADD COLUMN received_bottle_volume_ml numeric(14,4),
    ADD CONSTRAINT chk_received_bottle_volume_positive
        CHECK (received_bottle_volume_ml IS NULL OR received_bottle_volume_ml > 0);

COMMENT ON COLUMN brand_shipment_declarations.received_bottle_volume_ml IS
    'Dung tích ghi trên nhãn chai kho thực nhận (ADR-0038 mục 4). Khác declared_bottle_volume_ml thì khai '
    'báo vào DISCREPANCY. Chai sinh lúc nhận lấy số này làm initial_volume_ml. NULL với phiếu chưa nhận, '
    'nhận 0 chai hoặc nhận trước ADR-0038.';
COMMENT ON COLUMN brand_shipment_declarations.declared_bottle_volume_ml IS
    'Ảnh chụp dung tích sản phẩm (fragrance_products.full_bottle_volume_ml) lúc khai báo — dung tích sản '
    'phẩm sửa được sau đó (ADR-0038 mục 4).';
COMMENT ON COLUMN brand_shipment_declarations.discrepancy_notes IS
    'Bắt buộc khi received_quantity khác declared_quantity, hoặc received_bottle_volume_ml khác '
    'declared_bottle_volume_ml (FR-INV-25, ADR-0038 mục 4).';

-- Down Migration

COMMENT ON COLUMN brand_shipment_declarations.discrepancy_notes IS
    'Bắt buộc khi received_quantity khác declared_quantity (FR-INV-25).';
COMMENT ON COLUMN brand_shipment_declarations.declared_bottle_volume_ml IS NULL;
ALTER TABLE brand_shipment_declarations
    DROP CONSTRAINT chk_received_bottle_volume_positive,
    DROP COLUMN received_bottle_volume_ml;
