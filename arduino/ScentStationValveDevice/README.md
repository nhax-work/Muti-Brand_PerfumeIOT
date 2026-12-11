# Firmware cho bảng mạch Rev C hiện tại

Với bo **USB20-HCT-FP2** đã đặt gia công, vẫn dùng sketch này. FP2 dùng SN74HCT245NSR ở U1/U2 và 74HCT04D ở U5 thay tầng AHCT của bản gốc; GPIO và mức kích hoạt giữ nguyên. Kiểm tra chân theo đúng file PCB FP2 bằng `python tests/firmware/test_revc_pinmap.py`. Các tên AHCT541 bên dưới mô tả bản gốc, không phải mã IC cần mua lại cho FP2.

Bảng mạch hiện tại: [Rev C — hồ sơ và chân nối](<../../AI gen/Documents/RevC/README.md>), lấy từ `AI gen/KiCad/RevC/`. Đã đối chiếu các pad điều khiển trên PCB: chân bơm, đèn, nút, PCF8575, RUN_REQUEST và watchdog giữ nguyên so với Rev B. Dùng sketch này cho Rev C; các mục Rev B bên dưới mô tả kiến trúc driver kế thừa.

Rev C thêm cầu chì F1 5A giữa 12V_IN và 12V_LOAD, diode D11–D15 và lỗ bắt vít; các thay đổi này không cần đổi GPIO. Chưa xác nhận hoạt động trên bo thật.

# Firmware riêng cho bơm và van trên bo Rev B

Sketch `ScentStationValveDevice.ino` bổ sung van cho bo `hardware/driver15/rev-b` và biến thể `rev-b-1oz`. Bản bơm rời cũ đã lưu tại `AI gen/Archives/Firmware/ScentStationDevice/` trên máy local. Không nạp bản này cho mạch chỉ có module MOSFET bơm hoặc mạch van đấu trực tiếp vào GPIO khác.

## Đấu nối

| Chức năng | Chân ESP32 hoặc PCF8575 |
| --- | --- |
| Bơm 1–5 | GPIO25, 18, 19, 21, 22 |
| Đèn 1–5 | GPIO26, 23, 32, 33, 13 |
| Nút 1–5 | GPIO27, 34, 35, 36, 39 |
| I²C SDA / SCL | GPIO16 / GPIO17, kéo lên 3V3 |
| PCF8575 | Địa chỉ 7-bit 0x20, nguồn 3V3 |
| Van 1–5 | P00–P04 qua AHCT04 rồi AHCT541 |
| EXP_READY | P05 qua AHCT04 |
| RUN_REQUEST | GPIO14, có kéo xuống; LOW khóa toàn bộ tải qua OE |
| Nhịp watchdog CD74HC123 | GPIO4, xung từ vòng điều khiển mỗi khoảng 10 ms |

