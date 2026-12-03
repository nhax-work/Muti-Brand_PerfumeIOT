-- Up Migration
--
-- Contract ADR-0037 mục 2: thành phần dễ gây dị ứng do thương hiệu khai (FR-PRD-01, 02, 07).
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

ALTER TABLE fragrance_products
    ADD COLUMN allergen_codes  text[] NOT NULL DEFAULT '{}',
    ADD COLUMN other_allergens varchar(500);

COMMENT ON COLUMN fragrance_products.allergen_codes IS
    'Mã chất dễ gây dị ứng do thương hiệu chọn, thuộc enum AllergenCode của openapi.yaml (API kiểm). Cùng '
    'other_allergens rỗng nghĩa là CHƯA KHAI, không phải là không có chất gây dị ứng (FR-PRD-07, ADR-0037).';
COMMENT ON COLUMN fragrance_products.other_allergens IS
    'Chất dễ gây dị ứng khác ngoài danh sách, thương hiệu tự nhập. Không lưu chuỗi rỗng (ADR-0037).';


-- Down Migration

ALTER TABLE fragrance_products
    DROP COLUMN other_allergens,
    DROP COLUMN allergen_codes;
