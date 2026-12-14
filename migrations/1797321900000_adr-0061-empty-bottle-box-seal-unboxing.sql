-- Up Migration

ALTER TABLE empty_bottle_issues
    ADD COLUMN box_seal_code varchar(16),
    ADD COLUMN unboxing_evidence jsonb NOT NULL DEFAULT '[]',
    ADD CONSTRAINT chk_empty_issue_unboxing_evidence
        CHECK (jsonb_typeof(unboxing_evidence) = 'array' AND jsonb_array_length(unboxing_evidence) <= 3);

COMMENT ON COLUMN empty_bottle_issues.box_seal_code IS
    'ADR-0061: mã tem niêm phong dán thùng gửi chai rỗng cho brand (sinh khi kho xuất).';
COMMENT ON COLUMN empty_bottle_issues.unboxing_evidence IS
    'ADR-0061: bằng chứng ảnh/video khui thùng chai rỗng do brand tải khi xác nhận nhận hàng.';

-- Down Migration

ALTER TABLE empty_bottle_issues
    DROP CONSTRAINT chk_empty_issue_unboxing_evidence,
    DROP COLUMN unboxing_evidence,
    DROP COLUMN box_seal_code;
