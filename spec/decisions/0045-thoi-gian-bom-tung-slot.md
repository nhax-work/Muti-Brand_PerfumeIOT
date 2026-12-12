# ADR-0045 — Cấu hình thời gian bơm riêng từng slot

Ngày: 11/12/2026. Người dùng chọn chỉnh riêng từng slot trên web, mặc định 0,1 giây, sau một lần cập nhật firmware.

- `machine_slots.actuator_run_ms` cho phép NULL hoặc số nguyên 1–3499 ms. NULL nghĩa là kế thừa mặc định 100 ms (0,1 giây) trên bo; số cụ thể là ghi đè riêng cho slot, kể cả số 100. Migration bổ sung bỏ NOT NULL/DEFAULT, giữ nguyên các số đã lưu; slot mới mặc định NULL. Spec `ACTUATOR_RUN_MS=100` là mặc định trên bo.
- PUT `/slots/{id}/config` bổ sung `actuatorRunMs`, giữ quyền machine.manage, reauth và audit. Đổi thời gian khóa cùng dòng máy với ORD/DSP, từ chối MACHINE_BUSY nếu còn đơn chờ thanh toán/đã trả tiền/chờ xịt hoặc lệnh chưa hoàn tất. Slot khác không thay đổi; không tự tính lại liều ml/lượt.
- Web Máy → Cấu hình slot có ô thời gian theo giây (ba chữ số thập phân); API lưu mili giây. Để trống hoặc bấm Dùng mặc định trên bo sẽ lưu NULL, nhập 0,25 sẽ lưu 250 ms. PUT có trường NULL là xóa ghi đè, bỏ hẳn trường thì giữ giá trị cũ; số 0 không hợp lệ. Lưu chỉ xác nhận server, thiết bị cần online và nhận config mới. Khi đổi thời gian phải đo và hiệu chuẩn lại ml/lượt để tồn kho/ước tính còn lại đúng.
- IOT dùng thời gian từng slot khi tạo config, thêm `slot_timing_version: 1`. Thay đổi tham gia fingerprint và được tăng configuration_version/đồng bộ tự động qua MQTT như các trường cấu hình khác.
- Firmware mới áp dụng `actuator_run_ms` khi có marker phiên bản 1; giá trị NULL hoặc thiếu trường dùng 100 ms trên bo. Config cũ thiếu marker vẫn dùng 100 ms dù còn giá trị toàn cục 2000 ms. Phiên bản marker không hỗ trợ, số 0, thời gian sai hoặc tổng lead + pump + tail >= 3500 ms bị từ chối nguyên config trước khi ghi NVS/thay slot đang dùng.
- Cả CUSTOMER sau thanh toán/nút nhấn và DIAGNOSTIC dùng thời gian của slot. TEST SET/RUN/CYCLE/PRIME/FLOW vẫn có thời gian bảo trì riêng, không ghi đè cài đặt bán hàng. Cảm biến cửa, chữ ký lệnh, watchdog, cutoff và khóa lỗi không bị bỏ qua.

## Triển khai và xác nhận

1. Backup và áp migration trên môi trường triển khai theo quy trình hiện có; deploy backend rồi web. Kiểu DB được sinh từ DB test, contract được sinh từ OpenAPI.
2. Nạp nguyên thư mục ScentStationValveDevice mới một lần, gồm PumpTiming.h. Không tự nạp/chạy tải trong kiểm thử phần mềm.
3. Đặt slot 1 = 0,25 giây; slot 2 để trống (NULL). TEST OFF, chờ config mới: Serial in `per-slot timing=1`, `Slot 1 configured pump duration=250 ms`, slot 2 = 100 ms. Xóa ô slot 1 rồi lưu: MQTT phải gửi NULL, log slot 1 trở về 100 ms.
4. Khi thực hiện một lượt CUSTOMER/DIAGNOSTIC hợp lệ, log `pump ON; target=...` phải theo slot tương ứng. Đo thời gian và liều thực tế trên bo; phần mềm không chứng minh van mở/đóng cơ học hoặc lượng nước hoa giao.

Kiểm tra: test tích hợp cấu hình riêng, auth/reauth, giới hạn, audit, tự đồng bộ và máy bận; test web đổi giây thành mili giây; static_assert PumpTiming cho config cũ/mới và tổng chu kỳ. Chỉ áp migration lên DB test trong lần triển khai mã này; chưa tự deploy cloud hoặc flash ESP.
