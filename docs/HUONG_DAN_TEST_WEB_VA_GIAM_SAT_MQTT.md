# TEST trên web và giám sát MQTT

Áp dụng ADR-0046/0047, bản mã ngày 11/12/2026. Đây là hướng dẫn cho bản mới; chưa xác nhận đã triển khai cloud hoặc nạp lên bo thật.

## Chuẩn bị triển khai một lần

1. Triển khai cả API/tiến trình MQTT + scheduler và admin web cùng phiên bản. Chạy migration bằng quy trình deploy hiện tại (`npm run db:migrate`), gồm các migration thời gian slot ADR-0045 và `1791801220000_adr-0047-device-test-sessions.sql`. Không chạy seed/reset DB cloud. Migration tự cấp quyền `machine.test` cho các role hệ thống Operations, Inventory và Super Admin đã có.
2. Backend cần `DISPENSE_SIGNING_KEY` Ed25519 thật. Khóa công khai trên ESP phải khớp khóa này. Giữ cấu hình cloud/M001 và thông tin đăng nhập hiện tại; không thay bằng cấu hình mẫu. Backend phải kết nối broker và chạy scheduler; chỉ chạy HTTP chưa đủ.
3. Nạp sketch chuẩn `arduino/ScentStationValveDevice/ScentStationValveDevice.ino`, cùng các header trong thư mục đó. Giữ `config.h` riêng của máy; bản mẫu chỉ dùng tham khảo. Bản có thời gian mỗi lượt REPEAT riêng và TEST được khi cửa mở báo firmware từ `scentstation-fp2-service-test-5`; bản `service-test-6` rút ngắn thời gian nhận diện MQTT im lặng. Bản `service-test-7` thêm [Wi-Fi backup và ưu tiên quay về mạng chính](HUONG_DAN_WIFI_DU_PHONG.md); bản hiện tại `scentstation-fp2-service-test-8` gửi thêm tên mạng Wi-Fi đang kết nối để hiển thị trên web. Đã nạp bản cũ thì cần nạp bản này để dùng hành vi mới. Khi cắm/tháo ESP phải ngắt nguồn; khi dùng USB với nguồn chính, tháo JP5 theo hướng dẫn nguồn của bo.
4. Kiểm tra ACL cho thiết bị M001: được đọc `scentstation/M001/test/command`, ghi `scentstation/M001/test/result`; backend được gửi/nhận hai topic đó. Không bật anonymous hoặc chia sẻ khóa thiết bị cho trình duyệt.
5. Đăng xuất/đăng nhập web sau khi cấp quyền mới. Vào chi tiết máy và đợi heartbeat ESP online. Driver phải khỏe, máy không phục vụ đơn khách. Trong TEST được mở cửa để kiểm tra, bảng vẫn hiển thị OPEN/CLOSED thật. Cả hai cảm biến P06/P10 hiện được bật trong firmware.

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

Operations/Super Admin có thể mở phiên độc lập khi máy rảnh. Inventory cần phiếu nạp đang mở của mình hoặc phiếu bảo trì được giao. Khi mở phiếu từ một dòng việc cần nạp, máy và slot được khóa theo dòng đó. TEST từ phiếu nạp chỉ điều khiển slot của phiếu, áp dụng cả Super Admin; web/app không cho chọn slot khác và API cũng kiểm tra giới hạn này. Một máy có một phiên hoạt động; chỉ chủ phiên chạy/gia hạn, nhân sự có quyền TEST khác vẫn có thể DỪNG TẢI.

## Test trước checklist bảo trì / nạp

1. Bảo trì: lưu kết quả xử lý và bằng chứng. Phiếu nạp: lắp/nạp xong, chọn **Hoàn tất nạp** trên web hoặc **Đã nạp xong — Test máy** trên app.
2. Màn **Test máy trước checklist** mở trước. Chọn **TEST thiết bị** để thử đúng máy (phiếu nạp khóa đúng slot), hoặc kiểm tra trực tiếp tại máy.
3. Quan sát bơm, van và tia xịt. Dừng tải, **Dừng và thoát TEST**, rồi tích **Tôi xác nhận đã test máy thực tế và đã dừng tải, thoát TEST**.
4. Bấm **Đã test — Tiếp tục checklist**. Hoàn thành checklist, thông tin chai/tem nếu là phiếu nạp, rồi gửi kết quả.

Việc mở bảng TEST hoặc nhận ACK từ ESP không tự xác nhận đã test. Người xử lý tự xác nhận theo quan sát thực tế. API yêu cầu `machineTestConfirmed: true`, lưu vào audit và vẫn chặn hoàn tất khi máy còn ở TEST. Triển khai API, admin web và app Staff cùng phiên bản; thay đổi bước xác nhận này không cần nạp lại ESP.

