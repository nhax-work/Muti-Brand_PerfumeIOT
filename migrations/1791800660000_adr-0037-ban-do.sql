-- Up Migration
--
-- Contract ADR-0037 mục 7: tọa độ địa điểm cho bản đồ slot trống (FR-SLT-62, FR-MCH-03).
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

ALTER TABLE locations
    ADD COLUMN latitude  numeric(9,6),
    ADD COLUMN longitude numeric(9,6),
    ADD CONSTRAINT chk_location_coordinates
        CHECK ((latitude IS NULL) = (longitude IS NULL)
               AND latitude BETWEEN -90 AND 90
               AND longitude BETWEEN -180 AND 180);

COMMENT ON COLUMN locations.latitude IS
    'Vĩ độ để hiện trên bản đồ slot trống (FR-SLT-62). NULL cùng longitude = chưa có tọa độ.';

-- Đếm đơn theo slot để chia mức quan tâm. Điều kiện không nhắc tới FORFEITED: trên CSDL trống, mọi
-- migration chạy chung một transaction nên chưa dùng được giá trị enum vừa thêm (docs/MIGRATIONS.md).
CREATE INDEX idx_orders_slot_counted ON orders (slot_id, status)
    WHERE paid_at IS NOT NULL;


-- Down Migration

DROP INDEX idx_orders_slot_counted;

ALTER TABLE locations
    DROP CONSTRAINT chk_location_coordinates,
    DROP COLUMN longitude,
    DROP COLUMN latitude;
