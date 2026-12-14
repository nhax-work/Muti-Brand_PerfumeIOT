-- Up Migration

ALTER TABLE empty_bottle_issues
    ADD COLUMN planned_volume_ml numeric(14,4),
    ADD CONSTRAINT chk_empty_issue_planned_volume_positive
        CHECK (planned_volume_ml IS NULL OR planned_volume_ml > 0);

COMMENT ON COLUMN empty_bottle_issues.planned_volume_ml IS
    'ADR-0061: tổng dung tích (ml) brand dự kiến chiết gửi về kho, làm căn cứ gợi ý số chai rỗng 500 ml.';

-- Down Migration

ALTER TABLE empty_bottle_issues
    DROP CONSTRAINT chk_empty_issue_planned_volume_positive,
    DROP COLUMN planned_volume_ml;