## Các thao tác

App Staff cũng có bảng TEST với cùng API và các thao tác dưới đây. Vào chi tiết máy (Operations), phiếu bảo trì đang xử lý hoặc phiếu nạp STARTED (Inventory) → **TEST thiết bị**. Xem [hướng dẫn app](CAP_NHAT_DIA_DIEM_MAY_VA_BAO_TRI_APP.md). Chuyển app/khóa màn hình yêu cầu STOP tải và ngừng gia hạn, vẫn giữ TEST. Nút Dừng và thoát TEST mới kết thúc phiên.

Chọn slot trước, sau đó dùng một thao tác tại một thời điểm:

| Nút | Cách dùng và hành vi |
| --- | --- |
| **Xịt một lượt** | Nhập ô **Thời gian xịt một lượt** 0,1–3,4 giây rồi bấm chạy. Ô mặc định 0, chỉ giữ một chữ số thập phân; 0/để trống chưa được chạy. Bơm + van chạy đúng một lượt theo thời gian vừa nhập, không đổi cấu hình slot. Có trên web và app. |
| **Thử trọn luồng: nút → van → bơm** | Đèn slot sáng chờ. Nhả rồi nhấn đúng nút trong 60 giây → van mở và bơm chạy theo thời gian slot (NULL: 0,1 giây) → bơm dừng, van đóng, đèn tắt. Chỉ một lượt; nút khác không kích lượt này. Web báo chờ/đang chạy/kết thúc theo phản hồi ESP. DỪNG TẢI hủy cả lượt đang chờ. |
| **Thử đèn 1 giây** | Chỉ thử đèn slot; bơm và van không chạy. |
| **Lặp xịt và đếm lượt** | Ô **Thời gian một lượt REPEAT**: nhập 0,1–3,4 giây. Ô **Tổng thời gian chạy REPEAT**: 0,1–3600 giây hoặc chọn đến khi Dừng. Các ô bắt đầu bằng **0**, không tự lấy thời gian slot. Nhận dấu chấm/phẩy, chỉ lấy chữ số thập phân đầu tiên: 1,19 → 1,1; 1.000 → 1. Nghỉ **500 ms** giữa lượt. Bộ đếm tự cập nhật theo ESP, không cần bấm SHOW. Tổng thời gian là giới hạn cả vòng lặp, không phải thời gian bơm ON mỗi lượt; lượt bị ngắt giữa chừng không được tính hoàn tất. |
| **PRIME liên tục theo thời gian** | Ô mặc định **0**; nhập 0,1–**60 giây/lần**, tối đa một chữ số thập phân. Số nguyên hiển thị như 1 hoặc 10, không thêm .0/.000. Chưa nhập số dương thì nút chạy bị khóa. Bơm giữ ON, van mở liên tục suốt thời gian, **không chia thành nhịp có nghỉ**. |
| **Giữ bơm chạy đến Dừng** | Xác nhận để bơm + van ON liên tục, không nghỉ và không đặt tổng thời gian. Dùng **DỪNG TẢI** để kết thúc. Không phải chế độ lặp xịt. |
| **DỪNG TẢI** | Ưu tiên dừng bơm, van, đèn và hủy thao tác đang chờ. Giữ phiên TEST mở để chọn thao tác tiếp. |
| **Dừng và thoát TEST** | Dừng tải, gửi TEST OFF, chờ phản hồi rồi phục hồi chế độ trước đó. Nếu lỗi/cửa mở/chưa xác nhận tắt, giữ máy ở bảo trì. |

Muốn chỉnh một lượt xịt: Super Admin vào **Cấu hình slot → Thời gian bơm mỗi lượt**, nhập giây hoặc để trống để dùng 0,1 giây. Giá trị hợp lệ 0,001–3,499 giây với cấu hình van lead/tail hiện tại bằng 0. Thoát TEST rồi chỉnh; đợi ESP nhận cấu hình trước khi thử lại. Giá trị đã lưu từ trước không bị tự xóa về NULL.

Chỉ lặp xịt có bộ đếm lượt. PRIME và chạy liên tục biểu thị thời gian ON, không quy đổi thành số lượt hoặc số ml đo được. Các lần thử không tạo kết quả thanh toán/xịt khách.

