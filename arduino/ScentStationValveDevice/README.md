# Firmware cho bảng mạch Rev C hiện tại

Bản `scentstation-fp2-service-test-10` giảm lịch chuyển Wi-Fi cho demo: thử kết nối 5 giây, mất MQTT liên tục 10 giây thì thử đường còn lại, quét tìm mạng chính mỗi 20 giây khi đang dùng backup. Vẫn ưu tiên mạng chính và hoãn quét/chuyển khi khách hoặc TEST đang giữ quyền. Các ngưỡng nằm trong `spec/constraints.md`, sinh thành `WifiTiming.generated.h` bằng `npm run spec:generate`; cần nạp lại firmware để áp dụng.

Từ bản `scentstation-fp2-service-test-9`, firmware đăng ký tin di chúc MQTT (ADR-0062 mục 8): mỗi lần kết nối có client id `machine-<serial>-<mã ngẫu nhiên>`, heartbeat mang cùng mã đó trong `connection_id`. Backend đánh dấu OFFLINE ngay khi nhận di chúc hợp lệ; mốc dự phòng theo heartbeat hiện là 20 giây (ADR-0064). **Trước khi nạp**, tài khoản MQTT của máy phải có quyền `topic write scentstation/<serial>/status`: trên staging chạy lại `bash infra/staging/mqtt-device.sh <serial>` (script tự bổ sung quyền cho máy đã cấp). Thiếu quyền này thì broker từ chối kết nối.

Từ bản `scentstation-fp2-service-test-8`, telemetry gửi tên Wi-Fi đang kết nối, nhãn PRIMARY/BACKUP, RSSI/kênh để hiển thị tại web **Chi tiết máy → Thông tin máy → Wi-Fi của ESP**. Không gửi mật khẩu; cần backend/web hỗ trợ ADR-0053. Mẫu được lưu có timestamp, không coi tên mạng cũ là kết nối hiện tại khi máy offline.

## TEST từ web (ADR-0047)

Bản `scentstation-fp2-service-test-7` bổ sung Wi-Fi dự phòng và ưu tiên quay về mạng chính; giữ các phiên TEST có chữ ký/lease từ admin web: xịt một lượt, chờ nút, đèn, lặp có bộ đếm và thời gian mỗi lượt tùy chỉnh, PRIME tối đa 60 giây ON không nghỉ và giữ ON tới STOP. **Trong TEST USB/web được chạy khi cửa mở và còi tạm tắt**, trạng thái cảm biến vẫn báo thật; ngoài TEST, luồng khách/DIAGNOSTIC vẫn kiểm tra cửa đóng. Xem [hướng dẫn web và triển khai](../../docs/HUONG_DAN_TEST_WEB_VA_GIAM_SAT_MQTT.md). Nạp bản này để dùng hành vi mới; giữ `config.h` riêng và khóa công khai đúng backend. PRIME/FLOW USB cũ vẫn có nghỉ, không đồng nghĩa PRIME/CONTINUOUS có giám sát từ web. Cutoff lượt khách/xịt lẻ vẫn 3500 ms; service liên tục dùng ISR lease 8 giây được gia hạn, giữ watchdog và lỗi driver.

Từ bản `service-test-2`, lịch sử 500 mã lệnh chống phát lại được nạp từ LittleFS vào RAM một lần lúc khởi động (Serial in `Replay history: ... tokens loaded in ... ms`), nên TEST ON và lệnh xịt không phải quét flash mỗi lần. Lịch sử cũ trên bo vẫn được giữ; không cần xóa bộ nhớ khi nạp.

Với bo **USB20-HCT-FP2** đã đặt gia công, vẫn dùng sketch này. FP2 dùng SN74HCT245NSR ở U1/U2 và 74HCT04D ở U5 thay tầng AHCT của bản gốc; GPIO và mức kích hoạt giữ nguyên. Kiểm tra chân theo đúng file PCB FP2 bằng `python tests/firmware/test_revc_pinmap.py`. Các tên AHCT541 bên dưới mô tả bản gốc, không phải mã IC cần mua lại cho FP2.

Bảng mạch hiện tại: [Rev C — hồ sơ và chân nối](<../../AI gen/Documents/RevC/README.md>), lấy từ `AI gen/KiCad/RevC/`. Đã đối chiếu các pad điều khiển trên PCB: chân bơm, đèn, nút, PCF8575, RUN_REQUEST và watchdog giữ nguyên so với Rev B. Dùng sketch này cho Rev C; các mục Rev B bên dưới mô tả kiến trúc driver kế thừa.

Rev C thêm cầu chì F1 5A giữa 12V_IN và 12V_LOAD, diode D11–D15 và lỗ bắt vít; các thay đổi này không cần đổi GPIO. Chưa xác nhận hoạt động trên bo thật.

# Firmware riêng cho bơm và van trên bo Rev B

