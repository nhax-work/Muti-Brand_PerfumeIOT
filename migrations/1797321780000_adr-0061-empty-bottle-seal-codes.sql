-- Up Migration

ALTER TABLE empty_bottle_issues
    ADD COLUMN seal_codes jsonb NOT NULL DEFAULT '[]',
    ADD CONSTRAINT chk_empty_issue_seal_codes
        CHECK (jsonb_typeof(seal_codes) = 'array');

COMMENT ON COLUMN empty_bottle_issues.seal_codes IS
    'ADR-0061: mảng mã tem niêm phong hệ thống tự sinh theo số chai rỗng brand xác nhận đã nhận. '
    'Ẩn (null) đối với Inventory Staff.';

-- Down Migration

ALTER TABLE empty_bottle_issues
    DROP CONSTRAINT chk_empty_issue_seal_codes,
    DROP COLUMN seal_codes;