Chọn lặp đến khi Dừng vẫn phải nhập thời gian mỗi lượt; để trống/0 ở tổng thời gian không tự bật vô hạn. Thử nút vẫn dùng thời gian cấu hình slot; xịt thử một lượt dùng ô vừa nhập. Quy tắc một chữ số thập phân chỉ áp dụng ô nhập TEST web/app; không thay thời gian trên bo, cấu hình slot đã lưu hoặc lệnh USB theo ms. Xịt một lượt có thời gian riêng dùng lệnh REPEAT với tổng thời gian ngắn hơn một lượt cộng khoảng nghỉ; lịch sử có thể ghi Lặp xịt và bộ đếm tăng 1. Không cần nạp lại ESP đang hỗ trợ REPEAT.

Ví dụ: đặt mỗi lượt **0,2 giây**, chọn **Lặp xịt đến khi bấm Dừng**, rồi bấm **Lặp xịt và đếm lượt**: bơm/van ON 0,2 giây → OFF nghỉ 0,5 giây → lặp tiếp và tăng bộ đếm. Muốn đổi thời gian khi đang chạy, DỪNG TẢI trước rồi bắt đầu lại. USB tương ứng: `TEST ON`, `REPEAT 1 200`, `STOP` (200 ở đây là ms). Thời gian riêng của REPEAT áp dụng cho phiên đang thử; cấu hình một lượt xịt thanh toán vẫn lấy từ slot.

Luồng thử từ nút dùng lệnh `BUTTON` của API, chuyển thành `CYCLE <slot> <ms>` trên ESP. Khi đang chờ/đang chạy, web và backend chặn thao tác thử khác; vẫn cho DỪNG TẢI và đọc trạng thái. Trạng thái kết thúc chỉ là phản hồi điều khiển, cần quan sát bơm/van/tia xịt thực tế để xác nhận cơ khí. Không tạo đơn hoặc chạy luồng thanh toán trong TEST.

## Mất kết nối, lỗi và thao tác tại bo

- Giữ bảng TEST mở và tab hiện trên màn hình. Web gia hạn mỗi 10 giây; sau khoảng 40 giây không gia hạn, backend yêu cầu STOP nhưng vẫn giữ phiên TEST. ESP bắt buộc nhận keepalive ký đúng trong 8 giây; mất backend/broker có thể làm tải dừng sớm hơn.
- Nút **Dừng và thoát TEST** (kể cả nút đóng bảng) gửi STOP/TEST OFF để kết thúc. Chuyển trang hoặc app vào nền chỉ yêu cầu dừng tải, giữ TEST. Tắt trình duyệt đột ngột hoặc mất mạng không bảo đảm request cuối gửi được, nên lease tại backend/ESP vẫn bắt buộc. Không dùng tab ẩn để giữ bơm chạy.
- Trong TEST USB/web, cửa mở không chặn hoặc ngắt thao tác thử; REPEAT/CYCLE/PRIME/FLOW/CONTINUOUS và đèn đều áp dụng quy tắc này. Ngoài TEST, luồng khách và DIAGNOSTIC vẫn yêu cầu cửa đóng. Lỗi driver/cutoff/watchdog và lease TEST vẫn dừng tải. Trong TEST USB/web, còi tạm tắt dù cửa mở; trạng thái cửa và authorized vẫn báo thật. Thoát TEST thì còi hoạt động lại nếu còn cửa mở và không có quyền web.
- Nếu phiên tự tắt ngay sau khi mở và lịch sử ghi `ENTER` là **Lệnh hết hiệu lực**: ESP trả lời quá 15 giây hoặc phản hồi bị mất. Xem bảng Giám sát MQTT: có dòng `test/result` **Bỏ qua / đã xử lý trước** là trả lời muộn, không có là mất phản hồi. Nạp bản `service-test-5` rồi thử lại.
- Lệnh quá hạn hoặc publish không rõ kết quả không được tự phát lại thao tác bơm. Nếu lỗi dừng, đợi tải tắt, kiểm tra nguồn/Serial/driver, giữ TEST và kiểm tra phản hồi tải đã tắt; chọn **Tiếp tục điều khiển TEST** sau khi xử lý, không tự chạy lại lệnh cũ.
- USB vẫn giữ các lệnh chẩn đoán cũ. `FLOW` và PRIME USB kiểu cũ có chu kỳ cắt/nghỉ; **không dùng chúng để kiểm chứng PRIME ON liên tục của web**. Không đồng thời điều khiển USB và phiên TEST web. STOP USB trong phiên web chỉ dừng tải; TEST OFF mới kết thúc phiên.

## Kiểm thử sau triển khai tại máy

