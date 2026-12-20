# Wi-Fi dự phòng và ưu tiên mạng chính trên ESP32

Firmware hiện tại: `scentstation-fp2-service-test-10`; Wi-Fi dự phòng có từ bản `service-test-7`. Bản 10 dùng các mốc demo 5/10/20 giây từ `spec/constraints.md`, sinh vào `WifiTiming.generated.h` bằng `npm run spec:generate`. Cần nạp lại firmware để đổi lịch chuyển mạng. Áp dụng cho sketch [ScentStationValveDevice](../arduino/ScentStationValveDevice/ScentStationValveDevice.ino).

Từ `scentstation-fp2-service-test-8`, web **Quản lý máy → Chi tiết máy → Thông tin máy → Wi-Fi của ESP** còn hiển thị tên mạng thực tế, nhãn Chính/Dự phòng, RSSI và thời điểm ESP gửi. Cần deploy API/web và nạp firmware mới. Khi bo mất liên lạc hoặc mẫu cũ, tên hiển thị là thông tin gần nhất; firmware cũ chưa gửi trường Wi-Fi thì web báo chưa có thông tin. Mật khẩu không gửi lên cloud.

## 1. Cấu hình

Trong `arduino/ScentStationValveDevice/config.h` riêng của máy, giữ Wi-Fi chính và thêm hai dòng backup:

```cpp
#define WIFI_SSID "TEN_WIFI_CHINH"
#define WIFI_PASSWORD "MAT_KHAU_WIFI_CHINH"
#define WIFI_BACKUP_SSID "TEN_WIFI_DU_PHONG"
#define WIFI_BACKUP_PASSWORD "MAT_KHAU_WIFI_DU_PHONG"
```

Các tên trên chỉ là ví dụ, không phải thông tin mạng đã cài. Điền trên máy của bạn; không đưa mật khẩu vào Git hoặc chụp lên màn hình công khai. Không chép đè cả file config đang có vì còn serial, thông tin MQTT và public key của máy.

- Backup để chuỗi rỗng hoặc không khai báo: dùng mạng chính như trước.
- Dùng hai SSID khác nhau; cùng tên chính/backup sẽ tắt tính năng backup để tránh mơ hồ danh tính đường kết nối.
- Hotspot dự phòng cần băng tần phù hợp module ESP32 hiện có, cấp IP và truy cập được broker MQTT/TLS của dự án. Với ESP32 trên bo hiện tại hãy bật Wi-Fi 2,4 GHz.
- Nếu broker chỉ có địa chỉ IP LAN của router chính, backup ở mạng khác có thể không truy cập được. Cloud cần hostname/port/CA đúng và đường mạng cho phép truy cập.
- Backup muốn chống lỗi đường Internet nên dùng nguồn Internet khác, ví dụ hotspot 4G. Hai SSID chung router/đường WAN không tạo dự phòng cho chính đường WAN đó.

**Cần nạp firmware mới một lần sau khi điền backup.** Đây là cấu hình tại thiết bị; lần thay đổi này không thêm màn quản lý mật khẩu Wi-Fi trên web. File private `config.h` hiện có vẫn biên dịch tương thích nếu chưa thêm backup.

## 2. Thiết bị chọn mạng thế nào?

| Tình huống | Hành vi |
|---|---|
| Khởi động | Luôn thử mạng chính trước |
| Không vào được mạng chính | Sau cửa sổ 5 giây thử backup |
| Mất một liên kết Wi-Fi đã thiết lập | Khi máy rảnh thử đường còn lại; backup lỗi thì ưu tiên thử chính |
| Backup đang online MQTT | Mỗi 20 giây quét nền tìm mạng chính; không chủ động ngắt backup chỉ để quét |
| Tìm thấy mạng chính | Đợi máy rảnh, thử chuyển về chính |
| Chính vẫn sai mật khẩu/không cấp IP | Sau cửa sổ 5 giây về backup |
| Vào Wi-Fi nhưng không tới MQTT | Sau 10 giây liên tục nhận biết MQTT chưa kết nối, thử đường còn lại |
| Không thấy chính hoặc quét lỗi | Giữ backup, chờ đợt kiểm tra tiếp theo |
| Cả hai mạng hỏng | Thử luân phiên theo cửa sổ, không lặp kết nối liên tục trong mỗi vòng loop |

Mốc 10 giây tính sau khi ứng dụng thấy MQTT chưa kết nối trên Wi-Fi đang dùng. Trước đó thư viện còn cần nhận ra MQTT đã mất; thời gian khôi phục thực tế còn phụ thuộc nhận diện mất link, quét AP, cấp IP, NTP/TLS, broker và các lần gọi mạng đang chặn. Keepalive vẫn 15 giây, timeout TCP/TLS không đổi. Các mốc 5/10/20 giây là lịch ứng dụng, không phải thời hạn phục hồi thực tế. Wi-Fi chính vẫn được ưu tiên kể cả khi backup có RSSI mạnh hơn.

