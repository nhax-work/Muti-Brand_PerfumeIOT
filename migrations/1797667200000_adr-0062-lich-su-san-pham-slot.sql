-- Up Migration
--
-- ADR-0062 mục 5: lịch sử sản phẩm theo slot (FR-SLT-63). Mỗi dòng là một giai đoạn một hóa đơn bán một
-- sản phẩm trên một slot. Bảng do trigger trên slot_rentals ghi, vì hóa đơn bị sửa ở nhiều nơi (SLT, EXP,
-- đổi slot, chuyển slot khi gỡ máy); ghi tay từng nơi dễ sót.
-- spec/contracts/schema.sql đã được cập nhật để mô tả trạng thái lược đồ sau file này (§10j).

CREATE TABLE slot_product_periods (
    id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    -- CASCADE từ hóa đơn và sản phẩm chỉ phục vụ dọn dữ liệu test: nghiệp vụ không xóa cứng hai bảng đó
    -- (sản phẩm ngừng bán chỉ chuyển DISCONTINUED). Từ slot thì không CASCADE: xóa slot đã có lịch sử
    -- phải bị từ chối (FR-SLT-02, test_FR_SLT_02_no_foreign_key_cascades_from_slot).
    slot_rental_id       uuid        NOT NULL REFERENCES slot_rentals (id) ON DELETE CASCADE,
    slot_id              uuid        NOT NULL REFERENCES machine_slots (id),
    fragrance_product_id uuid        NOT NULL REFERENCES fragrance_products (id) ON DELETE CASCADE,
    started_at           timestamptz NOT NULL,
    ended_at             timestamptz,

    CONSTRAINT chk_slot_product_period_range
        CHECK (ended_at IS NULL OR ended_at > started_at)
);

-- Mỗi hóa đơn có nhiều nhất một giai đoạn đang mở.
CREATE UNIQUE INDEX uq_slot_product_period_open
    ON slot_product_periods (slot_rental_id) WHERE ended_at IS NULL;
CREATE INDEX idx_slot_product_periods_rental ON slot_product_periods (slot_rental_id, started_at);
CREATE INDEX idx_slot_product_periods_slot   ON slot_product_periods (slot_id, started_at);

COMMENT ON TABLE slot_product_periods IS
    'Lịch sử sản phẩm theo slot (ADR-0062 mục 5, FR-SLT-63): mỗi dòng là một giai đoạn hóa đơn bán một '
    'sản phẩm trên một slot. Chỉ trigger trg_slot_rentals_product_period ghi; người gán nằm trong nhật '
    'ký slt.slot_rental.product_assigned.';
COMMENT ON COLUMN slot_product_periods.started_at IS
    'Lúc bắt đầu bán: gán sản phẩm, kích hoạt hóa đơn gia hạn, hoặc chuyển sang slot mới.';
COMMENT ON COLUMN slot_product_periods.ended_at IS
    'NULL khi đang bán. Đóng khi đổi sản phẩm, đổi slot, hoặc hóa đơn RENEWED, CLOSED, TERMINATED.';

