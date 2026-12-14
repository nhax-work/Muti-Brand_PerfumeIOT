-- Up Migration

ALTER TABLE empty_bottle_issues
    ADD COLUMN packing_photo_urls jsonb NOT NULL DEFAULT '[]',
    ADD CONSTRAINT chk_empty_issue_packing_photos
        CHECK (jsonb_typeof(packing_photo_urls) = 'array');

COMMENT ON COLUMN empty_bottle_issues.packing_photo_urls IS
    'ADR-0061: mảng URL ảnh đóng gói chai rỗng do Inventory Staff chụp khi xuất gửi cho brand.';

-- Down Migration

ALTER TABLE empty_bottle_issues
    DROP CONSTRAINT chk_empty_issue_packing_photos,
    DROP COLUMN packing_photo_urls;