Không kết luận “Wi-Fi mất Internet” chỉ vì MQTT lỗi: broker dừng, DNS, NTP/TLS, tài khoản hoặc ACL sai cũng có thể làm ứng dụng không kết nối được. Failover thử đường khác để phục hồi, không che giấu nguyên nhân bằng một nhãn lỗi ISP chắc chắn.

## 3. Giới hạn chuyển mạng và bảo vệ công việc

ESP không giữ hai kết nối Wi-Fi đồng thời. Khi đang backup, máy có thể quét tìm chính; muốn xác nhận mật khẩu/IP/Internet của chính thì phải thử kết nối, sẽ có một khoảng gián đoạn. Nếu chính chưa dùng được thì quay lại backup.

Các lần đổi mạng dùng cấu hình Wi-Fi trong RAM (`WiFi.persistent(false)`), tránh ghi lại SSID/mật khẩu vào vùng Wi-Fi NVS mỗi lần thử. Cấu hình thiết bị và hàng đợi nghiệp vụ vẫn dùng bộ nhớ bền vững riêng như trước.

Chuyển chủ động/quét ưu tiên chính bị hoãn khi khách đang chờ nhấn nút, bơm/van đang chạy, luồng CYCLE/REPEAT/PRIME còn giữ quyền hoặc phiên TEST web đang điều khiển chưa tạm dừng. Mất Wi-Fi thực tế vẫn có thể xảy ra bất cứ lúc nào; cơ chế lease/watchdog/tắt tải hiện có tiếp tục xử lý. TEST không tự chạy lại bơm sau khi có mạng.

Sự kiện/kết quả bền vững đang chờ vẫn dùng hàng đợi hiện có để gửi lại khi tới MQTT được. Không tự sinh lượt xịt bù khi chuyển mạng. Giữ serial M001 và token/TTL/chữ ký như trước.

## 4. Xem bằng Serial

Serial Monitor 115200 baud, Newline. Gửi:

```text
WIFI
```

Ví dụ:

```text
WiFi target=BACKUP backupConfigured=1 primaryScan=0 switchPending=0
WiFi RSSI=... dBm channel=... MQTT=1
```

`target` là đường đang được chọn để thử/dùng, **không tự chứng minh đã kết nối**; đọc thêm `connected`, `MQTT` và cờ switchPending. Khi đang đổi mạng, chỉ nhìn target=PRIMARY chưa đủ kết luận đã trở về chính.

Log tự động ghi yêu cầu chuyển PRIMARY/BACKUP, probe tìm thấy hay không. Không in SSID hoặc mật khẩu.

Muốn kiểm riêng sóng của hai AP, dùng USB khi máy rảnh: `TEST ON`, `WIFISCAN`. Đây là quét chẩn đoán có ngắt kết nối, khác quét ưu tiên nền. Xong gửi `TEST OFF` và chờ mạng phục hồi. `WIFISCAN` hiển thị PRIMARY/BACKUP FOUND hoặc NOT FOUND/DISABLED, không liệt kê tên mạng lân cận.

## 5. Bài nghiệm thu trên bo

Chuẩn bị hai mạng thật, nguồn và tải đúng thiết kế. Bắt đầu khi máy rảnh, tải OFF và không có đơn khách/phiếu thử đang điều khiển.

1. **Cả hai bật:** khởi động; chờ PRIMARY connected=1/MQTT=1, cloud nhận heartbeat.
2. **Tắt AP chính:** chờ BACKUP connected=1/MQTT=1; cloud kết nối lại, không có bơm tự chạy.
3. **Bật chính trở lại:** chờ đợt probe (mỗi 20 giây khi rảnh), rồi PRIMARY/MQTT=1.
4. **Chính phát sóng nhưng sai mật khẩu:** kiểm thử trên môi trường cho phép; phải trở về backup, không kẹt thử chính mãi. Trả lại thông tin đúng sau bài thử.
5. **AP chính còn nhưng WAN bị ngắt:** xác nhận MQTT rơi, sau ngưỡng cloud chuyển thử backup có Internet độc lập. Không ngắt nguồn bo để thay cho thử WAN.
6. **Chính xuất hiện nhưng WAN còn hỏng:** probe có thể thấy SSID; lần thử chính không tới MQTT phải về backup sau ngưỡng, rồi chờ đợt sau.
7. **Cả hai mất/broker dừng:** lịch có khoảng chờ, không spam begin; local Serial/driver vẫn phục vụ theo chính sách. Broker dừng có thể khiến cả hai mạng bị thử luân phiên, không coi đó là bằng chứng cả hai ISP hỏng.
8. **Mạng chính trở lại lúc đang chờ nút hoặc TEST:** không chuyển chủ động giữa công việc; xong/STOP và thoát hoặc tạm dừng phiên mới phục hồi ưu tiên.
9. **Mất mạng trong TEST liên tục:** lease hiện có phải dừng tải; mạng về không tự bật lại. Kiểm STOP và phản hồi trước khi tiếp tục.
10. **Backup chưa khai báo:** chỉ thử chính, không log một lần kết nối backup rỗng.

