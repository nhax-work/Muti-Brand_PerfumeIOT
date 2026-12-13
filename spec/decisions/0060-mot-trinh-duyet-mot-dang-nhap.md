# ADR-0060: Mỗi trình duyệt chỉ giữ một lần đăng nhập trên web quản trị

Ngày: 2026-12-13. Áp dụng theo yêu cầu của chủ dự án.

## Bối cảnh

Refresh token nằm ở `sessionStorage`, riêng từng tab. Mở hai tab là đăng nhập được hai tài khoản cùng lúc trên một
trình duyệt, dễ thao tác nhầm bằng tài khoản ở tab kia.

## Quyết định

- Lần đăng nhập mới nhất thắng. Tab 2 đăng nhập thì tab 1 tự đăng xuất, kể cả khi hai tab dùng cùng một tài khoản.
- Mỗi lần đăng nhập sinh một mã ngẫu nhiên. Tab giữ mã của mình ở `sessionStorage`; `localStorage` giữ mã mới nhất. Các
  tab khác nhận sự kiện `storage`, thấy mã lệch thì thoát. Token vẫn không ghi vào `localStorage`.
- Tab bị thoát xóa token và dữ liệu đã tải, gọi `POST /auth/logout` để thu hồi đúng phiên của nó (FR-AUTH-04 AC2 giữ
  nguyên), rồi về trang đăng nhập kèm lý do.
- Tab ngủ lỡ sự kiện vẫn bị chặn: mã được so lại trước và sau mỗi lần làm mới phiên, nên tải lại trang không mở lại
  được phiên cũ.

## Hệ quả

- Chỉ có tác dụng giữa các tab của cùng một trình duyệt và cùng địa chỉ web. Trình duyệt khác, cửa sổ ẩn danh, máy khác
  và app nhân viên không bị ảnh hưởng. Đây là quy tắc ở giao diện, không phải giới hạn một phiên mỗi tài khoản ở máy chủ.
- Nội dung đang nhập dở ở tab bị thoát sẽ mất.
- Phiên mở từ trước khi cập nhật web không bị đá ra cho tới lần đăng nhập kế tiếp.
- Không đổi API hay lược đồ.

Kiểm thử: `apps/admin-web/src/shared/auth/single-login.test.tsx`.
