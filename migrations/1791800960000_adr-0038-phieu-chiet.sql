-- Up Migration
--
-- Contract ADR-0038 mục 5: kho chiết chai gốc của thương hiệu sang chai nền tảng, dán tem niêm phong, rồi mới
-- lắp chai nền tảng vào máy (FR-INV-40, FR-INV-41). Dùng chung bảng `bottles` (phương án 1 của ADR).
-- Cần file 1791800900000_* (bottle_kind, DECANTED) chạy trước. File này không ép chuỗi thành DECANTED, nên
-- chạy được trong cùng transaction với file đó.
-- Mọi chai đang có thành ORIGINAL (giá trị mặc định); chai đang lắp chạy tới khi tháo (mục 5.6).
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

CREATE TABLE decant_sessions (
    id                uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id          uuid          NOT NULL REFERENCES brands (id),
    batch_id          uuid          NOT NULL REFERENCES inventory_batches (id),
    original_count    int           NOT NULL,
    volume_in_ml      numeric(14,4) NOT NULL,
    volume_out_ml     numeric(14,4) NOT NULL,
    loss_ml           numeric(14,4) NOT NULL,
    notes             text,
    photos            jsonb         NOT NULL DEFAULT '[]',
    performed_by      uuid          NOT NULL REFERENCES users (id),
    created_at        timestamptz   NOT NULL DEFAULT now(),

    CONSTRAINT chk_decant_original_count_positive CHECK (original_count > 0),
    CONSTRAINT chk_decant_volume_in_positive      CHECK (volume_in_ml > 0),
    CONSTRAINT chk_decant_volume_out_positive     CHECK (volume_out_ml > 0),
    CONSTRAINT chk_decant_loss_nonnegative        CHECK (loss_ml >= 0),
    CONSTRAINT chk_decant_volume_balance          CHECK (volume_in_ml = volume_out_ml + loss_ml),
    CONSTRAINT chk_decant_photos_array            CHECK (jsonb_typeof(photos) = 'array'),
    CONSTRAINT uq_decant_session_id_brand         UNIQUE (id, brand_id),
    CONSTRAINT fk_decant_batch_same_brand
        FOREIGN KEY (batch_id, brand_id) REFERENCES inventory_batches (id, brand_id)
);

CREATE INDEX idx_decant_sessions_brand_created ON decant_sessions (brand_id, created_at);
CREATE INDEX idx_decant_sessions_batch         ON decant_sessions (batch_id);

COMMENT ON TABLE decant_sessions IS
    'Phiếu chiết (FR-INV-40, ADR-0038 mục 5.2): kho mở nguyên originalCount chai gốc của một lô, rót hết '
    'sang các chai nền tảng. Chỉ thêm, không sửa, không xóa; chiết sai thì ghi điều chỉnh tồn kho.';
COMMENT ON COLUMN decant_sessions.volume_in_ml IS
    'Tổng current_estimated_ml của các chai gốc đã mở, đọc lúc chiết.';
COMMENT ON COLUMN decant_sessions.volume_out_ml IS
    'Tổng dung tích thực rót vào các chai nền tảng sinh ra.';
COMMENT ON COLUMN decant_sessions.loss_ml IS
    'Hao hụt = volume_in_ml − volume_out_ml. Quá DECANT_LOSS_MAX_PERCENT phần trăm thì bắt buộc notes và '
    'thông báo cho thương hiệu.';
COMMENT ON COLUMN decant_sessions.photos IS
    'Mảng {"url": …}: ảnh chai gốc còn niêm phong của nhà sản xuất trước khi mở. Ít nhất một ảnh.';

ALTER TABLE bottles
    ADD COLUMN kind              bottle_kind NOT NULL DEFAULT 'ORIGINAL',
    ADD COLUMN decant_session_id uuid,
    ADD COLUMN seal_code         varchar(16),
    ADD CONSTRAINT uq_bottle_seal_code UNIQUE (seal_code),
    ADD CONSTRAINT fk_bottle_decant_same_brand
        FOREIGN KEY (decant_session_id, brand_id) REFERENCES decant_sessions (id, brand_id),
    ADD CONSTRAINT chk_bottle_platform_sealed
        CHECK (kind = 'ORIGINAL'
               OR (decant_session_id IS NOT NULL AND seal_code IS NOT NULL
                   AND status::text <> 'DECANTED')),
    ADD CONSTRAINT chk_bottle_original_decanted
        CHECK (kind = 'PLATFORM'
               OR (seal_code IS NULL
                   AND (decant_session_id IS NOT NULL) = (status::text = 'DECANTED')));

CREATE INDEX idx_bottles_decant_session ON bottles (decant_session_id);

COMMENT ON COLUMN bottles.kind IS
    'ORIGINAL: chai gốc thương hiệu gửi tới. PLATFORM: chai nền tảng kho chiết ra; chỉ chai này lắp được '
    'vào máy (FR-INV-41, ADR-0038 mục 5).';
COMMENT ON COLUMN bottles.decant_session_id IS
    'Chai gốc: phiếu chiết đã mở nó (chỉ khi DECANTED). Chai nền tảng: phiếu chiết đã tạo ra nó.';
COMMENT ON COLUMN bottles.seal_code IS
    'Mã tem niêm phong dán trên chai nền tảng: 10 ký tự Crockford base32, lưu không dấu gạch. Không trả cho '
    'thương hiệu, không ghi vào AuditLog hay thông báo (ADR-0038 mục 5.3).';

COMMENT ON COLUMN storage_compensations.bottle_retail_price IS
    'Giá trị hàng trong chai lúc hỏng = full_bottle_retail_price × current_estimated_ml / '
    'full_bottle_volume_ml, làm tròn nửa lên tới đồng (ADR-0038 mục 5.5). Với chai gốc chưa mở bằng giá bán '
    'lẻ. Giữ tên cột cũ.';


-- Down Migration

COMMENT ON COLUMN storage_compensations.bottle_retail_price IS NULL;
DROP INDEX idx_bottles_decant_session;
ALTER TABLE bottles
    DROP CONSTRAINT chk_bottle_original_decanted,
    DROP CONSTRAINT chk_bottle_platform_sealed,
    DROP CONSTRAINT fk_bottle_decant_same_brand,
    DROP CONSTRAINT uq_bottle_seal_code,
    DROP COLUMN seal_code,
    DROP COLUMN decant_session_id,
    DROP COLUMN kind;
DROP TABLE decant_sessions;
