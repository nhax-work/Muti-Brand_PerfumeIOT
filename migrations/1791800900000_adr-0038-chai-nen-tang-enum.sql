-- Up Migration
--
-- ADR-0038 mục 5.1 — kiểu và giá trị enum của bước chiết, tách khỏi file dùng chúng (docs/MIGRATIONS.md
-- "Bẫy: thêm giá trị mới vào enum"). File sau (1791800960000_*) so `bottles.status` qua `::text`, không ép
-- chuỗi thành giá trị DECANTED.
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

-- Chai gốc thương hiệu gửi tới, hay chai của nền tảng mà kho chiết sang để lắp vào máy.
CREATE TYPE bottle_kind AS ENUM ('ORIGINAL', 'PLATFORM');

-- Chai gốc đã mở và rót hết sang chai nền tảng. Trạng thái cuối, chai không còn hàng.
ALTER TYPE bottle_status ADD VALUE IF NOT EXISTS 'DECANTED';


-- Down Migration
--
-- PostgreSQL không xóa được giá trị khỏi enum (docs/MIGRATIONS.md). DECANTED ở lại nhưng không cột nào dùng
-- tới sau khi lùi file 1791800960000_*.
DROP TYPE bottle_kind;