Sketch `ScentStationValveDevice.ino` bổ sung van cho bo `hardware/driver15/rev-b` và biến thể `rev-b-1oz`. Bản bơm rời cũ đã lưu tại `AI gen/Archives/Firmware/ScentStationDevice/` trên máy local. Không nạp bản này cho mạch chỉ có module MOSFET bơm hoặc mạch van đấu trực tiếp vào GPIO khác.

## Đấu nối

Năm công tắc nhận biết bình trên FP2: xem [hướng dẫn đấu dây và bật hiển thị](../../docs/HUONG_DAN_CONG_TAC_BINH.md). Phần này chỉ hiển thị có/không có bình qua MQTT, không thay đổi luồng xịt.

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
4. Lượt khách dùng thời gian đã cấu hình riêng cho slot trên web, mặc định 100 ms = 0,1 giây. Dừng bơm, chờ `VALVE_TAIL_MS`, hạ RUN_REQUEST và đóng van. Lưu RESULT sau khi tải đã tắt.
5. Đọc lại PCF khoảng mỗi 25 ms khi vòng điều khiển chạy. Lỗi bus/sai mức làm khóa tải; cửa mở cũng chặn tải ngoài TEST. ISR quá 3500 ms hạ trực tiếp GPIO14 và tắt bơm, không gọi Wire/I²C trong ISR. Lỗi được giữ tới reset, không tự thử mở lại.

Thời hạn 3500 ms tính cho cả thời gian van được cấp điện và bơm chạy, gồm khoảng dẫn/đuôi. `VALVE_LEAD_MS` và `VALVE_TAIL_MS` mặc định 0 vì chưa có số đo cơ khí. Mỗi giá trị tối đa 1000 ms và tổng chu kỳ phải nhỏ hơn 3500 ms; cấu hình không hợp lệ bị chặn khi biên dịch hoặc khi bắt đầu lượt test. Hiệu chuẩn lại liều ml/lượt sau khi chọn thời gian van. Cấu hình thời gian riêng từng slot yêu cầu migration/backend ADR-0045 như hướng dẫn bên dưới.

Trong lúc bơm chạy không poll mạng hay ghi flash; vẫn phục vụ kiểm tra driver và nhịp watchdog. Khi I²C bị treo, timeout Wire là 20 ms; ISR vẫn có thể khóa tải mà không chờ I²C. Nhịp watchdog dừng khi driver lỗi. Mạch watchdog và thời gian nhả van cần được đo trên bo thật; chưa có xác nhận nghiệm thu phần cứng.

## Kết nối Wi-Fi và lỗi `sta is connecting, cannot set config`

Firmware dùng lịch `WifiFailover`: bắt đầu ở mạng chính, mỗi lần thử kết nối có cửa sổ 5 giây tính từ `WiFi.begin()`. Nếu cấu hình `WIFI_BACKUP_SSID` và `WIFI_BACKUP_PASSWORD`, mạng chính không kết nối được thì chuyển sang backup; backup cũng lỗi thì thử lại mạng chính. Mỗi lần đổi cấu hình đều dừng STA cũ và tách bước `begin()` sang vòng lặp sau ít nhất 250 ms; chỉ bắt đầu lần thử kế tiếp khi cửa sổ trước hết hạn hoặc liên kết đã thiết lập bị mất. Tự nối lại của SDK được tắt để lịch ứng dụng quản lý các lần thử lại. Nếu không cấu hình backup, chỉ thử lại mạng chính.

Khi backup hoạt động và tới được MQTT, ESP quét nền tìm mạng chính mỗi 20 giây. Nếu thấy thì thử quay lại khi máy rảnh; nếu không vào được trong 5 giây hoặc ứng dụng thấy MQTT chưa kết nối liên tục 10 giây sau khi đã kết nối Wi-Fi thì trở lại backup. Không quét/đổi mạng khi đang chờ khách bấm nút, chạy tải hoặc có bài TEST đang giữ quyền; chuyển chủ động được hoãn tới khi rảnh. Wi-Fi chính/backup vẫn kết nối nhưng MQTT không tới được liên tục 10 giây cũng kích hoạt thử đường còn lại. Đây là dấu hiệu mất liên lạc cloud, không chứng minh ISP lỗi thay vì broker/khóa/TLS. Keepalive 15 giây và timeout TCP/TLS giữ nguyên; thời gian thực còn cộng nhận diện mất link, quét, cấp IP và các lần gọi mạng đang chặn.

ESP chỉ dùng một Wi-Fi tại một thời điểm: quét tìm không ngắt backup, nhưng lần thử kết nối lại mạng chính có gián đoạn ngắn. Xem [cấu hình và bài kiểm tra chuyển mạng](../../docs/HUONG_DAN_WIFI_DU_PHONG.md). `WIFI` in `target=PRIMARY/BACKUP`, `backupConfigured`, `primaryScan`, `switchPending`; không in tên/mật khẩu Wi-Fi.

