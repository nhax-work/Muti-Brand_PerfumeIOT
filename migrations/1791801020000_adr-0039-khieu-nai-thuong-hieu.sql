-- Up Migration
--
-- Contract ADR-0039: kênh khiếu nại của thương hiệu gửi nền tảng (FR-BND-12, 13, 14). Module BND sở hữu
-- brand_complaints và brand_complaint_messages. Ba kiểu enum mới được tạo và dùng ngay trong file này —
-- không phải thêm giá trị vào enum có sẵn, nên không vướng bẫy "unsafe use of new value".
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

CREATE TYPE brand_complaint_category AS ENUM
    ('SLOT_RENTAL', 'MACHINE', 'INVENTORY', 'ORDER', 'PAYOUT', 'ACCOUNT', 'OTHER');
CREATE TYPE brand_complaint_status AS ENUM ('OPEN', 'ANSWERED', 'CLOSED');
CREATE TYPE brand_complaint_author_side AS ENUM ('BRAND', 'PLATFORM');

CREATE TABLE brand_complaints (
    id               uuid                     PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_number bigint                   GENERATED ALWAYS AS IDENTITY,
    brand_id         uuid                     NOT NULL REFERENCES brands (id),
    created_by       uuid                     NOT NULL REFERENCES users (id),
    category         brand_complaint_category NOT NULL,
    subject          varchar(200)             NOT NULL,
    reference_text   varchar(100),
    status           brand_complaint_status   NOT NULL DEFAULT 'OPEN',
    last_message_at  timestamptz              NOT NULL,
    closed_at        timestamptz,
    closed_by        uuid                     REFERENCES users (id),
    created_at       timestamptz              NOT NULL DEFAULT now(),
    updated_at       timestamptz              NOT NULL DEFAULT now(),

    CONSTRAINT uq_brand_complaint_number UNIQUE (complaint_number),
    CONSTRAINT chk_brand_complaint_subject_not_blank CHECK (btrim(subject) <> ''),
    CONSTRAINT chk_brand_complaint_closed
        CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL)
               AND (status = 'CLOSED') = (closed_by IS NOT NULL))
);

CREATE INDEX idx_brand_complaints_brand
    ON brand_complaints (brand_id, status, last_message_at DESC);
CREATE INDEX idx_brand_complaints_status ON brand_complaints (status, last_message_at DESC);

CREATE TRIGGER trg_brand_complaints_set_updated_at
    BEFORE UPDATE ON brand_complaints
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

COMMENT ON TABLE brand_complaints IS
    'Phiếu khiếu nại Brand Admin gửi nền tảng về slot, máy, kho, đơn, chi trả hay tài khoản (ADR-0039, '
    'FR-BND-12). OPEN = chờ nền tảng, ANSWERED = chờ thương hiệu, CLOSED = kết thúc, không mở lại. '
    'Khiếu nại số liệu kỳ chi trả đã chốt vẫn đi theo brand_payouts.dispute_* (FR-SLT-54).';
COMMENT ON COLUMN brand_complaints.complaint_number IS
    'Số phiếu hiển thị (#123), tăng dần trên toàn nền tảng.';
COMMENT ON COLUMN brand_complaints.reference_text IS
    'Mã hóa đơn, đơn hàng, lô hay số phiếu cũ do thương hiệu tự ghi để nền tảng tra cứu; không phải khóa ngoại.';
COMMENT ON COLUMN brand_complaints.last_message_at IS
    'Thời điểm tin nhắn mới nhất — dùng để sắp danh sách phiếu.';

CREATE TABLE brand_complaint_messages (
    id             uuid                        PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_id   uuid                        NOT NULL REFERENCES brand_complaints (id),
    author_user_id uuid                        NOT NULL REFERENCES users (id),
    author_side    brand_complaint_author_side NOT NULL,
    body           text                        NOT NULL,
    created_at     timestamptz                 NOT NULL DEFAULT now(),

    CONSTRAINT chk_brand_complaint_message_length
        CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000)
);

CREATE INDEX idx_brand_complaint_messages_complaint
    ON brand_complaint_messages (complaint_id, created_at);

COMMENT ON TABLE brand_complaint_messages IS
    'Tin nhắn trên phiếu khiếu nại của thương hiệu (FR-BND-13). Chỉ thêm, không sửa hay xóa; tin đầu tiên '
    'là nội dung thương hiệu mô tả khi mở phiếu.';
COMMENT ON COLUMN brand_complaint_messages.author_side IS
    'Bên gửi, ghi lúc tạo theo phạm vi người gửi: BRAND (tài khoản thuộc thương hiệu) hoặc PLATFORM.';

-- Down Migration

DROP TABLE brand_complaint_messages;
DROP TABLE brand_complaints;
DROP TYPE brand_complaint_author_side;
DROP TYPE brand_complaint_status;
DROP TYPE brand_complaint_category;
