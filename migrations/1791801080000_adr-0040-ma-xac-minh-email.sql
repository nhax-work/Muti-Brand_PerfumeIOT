-- Up Migration
--
-- Contract ADR-0040: xác minh email chỉ dùng mã 6 số ngay trong bước đăng ký thương hiệu (FR-USR-07).
-- Module AUTH sở hữu email_verifications. Bỏ NOT NULL ở token_hash/expires_at (legacy) để bản ghi mới
-- chỉ lưu mã 6 số được băm kèm id (code_hash), thời hạn mã, bộ đếm nhập sai và mốc gửi gần nhất.
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

ALTER TABLE email_verifications
    ALTER COLUMN token_hash DROP NOT NULL,
    ALTER COLUMN expires_at DROP NOT NULL,
    DROP CONSTRAINT chk_email_verification_expiry,
    ADD CONSTRAINT chk_email_verification_expiry
        CHECK (expires_at IS NULL OR expires_at > created_at),
    ADD COLUMN code_hash            char(64),
    ADD COLUMN code_expires_at      timestamptz,
    ADD COLUMN code_failed_attempts smallint    NOT NULL DEFAULT 0,
    ADD COLUMN last_sent_at         timestamptz NOT NULL DEFAULT now(),
    ADD CONSTRAINT chk_email_verification_code
        CHECK ((code_hash IS NULL) = (code_expires_at IS NULL)),
    ADD CONSTRAINT chk_email_verification_code_attempts
        CHECK (code_failed_attempts >= 0);

COMMENT ON COLUMN email_verifications.token_hash IS
    'SHA-256 (hex) của token liên kết cũ (legacy trước ADR-0040). NULL với bản ghi chỉ dùng mã 6 số.';
COMMENT ON COLUMN email_verifications.expires_at IS
    'Thời điểm hết hạn của token liên kết cũ (legacy trước ADR-0040). NULL với bản ghi chỉ dùng mã 6 số.';
COMMENT ON COLUMN email_verifications.code_hash IS
    'SHA-256 (hex) của `${id}:${code}` cho mã 6 số gửi qua email (ADR-0040). NULL = không có mã hiệu lực.';
COMMENT ON COLUMN email_verifications.code_expires_at IS
    'Thời điểm hết hạn của mã 6 số (EMAIL_VERIFICATION_CODE_TTL_MIN phút). NULL cùng lúc với code_hash.';
COMMENT ON COLUMN email_verifications.code_failed_attempts IS
    'Số lần nhập sai mã 6 số liên tiếp; đạt EMAIL_VERIFICATION_CODE_MAX_ATTEMPTS thì hủy mã (code_hash = NULL).';
COMMENT ON COLUMN email_verifications.last_sent_at IS
    'Thời điểm gửi mã xác minh gần nhất — dùng kiểm tra cooldown EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC.';

-- Down Migration

ALTER TABLE email_verifications
    DROP CONSTRAINT chk_email_verification_code_attempts,
    DROP CONSTRAINT chk_email_verification_code,
    DROP COLUMN last_sent_at,
    DROP COLUMN code_failed_attempts,
    DROP COLUMN code_expires_at,
    DROP COLUMN code_hash,
    DROP CONSTRAINT chk_email_verification_expiry,
    ADD CONSTRAINT chk_email_verification_expiry
        CHECK (expires_at > created_at),
    ALTER COLUMN expires_at SET NOT NULL,
    ALTER COLUMN token_hash SET NOT NULL;