Không có vòng chờ Wi-Fi trong lịch này. Test cục bộ qua Serial vẫn nhận `SHOW`/`TEST ON` khi chưa có mạng; các điều kiện PCF, khóa tải và bộ ngắt thời gian vẫn áp dụng. Lỗi kết nối Wi-Fi không tự chứng minh PCF hoặc MOSFET bị hỏng. Nếu mạng vẫn không lên, kiểm tra SSID/mật khẩu và Wi-Fi 2,4 GHz; log retry không in mật khẩu.

`status=1` là `WL_NO_SSID_AVAIL` (không tìm thấy AP/SSID); `accepted=1` chỉ là API chấp nhận yêu cầu thử lại, chưa xác nhận đã kết nối. Trạng thái in ngay sau yêu cầu có thể còn thuộc lần kết nối trước. Nó không phải số đo độ mạnh sóng.

Gửi `WIFI` trong Serial Monitor **115200 baud, Newline** để xem trạng thái hiện tại. Khi đã kết nối, lệnh in RSSI (dBm), kênh và trạng thái MQTT. Khi chưa kết nối, RSSI báo `N/A`, không dùng số đo giả hoặc giá trị cũ.

Để kiểm tra ESP có nhìn thấy đúng mạng cấu hình hay không, gửi lần lượt `TEST ON`, `WIFISCAN` khi bo đang rảnh. Quét bất đồng bộ tạm ngắt Wi-Fi, giữ tải tắt và vẫn phục vụ watchdog/Serial; chỉ dùng qua USB, không dùng giữa đơn khách hoặc phiên test MQTT. Trong lúc quét, lệnh chạy tải và nút vật lý bị chặn; `STOP`/`TEST OFF` vẫn hủy được. Kết quả chỉ in RSSI, kênh, mã bảo mật của AP trùng SSID chính/backup và tổng số AP, không in tên mạng xung quanh hoặc mật khẩu. Chờ tối đa 10 giây; quét lỗi khác với quét thành công nhưng không tìm thấy SSID. Sau quét, lịch thử lại chờ 5 giây; không tự chạy tải. Nút giữ trong lúc quét phải nhả trước khi thử bơm.

Nếu `NOT FOUND`, kiểm tra tên mạng phân biệt hoa/thường, bật 2,4 GHz và thử để ESP gần router/hotspot; SSID ẩn cũng có thể làm việc đối chiếu tên trong kết quả quét không thành công. Nếu `FOUND` mà chưa kết nối, RSSI chứng minh ESP nhận được AP tại thời điểm quét, chưa xác minh mật khẩu, chế độ bảo mật hoặc cấp IP. Gửi lại log `WIFI` và `WIFISCAN` để khoanh vùng tiếp.

Kiểm tra lịch cũ nằm trong `tests/firmware/wifi_retry_test.cpp`; `tests/firmware/wifi_failover_test.cpp` kiểm lịch hiện tại: ưu tiên primary, fallback, mất cloud khi Wi-Fi còn kết nối, probe không thấy chính, probe thất bại, hoãn khi bận, không có backup và tràn `millis()`. CI biên dịch các `static_assert` và nguyên sketch; chưa thay cho thử router/bo thật.

## Mất kết nối MQTT khi Wi-Fi vẫn còn

Từ bản `service-test-6`, ESP gửi ping mỗi 15 giây và coi là mất kết nối khi máy chủ im lặng 30 giây (trước đây 60 và 120 giây), rồi thử nối lại, mỗi lần cách nhau 2 giây tính từ lúc lần trước kết thúc. Với TLS, kết nối TCP và bắt tay mỗi bước chờ tối đa 10 giây.

Mỗi lần nối lại có thể chặn vòng lặp vài giây, nên firmware **không nối lại và không gửi bù sự kiện trong lúc khách đang chờ bấm nút** (tối đa 60 giây): nút vẫn nhận bình thường. Lúc đó máy chủ đã có ACK; kết quả xịt được lưu trên bo và gửi ngay khi nối lại được, sau khi khách bấm hoặc hết giờ.

Các chế độ TEST cục bộ qua USB không phục vụ mạng khi đang lặp, mồi hoặc chờ nút. Quá khoảng 22 giây thì broker có thể ngắt kết nối; ESP tự nối lại khi xong.

`tests/firmware/mqtt_link_test.cpp` kiểm tra lịch này khi biên dịch; chưa thay cho thử rút mạng trên máy thật.

## Test và mồi

### Test hoàn chỉnh một slot bằng nút thật

Nạp nguyên thư mục sketch mới (có `SlotCycle.h`), mở Serial Monitor **115200 baud, Newline**, gửi từng dòng:

```text
TEST ON
CYCLE 1 100
```

