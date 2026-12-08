-- Up Migration
--
-- Contract ADR-0041: hủy phiếu chiết nhập sai khi chai nền tảng chưa được dùng (FR-INV-40 AC8). Chai gốc trở
-- lại kho với số ml lúc chiết (bottles.pre_decant_ml), chai nền tảng của phiếu bị xóa, phiếu giữ lại kèm
-- lý do và danh sách chai đã đổi.
-- So sánh status qua ::text vì DECANTED được thêm bằng ALTER TYPE … ADD VALUE ở 1791800900000_*.
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

ALTER TABLE decant_sessions
    ADD COLUMN cancelled_at      timestamptz,
    ADD COLUMN cancelled_by      uuid REFERENCES users (id),
    ADD COLUMN cancel_reason     text,
    ADD COLUMN cancelled_bottles jsonb NOT NULL DEFAULT '[]',
    ADD CONSTRAINT chk_decant_cancel_complete
        CHECK ((cancelled_at IS NULL) = (cancelled_by IS NULL)
               AND (cancelled_at IS NULL) = (cancel_reason IS NULL)),
    ADD CONSTRAINT chk_decant_cancelled_bottles_array
        CHECK (jsonb_typeof(cancelled_bottles) = 'array');

COMMENT ON TABLE decant_sessions IS
    'Phiếu chiết (FR-INV-40, ADR-0038 mục 5.2): kho mở nguyên originalCount chai gốc của một lô, rót hết '
    'sang các chai nền tảng. Không sửa, không xóa; nhập sai thì hủy khi chai nền tảng chưa dùng (ADR-0041), '
    'còn lại ghi điều chỉnh tồn kho.';
COMMENT ON COLUMN decant_sessions.cancelled_at IS
    'Thời điểm hủy phiếu (ADR-0041). Ba cột cancelled_at, cancelled_by, cancel_reason cùng NULL hoặc cùng có '
    'giá trị.';
COMMENT ON COLUMN decant_sessions.cancelled_bottles IS
    'Mảng {"identifier", "kind", "volumeMl"}: các chai phiếu đã đổi, ghi lúc hủy (ADR-0041). Không chứa mã '
    'tem. Số chai PLATFORM trong mảng được cộng vào số thứ tự chai nền tảng để mã chai không dùng lại.';

ALTER TABLE bottles ADD COLUMN pre_decant_ml numeric(14,4);

-- Chai gốc đã chiết trước ADR-0041: số ml lúc chiết nằm ở AuditLog ghi cùng transaction chiết.
UPDATE bottles b
   SET pre_decant_ml = coalesce(
         (SELECT (a.before_data ->> 'currentEstimatedMl')::numeric
            FROM audit_logs a
           WHERE a.action = 'inv.bottle.decanted' AND a.target_id = b.id
           ORDER BY a.occurred_at DESC
           LIMIT 1),
         b.initial_volume_ml)
 WHERE b.kind = 'ORIGINAL' AND b.status::text = 'DECANTED';

ALTER TABLE bottles
    ADD CONSTRAINT chk_bottle_pre_decant_ml
        CHECK (kind = 'PLATFORM'
               OR (pre_decant_ml IS NOT NULL) = (status::text = 'DECANTED'));

COMMENT ON COLUMN bottles.pre_decant_ml IS
    'Chai gốc đã chiết: current_estimated_ml ngay trước khi chiết, để hủy phiếu chiết trả lại đúng số ml '
    '(ADR-0041). NULL với chai chưa chiết và chai nền tảng.';


-- Down Migration

ALTER TABLE bottles
    DROP CONSTRAINT chk_bottle_pre_decant_ml,
    DROP COLUMN pre_decant_ml;
COMMENT ON TABLE decant_sessions IS
    'Phiếu chiết (FR-INV-40, ADR-0038 mục 5.2): kho mở nguyên originalCount chai gốc của một lô, rót hết '
    'sang các chai nền tảng. Chỉ thêm, không sửa, không xóa; chiết sai thì ghi điều chỉnh tồn kho.';
ALTER TABLE decant_sessions
    DROP CONSTRAINT chk_decant_cancelled_bottles_array,
    DROP CONSTRAINT chk_decant_cancel_complete,
    DROP COLUMN cancelled_bottles,
    DROP COLUMN cancel_reason,
    DROP COLUMN cancelled_by,
    DROP COLUMN cancelled_at;
