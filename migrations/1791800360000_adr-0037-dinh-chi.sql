-- Up Migration
--
-- Contract ADR-0037 mục 3: giữ tiền, giữ hàng khi thương hiệu bị đình chỉ hoặc vô hiệu hóa (FR-BND-11).
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

ALTER TABLE brands ADD COLUMN suspended_at timestamptz;

-- Không biết các thương hiệu này bị giữ từ lúc nào, nên tính từ lúc migration.
UPDATE brands SET suspended_at = now() WHERE status <> 'ACTIVE';

ALTER TABLE brands
    ADD CONSTRAINT chk_brand_suspended_at CHECK ((status = 'ACTIVE') = (suspended_at IS NULL));

COMMENT ON COLUMN brands.suspended_at IS
    'Lúc rời ACTIVE. Đổi giữa SUSPENDED và DISABLED không làm mới mốc này; về ACTIVE thì xóa, sau khi đã '
    'dời các hạn đúng bằng thời gian bị giữ (FR-BND-11, ADR-0037 mục 3).';


-- Down Migration

ALTER TABLE brands
    DROP CONSTRAINT chk_brand_suspended_at,
    DROP COLUMN suspended_at;
