-- Up Migration

-- ADR-0065 mục 8: thương hiệu tự chiết khai dung tích của từng chai, không buộc cả lô cùng một dung tích.
-- Mảng song song với seal_codes (phần tử thứ i là dung tích chai dán tem thứ i). Khai báo cũ, hay client
-- chỉ gửi một dung tích chung, để mảng rỗng và vẫn dùng declared_bottle_volume_ml cho mọi chai.
ALTER TABLE brand_shipment_declarations
    ADD COLUMN declared_bottle_volumes_ml jsonb NOT NULL DEFAULT '[]',
    ADD CONSTRAINT chk_shipment_bottle_volumes_array
        CHECK (jsonb_typeof(declared_bottle_volumes_ml) = 'array'),
    ADD CONSTRAINT chk_shipment_bottle_volumes_match_seals
        CHECK (jsonb_array_length(declared_bottle_volumes_ml) = 0
               OR jsonb_array_length(declared_bottle_volumes_ml) = jsonb_array_length(seal_codes));

COMMENT ON COLUMN brand_shipment_declarations.declared_bottle_volumes_ml IS
    'ADR-0065: dung tích khai của từng chai, cùng thứ tự với seal_codes. Rỗng khi khai một dung tích chung '
    '(declared_bottle_volume_ml). Khác rỗng thì declared_bottle_volume_ml là dung tích lớn nhất trong mảng.';

-- Down Migration

ALTER TABLE brand_shipment_declarations
    DROP CONSTRAINT chk_shipment_bottle_volumes_match_seals,
    DROP CONSTRAINT chk_shipment_bottle_volumes_array,
    DROP COLUMN declared_bottle_volumes_ml;
