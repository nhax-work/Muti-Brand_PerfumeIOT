# ADR-0050 — Tự chuyển máy sang bảo trì thì hệ thống tự tạo phiếu bảo trì

**Ngày:** 2026-12-12 · **Trạng thái:** đã chọn phương án 2026-12-12, chờ TV1 xác nhận · **Người quyết:** TV1

## Bối cảnh

Operations Staff chuyển máy sang bảo trì bằng nút đổi chế độ hoặc ép bảo trì thì máy vào `MAINTENANCE` nhưng không
có phiếu nào. FR-MNT-12 lại chỉ cho máy về `NORMAL` khi có một phiếu đạt `PASS` sau lần vào bảo trì gần nhất. Vì
vậy máy kẹt ở bảo trì cho tới khi có người tự nghĩ ra việc tạo phiếu, làm xong checklist, rồi quay lại trang máy để
chuyển chế độ. Giao diện không nói ra các bước này.

## Phương án đã cân nhắc

1. **Bỏ điều kiện `PASS` khi máy vào bảo trì bằng nút.** Loại: máy bán lại mà không ai xác nhận đã kiểm tra, trái
   mục đích của FR-MNT-12.
2. **Tự tạo phiếu, nhưng `PASS` xong nhân viên vẫn tự mở bán.** Loại: vẫn còn một bước tay dễ bị quên, đúng loại kẹt
   mà ADR-0042 đã sửa cho phiếu thường.
3. **Tự tạo phiếu và `PASS` thì máy tự mở bán lại (chọn).** Lần bảo trì nào cũng có phiếu, và phiếu nào cũng đi theo
   cùng một quy tắc mở bán.

## Quyết định

- Yêu cầu bảo trì (`PUT /machines/{id}/mode`) hoặc ép bảo trì khi máy **không có phiếu chưa xong**: tạo phiếu nhóm
  `OPERATOR_MAINTENANCE` trong cùng transaction với việc đổi chế độ, và gán `machines.maintenance_ticket_id` là phiếu
  đó. Mô tả phiếu là lý do đã nhập. Phiếu giao cho người phụ trách định kỳ của máy nếu có. Ép bảo trì thì phiếu ưu
  tiên `HIGH`, còn lại `MEDIUM`.
- Yêu cầu lại, hoặc ép sau khi đã yêu cầu, mà phiếu `OPERATOR_MAINTENANCE` chưa xong: dùng lại phiếu đó.
- Máy **đã có phiếu khác chưa xong**: không tạo thêm và không gán phiếu. Phiếu đó mở vì lý do khác, nên `PASS` của nó
  không chứng minh lý do nhân viên dừng máy đã được xử lý. Operations Staff tự đưa máy về `NORMAL` như trước.
- Máy đang `MAINTENANCE` mà không có phiếu (dữ liệu cũ): yêu cầu bảo trì lần nữa sẽ tạo phiếu, máy có đường ra.
- Phiếu `PASS` thì máy tự về `NORMAL` theo đúng bốn điều kiện của ADR-0042.
- Đưa máy về `NORMAL` khi còn `DRAINING`: phiếu `OPERATOR_MAINTENANCE` chưa ai bắt đầu (`OPEN`, `ASSIGNED`) được đóng
  với nhật ký `CANCELLED`, vì máy chưa vào bảo trì. Phiếu đã bắt đầu thì giữ và vẫn chặn về `NORMAL`.
- Máy đã báo gỡ (FR-SLT-59) không bán lại, nên không tạo phiếu.
- Người dùng không tự chọn được nhóm `OPERATOR_MAINTENANCE` khi tạo phiếu, như các nhóm khác chỉ hệ thống tạo.

MCH không import MNT (tránh vòng module): MCH khai báo `OperatorMaintenanceTickets`, MNT tự đăng ký lúc khởi động.

## Hệ quả

- Thay câu "Máy vào bảo trì bằng nút hay bị ép bảo trì thì Operations Staff vẫn tự chuyển về `NORMAL`" của ADR-0042 và
  phần tương ứng ở ADR-0037 mục 1.1.
- FR-MNT-05 sửa AC6, thêm AC7, AC8; FR-MNT-12 sửa AC4; FR-MNT-17 thêm AC5; FR-MNT-20 sửa AC3. Câu FR giữ nguyên.
- `openapi.yaml` chỉ đổi mô tả. Không migration, không đổi `schema.sql`, mã lỗi hay ngưỡng.

**Ngoài phạm vi:** máy tự vào `MAINTENANCE` do phiên TEST không xác nhận dừng tải. Đó không phải thao tác của nhân
viên; yêu cầu bảo trì lần nữa sẽ tạo phiếu cho máy.
