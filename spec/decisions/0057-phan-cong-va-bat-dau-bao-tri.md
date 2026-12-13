# ADR-0057: Phân công bảo trì chỉ dành cho Admin; xử lý sau khi mở tại máy

Ngày 2026-12-13. Áp dụng theo yêu cầu của chủ dự án.

- `POST /maintenance-tickets/{id}/assign` chỉ Platform Super Admin được dùng; vẫn kiểm quyền `maintenance.handle`. Ops không được tự phân công hoặc phân công người khác. Ẩn nút tương ứng trên web/app. Mở phiếu không tự gán người xử lý; activity STARTED vẫn ghi người mở. Giữ cơ chế hệ thống phân công tự động phiếu định kỳ theo cấu hình hiện có.
- Phiếu OPEN/ASSIGNED/REOPENED/WAITING_PART phải “Mở phiếu tại máy” trước. Ghi kết quả xử lý chỉ chấp nhận IN_PROGRESS hoặc POST_TEST (để chỉnh kết quả trước khi kiểm tra lại).
- Mở tại máy chuyển phiếu IN_PROGRESS và máy qua DRAINING/MAINTENANCE theo luồng sẵn có. Ghi kết quả đưa phiếu tới POST_TEST, sau đó xác nhận test và checklist PASS mới hoàn tất.
- PASS tiếp tục gọi `MachineModeService.restoreAfterPass` trong cùng transaction: máy tự về NORMAL khi các phiếu liên quan đã đạt. Giữ các chặn hiện hữu cho phiếu chưa đạt hoặc máy bị ép bảo trì; không mở bán ngay khi mới nhập kết quả sửa chữa.
- Các endpoint và trạng thái không đổi; thay đổi quyền và điều kiện chuyển trạng thái phải cập nhật đồng thời web/app/API.
