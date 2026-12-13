# ADR-0051 — Xử lý / nạp → test máy → checklist

Ngày: 12/12/2026. Người dùng yêu cầu sửa thứ tự phiếu bảo trì và phiếu nạp trên web/app; chọn xác nhận test do người thực hiện, không bắt buộc ESP tự chứng minh.

- Bảo trì: lưu kết quả xử lý trước; vào bước test máy, tự xác nhận đã quan sát bơm/van/tia xịt, dừng tải và thoát TEST; sau đó mới mở checklist và gửi PASS/FAIL.
- Phiếu nạp: nạp/lắp thực tế trước; bước hoàn tất mở xác nhận test trước checklist/chọn chai và ghi nhận lắp chai trong giao dịch đóng phiếu hiện tại.
- Chạy TEST web/app vẫn dùng phiên có chữ ký, lease, quyền và ngữ cảnh phiếu như ADR-0047. Có thể test trực tiếp tại máy; mở bảng TEST không tự được coi là đã thử hay PASS.
- `PostTestSubmit` và `RefillSessionClose` yêu cầu `machineTestConfirmed: true` bên cạnh checklist; service kiểm lại và ghi vào audit. Đây là lời xác nhận của người thực hiện, không phải phép đo lưu lượng.
- Không lưu bước xác nhận dở dang riêng: hủy/đóng form, mở lại hoặc ghi kết quả xử lý mới phải xác nhận lại trước checklist. Không cần migration hoặc nạp firmware.
- Máy đang TEST vẫn không được hoàn tất/đóng phiếu. Triển khai API và web/app cùng phiên bản vì trường xác nhận mới là bắt buộc.
- Bảng khai báo gửi hàng dùng tổng chiều rộng cột cố định, cột sản phẩm giữ bên trái và cột thao tác đủ chỗ bên phải; chỉ cuộn trong bảng ở màn hình nhỏ.
- Mở phiếu từ dòng việc cần nạp: máy và slot theo dòng được khóa, submit dùng slot gốc. TEST trong ngữ cảnh REFILL chỉ chạy slot của phiếu, áp dụng cả Super Admin/Operations; TEST toàn máy vẫn dùng ngữ cảnh MACHINE.
