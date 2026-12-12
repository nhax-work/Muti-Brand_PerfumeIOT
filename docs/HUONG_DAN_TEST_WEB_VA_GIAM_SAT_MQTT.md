# TEST trên web và giám sát MQTT

Áp dụng ADR-0046/0047, bản mã ngày 11/12/2026. Đây là hướng dẫn cho bản mới; chưa xác nhận đã triển khai cloud hoặc nạp lên bo thật.

## Chuẩn bị triển khai một lần

1. Triển khai cả API/tiến trình MQTT + scheduler và admin web cùng phiên bản. Chạy migration bằng quy trình deploy hiện tại (`npm run db:migrate`), gồm các migration thời gian slot ADR-0045 và `1791801220000_adr-0047-device-test-sessions.sql`. Không chạy seed/reset DB cloud. Migration tự cấp quyền `machine.test` cho các role hệ thống Operations, Inventory và Super Admin đã có.
2. Backend cần `DISPENSE_SIGNING_KEY` Ed25519 thật. Khóa công khai trên ESP phải khớp khóa này. Giữ cấu hình cloud/M001 và thông tin đăng nhập hiện tại; không thay bằng cấu hình mẫu. Backend phải kết nối broker và chạy scheduler; chỉ chạy HTTP chưa đủ.
3. Nạp một lần sketch chuẩn `arduino/ScentStationValveDevice/ScentStationValveDevice.ino`, cùng các header trong thư mục đó. Giữ `config.h` riêng của máy; bản mẫu chỉ dùng tham khảo. Bản mới báo firmware `scentstation-fp2-service-test-2`; bản `service-test-1` vẫn dùng được nhưng có thể bật TEST chậm. Khi cắm/tháo ESP phải ngắt nguồn; khi dùng USB với nguồn chính, tháo JP5 theo hướng dẫn nguồn của bo.
4. Kiểm tra ACL cho thiết bị M001: được đọc `scentstation/M001/test/command`, ghi `scentstation/M001/test/result`; backend được gửi/nhận hai topic đó. Không bật anonymous hoặc chia sẻ khóa thiết bị cho trình duyệt.
5. Đăng xuất/đăng nhập web sau khi cấp quyền mới. Vào chi tiết máy và đợi heartbeat ESP online. Driver phải khỏe, các cửa đã bật cảm biến phải đóng, máy không phục vụ đơn khách. Cảm biến P10 đang dùng được giữ; P06 chưa lắp vẫn tắt theo cấu hình bo hiện tại.

Sau lần nâng cấp firmware này, thay đổi thời gian slot và điều khiển TEST đều qua web, không cần nạp lại mỗi lần. Firmware cũ sẽ được kiểm tra bằng SHOW; nếu không hỗ trợ giao thức mới, bảng báo cần nâng cấp và không gửi TEST ON hay lệnh bơm mới.

## Xem tín hiệu MQTT

Vào **Máy → chọn M001 → Giám sát MQTT**, phía trên phần quyền mở cửa.

- **Backend ↔ broker**: backend có nối MQTT hay không. Đây là kết nối khác với Wi-Fi của ESP.
- **Heartbeat ESP**: thời điểm nhận cuối, tuổi bản tin, firmware, uptime. Dữ liệu cũ không được coi là máy đang online.
- **Đồng bộ cấu hình**: phiên bản trên server, bản đã publish và bản ESP báo lại. “Đã gửi tới broker” chưa chứng minh ESP đã áp dụng.
- **Driver gần nhất**: lỗi driver từ telemetry; đối chiếu Serial nếu cần khoanh vùng phần cứng.
- **Bản tin gần đây**: thời gian, chiều, topic, kết quả xử lý và trường chẩn đoán đã lọc. Có cả `test/command`, `test/result`. Không hiển thị mật khẩu, chữ ký hoặc payload thô.

Tự cập nhật mỗi 5 giây; có tạm dừng và làm mới. Bộ đệm chẩn đoán nằm trong RAM: tối đa 100 bản tin/máy, mất khi backend restart và hết hạn sau một giờ không hoạt động. Đây không phải kho lưu toàn bộ MQTT. `ACCEPTED` là phần mềm đã chấp nhận bản tin, không xác nhận lưu lượng thực tế.

## Mở bảng TEST

Có ba đường vào cùng bảng điều khiển:

1. **Máy → Chi tiết máy → Chuyển chế độ → TEST → Mở bảng TEST**.
2. **Kho / Giao nhận → Phiếu nạp → phiếu đang STARTED → menu ⋮ → TEST thiết bị**.
3. **Phiếu bảo trì → phiếu đang IN_PROGRESS hoặc POST_TEST → menu ⋮ → TEST thiết bị**.

Chọn **Bắt đầu phiên TEST**, nhập lại mật khẩu khi web yêu cầu. Bảng lần lượt hiện kiểm tra firmware, bật TEST, rồi **Phiên TEST đang mở**. Khi TEST đang mở, máy dừng nhận đơn mới. Không đóng phiếu nạp/bảo trì hoặc đổi chế độ khác trước khi thoát TEST.

Operations/Super Admin có thể mở phiên độc lập khi máy rảnh. Inventory cần phiếu nạp đang mở của mình hoặc phiếu bảo trì được giao; khi thử từ phiếu nạp, chỉ điều khiển slot của phiếu. Một máy có một phiên hoạt động; chỉ chủ phiên chạy/gia hạn, nhân sự có quyền TEST khác vẫn có thể DỪNG TẢI.

