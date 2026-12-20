-- Up Migration

-- ADR-0062 mục 1: máy báo bình bị rút khỏi slot đang có chai thì khóa slot tới khi có người đối chiếu
-- mã tem (FR-MCH-21, FR-ALR-19).
ALTER TABLE machine_slots
    ADD COLUMN bottle_check_required_at timestamptz;

COMMENT ON COLUMN machine_slots.bottle_check_required_at IS
    'Lúc máy báo bình bị rút khỏi slot đang có chai mà không có phiếu nạp mở (FR-MCH-21, ADR-0062). '
    'Khác NULL thì slot không nhận đơn mới. Gỡ khi đóng phiếu nạp của slot, hoặc khi nhân sự nền tảng '
    'nhập lại mã tem của chai đang lắp lúc công tắc không báo ABSENT.';

-- ADR-0062 mục 2: bằng chứng công tắc bình lúc đóng phiếu nạp (FR-INV-43). Phiếu đóng trước ADR này
-- để NULL cả hai cột.
ALTER TABLE refill_sessions
    ADD COLUMN bottle_presence_at_close varchar(10),
    ADD COLUMN bottle_swap_observed     boolean,
    ADD CONSTRAINT chk_refill_bottle_presence_at_close
        CHECK (bottle_presence_at_close IS NULL OR bottle_presence_at_close IN ('PRESENT', 'UNKNOWN')),
    ADD CONSTRAINT chk_refill_bottle_evidence_together
        CHECK ((bottle_presence_at_close IS NULL) = (bottle_swap_observed IS NULL));

COMMENT ON COLUMN refill_sessions.bottle_presence_at_close IS
    'Công tắc bình lúc đóng phiếu (FR-INV-43, ADR-0062): PRESENT, hoặc UNKNOWN khi máy không xác nhận '
    'được bình. ABSENT không có vì phiếu bị từ chối đóng. NULL với phiếu đóng trước ADR-0062.';
COMMENT ON COLUMN refill_sessions.bottle_swap_observed IS
    'true khi trong lúc phiếu mở máy đã báo ABSENT rồi sau đó báo PRESENT — bằng chứng bình đã được '
    'rút ra và cắm lại (FR-INV-43, ADR-0062).';

-- Down Migration

ALTER TABLE refill_sessions
    DROP CONSTRAINT chk_refill_bottle_evidence_together,
    DROP CONSTRAINT chk_refill_bottle_presence_at_close,
    DROP COLUMN bottle_swap_observed,
    DROP COLUMN bottle_presence_at_close;

ALTER TABLE machine_slots
    DROP COLUMN bottle_check_required_at;
