# Cập nhật địa điểm máy và bảo trì trên app nhân viên

## Đổi vị trí của cùng máy

Super Admin vào **Quản lý máy → chọn M001 → Thông tin máy → Sửa địa điểm**, ngay cạnh **Đẩy lại cấu hình**. Nút áp dụng cho đúng máy đang xem; mỗi máy giữ riêng địa điểm được gán.

1. Chọn một địa điểm đang hoạt động trong danh sách; tên, mã và địa chỉ được hiển thị để phân biệt.
2. Nếu chưa có, bấm **Thêm địa điểm**, nhập mã/tên/địa chỉ. Có thể tìm trên bản đồ hoặc chọn tọa độ như trang Địa điểm. Lưu để tạo; địa điểm mới sẽ được chọn sẵn trong form đổi vị trí máy.
3. Bấm **Lưu thay đổi** để gán địa điểm cho M001. Nếu bước này lỗi, giữ form để thử lại; địa điểm đã tạo vẫn nằm trong danh sách và có thể dùng lại.

M001 vẫn là M001: id, serial, slot, cấu hình thời gian xịt và lịch sử được giữ nguyên. Không sửa địa điểm cũ dùng chung với máy khác; không cần nạp lại firmware hoặc đổi serial kiosk. Wi-Fi tại nơi mới cần được kết nối riêng theo cấu hình mạng của thiết bị.

API có sẵn `PUT /machines/{id}` với `locationId`; tạo mới qua `POST /locations`. Cả hai cần `machine.manage`. Địa điểm INACTIVE không được gán cho máy. Admin web đọc đủ các trang địa điểm để chọn cả địa điểm ngoài 100 bản ghi đầu.

## Bảo trì trên điện thoại — đối chiếu mã nguồn ngày 12/12/2026

App **ScentStation Staff**, đăng nhập Operations Staff:

- **Máy & Slot → chọn máy → Đổi chế độ → Bảo trì (qua DRAINING)**. Nhập lại mật khẩu; backend chờ phục vụ nốt đơn đã thanh toán rồi vào MAINTENANCE. Có thao tác ép bảo trì khẩn cấp, cần lý do.
- Tab **Bảo trì**: tạo/nhận phiếu, mở phiếu, ghi kết quả xử lý và ảnh bằng chứng → test máy → tự xác nhận đã test và thoát TEST → checklist kiểm tra sau bảo trì.
- Chi tiết máy có xịt chẩn đoán từng slot và đẩy cấu hình. Xịt chẩn đoán ngoài TEST vẫn áp dụng điều kiện cửa đóng của chế độ thường.

App Inventory có các luồng kho/nạp chai và nút TEST trên phiếu nạp đang STARTED, không có màn đổi chế độ máy độc lập như Operations. Bảng TEST đã được bổ sung vào mã app Staff; cần cài bản app được build từ mã mới.

## TEST trên app Staff

- Operations/Super Admin: **Máy & Slot → chọn máy → TEST thiết bị**, hoặc **Đổi chế độ → Thử thiết bị (TEST)**.
- Phiếu bảo trì IN_PROGRESS/POST_TEST: **TEST thiết bị**, gắn phiên với phiếu đó.
- Inventory: phiếu nạp STARTED → **TEST thiết bị**. Backend giới hạn về slot của phiếu cho mọi vai trò, kể cả Super Admin; không cho dùng phiên của người khác để chạy tải. Máy/slot được giữ cố định khi mở từ dòng việc cần nạp.

Khi đã nạp xong, chọn **Đã nạp xong — Test máy**. Test và quan sát thực tế, dừng tải/thoát TEST, tích xác nhận rồi mới mở phần chọn chai, tem và checklist. Bảo trì cũng dùng bước xác nhận này sau khi lưu kết quả xử lý. Mở bảng TEST không tự đánh dấu đã kiểm tra. API mới yêu cầu xác nhận nên cần cập nhật cả backend, web và app Staff; không cần nạp lại ESP cho bước này.

Chọn **Bắt đầu phiên TEST**, nhập lại mật khẩu, chờ ESP xác nhận phiên ACTIVE/driver khỏe. Có đủ xịt một lượt, thử trọn luồng nút → van → bơm, thử đèn, REPEAT (thời gian mỗi lượt/tổng thời gian hoặc đến Dừng và bộ đếm tự cập nhật), PRIME tối đa 60 giây ON không nghỉ, và giữ bơm/van ON đến Dừng có xác nhận. Ô **Thời gian xịt một lượt** mặc định 0, tự nhập 0,1–3,4 giây, chỉ áp dụng cho nút **Xịt một lượt** và không đổi cấu hình slot; lượt có thời gian riêng gửi bằng REPEAT giới hạn đúng một lượt nên lịch sử lệnh ghi “Lặp xịt” và bộ đếm báo 1, không cần nạp lại ESP. REPEAT có nghỉ giữa lượt; PRIME/chạy liên tục không có khoảng nghỉ.

Các ô nhập thời gian xịt một lượt/REPEAT/PRIME hiện mặc định **0**, người dùng tự nhập số dương rồi chạy. Chỉ giữ một chữ số thập phân, không làm tròn tăng: 1,19 → 1,1; số nguyên 1 hiển thị 1. Mỗi lượt REPEAT 0,1–3,4 giây; tổng 0,1–3600 giây hoặc chọn đến khi Dừng; PRIME 0,1–60 giây. Thử nút vẫn dùng cấu hình slot (NULL là 0,1 giây). Chọn lặp đến Dừng vẫn cần nhập thời gian mỗi lượt.

**DỪNG TẢI** hủy thao tác đang chạy/chờ nhưng giữ phiên; **Dừng và thoát TEST** kết thúc phiên. Chuyển app/khóa màn hình yêu cầu STOP tải và ngừng gia hạn, vẫn giữ TEST. Mất mạng không tự phát lại lệnh tải; lease ESP/backend vẫn tự dừng tải nhưng không thoát TEST. Quay lại chọn **Tiếp tục điều khiển TEST**, sau đó ra lệnh chạy mới. Trạng thái được đọc lại mỗi 2 giây, gia hạn mỗi 10 giây khi đang xem phiên của mình. Cửa mở vẫn TEST được; firmware `scentstation-fp2-service-test-5` tạm tắt còi trong TEST và chỉ khôi phục sau TEST OFF nếu còn cửa mở chưa được phép. Reset ESP khởi động với tải tắt và không tự tiếp tục.

Các nhận định trên dựa vào code và kiểm thử phần mềm hiện có, không xác nhận bản APK đang cài trên điện thoại đã được cập nhật hay phiên bảo trì đã chạy trên ESP thực tế.
