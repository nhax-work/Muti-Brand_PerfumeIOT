-- Up Migration

-- ADR-0062 mục 4: khách chạm "Tôi đã sẵn sàng" trên kiosk rồi máy chủ mới tạo lệnh xịt (FR-ORD-43).
ALTER TABLE orders
    ADD COLUMN ready_confirmed_at timestamptz,
    ADD CONSTRAINT chk_order_ready_after_paid
        CHECK (ready_confirmed_at IS NULL OR (paid_at IS NOT NULL AND ready_confirmed_at >= paid_at));

COMMENT ON COLUMN orders.ready_confirmed_at IS
    'Lúc khách chạm "Tôi đã sẵn sàng" trên kiosk (FR-ORD-43, ADR-0062). NULL khi khách chưa chạm: '
    'đơn PAID chỉ được tạo lệnh khi đã có giá trị này hoặc đã quá paid_at + READY_CONFIRM_MAX_SEC.';

-- Down Migration

ALTER TABLE orders
    DROP CONSTRAINT chk_order_ready_after_paid,
    DROP COLUMN ready_confirmed_at;