Đèn slot 1 sáng chờ; tất cả bơm/van vẫn tắt. Nhả rồi nhấn nút 1: van 1 được lệnh mở, bơm 1 và đèn 1 bật trong 100 ms; hết chu kỳ tự tắt bơm, đóng van và tắt đèn. Nhấn sai nút bị bỏ qua. Nút giữ từ trước phải nhả rồi nhấn lại; một lượt chỉ chạy một lần. Log `CYCLE COMPLETE` xác nhận hoàn tất chu kỳ điều khiển, vẫn phải quan sát bơm/van và tia xịt thực tế.

Sau khi hoàn tất, đợi ít nhất 1 giây rồi gửi lại `CYCLE 1 100` để thử lần nữa; đổi số 1 thành 2–5 để chọn slot khác. Không bấm lại để tự chạy thêm. Chờ quá 60 giây không có lần nhấn đúng sẽ tự tắt và báo PRESS_TIMEOUT. `STOP` hủy lượt và giữ trạng thái không cho nút tự chạy; `TEST OFF` thoát bảo trì để nhận lệnh khách. `TEST ON` một lần nữa trở về chế độ test nút tự do cũ. Trong phiên CYCLE, RUN/PRIME/LIGHT/SET/quét bus bị chặn để không thay đổi lượt đã chọn; dùng STOP rồi TEST ON nếu muốn đổi sang các lệnh đó.

`CYCLE <slot 1-5> <ms 1-3499>` không lưu thời gian vào NVS; vẫn phải chừa lead/tail dưới cutoff 3500 ms. Cần driver khỏe, timer sẵn sàng và hết khoảng nghỉ; cửa mở vẫn được TEST. Test USB chờ nút không phụ thuộc Wi-Fi/MQTT, vẫn phục vụ watchdog và STOP. Có thể gửi cùng lệnh qua script MQTT có chữ ký sau TEST ON; phản hồi accepted chỉ xác nhận arm, không chứng minh cơ cấu đã chạy. Test này không tạo đơn/doanh thu hoặc tự trừ tồn kho.

### Xịt chẩn đoán một slot từ web quản trị

Trên trang chi tiết máy, chọn **Xịt chẩn đoán** ở slot cần kiểm tra, xác nhận và nhập lại mật khẩu. Máy phải ONLINE và rảnh, ở NORMAL hoặc MAINTENANCE; slot chưa DISABLED, có liều hiệu chuẩn dương và được config `diagnostic_enabled` cho phép. Một lệnh ký thật chạy bơm + van + đèn đúng slot theo thời gian cấu hình của slot (mặc định 100 ms), không cần bấm nút. Khóa driver, cảm biến cửa nếu đã lắp, watchdog và cutoff 3500 ms vẫn áp dụng.

### Chỉnh thời gian bơm trên web, không nạp lại sau mỗi lần chỉnh

Cần deploy migration ADR-0045 và backend/web mới, rồi nạp nguyên sketch mới **một lần**, có `PumpTiming.h`. Vào Máy → chọn máy → Cấu hình slot → **Thời gian bơm mỗi lượt (giây)**. Mỗi slot mặc định 0,1 giây, cho phép 0,001–3,499 giây; server lưu số nguyên mili giây. Đổi thời gian cần xác thực lại và máy không có đơn/lệnh xịt đang hiệu lực. Đo lại ml/lượt và cập nhật hiệu chuẩn; thời gian không tự đổi liều đã lưu.

Để trống ô thời gian hoặc bấm **Dùng mặc định trên bo** để lưu `null`: ESP dùng mặc định **100 ms = 0,1 giây**. Nhập 0,25 thì web lưu/gửi 250 ms và ESP dùng 250 ms cho slot đó. Xóa giá trị đã đặt rồi lưu sẽ trở về 100 ms sau khi ESP nhận config. Số 0 không phải mặc định và bị từ chối. Migration nullable giữ nguyên các số đã lưu; muốn kế thừa mặc định phải xóa giá trị trên web.

Sau khi lưu, gửi `TEST OFF`, chờ config mới. Serial in `Configuration applied: ... per-slot timing=1` và `Slot 1 configured pump duration=250 ms` nếu slot 1 được đặt 0,25 giây. Lượt khách sau thanh toán/nút nhấn và DIAGNOSTIC đều dùng giá trị này; SET/CYCLE/FLOW/PRIME là thời gian test riêng. Lưu thành công trên web chưa chứng minh ESP đã nhận cấu hình. Khi offline hoặc đang ở TEST USB, config chờ tới khi thiết bị nhận và áp dụng được.

Firmware mới gặp config cũ **không có slot_timing_version** giữ mặc định 100 ms, tránh khôi phục 2000 ms của backend cũ. Config marker=1 áp dụng riêng từng slot sau khi kiểm tra đầy đủ giới hạn và tổng lead/pump/tail; config không hợp lệ bị từ chối nguyên bộ. Còi, cảm biến P10/P06 và các khóa tải giữ nguyên.

