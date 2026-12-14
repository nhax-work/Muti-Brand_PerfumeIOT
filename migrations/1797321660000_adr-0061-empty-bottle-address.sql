-- Up Migration

ALTER TABLE empty_bottle_issues
    ADD COLUMN shipping_address text;

COMMENT ON COLUMN empty_bottle_issues.shipping_address IS
    'ADR-0061: địa chỉ nhận chai rỗng của thương hiệu (nhập tay hoặc lấy từ brands.address).';

-- Down Migration

ALTER TABLE empty_bottle_issues
    DROP COLUMN shipping_address;