-- Hóa đơn đang bán sản phẩm: có sản phẩm, và ở trạng thái bán được hoặc DRAFT chờ nạp hàng của lần thuê
-- đầu. Hóa đơn gia hạn còn DRAFT chưa tính, vì hóa đơn cũ vẫn đang bán trên slot đó. So sánh qua ::text như
-- các ràng buộc khác trên slot_rentals.
CREATE FUNCTION fn_rental_sells_product(
    p_status     slot_rental_status,
    p_product_id uuid,
    p_paid_at    timestamptz,
    p_previous   uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
    SELECT p_product_id IS NOT NULL
       AND (p_status::text IN ('ACTIVE', 'EXPIRING', 'GRACE', 'LIQUIDATED')
            OR (p_status::text = 'DRAFT' AND p_paid_at IS NOT NULL AND p_previous IS NULL));
$$;

CREATE FUNCTION fn_slot_rentals_product_period()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    was_open boolean := false;
    is_open  boolean := fn_rental_sells_product(
        NEW.status, NEW.fragrance_product_id, NEW.paid_at, NEW.previous_rental_id);
    v_at     timestamptz := now();
BEGIN
    IF TG_OP = 'UPDATE' THEN
        was_open := fn_rental_sells_product(
            OLD.status, OLD.fragrance_product_id, OLD.paid_at, OLD.previous_rental_id);
        IF was_open AND is_open
           AND OLD.slot_id = NEW.slot_id
           AND OLD.fragrance_product_id = NEW.fragrance_product_id THEN
            RETURN NULL;
        END IF;
        -- Giai đoạn mở ngay trong transaction này thì không dài chút nào: xóa thay vì đóng.
        DELETE FROM slot_product_periods
         WHERE slot_rental_id = NEW.id AND ended_at IS NULL AND started_at >= v_at;
        UPDATE slot_product_periods
           SET ended_at = v_at
         WHERE slot_rental_id = NEW.id AND ended_at IS NULL;
    ELSIF is_open THEN
        -- Hóa đơn tạo thẳng ở trạng thái đang bán (dữ liệu mẫu, hóa đơn cũ): bán từ mốc sớm hơn giữa lúc gán
        -- sản phẩm và starts_at.
        v_at := least(NEW.product_assigned_at, NEW.starts_at, now());
    END IF;

    IF is_open THEN
        INSERT INTO slot_product_periods (slot_rental_id, slot_id, fragrance_product_id, started_at)
        VALUES (NEW.id, NEW.slot_id, NEW.fragrance_product_id, v_at);
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER trg_slot_rentals_product_period
    AFTER INSERT OR UPDATE OF status, slot_id, fragrance_product_id, paid_at ON slot_rentals
    FOR EACH ROW EXECUTE FUNCTION fn_slot_rentals_product_period();

-- Nạp dữ liệu cũ. Lần đổi sản phẩm lấy từ nhật ký slt.slot_rental.product_assigned; sản phẩm có trước lần
-- ghi nhật ký đầu tiên (hóa đơn gia hạn chép từ hóa đơn cũ, dữ liệu mẫu) tính từ starts_at. Giới hạn:
-- slot lấy theo slot hiện tại của hóa đơn; hóa đơn CLOSED, TERMINATED đóng ở updated_at; RENEWED đóng lúc
-- hóa đơn gia hạn bắt đầu.
DO $$
DECLARE
    r         record;
    e         record;
    products  uuid[];
    starts    timestamptz[];
    n         int;
    floor_at  timestamptz;
    close_at  timestamptz;
    open_now  boolean;
    s         timestamptz;
    t         timestamptz;
BEGIN
    FOR r IN
        SELECT sr.id, sr.slot_id, sr.status, sr.fragrance_product_id, sr.product_assigned_at,
               sr.paid_at, sr.previous_rental_id, sr.starts_at, sr.ends_at, sr.updated_at,
               (SELECT min(nx.starts_at)
                  FROM slot_rentals nx
                 WHERE nx.previous_rental_id = sr.id
                   AND nx.status::text NOT IN ('DRAFT', 'CANCELLED')) AS successor_at
          FROM slot_rentals sr
         WHERE sr.status::text <> 'CANCELLED'
    LOOP
        open_now := fn_rental_sells_product(
            r.status, r.fragrance_product_id, r.paid_at, r.previous_rental_id);
        CONTINUE WHEN NOT open_now
                  AND r.status::text NOT IN ('RENEWED', 'CLOSED', 'TERMINATED');

        close_at := CASE
            WHEN open_now THEN NULL
            WHEN r.status::text = 'RENEWED' THEN coalesce(r.successor_at, r.ends_at)
            ELSE r.updated_at
        END;
        floor_at := CASE WHEN r.previous_rental_id IS NOT NULL THEN r.starts_at END;

        products := '{}';
        starts := '{}';
        FOR e IN
            SELECT a.occurred_at,
                   (a.before_data ->> 'fragranceProductId')::uuid AS before_id,
                   (a.after_data ->> 'fragranceProductId')::uuid  AS after_id
              FROM audit_logs a
             WHERE a.action = 'slt.slot_rental.product_assigned'
               AND a.target_type = 'SlotRental'
               AND a.target_id = r.id
             ORDER BY a.occurred_at, a.id
        LOOP
            n := cardinality(products);
            IF n = 0 AND e.before_id IS NOT NULL THEN
                products := products || e.before_id;
                starts := starts || least(r.starts_at, e.occurred_at);
                n := 1;
            END IF;
            IF e.after_id IS NOT NULL AND (n = 0 OR products[n] <> e.after_id) THEN
                products := products || e.after_id;
                starts := starts || e.occurred_at;
            END IF;
        END LOOP;

        n := cardinality(products);
        IF r.fragrance_product_id IS NOT NULL AND (n = 0 OR products[n] <> r.fragrance_product_id) THEN
            products := products || r.fragrance_product_id;
            starts := starts || CASE
                WHEN n = 0 THEN least(r.product_assigned_at, r.starts_at)
                ELSE greatest(starts[n], coalesce(r.product_assigned_at, starts[n]))
            END;
        END IF;

        n := cardinality(products);
        FOR i IN 1 .. n LOOP
            s := starts[i];
            IF floor_at IS NOT NULL THEN
                s := greatest(s, floor_at);
            END IF;
            t := CASE WHEN i < n THEN starts[i + 1] ELSE close_at END;
            CONTINUE WHEN t IS NOT NULL AND t <= s;
            INSERT INTO slot_product_periods
                (slot_rental_id, slot_id, fragrance_product_id, started_at, ended_at)
            VALUES (r.id, r.slot_id, products[i], s, t);
        END LOOP;
    END LOOP;
END;
$$;

-- Down Migration

DROP TRIGGER trg_slot_rentals_product_period ON slot_rentals;
DROP FUNCTION fn_slot_rentals_product_period();
DROP FUNCTION fn_rental_sells_product(slot_rental_status, uuid, timestamptz, uuid);
DROP TABLE slot_product_periods;