Trước khi dùng web, gửi `TEST OFF` trong Serial và xác nhận có `MQTT connected` cùng `Configuration applied`. Lệnh DIAGNOSTIC của BE không chạy trong phiên TEST USB/MQTT. Sau khi deploy BE/web và nạp đủ thư mục sketch mới (gồm DevicePolicy.h, WifiRetry.h, SlotCycle.h), push config mới cho đúng máy rồi thử một slot.

Web theo dõi đúng ID lệnh, chỉ báo hoàn tất khi có SUCCEEDED cùng RESULT.success=true. 202/ACK chỉ là đã nhận yêu cầu/lệnh. Quan sát bơm, van và tia xịt trước khi kết luận slot hoạt động ổn; chưa có cảm biến lưu lượng. Lượt chẩn đoán không tạo doanh thu nhưng vẫn trừ liều hiệu chuẩn khi RESULT thành công. Không gửi lại tự động khi UNKNOWN hoặc lỗi đọc kết quả.

`ALLOW_DIAGNOSTIC_COMMANDS` là cờ legacy, không còn chặn lệnh DIAGNOSTIC ký thật trong firmware mới. Không cần sửa bí mật trong config.h hoặc bật unsigned: DIAGNOSTIC luôn đòi chữ ký Ed25519 hợp lệ. Config mới tách `diagnostic_enabled` khỏi `enabled`; slot bảo trì có thể được thử mà vẫn tắt bán. Với config cũ thiếu trường này, chỉ slot enabled mới được thử. Cần deploy backend/web và nạp firmware mới để có đủ luồng; xem ADR-0042.

### Báo lỗi driver lên cloud

Driver PCF hoặc hard cutoff lỗi làm telemetry báo FAULT cho cả năm slot vì dùng chung khóa tải, kèm snapshot driver. Đây không phải kết luận cả năm MOSFET hỏng. Khi tải đã tắt và có đồng hồ/NVS/LittleFS sẵn sàng, firmware ghi một DISPENSE_ERROR vào outbox bền và gửi lại khi nối mạng. Snapshot giữ lỗi PCF đầu tiên; WRITE_ERROR/READ_SHORT không chứng minh giá trị actual là phép đọc thành công. Khóa tải vẫn giữ tới reset sau khi xử lý nguyên nhân.

Lỗi mới được gửi telemetry ngay khi có mạng; bản tin định kỳ tiếp tục báo FAULT. Trang máy → Telemetry hiện trạng thái và chi tiết PCF/I²C, mục sự kiện hiện DISPENSE_ERROR. Test USB rảnh vẫn gửi lỗi; không gọi mạng/ghi flash trong ISR hoặc lúc chu kỳ tải đang chạy. Các số liệu là trạng thái phần mềm/readback, chưa đo được điện áp, dòng tải hoặc hoạt động cơ khí của van.

Cảm biến/còi nay dùng P06/P07 theo ADR-0043 và mục bên dưới. `DOOR_SENSOR_PIN=-1` là không dùng chân GPIO rời; không có nghĩa đã tắt cảm biến PCF. Chức năng nhập mã web nhả chốt khóa hộp vẫn tạm hoãn.

## Cảm biến từ, còi và quyền mở cửa

**Đã bật hai cảm biến:** mặc định `PCF_DOOR_ALARM_ENABLED=1`, `PCF_DOOR1_ENABLED=1`, `PCF_DOOR2_ENABLED=1`. Cửa 1 dùng P06, cửa 2 dùng P10; cả hai dùng còi chung P07. Hai cửa phải đọc hợp lệ và đóng để chạy bơm/van ngoài TEST; trong TEST được mở cửa. Không dùng jumper giả cửa đóng khi đưa vào vận hành.