Giữ nguyên tầng đảo, khóa OE và watchdog theo sơ đồ Rev B. PCF bit 1 = đóng van, bit 0 = mở van sau tầng đảo. Gửi đủ hai byte, byte thấp trước: `FFFF` đóng toàn bộ và tắt EXP_READY; `FFDF` đóng toàn bộ và bật EXP_READY. Chỉ một bit van được xóa trong mỗi chu kỳ. Đọc lại chân PCF chỉ xác minh mức logic, không chứng minh van đã mở/đóng cơ học. Xem [datasheet PCF8575 của TI](https://www.ti.com/lit/ds/symlink/pcf8575.pdf).

## Chu kỳ hoạt động

1. Boot giữ GPIO14 thấp, bơm và đèn tắt; ghi/đọc lại `FFFF`, rồi `FFDF`. Lỗi ghi, thiếu byte đọc hoặc mức chân không khớp làm khóa driver cho tới reset.
2. Lệnh khách vẫn kiểm Ed25519, máy, TTL, token chống lặp và an toàn; bật đèn slot rồi ACK, chờ một lần nhấn mới. Van chưa mở ở bước chờ.
3. Nhấn đúng nút: giữ khóa tải, đóng các van cũ, chọn van đúng slot và đọc lại; khởi động bộ ngắt phần cứng, cấp RUN_REQUEST, chờ `VALVE_LEAD_MS`, rồi bật bơm đúng slot.
4. Lượt khách chạy 800 ms (`PUMP_RUN_MS`). Dừng bơm, chờ `VALVE_TAIL_MS`, hạ RUN_REQUEST và đóng van. Lưu RESULT sau khi tải đã tắt.
5. Đọc lại PCF khoảng mỗi 25 ms khi vòng điều khiển chạy. Lỗi bus/sai mức/cửa mở khi chạy làm khóa tải. ISR quá 3500 ms hạ trực tiếp GPIO14 và tắt bơm, không gọi Wire/I²C trong ISR. Lỗi được giữ tới reset, không tự thử mở lại.

Thời hạn 3500 ms tính cho cả thời gian van được cấp điện và bơm chạy, gồm khoảng dẫn/đuôi. `VALVE_LEAD_MS` và `VALVE_TAIL_MS` mặc định 0 vì chưa có số đo cơ khí. Mỗi giá trị tối đa 1000 ms và tổng chu kỳ phải nhỏ hơn 3500 ms; cấu hình không hợp lệ bị chặn khi biên dịch hoặc khi bắt đầu lượt test. Hiệu chuẩn lại liều ml/lượt sau khi chọn thời gian van. Firmware này không thay DB hoặc hợp đồng backend.

Trong lúc bơm chạy không poll mạng hay ghi flash; vẫn phục vụ kiểm tra driver và nhịp watchdog. Khi I²C bị treo, timeout Wire là 20 ms; ISR vẫn có thể khóa tải mà không chờ I²C. Nhịp watchdog dừng khi driver lỗi. Mạch watchdog và thời gian nhả van cần được đo trên bo thật; chưa có xác nhận nghiệm thu phần cứng.

## Kết nối Wi-Fi và lỗi `sta is connecting, cannot set config`

Firmware chỉ gọi `WiFi.begin()` một lần để cấu hình kết nối. Nếu chưa kết nối được, lịch thử lại chờ ít nhất 30 giây, dừng lần kết nối cũ rồi gọi `WiFi.reconnect()` với cấu hình đã lưu; không gọi lại `begin()` mỗi 5 giây khi STA còn đang kết nối. Tự nối lại của SDK được tắt để lịch ứng dụng quản lý các lần thử lại.

Không có vòng chờ Wi-Fi trong lịch này. Test cục bộ qua Serial vẫn nhận `SHOW`/`TEST ON` khi chưa có mạng; các điều kiện PCF, khóa tải và bộ ngắt thời gian vẫn áp dụng. Lỗi kết nối Wi-Fi không tự chứng minh PCF hoặc MOSFET bị hỏng. Nếu mạng vẫn không lên, kiểm tra SSID/mật khẩu và Wi-Fi 2,4 GHz; log retry không in mật khẩu.

`status=1` là `WL_NO_SSID_AVAIL` (không tìm thấy AP/SSID); `accepted=1` chỉ là API chấp nhận yêu cầu thử lại, chưa xác nhận đã kết nối. Trạng thái in ngay sau yêu cầu có thể còn thuộc lần kết nối trước. Nó không phải số đo độ mạnh sóng.

Gửi `WIFI` trong Serial Monitor **115200 baud, Newline** để xem trạng thái hiện tại. Khi đã kết nối, lệnh in RSSI (dBm), kênh và trạng thái MQTT. Khi chưa kết nối, RSSI báo `N/A`, không dùng số đo giả hoặc giá trị cũ.

Để kiểm tra ESP có nhìn thấy đúng mạng cấu hình hay không, gửi lần lượt `TEST ON`, `WIFISCAN` khi bo đang rảnh. Quét bất đồng bộ tạm ngắt Wi-Fi, giữ tải tắt và vẫn phục vụ watchdog/Serial; chỉ dùng qua USB, không dùng giữa đơn khách hoặc phiên test MQTT. Trong lúc quét, lệnh chạy tải và nút vật lý bị chặn; `STOP`/`TEST OFF` vẫn hủy được. Kết quả chỉ in RSSI, kênh, mã bảo mật của AP trùng SSID cấu hình và tổng số AP, không in tên mạng xung quanh hoặc mật khẩu. Chờ tối đa 10 giây; quét lỗi khác với quét thành công nhưng không tìm thấy SSID. Sau quét, kết nối được thử lại theo lịch 30 giây; không tự chạy tải. Nút giữ trong lúc quét phải nhả trước khi thử bơm.

Nếu `NOT FOUND`, kiểm tra tên mạng phân biệt hoa/thường, bật 2,4 GHz và thử để ESP gần router/hotspot; SSID ẩn cũng có thể làm việc đối chiếu tên trong kết quả quét không thành công. Nếu `FOUND` mà chưa kết nối, RSSI chứng minh ESP nhận được AP tại thời điểm quét, chưa xác minh mật khẩu, chế độ bảo mật hoặc cấp IP. Gửi lại log `WIFI` và `WIFISCAN` để khoanh vùng tiếp.

Kiểm tra hành vi lịch thử lại nằm trong `tests/firmware/wifi_retry_test.cpp`: lần khởi tạo duy nhất, không thử lại sớm, khôi phục sau mất mạng và tràn bộ đếm `millis()`. Các `static_assert` được kiểm chứng bằng trình biên dịch C++ ESP32, không cần nạp bo.

## Test và mồi

### Test hoàn chỉnh một slot bằng nút thật

Nạp nguyên thư mục sketch mới (có `SlotCycle.h`), mở Serial Monitor **115200 baud, Newline**, gửi từng dòng:

```text
TEST ON
CYCLE 1 2000
```

Đèn slot 1 sáng chờ; tất cả bơm/van vẫn tắt. Nhả rồi nhấn nút 1: van 1 được lệnh mở, bơm 1 và đèn 1 bật trong 2000 ms; hết chu kỳ tự tắt bơm, đóng van và tắt đèn. Nhấn sai nút bị bỏ qua. Nút giữ từ trước phải nhả rồi nhấn lại; một lượt chỉ chạy một lần. Log `CYCLE COMPLETE` xác nhận hoàn tất chu kỳ điều khiển, vẫn phải quan sát bơm/van và tia xịt thực tế.

Sau khi hoàn tất, đợi ít nhất 1 giây rồi gửi lại `CYCLE 1 2000` để thử lần nữa; đổi số 1 thành 2–5 để chọn slot khác. Không bấm lại để tự chạy thêm. Chờ quá 60 giây không có lần nhấn đúng sẽ tự tắt và báo PRESS_TIMEOUT. `STOP` hủy lượt và giữ trạng thái không cho nút tự chạy; `TEST OFF` thoát bảo trì để nhận lệnh khách. `TEST ON` một lần nữa trở về chế độ test nút tự do cũ. Trong phiên CYCLE, RUN/PRIME/LIGHT/SET/quét bus bị chặn để không thay đổi lượt đã chọn; dùng STOP rồi TEST ON nếu muốn đổi sang các lệnh đó.

`CYCLE <slot 1-5> <ms 1-3499>` không lưu thời gian vào NVS; vẫn phải chừa lead/tail dưới cutoff 3500 ms. Cần driver khỏe, timer sẵn sàng, cửa đóng nếu đã lắp cảm biến và hết khoảng nghỉ. Test USB chờ nút không phụ thuộc Wi-Fi/MQTT, vẫn phục vụ watchdog và STOP. Có thể gửi cùng lệnh qua script MQTT có chữ ký sau TEST ON; phản hồi accepted chỉ xác nhận arm, không chứng minh cơ cấu đã chạy. Test này không tạo đơn/doanh thu hoặc tự trừ tồn kho.

### Xịt chẩn đoán một slot từ web quản trị

Trên trang chi tiết máy, chọn **Xịt chẩn đoán** ở slot cần kiểm tra, xác nhận và nhập lại mật khẩu. Máy phải ONLINE và rảnh, ở NORMAL hoặc MAINTENANCE; slot chưa DISABLED, có liều hiệu chuẩn dương và được config `diagnostic_enabled` cho phép. Một lệnh ký thật chạy bơm + van + đèn đúng slot trong 800 ms (`PUMP_RUN_MS`), không cần bấm nút. Khóa driver, cảm biến cửa nếu đã lắp, watchdog và cutoff 3500 ms vẫn áp dụng.

Trước khi dùng web, gửi `TEST OFF` trong Serial và xác nhận có `MQTT connected` cùng `Configuration applied`. Lệnh DIAGNOSTIC của BE không chạy trong phiên TEST USB/MQTT. Sau khi deploy BE/web và nạp đủ thư mục sketch mới (gồm DevicePolicy.h, WifiRetry.h, SlotCycle.h), push config mới cho đúng máy rồi thử một slot.

Web theo dõi đúng ID lệnh, chỉ báo hoàn tất khi có SUCCEEDED cùng RESULT.success=true. 202/ACK chỉ là đã nhận yêu cầu/lệnh. Quan sát bơm, van và tia xịt trước khi kết luận slot hoạt động ổn; chưa có cảm biến lưu lượng. Lượt chẩn đoán không tạo doanh thu nhưng vẫn trừ liều hiệu chuẩn khi RESULT thành công. Không gửi lại tự động khi UNKNOWN hoặc lỗi đọc kết quả.

`ALLOW_DIAGNOSTIC_COMMANDS` là cờ legacy, không còn chặn lệnh DIAGNOSTIC ký thật trong firmware mới. Không cần sửa bí mật trong config.h hoặc bật unsigned: DIAGNOSTIC luôn đòi chữ ký Ed25519 hợp lệ. Config mới tách `diagnostic_enabled` khỏi `enabled`; slot bảo trì có thể được thử mà vẫn tắt bán. Với config cũ thiếu trường này, chỉ slot enabled mới được thử. Cần deploy backend/web và nạp firmware mới để có đủ luồng; xem ADR-0042.

### Báo lỗi driver lên cloud

Driver PCF hoặc hard cutoff lỗi làm telemetry báo FAULT cho cả năm slot vì dùng chung khóa tải, kèm snapshot driver. Đây không phải kết luận cả năm MOSFET hỏng. Khi tải đã tắt và có đồng hồ/NVS/LittleFS sẵn sàng, firmware ghi một DISPENSE_ERROR vào outbox bền và gửi lại khi nối mạng. Snapshot giữ lỗi PCF đầu tiên; WRITE_ERROR/READ_SHORT không chứng minh giá trị actual là phép đọc thành công. Khóa tải vẫn giữ tới reset sau khi xử lý nguyên nhân.

Lỗi mới được gửi telemetry ngay khi có mạng; bản tin định kỳ tiếp tục báo FAULT. Trang máy → Telemetry hiện trạng thái và chi tiết PCF/I²C, mục sự kiện hiện DISPENSE_ERROR. Test USB rảnh vẫn gửi lỗi; không gọi mạng/ghi flash trong ISR hoặc lúc chu kỳ tải đang chạy. Các số liệu là trạng thái phần mềm/readback, chưa đo được điện áp, dòng tải hoặc hoạt động cơ khí của van.

Cảm biến/còi nay dùng P06/P07 theo ADR-0043 và mục bên dưới. `DOOR_SENSOR_PIN=-1` là không dùng chân GPIO rời; không có nghĩa đã tắt cảm biến PCF. Chức năng nhập mã web nhả chốt khóa hộp vẫn tạm hoãn.

## Cảm biến từ, còi và quyền mở cửa

**Đấu đủ trước khi nạp firmware mới:** mặc định `PCF_DOOR_ALARM_ENABLED=1`. Chưa đấu cảm biến sẽ được đọc là cửa mở và chặn mọi lượt chạy. Nếu chưa lắp, đặt macro này bằng 0 trong config.h của bạn; không dùng jumper giả cửa đóng khi đưa vào vận hành.

- P06 (module có thể in P06/P6) → một đầu tiếp điểm cảm biến; đầu còn lại → GND module. Không phân cực hai đầu tiếp điểm khô, không cấp nguồn 12 V. Đo thông mạch khi đặt nam châm gần phải kín, khi tách phải hở; nếu loại ngược cần đổi tiếp điểm/logic, không đoán theo nhãn NC/NO của shop. Có thể thêm kéo lên 10 kΩ từ P06 tới 3V3 và dây xoắn GND nếu dây dài.
- P07 → chân điều khiển của **mạch đệm kích LOW tương thích 3,3 V**; mạch đệm mới đóng/ngắt nguồn cho buzzer 3–24 V (có thể dùng nguồn 12 V theo thông số buzzer). Không đấu trực tiếp còi hay điện áp 12 V vào P07. Tầng đệm phải tắt khi P07 HIGH/thả nổi, không kéo chân PCF lên quá 3V3; kiểm tra bằng đồng hồ trước khi cắm. Chưa thấy mặt sau buzzer nên không suy cực dây từ ảnh mặt trước.
- P06/P07 ở đây là nhãn chân **trên module PCF8575**, không phải chân số 6/7 của socket JPCF1 trên PCB; socket đó đang dành cho các đường van và EXP_READY.
- Ví dụ tầng rời: 3V3 → 680 Ω → LED+ PC817, LED− → P07; phía transistor PC817 cấp điều khiển 3V3 cho gate MOSFET N logic-level có R kéo gate xuống 10 kΩ. MOSFET đóng cắt phía âm buzzer; buzzer+ về nguồn DC phù hợp, các mass tham chiếu đúng. Chọn MOSFET được đặc tả ở VGS 2,5/3,3 V và đủ dòng còi; thêm diode dập xung nếu còi dạng cuộn dây. Xác minh chân PC817/MOSFET theo đúng datasheet linh kiện thực, không suy thứ tự chân.
- PCF vẫn cấp 3V3, SDA16/SCL17, địa chỉ 0x20. P00–P05 giữ nguyên, không chuyển dây van.
- Cửa đóng: không còi. Cửa mở chưa có quyền: còi ON. Cửa mở đã được web cấp quyền còn hạn: còi OFF, tải vẫn bị chặn. Hết hạn khi cửa còn mở: còi ON. Lỗi I2C có thể làm còi không điều khiển được; PCF/còi này không có nguồn hay bộ điều khiển độc lập dự phòng.

Trên web quản trị chi tiết máy có thẻ **Quyền mở cửa hộp**: cấp 1–600 giây (mặc định 120), cần xác thực lại; hoặc quyền tự động theo MAINTENANCE/phiên bảo trì/nạp chai. Chờ telemetry DOOR_ALARM authorized=true trước khi mở. Thu hồi tạm không đóng phiên dịch vụ còn mở. Cần deploy cả BE/web và nạp firmware này; backend cũ không gửi lease thì không có quyền mở im lặng.

## Chạy bơm + van lâu hoặc lặp đến STOP (USB)

```text
TEST ON
FLOW 1 30
STOP
FLOW 2 FOREVER
STOP
TEST OFF
```

Đợi ít nhất 1 giây sau STOP rồi gửi FLOW tiếp. FLOW chạy ngay đúng bơm/van/đèn của slot, không chờ nút. Dùng `CYCLE` nếu muốn chờ nhấn nút một lần. Mỗi nhịp ON tối đa 2 giây, nghỉ tối thiểu 0,5 giây; 30 là **tổng 30 giây ON**, tổng thời gian thực dài hơn. Nhận số nguyên 1–4.294.967 giây; FOREVER không có hạn tổng và chỉ dừng bằng STOP/TEST OFF, lỗi/cửa mở hoặc tắt nguồn/reset. Không bỏ cutoff 3,5 giây. Không tạo đơn/doanh thu hoặc tự trừ tồn.

Đây là chế độ tại chỗ, không được gửi FLOW qua MQTT. Đóng script Serial sẽ cố gửi STOP nhưng mất USB đột ngột không bảo đảm ESP nhận được STOP; khi có nguồn ngoài, FLOW FOREVER có thể tiếp tục lặp. Người vận hành phải ở cạnh máy và có cách ngắt nguồn tải. Không coi cutoff từng nhịp là giới hạn tổng lượng bơm.

`SHOW` in thêm trạng thái khóa tải (`healthy`, `hardTimeout`, timer, phiên TEST, khoảng nghỉ), trạng thái thô của năm nút và lỗi PCF đầu tiên từ khi reset. `LIGHT` bị từ chối cũng tự in các dòng này. `WRITE_ERROR` ghi mã trả về của Wire trong `detail`; `READ_SHORT` ghi số byte nhận; `READ_MISMATCH` lưu từ mong đợi và từ đọc thực tế. Chẩn đoán chỉ đọc trạng thái đã lưu, không mở khóa tải hay xóa lỗi. Nút nhả cần mức 1, nhấn cần mức 0. Kiểm tra log Serial không thay thế đo điện.

Chẩn đoán địa chỉ bằng Serial: gửi `I2CSCAN` khi không có lượt chạy/mồi. Lệnh giữ tải tắt, chỉ quét ACK địa chỉ, không xóa lỗi driver và không tự đổi địa chỉ cấu hình. Terminal sẽ in `I2C ACK at 0x..` cùng địa chỉ đang cấu hình. Có ACK chưa chứng minh đúng loại IC hoặc đọc/ghi đủ hai byte; nếu có `0x20` mà vẫn `VALVE FAULT`, kiểm tra tiếp nguồn, các đường P00–P05 và giao tiếp. Sau khi khắc phục phải reset để khởi tạo lại driver.

Giữ các lệnh `TEST ON`, `SET <slot> <ms>`, `RUN <slot>`, `SHOW`, `STOP`, `TEST OFF` qua USB và lệnh test có chữ ký qua MQTT. `PRIME <slot> <ms>` tự mở đúng van trong từng nhịp bơm, nghỉ 500 ms với van đóng giữa nhịp; không cần mở van bằng bộ điều khiển khác. Không cho vào test giữa một đơn khách. Test/mồi không tạo RESULT của đơn hàng hoặc tự trừ tồn kho; ghi nhận lượng dung dịch bảo trì bằng quy trình kho.

`LIGHT <slot 1-5> <ms 1-3000>` thử riêng một đèn, giữ mọi bơm tắt và van đóng. Cần vào `TEST ON`, driver PCF8575 khỏe và hết khoảng nghỉ; bộ ngắt 3500 ms, nhịp watchdog và lệnh Serial `STOP`/`TEST OFF` vẫn hoạt động. Đèn tự tắt khi hết thời gian. Chờ phản hồi và ít nhất 1 giây trước khi thử kênh kế tiếp. `RUN`/nhấn nút trong test và từng nhịp `PRIME` cũng bật đèn cùng số bơm; dừng sẽ tắt toàn bộ đèn.

Ví dụ qua Serial Monitor 115200 baud, Newline:

```text
TEST ON
LIGHT 1 1000
SET 1 1000
RUN 1
PRIME 2 5000
STOP
TEST OFF
```

`SET` phải chừa thời gian dẫn/đuôi dưới giới hạn 3500 ms. `STOP`/`TEST OFF` hạ khóa tải trước khi giao dịch I²C. Không bật test để phục vụ khách. Firmware tự thoát phiên test Wi-Fi khi mất kết nối hoặc quá 120 giây không có lệnh; STOP qua MQTT chỉ được nhận ở khoảng bơm tắt, bộ ngắt cục bộ vẫn bắt buộc.

## Biên dịch

Dùng ESP32 Arduino core 3.3.12, ArduinoJson 7.4.3, ArduinoMqttClient 0.1.8, Crypto 0.4.0 và Wire đi kèm core. Sao chép `config.example.h` thành `config.h`, khai báo cấu hình riêng cho bản này. Không sao chép hoặc commit thông tin đăng nhập từ sketch khác. Biên dịch bằng Arduino IDE hoặc:

```text
arduino-cli compile --fqbn esp32:esp32:esp32 arduino/ScentStationValveDevice
```

Không tự nạp thiết bị hoặc chạy tải khi biên dịch. CI dùng cấu hình mẫu, chạy test driver giả lập bằng C++ và build ESP32. Kiểm thử driver cục bộ nếu có g++:

```text
g++ -std=c++17 -Wall -Wextra -Werror -pedantic tests/firmware/valve_driver_test.cpp -o valve-driver-test
./valve-driver-test
```

## Kiểm chứng trên bo trước khi dùng

| Ca thử | Kết quả cần đo |
| --- | --- |
| Reset riêng ESP khi PCF còn nguồn | OE khóa trước; không mở lại van/lượt đang chờ |
| Từng slot, cả khách và test | Đúng một van và một bơm, các slot khác tắt |
| Hết thời gian bấm hoặc sai nút | Không mở van, không bật bơm |
| Rút I²C / ngõ PCF sai mức / PCF reset | GPIO14 thấp, tải tắt, không tự phục hồi chạy |
| Treo vòng điều khiển | Watchdog ngoài làm mất WD_OK; đo thời gian cắt |
| Giả lập ISR cutoff khi I²C bận | GPIO14 thấp ngay; van không phụ thuộc ghi I²C thành công |
| STOP / TEST OFF / cửa mở / mất Wi-Fi trong test | Không tự tiếp tục mồi; kiểm tra toàn bộ đầu ra |
| Đổi slot hoặc nhịp PRIME tiếp theo | Van cũ đóng trước khi van mới được cấp điện |
| Đo thời gian cơ khí và lượng thực | Chốt lead/tail, liều hiệu chuẩn và thời gian đóng thực có diode flyback |

Chưa có cảm biến đo lượng giao thực tế; `success=true` chỉ phản ánh chu kỳ điều khiển hoàn tất. Nút dừng và OE không khắc phục được MOSFET chập; giữ các giới hạn phần cứng trong hồ sơ Rev B.
