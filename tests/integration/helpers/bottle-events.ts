/**
 * Dọn nhật ký chai do test sinh ra (ADR-0066 mục 2).
 *
 * `slot_bottle_events` chỉ cho thêm mới và trỏ tới phiếu nạp, chai, hóa đơn, slot, máy, nên test phải
 * xóa nó trước khi xóa các bảng đó. Test chạy tuần tự (`--no-file-parallelism`) và mọi sự kiện chai
 * trong CSDL test đều do test tạo, nên xóa hết là an toàn. Trigger chỉ-thêm-mới được tắt trong đúng
 * một giao dịch bằng `session_replication_role = replica` (cách các test khác đã dùng).
 */
import type pg from 'pg';

export async function purgeBottleEvents(client: pg.Client | pg.Pool): Promise<void> {
  await client.query(`
    BEGIN;
    SET LOCAL session_replication_role = 'replica';
    DELETE FROM camera_evidence WHERE slot_bottle_event_id IS NOT NULL;
    DELETE FROM footage_requests WHERE slot_bottle_event_id IS NOT NULL;
    DELETE FROM slot_bottle_events;
    COMMIT;
  `);
}