Thực hiện slot 1 trước với bình hứng và quan sát van/bơm: một lượt 0,1 giây → thử nút → thử đèn → lặp và quan sát bộ đếm → PRIME 2 giây không nghỉ → chạy liên tục rồi DỪNG TẢI. Mở/đóng cửa trong TEST: tải tiếp tục, trạng thái cửa phải cập nhật đúng. Thử mất Wi-Fi/backend đối với TEST web để xác nhận lease dừng tải. Thoát TEST khi cửa đang mở: máy giữ MAINTENANCE. Đóng cửa, kiểm tra NORMAL/heartbeat và chạy lại luồng thanh toán kiosk; luồng thường vẫn phải chặn khi cửa mở. Kiểm thử phần mềm/biên dịch không thay thế các bước đo tải thực này.

## Nối thêm bộ cảm biến từ

Ngắt nguồn 12 V và USB trước khi nối. Với bộ tiếp điểm COM/NO/NC bạn đã đo (NC thông với COM khi nam châm đặt sát):

| Bộ cảm biến | COM | NC | NO |
| --- | --- | --- | --- |
| Cửa 1, bộ bổ sung | GND module PCF8575 | P06 module PCF8575 | Để trống |
| Cửa 2, bộ đang dùng | GND module PCF8575 | P10 module PCF8575 | Để trống |

Mỗi bộ có dây tín hiệu riêng. Nam châm gắn trên cửa, phần có tiếp điểm gắn vào khung sao cho sát nhau khi cửa đóng. Cảm biến tiếp điểm khô không cần cấp nguồn riêng; không đưa 12 V vào P06/P10. Các nhãn này ở module PCF8575, không phải số chân socket PCB.

Firmware hiện mặc định `PCF_DOOR1_ENABLED=1`, `PCF_DOOR2_ENABLED=1`. Nếu config.h riêng có khai báo hai cờ này thì giá trị trong config.h được ưu tiên. Kiểm tra bằng SHOW: nam châm sát phải CLOSED, tách ra phải OPEN. Một còi chung vẫn dùng P07 qua mạch đệm hiện có; chưa có quyền mở cửa thì chỉ cần một cửa hở sẽ kêu. Quyền bảo trì có thể tắt còi. Trong TEST vẫn chạy được khi cửa mở; ngoài TEST, cửa mở ngăn chạy bơm. Nếu tháo hẳn một cảm biến, tắt cờ tương ứng rồi nạp lại và để chân đó trống.

## Giữ TEST đến khi người dùng thoát (12/12/2026)

- Áp dụng USB, web quản trị và app nhân viên từ firmware `scentstation-fp2-service-test-5`. `TEST ON` không có thời gian tự thoát.
- `STOP` / **DỪNG TẢI** chỉ tắt bơm, đóng van, tắt đèn và hủy lượt chờ/lặp; TEST và việc tạm tắt còi vẫn giữ. `TEST OFF` / **Dừng và thoát TEST** mới kết thúc. Reset ESP vẫn khởi động an toàn với tải OFF.
- Mất Wi-Fi/MQTT hoặc hết lease 8 giây trên ESP chỉ dừng tải, giữ chế độ và mã phiên. Lệnh cũ không tự phát lại. Khi liên lạc phục hồi, heartbeat có chữ ký, đúng phiên và sequence mới chỉ khôi phục quyền nhận lệnh; muốn chạy phải ra lệnh mới.
- Web/app không gia hạn quá 40 giây: backend dừng tải, không đưa máy về NORMAL. Quay lại bảng TEST có thể tiếp tục điều khiển phiên cũ; app yêu cầu bấm **Tiếp tục điều khiển TEST** sau khi bị gián đoạn.
- Thu hồi quyền, khóa tài khoản hoặc đóng ngữ cảnh công việc vẫn thu hồi phiên. Ngoài TEST, luồng thanh toán giữ nguyên kiểm tra cửa và cutoff.

## Lịch sử sự kiện kết nối máy

Vào **Chi tiết máy → Telemetry và sự kiện thiết bị → Sự kiện thiết bị**. Bảng tự cập nhật mỗi 5 giây và lưu lâu dài trong DB: kết nối chập chờn, mất liên lạc, kết nối trở lại, ESP khởi động lại. Xem heartbeat cuối, khoảng cách heartbeat, thời điểm phát hiện; mở rộng hàng để xem ngưỡng và bằng chứng. Không mất lịch sử khi tiến trình backend khởi động lại.

Mất heartbeat chưa phân biệt được mất mạng hay mất điện. Bản ghi ghi nguyên nhân **chưa xác định**; uptime giảm cho biết bộ đếm ESP đã khởi động lại, không tự khẳng định do mất nguồn. Thời điểm mất liên lạc là lúc backend phát hiện theo ngưỡng, không phải thời điểm cắt điện chính xác. Khác với bảng Giám sát MQTT chỉ giữ bộ đệm bản tin trong RAM.
