-- Up Migration
--
-- Contract ADR-0037 mục 4: phí lưu kho ân hạn cố định mỗi ngày, trừ vào kỳ chi trả (FR-EXP-10 ÷ 12,
-- FR-SLT-32, 33, 50, 52, 53, FR-REV-08).
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này.

ALTER TABLE machine_slots
    ADD COLUMN grace_fee_per_day numeric(19,4) NOT NULL DEFAULT 0
        CONSTRAINT chk_slot_grace_fee_nonnegative CHECK (grace_fee_per_day >= 0);

COMMENT ON COLUMN machine_slots.grace_fee_per_day IS
    'Phí lưu kho mỗi ngày khi hóa đơn ở GRACE, Platform Super Admin đặt (FR-SLT-32, FR-EXP-11).';

ALTER TABLE slot_rentals
    ADD COLUMN grace_fee_per_day numeric(19,4)
        CONSTRAINT chk_rental_grace_fee_per_day_nonnegative CHECK (grace_fee_per_day >= 0);

COMMENT ON COLUMN slot_rentals.grace_fee_per_day IS
    'Ảnh chụp phí lưu kho mỗi ngày của slot lúc tạo hóa đơn (FR-SLT-33). Chỉ ghi một lần. NULL = hóa đơn '
    'tạo trước ADR-0037, không phát sinh phí.';
COMMENT ON COLUMN slot_rentals.grace_fee_amount IS
    'Phí ân hạn cộng vào hóa đơn theo cách cũ. Từ ADR-0037 luôn 0; phí nằm ở rental_grace_fees.';

-- SLT sở hữu: mỗi khoảng 24 giờ trong ân hạn là một dòng.
CREATE TABLE rental_grace_fees (
    id             uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    slot_rental_id uuid          NOT NULL,
    brand_id       uuid          NOT NULL,
    period_start   timestamptz   NOT NULL,
    amount         numeric(19,4) NOT NULL,
    waived_at      timestamptz,
    waived_reason  varchar(30),
    created_at     timestamptz   NOT NULL DEFAULT now(),

    CONSTRAINT uq_rental_grace_fee_period UNIQUE (slot_rental_id, period_start),
    CONSTRAINT uq_rental_grace_fee_brand UNIQUE (id, brand_id),
    CONSTRAINT fk_rental_grace_fee_rental_brand
        FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals (id, brand_id),
    CONSTRAINT chk_rental_grace_fee_amount CHECK (amount >= 0),
    CONSTRAINT chk_rental_grace_fee_waived_reason
        CHECK (waived_reason IN ('SUSPENDED', 'COMPENSATED', 'LIQUIDATED')),
    CONSTRAINT chk_rental_grace_fee_waived
        CHECK ((waived_at IS NULL) = (waived_reason IS NULL))
);

CREATE INDEX idx_rental_grace_fees_open
    ON rental_grace_fees (brand_id, period_start) WHERE waived_at IS NULL;

COMMENT ON TABLE rental_grace_fees IS
    'Sổ phí lưu kho ân hạn (FR-EXP-10, ADR-0037): mỗi khoảng 24 giờ tính từ ends_at là một dòng, ghi khi '
    'khoảng bắt đầu và trước grace_ends_at. Dư nợ = amount trừ tổng đã phân bổ ở brand_payout_grace_fees; '
    'khoản đã miễn có dư nợ 0.';
COMMENT ON COLUMN rental_grace_fees.waived_reason IS
    'SUSPENDED: khoảng bắt đầu lúc thương hiệu bị giữ. COMPENSATED: được bù ngày thuê. LIQUIDATED: còn dư '
    'sau khi chốt tháng hết ân hạn của hóa đơn đã thanh lý.';

-- REV sở hữu.
ALTER TABLE brand_payouts
    ADD COLUMN grace_fee_amount numeric(19,4) NOT NULL DEFAULT 0,
    ADD CONSTRAINT chk_payout_grace_fee_amount
        CHECK (grace_fee_amount >= 0 AND grace_fee_amount <= amount),
    ADD CONSTRAINT uq_brand_payout_brand UNIQUE (id, brand_id);

COMMENT ON COLUMN brand_payouts.amount IS
    'Doanh thu trước khi trừ phí ân hạn; số thực nhận = amount - grace_fee_amount (ADR-0037). DRAFT: số '
    'cộng dồn tạm, tính lại mỗi lần cập nhật. Từ CONFIRMED trở đi: số đã khóa, không đổi.';
COMMENT ON COLUMN brand_payouts.grace_fee_amount IS
    'Phí ân hạn đã trừ, bằng tổng brand_payout_grace_fees của kỳ. Ghi lúc chốt; kỳ DRAFT luôn 0.';

CREATE TABLE brand_payout_grace_fees (
    payout_id           uuid          NOT NULL,
    rental_grace_fee_id uuid          NOT NULL,
    brand_id            uuid          NOT NULL,
    amount              numeric(19,4) NOT NULL,

    PRIMARY KEY (payout_id, rental_grace_fee_id),
    CONSTRAINT fk_payout_grace_fee_payout_brand
        FOREIGN KEY (payout_id, brand_id) REFERENCES brand_payouts (id, brand_id),
    CONSTRAINT fk_payout_grace_fee_fee_brand
        FOREIGN KEY (rental_grace_fee_id, brand_id) REFERENCES rental_grace_fees (id, brand_id),
    CONSTRAINT chk_payout_grace_fee_amount_positive CHECK (amount > 0)
);

CREATE INDEX idx_payout_grace_fees_fee ON brand_payout_grace_fees (rental_grace_fee_id);

COMMENT ON TABLE brand_payout_grace_fees IS
    'Phần phí ân hạn đã trừ vào từng kỳ chi trả (FR-REV-08). Chỉ REV ghi, lúc chốt kỳ. Một khoản phí có '
    'thể chia cho nhiều kỳ; tổng không vượt khoản phí.';


-- Down Migration

DROP TABLE brand_payout_grace_fees;

ALTER TABLE brand_payouts
    DROP CONSTRAINT uq_brand_payout_brand,
    DROP CONSTRAINT chk_payout_grace_fee_amount,
    DROP COLUMN grace_fee_amount;

COMMENT ON COLUMN brand_payouts.amount IS
    'DRAFT: số cộng dồn tạm, tính lại mỗi lần cập nhật. Từ CONFIRMED trở đi: số đã khóa, không đổi.';

DROP TABLE rental_grace_fees;

COMMENT ON COLUMN slot_rentals.grace_fee_amount IS
    'Phí ân hạn của hóa đơn cũ chuyển sang hóa đơn gia hạn (FR-EXP-12, FR-SLT-36). 0 với hóa đơn mới.';

ALTER TABLE slot_rentals DROP COLUMN grace_fee_per_day;
ALTER TABLE machine_slots DROP COLUMN grace_fee_per_day;
