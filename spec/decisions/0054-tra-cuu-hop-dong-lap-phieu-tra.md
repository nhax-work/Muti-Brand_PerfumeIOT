# ADR-0054 — Tra cứu hợp đồng còn chai khi lập phiếu trả hàng

Ngày: 2026-12-13. Phạm vi: web quản trị và EXP.

Inventory đang phải nhập UUID hợp đồng và chai, trong khi không được xem trang hợp đồng của Super Admin.

Thêm `GET /bottle-returns/candidates`, yêu cầu `inventory.manage`, chỉ trả mã hợp đồng, thương hiệu,
máy/slot, ngày hết hạn, điều kiện lập phiếu và danh sách chai có thể chọn. Không mở rộng quyền xem giá,
nội dung pháp lý hoặc thông tin liên hệ trong hợp đồng.

Danh sách lấy các hợp đồng ACTIVE/EXPIRING/GRACE đã hết hạn hoặc báo không gia hạn, và TERMINATED.
Chỉ hiện khi còn chai thương hiệu sở hữu, chưa vào phiếu trả, chưa thanh lý hoặc chiết hết. Chai đang
lắp ở slot khác bị loại. Hợp đồng chưa báo không gia hạn hoặc đang chờ chọn phương án gỡ máy hiện lý
do chưa thể lập phiếu. Hợp đồng đã đóng/gia hạn/thanh lý không nằm trong danh sách này.

Tồn kho là tồn chung của thương hiệu, không tự suy diễn chai thuộc hợp đồng nào từ sản phẩm hoặc
`source_rental_id` (cột dùng khi thanh lý). Một chai trong kho có thể xuất hiện ở nhiều hợp đồng.
Nhân viên chọn đúng chai thực tế cần trả; UI không tự chọn tất cả. Máy chủ kiểm tra lại quyền sở hữu,
trạng thái và slot của chai dưới khóa khi lập phiếu, chặn danh sách cũ và trả trùng.

Thao tác: **Kho & bổ sung → Phiếu trả hàng → Hợp đồng hết hạn / không gia hạn còn chai → Lập phiếu trả
hàng**. Có thể tìm mã hợp đồng, thương hiệu hoặc máy; chọn chai theo mã và lượng ml còn lại. Luồng
bàn giao, ảnh đóng gói và xác nhận nhận hàng giữ nguyên.

Không có migration mới. Cần triển khai API và admin web cùng phiên bản.
