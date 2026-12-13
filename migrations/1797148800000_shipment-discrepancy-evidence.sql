-- Up Migration
ALTER TABLE brand_shipment_declarations
    ADD COLUMN discrepancy_evidence jsonb NOT NULL DEFAULT '[]',
    ADD CONSTRAINT chk_shipment_discrepancy_evidence
        CHECK (jsonb_typeof(discrepancy_evidence) = 'array' AND jsonb_array_length(discrepancy_evidence) <= 3);
COMMENT ON COLUMN brand_shipment_declarations.discrepancy_evidence IS
    'Bằng chứng ảnh/video do kho tải khi đối soát (ADR-0055). Lệch số lượng phải có ít nhất một tệp; phiếu cũ giữ mảng rỗng.';

-- Down Migration
ALTER TABLE brand_shipment_declarations DROP COLUMN discrepancy_evidence;