Các bài C++ tự động kiểm chính sách thời gian/chọn mạng, không thay cho phép thử radio, router và tải thực. Chức năng chỉ được dùng trên bo sau khi nạp bản mới với cấu hình backup hợp lệ.

## 6. Kết quả kiểm tra phần mềm ngày 13/12/2026

- 11 kịch bản failover được xác nhận bằng `static_assert`; toàn bộ 12 tệp kiểm tra C++ firmware biên dịch kiểm tra cú pháp thành công bằng toolchain ESP32.
- Biên dịch toàn sketch trên ESP32 Arduino core 4.0.0, bật TLS và backup bằng cấu hình mẫu không có thông tin đăng nhập thật: bản `service-test-7` dùng **1.259.109 byte flash (96%)**, **58.616 byte RAM (17%)**; bản `service-test-8` có thêm telemetry Wi-Fi dùng **1.259.913 byte flash (96%)**, **58.616 byte RAM (17%)**.
- Đã thêm kiểm thử Wi-Fi vào workflow firmware; kết quả chạy CI từ xa cần kiểm tra sau khi push.
- Chưa nạp firmware hoặc thực hiện bài thử chuyển AP/WAN trên bo trong lần triển khai này. Số liệu build dùng cấu hình mẫu; bản cấu hình thật có thể khác dung lượng.

Nguồn: [WifiFailover](../arduino/ScentStationValveDevice/WifiFailover.h), [kiểm thử chính sách](../tests/firmware/wifi_failover_test.cpp), [API Wi-Fi Espressif](https://docs.espressif.com/projects/arduino-esp32/en/latest/libraries/wifi.html).

## 7. Tên mạng ESP trên web

Sau khi deploy API/web và nạp firmware hỗ trợ telemetry Wi-Fi (`scentstation-fp2-service-test-8` trở lên), vào **Quản lý máy → Chi tiết máy → Thông tin máy → Wi-Fi**. Web hiển thị tên mạng ESP thực sự đã kết nối, nhãn Chính/Dự phòng, RSSI và thời điểm nhận dữ liệu. Tự làm mới mỗi 2 giây; không gửi mật khẩu Wi-Fi lên cloud.

Khi máy offline hoặc dữ liệu cũ quá 120 giây, web ghi rõ đây là thông tin gần nhất. Firmware cũ chưa gửi trường Wi-Fi sẽ hiện chưa có dữ liệu. Có thể xem các mẫu riêng ở mục Telemetry, loại `WIFI_STATUS`.

Nhật ký sự cố hiện chập chờn, mất liên lạc, kết nối trở lại, chuyển sang Wi-Fi dự phòng hoặc trở lại
mạng chính. Bảng bản tin MQTT vẫn giữ đầy đủ thông số heartbeat/telemetry, cấu hình, lệnh và kết quả,
có nút mở rộng xem chi tiết; chỉ ẩn bộ đếm thời gian ESP đã chạy (`uptime_sec`). Backend lưu
đổi đường Wi-Fi theo telemetry mới hơn; dữ liệu lặp, RSSI thay đổi và mẫu cũ gửi bù không tạo sự kiện
chuyển mạng giả. Bảng hiện các sự kiện cần chú ý trong 20 sự kiện thiết bị gần nhất.

Đã kiểm tra bản bổ sung: 68 bài kiểm thử unit/contract/web/integration liên quan đều đạt; typecheck API/web, lint các file thay đổi và build production admin web đạt. Build toàn sketch với cấu hình mẫu TLS + backup trên ESP32 core 4.0.0 đạt: **1.259.913 byte flash (96%)**, **58.616 byte RAM (17%)**. Chưa deploy cloud hoặc nạp lên bo trong lần kiểm tra này.

## 8. Kiểm chứng bản demo ngày 20/12/2026

- Các mốc 5/10/20 giây và 14 tình huống failover được xác nhận bằng kiểm thử C++ với compiler ESP32;
  test lịch Wi-Fi cũ và lịch MQTT cũng biên dịch đạt. Giữ ưu tiên primary, hoãn khi bận và xử lý tràn `millis()`.
- 58 test unit/contract và 29 test web liên quan đạt; lint, typecheck và kiểm tra định dạng đạt.
- Firmware mẫu `service-test-10` biên dịch toàn sketch trên ESP32 core 4.0.0 đạt: 1.170.793 byte flash
  (89%), 58.456 byte RAM (17%). Cấu hình mẫu không bật TLS/backup; chính sách backup được kiểm riêng
  bằng C++ với cả hai trạng thái bật/tắt. Số liệu này không đại diện bản cấu hình thật trên bo.
- Đã thêm test tích hợp ghi sự kiện Wi-Fi, chống lặp và bỏ mẫu cũ; chưa chạy vì Docker/PostgreSQL chưa bật.
  Chưa nạp firmware hoặc đo chuyển mạng trên phần cứng thật.
