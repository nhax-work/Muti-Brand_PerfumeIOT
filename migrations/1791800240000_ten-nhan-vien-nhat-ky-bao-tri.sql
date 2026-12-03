-- Up Migration
--
-- Nhật ký phân công phiếu bảo trì từng ghi ID thay cho tên nhân viên (FR-MNT-14). Chỉ sửa đúng câu do
-- hệ thống tự sinh; ghi chú người dùng nhập giữ nguyên. Không đổi lược đồ.

UPDATE maintenance_activities a
   SET notes = 'Phân công cho nhân viên ' || u.full_name
  FROM users u
 WHERE a.activity_type = 'ASSIGNED'
   AND a.notes = 'Phân công cho nhân viên ' || u.id::text;


-- Down Migration
--
-- Không khôi phục: đây là sửa dữ liệu hiển thị, và tên không quy ngược về đúng một ID được.
