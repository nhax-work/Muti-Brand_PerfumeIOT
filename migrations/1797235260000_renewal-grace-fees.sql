-- Up Migration
ALTER TABLE rental_grace_fees
  ADD COLUMN renewal_checkout_id uuid,
  ADD COLUMN renewal_amount numeric(19,4) NOT NULL DEFAULT 0,
  ADD CONSTRAINT fk_grace_fee_checkout_brand FOREIGN KEY (renewal_checkout_id, brand_id) REFERENCES rental_checkouts (id, brand_id),
  ADD CONSTRAINT ck_grace_fee_renewal_amount CHECK (
    renewal_amount >= 0 AND renewal_amount <= amount AND
    ((renewal_checkout_id IS NULL AND renewal_amount = 0) OR (renewal_checkout_id IS NOT NULL AND renewal_amount > 0))
  );
CREATE INDEX idx_grace_fee_renewal_checkout ON rental_grace_fees (renewal_checkout_id) WHERE renewal_checkout_id IS NOT NULL;
COMMENT ON COLUMN rental_grace_fees.renewal_checkout_id IS 'ADR-0058: phiên gia hạn giữ phần phí chưa thu; paid_at của phiên xác định đã thu. Phiên hết hạn/hủy giải phóng phần giữ.';
COMMENT ON COLUMN rental_grace_fees.renewal_amount IS 'ADR-0058: phí thu qua gia hạn, không trừ lại vào chi trả. Có thể nhỏ hơn amount vì đã trừ một phần qua chi trả.';
COMMENT ON COLUMN slot_rentals.grace_fee_amount IS 'Phí ân hạn chốt vào hóa đơn gia hạn (ADR-0058); phần đã thu qua kỳ chi trả không cộng lại.';
COMMENT ON TABLE rental_grace_fees IS
    'Sổ phí lưu kho ân hạn (FR-EXP-10, ADR-0037): mỗi khoảng 24 giờ tính từ ends_at là một dòng, ghi khi '
    'khoảng bắt đầu và trước grace_ends_at. Dư nợ = amount trừ tổng đã phân bổ ở brand_payout_grace_fees và renewal_amount khi checkout đã trả; '
    'khoản đã miễn có dư nợ 0.';

-- Down Migration
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM rental_grace_fees f JOIN rental_checkouts rc ON rc.id=f.renewal_checkout_id WHERE rc.paid_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Không rollback sổ phí đã thu qua gia hạn nếu chưa đối soát dữ liệu thanh toán';
  END IF;
END $$;
ALTER TABLE rental_grace_fees DROP COLUMN renewal_checkout_id, DROP COLUMN renewal_amount;