- **Cửa 1:** P06 → tiếp điểm cảm biến cửa 1 → GND. Nếu tháo hẳn bộ này, đặt `PCF_DOOR1_ENABLED=0` trong config.h và nạp lại; chân bị vô hiệu hóa phải để trống, tránh bị readback coi là lỗi đầu ra.
- **Cửa 2:** P10 (bit 8, không phải P01) → một đầu tiếp điểm cảm biến 2; đầu còn lại → GND module. Đây là hai đầu vào độc lập theo ADR-0044; không nối tiếp hai cảm biến như cách gộp trạng thái một đầu vào trước đây.
- Tiếp điểm khô không phân cực, không cấp 12 V. Đo thông mạch riêng từng bộ: nam châm gần/cửa đóng phải kín, tách ra phải hở. Với cảm biến người dùng đã đo: **COM → GND, NC → P10, NO để trống**. Mỗi đầu vào có thể thêm kéo lên 10 kΩ về 3V3 và đi cặp dây GND nếu dây dài. Chân đã bật giám sát nhưng chưa đấu sẽ được coi là cửa mở.
- P07 → chân điều khiển của **mạch đệm kích LOW tương thích 3,3 V**; mạch đệm mới đóng/ngắt nguồn cho buzzer 3–24 V (có thể dùng nguồn 12 V theo thông số buzzer). Không đấu trực tiếp còi hay điện áp 12 V vào P07. Tầng đệm phải tắt khi P07 HIGH/thả nổi, không kéo chân PCF lên quá 3V3; kiểm tra bằng đồng hồ trước khi cắm. Chưa thấy mặt sau buzzer nên không suy cực dây từ ảnh mặt trước.
- P06/P10/P07 ở đây là nhãn chân **trên module PCF8575**, không phải số chân socket JPCF1 trên PCB; socket đó đang dành cho các đường van và EXP_READY.
- Ví dụ tầng rời: 3V3 → 680 Ω → LED+ PC817, LED− → P07; phía transistor PC817 cấp điều khiển 3V3 cho gate MOSFET N logic-level có R kéo gate xuống 10 kΩ. MOSFET đóng cắt phía âm buzzer; buzzer+ về nguồn DC phù hợp, các mass tham chiếu đúng. Chọn MOSFET được đặc tả ở VGS 2,5/3,3 V và đủ dòng còi; thêm diode dập xung nếu còi dạng cuộn dây. Xác minh chân PC817/MOSFET theo đúng datasheet linh kiện thực, không suy thứ tự chân.
- PCF vẫn cấp 3V3, SDA16/SCL17, địa chỉ 0x20. P00–P05 giữ nguyên, không chuyển dây van.
- Trong TEST USB/web: còi tạm tắt; SHOW vẫn báo OPEN/CLOSED và quyền web thật. TEST OFF khôi phục cảnh báo; hết lease chỉ dừng tải và vẫn giữ TEST. Ngoài TEST, cửa đóng: không còi. Cửa mở chưa có quyền: còi ON. Cửa mở đã được web cấp quyền còn hạn: còi OFF, tải vẫn bị chặn. Hết hạn khi cửa còn mở: còi ON. Lỗi I2C có thể làm còi không điều khiển được; PCF/còi này không có nguồn hay bộ điều khiển độc lập dự phòng.

Hai cửa dùng **một còi chung**: chỉ cần một cửa mở khi chưa được phép thì còi kêu; quyền web chung cho cả hai. `SHOW` in `DOORS inputsValid=... door1=OPEN/CLOSED door2=OPEN/CLOSED authorized=... buzzer=...`; đọc lỗi thì cửa đang giám sát hiện UNKNOWN. Nếu cấu hình riêng tắt một cảm biến, Serial hiện DISABLED và Android/backend hiện UNKNOWN cho cảm biến đó. Mất Wi-Fi hoặc dữ liệu cũ không được xem là cửa đã đóng.

### Thử hai cảm biến và còi chung, không chạy bơm

Nạp nguyên sketch mới, mở Serial Monitor 115200 baud, Newline. Không cần `TEST ON`; gửi `SHOW` sau mỗi lần đổi trạng thái nam châm và chờ ít nhất 0,1 giây:

- Đặt sát cả hai nam châm: `inputsValid=1 door1=CLOSED door2=CLOSED ... buzzer=0`, driver healthy=1.
- Tách riêng nam châm cửa 1: `door1=OPEN door2=CLOSED ... authorized=0 buzzer=1`.
- Đóng cửa 1, tách riêng cửa 2: `door1=CLOSED door2=OPEN ... authorized=0 buzzer=1`.
- Mở cả hai: `door1=OPEN door2=OPEN ... buzzer=1`. Đóng lại một cửa thì còi vẫn kêu; đóng cả hai mới `buzzer=0`.
- Nếu `authorized=1`, mở cửa vẫn không hú vì quyền web còn hạn. Đợi hết quyền hoặc kết thúc phiếu cấp quyền rồi kiểm tra `authorized=0`; không giả trạng thái cửa. Không được phát sinh READ_MISMATCH chỉ vì P06/P10 đổi trạng thái.

`buzzer=1` chỉ xác nhận trạng thái điều khiển; chỉ nghe còi nếu đã nối đúng mạch đệm và nguồn còi. Khi cần thử xịt sau khi cảm biến đã đúng và cửa đóng, dùng `TEST ON`, `CYCLE 1 100`, rồi nhả/nhấn nút 1. Giá trị `SET` cũ lưu trong NVS không tự bị xóa; `RUN`/test nút tự do có thể còn thời gian cũ, còn CYCLE ở trên ghi rõ 100 ms. Chế độ FLOW/PRIME vẫn dùng thời gian bảo trì đặt riêng.

### Thử tắt còi trong TEST

Khi cửa đang mở và `authorized=0`, gửi `TEST ON`, chờ 0,1 giây rồi `SHOW`: `test=1`, cửa vẫn OPEN, `buzzer=0`. Không chạy bơm. Gửi `TEST OFF`, chờ 0,1 giây rồi `SHOW`: `test=0`, cửa vẫn OPEN và `buzzer=1`. Nếu authorized=1, quyền web vẫn giữ còi im sau TEST OFF cho tới khi hết hạn.

### Kiểm thử phiếu bảo trì tắt còi trên bo thật

