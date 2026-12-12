-- Up Migration
--
-- Contract ADR-0049: ảnh bằng chứng khi kho ghi nhận chai hư hỏng. Thương hiệu xem được cùng khoản bồi
-- thường; Super Admin dùng làm căn cứ trước khi chi trả. Chai hỏng trước ADR-0049 có mảng rỗng.
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

ALTER TABLE bottles
    ADD COLUMN damage_photos jsonb NOT NULL DEFAULT '[]',
    ADD CONSTRAINT chk_bottle_damage_photos CHECK (jsonb_typeof(damage_photos) = 'array');

COMMENT ON COLUMN bottles.damage_photos IS
    'Mảng URL ảnh hư hỏng trong MEDIA_STORAGE do Inventory Staff chụp lúc ghi nhận (ADR-0049). Ghi nhận qua '
    'POST /bottles/{id}/mark-damaged bắt buộc ít nhất một ảnh; rỗng với chai hỏng trước ADR-0049 hoặc hỏng '
    'khi vận chuyển trả hàng (bằng chứng nằm ở báo cáo hư hỏng của thương hiệu).';


-- Down Migration

ALTER TABLE bottles
    DROP CONSTRAINT chk_bottle_damage_photos,
    DROP COLUMN damage_photos;