## Các thao tác

Chọn slot trước, sau đó dùng một thao tác tại một thời điểm:

| Nút | Cách dùng và hành vi |
| --- | --- |
| **Xịt một lượt** | Chạy ngay bơm + van đúng một lượt, rồi tắt. Dùng thời gian riêng của slot; web để trống/NULL thì bo dùng **0,1 giây**. Vẫn được giữ riêng trong TEST mode. |
| **Thử bằng nút vật lý** | Đèn slot sáng chờ. Nhả rồi nhấn đúng nút trong 60 giây để bơm + van chạy một lượt. Nút khác không kích lượt này. |
| **Thử đèn 1 giây** | Chỉ thử đèn slot; bơm và van không chạy. |
| **Lặp xịt và đếm lượt** | Nhập thời gian lặp 1–3600 giây hoặc chọn lặp đến khi Dừng. Mỗi lượt dùng thời gian slot, nghỉ **500 ms** giữa lượt. Bộ đếm tự cập nhật theo ESP, không cần bấm SHOW. Lượt bị ngắt giữa chừng không được tính hoàn tất. |
| **PRIME liên tục theo thời gian** | Nhập số giây, tối đa **60 giây/lần**. Bơm giữ ON, van mở liên tục suốt thời gian, **không chia thành nhịp có nghỉ**. Ví dụ nhập 10 để mồi 10 giây. |
| **Giữ bơm chạy đến Dừng** | Xác nhận để bơm + van ON liên tục, không nghỉ và không đặt tổng thời gian. Dùng **DỪNG TẢI** để kết thúc. Không phải chế độ lặp xịt. |
| **DỪNG TẢI** | Ưu tiên dừng bơm, van, đèn và hủy thao tác đang chờ. Giữ phiên TEST mở để chọn thao tác tiếp. |
| **Dừng và thoát TEST** | Dừng tải, gửi TEST OFF, chờ phản hồi rồi phục hồi chế độ trước đó. Nếu lỗi/cửa mở/chưa xác nhận tắt, giữ máy ở bảo trì. |

Muốn chỉnh một lượt xịt: Super Admin vào **Cấu hình slot → Thời gian bơm mỗi lượt**, nhập giây hoặc để trống để dùng 0,1 giây. Giá trị hợp lệ 0,001–3,499 giây với cấu hình van lead/tail hiện tại bằng 0. Thoát TEST rồi chỉnh; đợi ESP nhận cấu hình trước khi thử lại. Giá trị đã lưu từ trước không bị tự xóa về NULL.

Chỉ lặp xịt có bộ đếm lượt. PRIME và chạy liên tục biểu thị thời gian ON, không quy đổi thành số lượt hoặc số ml đo được. Các lần thử không tạo kết quả thanh toán/xịt khách.

## Mất kết nối, lỗi và thao tác tại bo

- Giữ bảng TEST mở và tab hiện trên màn hình. Web gia hạn mỗi 10 giây; sau khoảng 40 giây không gia hạn, backend yêu cầu dừng. ESP bắt buộc nhận keepalive ký đúng trong 8 giây; mất backend/broker có thể làm tải dừng sớm hơn.
- Đóng bảng/chuyển trang gửi yêu cầu dừng. Tắt trình duyệt đột ngột hoặc mất mạng không bảo đảm request cuối gửi được, nên lease tại backend/ESP vẫn bắt buộc. Không dùng tab ẩn để giữ bơm chạy.
- Cửa mở hoặc driver lỗi vẫn chặn/cắt bơm dù được cấp quyền mở cửa bảo trì; quyền mở cửa chỉ cho phép tắt còi báo mở trái phép. Không bỏ khóa lỗi để chạy thử.
- Nếu phiên tự tắt ngay sau khi mở và lịch sử ghi `ENTER` là **Lệnh hết hiệu lực**: ESP trả lời quá 15 giây hoặc phản hồi bị mất. Xem bảng Giám sát MQTT: có dòng `test/result` **Bỏ qua / đã xử lý trước** là trả lời muộn, không có là mất phản hồi. Nạp bản `service-test-2` rồi thử lại.
- Lệnh quá hạn hoặc publish không rõ kết quả không được tự phát lại thao tác bơm. Nếu lỗi dừng, đợi tải tắt, kiểm tra nguồn/Serial/driver, giữ máy bảo trì và mở phiên mới sau khi xử lý.
- USB vẫn giữ các lệnh chẩn đoán cũ. `FLOW` và PRIME USB kiểu cũ có chu kỳ cắt/nghỉ; **không dùng chúng để kiểm chứng PRIME ON liên tục của web**. Không đồng thời điều khiển USB và phiên TEST web. STOP USB trong phiên web kết thúc quyền điều khiển của phiên đó.

## Kiểm thử sau triển khai tại máy

Thực hiện slot 1 trước với bình hứng và quan sát van/bơm: một lượt 0,1 giây → thử nút → thử đèn → lặp và quan sát bộ đếm → PRIME 2 giây không nghỉ → chạy liên tục rồi DỪNG TẢI. Sau đó thử mất Wi-Fi/backend và mở cửa để xác nhận tải tắt. Cuối cùng thoát TEST, kiểm tra NORMAL/heartbeat và chạy lại luồng thanh toán kiosk. Kiểm thử phần mềm/biên dịch không thay thế các bước đo tải thực này.