1. Gửi `TEST OFF`, `WIFI`, `SHOW` qua Serial. ESP phải có Wi-Fi/MQTT, driver healthy=1; đóng P10 cho tới khi thấy door2=CLOSED. TEST USB tại chỗ không áp dụng config cloud trong lúc giữ quyền test.
2. Web quản trị → Phiếu bảo trì → chọn đúng máy → tạo phiếu nếu chưa có, rồi bấm **Mở phiếu tại máy**. Chỉ tạo phiếu OPEN/ASSIGNED chưa cấp quyền; thao tác mở tại máy phải đưa phiếu sang IN_PROGRESS. Chờ ESP nhận `Configuration applied`, rồi `SHOW` phải có authorized=1.
3. Mở cửa P10 và gửi `SHOW`: cần door2=OPEN, authorized=1, buzzer=0, healthy=1. Còi thực tế phải im; cửa mở vẫn chặn bơm/van ngoài TEST. Không gửi CYCLE/RUN/PRIME/FLOW trong bài thử cảm biến này.
4. Đóng cửa, ghi kết quả bảo trì, hoàn thành checklist PASS để máy về NORMAL. Nếu không còn quyền thủ công/phiên nạp/phiếu xử lý khác, chờ config mới rồi `SHOW` phải có authorized=0. Mở lại cửa sẽ có buzzer=1; đóng lại thì buzzer=0.

Nếu vẫn authorized=0 sau khi mở phiếu: kiểm tra đúng máy, trạng thái IN_PROGRESS, TEST OFF, MQTT và chữ ký config; không đảo tiếp điểm hoặc bỏ khóa tải. Nếu mất mạng, quyền ESP cũ có thể còn tới 120 giây trước khi hết hạn. Bộ test API `tests/integration/test_maintenance_door_buzzer.test.ts` kiểm luồng tạo → start → lease ký thật → PASS → thu hồi trên DB test; `tests/firmware/door_alarm_test.cpp` kiểm quyền tắt còi nhưng không biến cửa mở thành đóng. Chúng không thay cho xác nhận âm thanh và log trên bo thật.

```text
PCF P06 ── tiếp điểm cảm biến cửa 1 ── GND
PCF P10 ── tiếp điểm cảm biến cửa 2 ── GND
PCF P07 ── mạch đệm kích LOW 3,3 V ── điều khiển còi dùng chung
```

Phải cập nhật backend/APK và firmware để thấy hai trạng thái riêng. Bản sửa chưa tự deploy, cài APK hoặc nạp ESP.

Trên web quản trị chi tiết máy có thẻ **Quyền mở cửa hộp**: cấp 1–600 giây (mặc định 120), cần xác thực lại; hoặc quyền tự động theo MAINTENANCE/phiên bảo trì/nạp chai. Chờ telemetry DOOR_ALARM authorized=true trước khi mở. Thu hồi tạm không đóng phiên dịch vụ còn mở. Cần deploy cả BE/web và nạp firmware này; backend cũ không gửi lease thì không có quyền mở im lặng.

## Lặp từng lượt xịt và đếm đến STOP (USB)

Gửi lần lượt trong Serial Monitor 115200 baud, Newline, hoặc terminal `npm run device:test -- -Port COM3`:

```text
TEST ON
REPEAT 1
SHOW
STOP
SHOW
TEST OFF
```

`REPEAT 1` chạy ngay bơm + van + đèn slot 1, tự lặp đến `STOP`; đổi 1 thành 2–5 cho slot khác. Mỗi lượt dùng thời gian bình thường của slot đã nhận từ web; nếu chưa nhận config hoặc web để NULL thì mặc định **100 ms = 0,1 giây**. Dùng **`REPEAT 1 250`** để mỗi lượt chạy **250 ms = 0,25 giây** riêng cho phiên REPEAT đó; chấp nhận 1–3499 ms, không ghi thời gian này vào cấu hình slot/NVS. Lệnh chụp thời gian khi bắt đầu, không dùng thời gian `SET` lưu riêng cho bảo trì. STOP rồi gửi REPEAT mới để đổi thời gian mỗi lượt. Muốn lấy cấu hình slot mới từ web: STOP → TEST OFF → chờ `Configuration applied` → TEST ON → REPEAT. Log lúc bắt đầu cho biết chính xác thời gian được dùng.

Sau mỗi lượt, bơm/van/đèn đều tắt, nghỉ ít nhất **500 ms**, rồi chạy lại. Chỉ tăng `completed` sau khi hết thời gian bơm, hết đuôi van và đóng tải thành công. Ví dụ `REPEAT slot 1 COMPLETE: completed=12`. `STOP` in tổng số lượt hoàn tất; lượt bị dừng giữa chừng không tính. `SHOW` vẫn xem được tổng cuối sau STOP; REPEAT mới bắt đầu lại từ 0, reset ESP cũng xóa bộ đếm. Đây là số chu kỳ điều khiển, không phải cảm biến xác nhận lượng xịt thực tế; không tạo đơn/doanh thu hoặc tự trừ tồn.

Trong REPEAT chỉ nhận SHOW, WIFI, STOP hoặc TEST OFF qua USB; các nút vật lý/lệnh test khác không xen vào. Phiên web còn xử lý keepalive ký đúng và STOP theo giao thức managed TEST. Cửa mở trong TEST không dừng vòng lặp; lỗi driver hoặc cutoff vẫn dừng cả khi đang nghỉ và không tự chạy lại. REPEAT nhận từ USB hoặc phiên TEST web có chữ ký/lease; giữ nguyên watchdog/cutoff và giới hạn tổng thời gian van + bơm từng lượt. Sau STOP, chờ ít nhất 1 giây trước lệnh test khác.

REPEAT không có giới hạn tổng lượt. Khi vẫn cấp nguồn ngoài, mất USB không đảm bảo ESP nhận được STOP; người vận hành cần ở cạnh máy và có thể ngắt nguồn tải. Chưa tự nạp hoặc chạy tải khi kiểm thử mã này.

## Chạy bơm + van lâu hoặc lặp đến STOP (USB)

```text
TEST ON
FLOW 1 30
STOP
FLOW 2 FOREVER
STOP
TEST OFF
```

Đợi ít nhất 1 giây sau STOP rồi gửi FLOW tiếp. FLOW chạy ngay đúng bơm/van/đèn của slot, không chờ nút. Dùng `CYCLE` nếu muốn chờ nhấn nút một lần. Mỗi nhịp ON tối đa 2 giây, nghỉ tối thiểu 0,5 giây; 30 là **tổng 30 giây ON**, tổng thời gian thực dài hơn. Nhận số nguyên 1–4.294.967 giây; FOREVER không có hạn tổng và dừng bằng STOP/TEST OFF, lỗi hoặc tắt nguồn/reset. Cửa mở trong TEST vẫn cho FLOW chạy. Không bỏ cutoff 3,5 giây. Không tạo đơn/doanh thu hoặc tự trừ tồn.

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

`SET` phải chừa thời gian dẫn/đuôi dưới giới hạn 3500 ms. `STOP`/`TEST OFF` hạ khóa tải trước khi giao dịch I²C. Không bật test để phục vụ khách. Firmware giữ TEST đến TEST OFF; mất kết nối hoặc quá 120 giây không có lệnh chỉ tạm dừng tải, không thoát TEST; STOP qua MQTT chỉ được nhận ở khoảng bơm tắt, bộ ngắt cục bộ vẫn bắt buộc.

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
| STOP / TEST OFF / mất Wi-Fi trong TEST web | Không tự tiếp tục mồi; kiểm tra toàn bộ đầu ra |
| Cửa mở/đóng trong TEST | TEST tiếp tục; SHOW/telemetry báo đúng trạng thái cửa |
| Đổi slot hoặc nhịp PRIME tiếp theo | Van cũ đóng trước khi van mới được cấp điện |
| Đo thời gian cơ khí và lượng thực | Chốt lead/tail, liều hiệu chuẩn và thời gian đóng thực có diode flyback |

Chưa có cảm biến đo lượng giao thực tế; `success=true` chỉ phản ánh chu kỳ điều khiển hoàn tất. Nút dừng và OE không khắc phục được MOSFET chập; giữ các giới hạn phần cứng trong hồ sơ Rev B.

## Giữ TEST đến khi người dùng thoát (12/12/2026)

- Áp dụng USB, web quản trị và app nhân viên từ firmware `scentstation-fp2-service-test-5`. `TEST ON` không có thời gian tự thoát.
- `STOP` / **DỪNG TẢI** chỉ tắt bơm, đóng van, tắt đèn và hủy lượt chờ/lặp; TEST và việc tạm tắt còi vẫn giữ. `TEST OFF` / **Dừng và thoát TEST** mới kết thúc. Reset ESP vẫn khởi động an toàn với tải OFF.
- Mất Wi-Fi/MQTT hoặc hết lease 8 giây trên ESP chỉ dừng tải, giữ chế độ và mã phiên. Lệnh cũ không tự phát lại. Khi liên lạc phục hồi, heartbeat có chữ ký, đúng phiên và sequence mới chỉ khôi phục quyền nhận lệnh; muốn chạy phải ra lệnh mới.
- Web/app không gia hạn quá 40 giây: backend dừng tải, không đưa máy về NORMAL. Quay lại bảng TEST có thể tiếp tục điều khiển phiên cũ; app yêu cầu bấm **Tiếp tục điều khiển TEST** sau khi bị gián đoạn.
- Thu hồi quyền, khóa tài khoản hoặc đóng ngữ cảnh công việc vẫn thu hồi phiên. Ngoài TEST, luồng thanh toán giữ nguyên kiểm tra cửa và cutoff.
