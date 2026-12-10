> **Firmware hiện tại:** dùng `arduino/ScentStationValveDevice` cho bo Rev B/Rev C. Các tên `ScentStationDevice`, `DeviceSimulator` và `Test5Buttons` bên dưới là hướng dẫn hệ cũ; sketch đã chuyển vào `AI gen/Archives/Firmware/` trên máy local. Không nạp firmware hệ cũ cho bo hiện tại.

# Rà soát ghép backend cloud với bo FP2 — 2026-12-09

Phạm vi hiện tại: máy M001, firmware `arduino/ScentStationValveDevice`, bo Rev C USB20-HCT-FP2 và backend cloud hiện có. Người dùng báo đã thử được phần cứng cục bộ. Điều đó chưa xác nhận chuỗi giao dịch qua cloud. Các mục bên dưới tách kết quả đọc code, quan sát cloud và thử nghiệm trên bo.

**Cập nhật sau yêu cầu hoàn thiện ngày 2026-12-09:** workspace đã sửa chẩn đoán ký thật theo slot, policy NORMAL/MAINTENANCE, theo dõi RESULT trên web và báo FAULT/snapshot/sự kiện driver lên cloud (ADR-0042). Cloud chưa deploy và ESP chưa nạp bản mới; các quan sát cloud dưới đây thuộc bản đang chạy trước thay đổi. Cảm biến cửa bổ sung sau; nhập mã nhả chốt khóa hộp tạm hoãn cho tương lai. Xem README firmware để vận hành bản mới.

## Kiểm tra thanh toán kiosk trước khi thử bo — 2026-12-10

**Bổ sung tiếp trong ngày:** ADR-0043 thêm cảm biến từ P06/còi P07 trên module PCF8575, quyền mở theo phiên và nút tạm trên web, cùng lệnh USB FLOW theo giây/FOREVER. Lease có chữ ký thật và tự hết hạn; cửa mở vẫn chặn tải. Đã sửa mặt nạ đọc lại PCF để chỉ bỏ so sánh bit cảm biến. Quyền tạm và telemetry cửa mở chặn tạo đơn mới; banner dừng bán đồng nhất, đơn PAID chờ cửa đóng mới arm. Xem [hướng dẫn đấu và lệnh](../arduino/ScentStationValveDevice/README.md). Chưa deploy, nạp hay thử còi/cảm biến trên phần cứng.

Biên dịch firmware cuối đạt 1.249.553 byte flash (95%), RAM tĩnh 54.504 byte (16%). Unit/contract, integration liên quan cửa/IOT/ORD/DSP/dừng bán và test UI cửa đạt; C++ constexpr kiểm debounce, lease, wrap millis và FLOW chống tràn đạt khi biên dịch. Test C++ ValveDriver mở rộng đã kiểm cú pháp bằng cross-compiler, chưa chạy native trên PC hoặc bo thật. OpenAPI hợp lệ, còn cảnh báo DecantSessionCreate cũ chưa sử dụng. Không thay schema DB hay cấu hình bí mật.

Kết luận: luồng phần mềm đã có và các kiểm thử liên quan đạt. Chưa có giao dịch ngân hàng hoặc lượt xịt vật lý nào được thực hiện trong lần kiểm tra này; chưa xác nhận đủ điều kiện để thanh toán thật trên mọi slot.

### Quan sát lại cloud, chỉ đọc

- Kiosk `https://kiosk.scentstation.id.vn/?serial=M001` và API catalog đều HTTP 200. M001 là ONLINE/NORMAL; API vẫn cho chọn mua cả năm slot. Slot 1 đang có giá 10.000 VND/lượt.
- Subscribe config với client MQTT quan sát riêng xác nhận NORMAL, cửa sổ bấm 60 giây, chu kỳ 2000 ms, slot 1–4 enabled, **slot 5 disabled**. Không publish lệnh, không chiếm client ID của ESP.
- Chưa đọc DB/biến môi trường VM: chưa xác nhận `simulator_enabled=false`, provider thanh toán đang dùng, khóa ký khớp ESP hoặc nguyên nhân dữ liệu cụ thể của slot 5. ONLINE không thay thế việc xác nhận đúng bo thật.

### Lỗi đã sửa trong workspace

`OrdService.isSellable()` trước đây không xét `active_bottle_id`, trong khi `IotService.configurationContent()` chỉ bật slot đã gắn chai. Vì vậy một slot có thể được tạo QR nhưng ESP từ chối `SLOT_EMPTY`. Đã bổ sung dữ liệu chai vào truy vấn offer và yêu cầu chai khác NULL cho cả catalog lẫn tạo đơn. Test hồi quy chứng minh slot chưa gắn chai không hiện sản phẩm/giá bán và không tạo đơn PENDING_PAYMENT.

Đây là lỗi điều kiện bán đã xác minh bằng code/test; chưa khẳng định slot 5 cloud thiếu chai vì chưa đọc DB cloud. Cũng cần loại trừ config retained cũ. **Bản sửa chưa được deploy**; không ép `enabled=true` để lách dữ liệu chai.

### Kết quả kiểm chứng

- Kiosk web: 10 file, **70 test đạt**, gồm màn thanh toán/kết quả, hạn bấm và khôi phục đơn chờ.
- Backend: 7 file, **76 integration test đạt**, gồm tạo QR, adapter PayOS với HTTP giả lập, chữ ký/số tiền webhook, webhook trùng, hủy và tiền về muộn, dispatch/ACK/RESULT, timeout và trừ tồn. Kết nối PostgreSQL test riêng tại localhost:5433; DB test đã dừng sau khi chạy.
- Unit ORD: **15 test đạt**; typecheck API/toàn repo, ESLint các file thay đổi và `git diff --check` đạt.
- Test PayOS dùng phản hồi giả lập, không phải thanh toán ngân hàng thật. Kiểm tra này tập trung kiosk web; chưa chạy lại Flutter test hoặc MQTT/ESP E2E vật lý.

### Trình tự thử có kiểm soát

1. Trên VM kiểm tra chỉ đọc: `bash infra/staging/run.sh exec -w /app api npm run device:inspect -- M001`. Xác nhận đúng phần cứng, simulator không chạy, không có đơn/lệnh đang hiệu lực. Kiểm tra provider trên cloud bằng công cụ vận hành, không gửi mật khẩu/khóa vào chat.
2. Trên Serial 115200 gửi `STOP`, `TEST OFF`, `SHOW`. Cần `healthy=1`, `hardTimeout=0`, `state=0`, `test=0`; Wi-Fi/MQTT đã kết nối và ESP đã áp dụng config. Không dùng CYCLE/RUN/PRIME làm bằng chứng luồng thanh toán. Không có lệnh tự reset khóa lỗi driver.
3. Dùng kiosk cloud đúng M001. Thử slot 1 trước sau khi kiểm tra chai và nguồn tải. Chưa dùng slot 5 cho đến khi xác minh dữ liệu và đồng bộ config; deploy bản sửa trước khi mở bán rộng.
4. Chọn mùi → đồng ý điều khoản → tạo đơn PENDING_PAYMENT và QR. Nếu cloud dùng PayOS thì kiểm tra số tiền/người nhận trong app ngân hàng rồi người thử tự thanh toán. Nếu cloud dùng mock thì chỉ dùng `pay-mock ORD-...` trên VM, không chuyển tiền vào QR mock.
5. Theo dõi cùng ORD/command token: webhook → PAID → DISPENSE_REQUESTED/SENT → ACKNOWLEDGED → đèn đúng slot/kiosk mời bấm → nhả rồi bấm đúng nút trong 60 giây → van + bơm chạy 2000 ms → RESULT success → DISPENSED. ACK không có nghĩa đã xịt.
6. Serial dự kiến có `Slot 1: pump ON`, `pump stopped`, `result queued`. Nếu bị từ chối, ghi nguyên `Command rejected: ...` cùng mã ORD; không bỏ khóa driver và không tạo giao dịch thứ hai để ép chạy. `UNKNOWN` không được tự phát lại lượt.
7. Sau lượt, đối chiếu trên quản trị/inspect: đúng một lệnh thành công, đúng một kết quả và tồn kho giảm một liều hiệu chuẩn. Quan sát bơm/van và chất lỏng thực; firmware chưa có cảm biến xác nhận lượng xuất. Nếu tiền đã về nhưng máy lỗi, dùng luồng tra soát/hoàn tiền hiện có, không coi đó là lượt thử thành công.

## Kết quả cloud quan sát trong phiên 2026-12-09

- GET `https://api.scentstation.id.vn/api/v1/kiosk/machines/M001/catalog` trả HTTP 200, `machineStatus=ONLINE`, `operatingMode=NORMAL`; cả năm mục kiosk có `available=true`.
- Broker `mqtt.scentstation.id.vn:8883` truy cập được; bắt tay TLS và kiểm chứng chứng chỉ thành công. Chứng chỉ quan sát hết hạn ngày 2027-02-08.
- Tài khoản MQTT trong cấu hình firmware đăng nhập được bằng client quan sát có ID riêng. Chỉ subscribe config, không publish, không dùng client ID của ESP, không điều khiển tải. Có đăng ký quan sát heartbeat nhưng tài khoản thiết bị chỉ có ACL ghi topic đó; không dùng việc không nhận heartbeat để kết luận ESP mất kết nối.
- Config nhận qua MQTT có version 37519 rồi 37520, chế độ NORMAL, cửa sổ bấm 60 giây, thời gian cơ cấu 2000 ms. Slot 1–4 `enabled=true`, slot 5 `enabled=false`; liều cấu hình 0,12 ml cho từng slot.
- **Lệch đang tồn tại:** API kiosk cho bán slot 5 nhưng config MQTT vô hiệu slot 5. Cần kiểm tra `machine_slots.status`, `active_bottle_id`, `calibrated_dosage_ml` trên cloud và đồng bộ điều kiện bán. Chưa đọc DB cloud nên chưa kết luận nguyên nhân dữ liệu cụ thể.
- ONLINE ở API chưa chứng minh chính ESP đang cầm là nguồn heartbeat: phải loại trừ simulator/thiết bị khác cùng serial. Chưa kiểm tra được tiến trình simulator, cờ DB hay khóa ký thực tế trên VM. Kiểm tra TLS bằng máy tính cũng chưa xác nhận CA và đồng bộ NTP trên ESP.

## Các luồng có phần cứng: hiện trạng

| Luồng | Backend | Firmware/bo hiện tại | Việc còn lại |
|---|---|---|---|
| Thanh toán → lệnh ký → ACK → đèn chờ → nhấn đúng nút → bơm + van → RESULT | Có gateway MQTT, scheduler, cập nhật đơn và chống lệnh trùng | Có; lượt khách cố định 2000 ms; nút chưa được cấp lệnh không chạy | Test giao dịch cloud thật từng slot đã đủ điều kiện; không dùng RUN USB để chứng minh luồng này |
| Nhấn sai nút, giữ nút từ trước, bấm lại, quá hạn chờ | Có xử lý timeout/không tự phát lại lệnh UNKNOWN | Có yêu cầu nhả rồi nhấn mới, đúng slot và cửa sổ bấm | Thử bo thật; xác nhận một lệnh chỉ chạy một lượt |
| Online/offline, heartbeat, config năm slot | Có ingestion, đồng bộ config và cảnh báo offline | Có; MQTT và NTP phải sẵn sàng; cần thoát TEST | Xác nhận đúng ESP M001 gửi heartbeat; kiểm tra slot 5 và version đã áp dụng |
| Mất mạng và gửi lại kết quả | Có xử lý kết quả trùng/đến trễ, trạng thái UNKNOWN | Có outbox LittleFS và token bền; lỗi driver vẫn giữ khóa | Thử ngắt mạng/reset có kiểm soát; không mất/trừ tồn kho hai lần |
| Trừ tồn kho, báo sắp hết/hết | Có `InvDoseConsumer`, trừ liều khi RESULT thành công | Không có đo lượng thực xuất; chỉ báo hoàn tất chu kỳ điều khiển | Hiệu chuẩn ml cho đúng chu kỳ 2000 ms, xác nhận trừ một lần trong DB |
| Dừng bán, bảo trì, phiên nạp | Có chặn đơn, DRAINING rồi MAINTENANCE và config xuống máy | Có kiểm chế độ khi nhận/chạy lượt; BE ánh xạ DRAINING sang NORMAL để phục vụ đơn đã trả tiền | Test đơn đang chờ, phiên nạp mở và khôi phục sau bảo trì |
| Xịt chẩn đoán từ trang quản trị | Có API DIAGNOSTIC, xác thực lại và endpoint đọc kết quả đúng máy/lệnh | **Đã hoàn thiện trong workspace:** lệnh ký thật, quyền diagnostic_enabled tách quyền bán, chạy trong NORMAL/MAINTENANCE và giữ khóa driver/cửa; web chờ RESULT | Deploy BE/web, push config và nạp firmware mới; quan sát bơm/van/tia xịt trước kết luận cơ khí |
| Test/mồi qua USB hoặc MQTT bảo trì | Có script gửi lệnh MQTT có chữ ký, tách khỏi đơn khách | Có TEST, LIGHT, RUN, PRIME, STOP; USB không cần mạng | Dùng như bảo trì; không tạo RESULT giao dịch hay tự trừ tồn kho; thoát TEST trước thử kiosk |
| Lỗi driver PCF, hard cutoff, watchdog | Đã lưu DRIVER_STATUS/payload và cảnh báo slot bị khóa; gửi lặp không tạo lại cảnh báo đang mở | Đã sửa FAULT theo driver/cutoff, snapshot PCF và DISPENSE_ERROR có outbox; không xóa khóa tải từ xa | Deploy/nạp rồi thử lỗi có kiểm soát; chưa đo được điện áp/dòng/cơ khí qua các trạng thái phần mềm |
| Cửa mở và cảnh báo cửa | BE có telemetry/cảnh báo cửa và ngoại lệ cho nạp/bảo trì | Code có nhánh cảm biến nhưng cấu hình hiện tại `DOOR_SENSOR_PIN=-1`; chưa phát sự kiện cạnh DOOR_OPENED/CLOSED | Lắp cảm biến, chọn GPIO phù hợp, nối firmware và thử dừng khi mở cửa; không coi giá trị door_open=false hiện tại là số đo cửa thật |
| Nhập mã trên web → nhả chốt khóa hộp → kéo cửa | Tạm hoãn theo yêu cầu người dùng | Chưa thêm API/lệnh MQTT/GPIO điều khiển chốt | Có thể phát triển sau; chế độ khóa bán máy/slot không phải khóa cơ khí cửa |
| Đo nguồn, lượng nước hoa và giám sát tải cơ khí | Có lưu dữ liệu telemetry theo schema | power_status đang cố định AC; không có cảm biến xác nhận bơm/van thực mở hay ml đã giao | Không trình bày các giá trị này như đo thực tế; bổ sung cảm biến nếu cần chức năng đó |

Mã đối chiếu: `apps/api/src/modules/dsp/dsp.service.ts`, `dsp.mqtt.ts`, `apps/api/src/modules/iot/iot.service.ts`, `apps/api/src/modules/inv/dose-consumption.handler.ts`, `apps/api/src/entrypoints/scheduler.ts` và `arduino/ScentStationValveDevice/ScentStationValveDevice.ino`.

## Thứ tự nối lại cloud

1. Giữ firmware ValveDevice hiện tại. Xác nhận nguồn và driver khỏe; thoát test trong Serial bằng `TEST OFF`, chờ ít nhất một giây rồi gửi `SHOW` và `WIFI`. Cần Wi-Fi 2,4 GHz kết nối, `healthy=1`, `hardTimeout=0`, `test=0`. Không dùng cấu hình BE local hoặc broker localhost để thay cho cloud.
2. Xác nhận trên ESP có `MQTT connected` và `Configuration applied: version ...`. Broker firmware là `mqtt.scentstation.id.vn:8883`, TLS bật, đúng tài khoản machine-M001, CA tin cậy, khóa công khai đúng khóa ký cloud. NTP phải đồng bộ trước kết nối MQTT và kiểm TTL.
3. Trên VM, kiểm tra máy đã được chuyển sang phần cứng (`simulator_enabled=false`), đủ slot 1–5 và không còn simulator M001 chạy. Khi cần chuyển chế độ, chỉ thực hiện lúc máy không còn lệnh đang hiệu lực. Lệnh vận hành dưới đây là hướng dẫn, chưa được chạy trong phiên rà soát:

   ```bash
   cd /opt/scentstation/app
   bash infra/staging/run.sh ps
   docker ps --filter name=sim-M001
   # Nếu simulator còn chạy, dừng trước khi dùng bo thật:
   bash infra/staging/run.sh sim-stop M001
   # Kiểm tra không còn lệnh active rồi chuyển cờ thiết bị vật lý:
   bash infra/staging/run.sh prepare-device M001
   ```

   Script prepare in khóa CÔNG KHAI để đối chiếu, không cần lấy khóa riêng ra khỏi server. Không tự tạo lại tài khoản/khóa hoặc định dạng LittleFS chỉ để nối lại mạng.
4. Trên quản trị cloud, kiểm tra NORMAL, slot AVAILABLE, đã lắp chai active và có liều hiệu chuẩn. Sửa lệch slot 5 theo dữ liệu thực, không ép enabled=true chỉ để thử. Sau đó dùng chức năng push config (`POST /api/v1/machines/{id}/config/push`, quyền machine.operate và xác thực lại) nếu cần, xác nhận version mới trên ESP. Nếu firmware lưu version cao hơn DB thì cần xử lý sự lệch version; không xóa toàn bộ token/outbox.
5. Mở `https://kiosk.scentstation.id.vn/?serial=M001`, tạo một đơn thử ở slot 1 và hoàn tất thanh toán theo provider thực tế trên cloud. Chỉ nếu cloud đang dùng mock mới dùng `bash infra/staging/run.sh pay-mock ORD-...` trên VM. Không tự gửi DEV_ONLY bằng script device:activate: firmware hiện kiểm chữ ký thật.
6. Quan sát cùng command_token: PAID → lệnh SENT → ACKNOWLEDGED/đèn đúng slot → nhả rồi bấm nút → bơm/van chạy 2000 ms → RESULT → DISPENSED. Đối chiếu dữ liệu chỉ đọc trên VM:

   ```bash
   bash infra/staging/run.sh exec -w /app api npm run device:inspect -- M001
   ```

   Kiểm tra đơn, dispense_commands, dispense_results, last_seen_at và tồn kho; không coi dòng MQTT published hay đèn sáng là bằng chứng giao dịch đã hoàn tất.
7. Sau slot 1, thử các slot đủ điều kiện, bấm sai nút, không bấm hết 60 giây, gửi trùng, mất mạng rồi gửi lại RESULT và dừng/bảo trì. Slot 5 chỉ thử giao dịch sau khi giải quyết lệch config. Chưa có bước nào ở đây được chạy tự động để kích bơm/van.

## Kiểm chứng và giới hạn

- Sau khi hoàn thiện ADR-0042: build ESP32 core 4.0.0 thành công (1.243.645 byte flash, 54.456 byte RAM tĩnh); constexpr C++ kiểm policy an toàn đạt. Bốn bài đối chiếu chân PCB đạt.
- Unit toàn repo: 444 bài đạt; test log MQTT bổ sung đã được chạy cùng contract. Năm file integration liên quan có 59 bài đạt (bao gồm chẩn đoán năm slot, bảo trì, snapshot/cảnh báo và luồng khách). Web admin toàn suite: 358 bài đạt. Typecheck API/web/toàn repo và lint các file thay đổi đạt. Contract cùng test MQTT: 67 bài đạt sau khi sinh lại catalog kiosk.
- `check:openapi` đạt, còn cảnh báo component DecantSessionCreate chưa sử dụng. `check:traceability` vẫn báo 79 FR chưa được nhận diện đủ test trên toàn repo; không coi tính năng này là đã hoàn thiện coverage toàn dự án.
- Đã khởi động PostgreSQL test riêng và áp dụng migration vào localhost:5433/scentstation_test để kiểm thử. Không áp dụng migration vào cloud/dev, không tạo giao dịch hoặc chạy tải thật. Những số liệu kiểm chứng của lần rà soát ban đầu bên dưới được giữ lại làm lịch sử.

- Trong phiên 2026-12-09: sáu file unit liên quan DSP/IOT, chữ ký, lệnh test, guard firmware và che mật khẩu MQTT có **62 bài đạt**; kiểm tra chân PCB có **4 bài đạt**.
- Chưa chạy lại integration PostgreSQL/broker trong phiên này: Docker engine local chưa chạy. Bộ test tích hợp hiện có bao phủ dispatch, kết quả, timeout, chẩn đoán, ingestion, tồn kho và dừng bán, nhưng việc file test tồn tại không phải bằng chứng đã chạy đạt ở phiên này.
- Chưa xác minh commit/backend đang deploy, DB cloud, simulator hoặc giao dịch từ ESP thật đến cloud. Chưa triển khai code, thay config bí mật, tạo đơn/thanh toán, publish lệnh chạy tải hay nạp ESP trong phiên rà soát.
- Có thêm lỗi cần sửa khi hoàn thiện kết nối: nhánh log MQTT offline trong `mqtt.client.ts` còn nội suy URL gốc thay vì `redactBrokerUrl()`, có thể làm lộ mật khẩu broker trong log reconnect. Đây là nhận xét đọc code, không phải bằng chứng log cloud đã lộ thông tin.

## Lưu trữ: rà soát trước đây (2026-10-09)

Phần bên dưới giữ lại lịch sử; không dùng danh sách thiếu của tháng 10 làm kết luận cho phiên bản tháng 12. Ví dụ timeout hàng đợi PAID, khiếu nại và cập nhật tồn kho đã có phần hiện thực mới hơn trong repo hiện tại.

### Rà soát và phạm vi ghép ESP32 trước đây

Đối chiếu repo với tài liệu `RA_SOAT_NGHIEP_VU_CON_THIEU (1).pdf` ngày 2026-10-07. Phạm vi triển khai lần này là ghép thiết bị năm nút vào luồng hiện có và sửa các lỗi giao dịch/giao diện liên quan; các đề xuất nghiệp vụ trong PDF không tự trở thành contract đã được duyệt.

## Đã sửa

| Mục PDF | Kết quả |
|---|---|
| 0.1 | Bỏ khẳng định khách chưa bị trừ tiền khi đơn EXPIRED, ở cả tiếng Việt và tiếng Anh |
| 0.2 | Bỏ hướng dẫn phụ thuộc nhân viên tại điểm đặt; vẫn cần kênh hỗ trợ thật |
| 0.3 | Phân biệt transactionId ngân hàng thứ hai với webhook gửi lại; lưu payment_event, đánh dấu kiểm tra thủ công và audit riêng, giữ giao dịch gốc; chưa hoàn tiền tự động |
| 0.4 | Giữ màn checkout và mã tham chiếu khi máy/network không sẵn sàng |
| 0.5 | Hiện giá trước khi đồng ý thanh toán |
| 0.6 | Bỏ nút quay về danh mục trong checkout; API hủy đơn/vô hiệu QR chưa triển khai |
| 0.7 | Đổi câu FORFEITED, bỏ giọng quy lỗi cho khách |

Router kiosk trước đó dẫn các đường về màn catalog có giao diện thanh toán minh họa; checkout nay mở màn CheckoutScreen gọi API thật. MQTT ingestion đã được nối vào backend để lưu heartbeat, telemetry, sự kiện, trạng thái kết nối và config năm slot. Firmware riêng kế thừa Test5Buttons, chờ lệnh đã được ký và nút bấm; không bật bơm ngay khi cấp điện.

## Còn cần trước pilot

- Kênh khiếu nại công khai, lưu yêu cầu khách và cổng thanh toán có hoàn tiền thật. Hiện đánh dấu kiểm tra thủ công không đồng nghĩa đã trả tiền lại.
- Hạn chờ tối đa cho đơn PAID chưa được arm khi broker/máy mất mạng; giá trị hằng và cách hoàn tiền cần quyết định theo quy trình spec.
- Hủy đơn từ kiosk, vô hiệu QR ở phía cổng và phục hồi phiên sau reset; trạng thái chờ bấm ở cấp máy.
- Cảm biến hoặc quy trình kiểm chứng khách nhận được nước hoa, hiệu chỉnh liều, cập nhật tồn kho đúng luồng INV; telemetry hiện không chứng minh lượng thực xuất.
- Hoàn thiện phần nguồn và thử trên thiết bị thật: boot, reset, giữ nút, mất Wi-Fi, mất broker, gửi trùng và thời gian chạy từng bơm.

## Đề xuất ngoài phạm vi kết nối thiết bị

Các nhóm còn lại của PDF gồm hợp đồng/đồng ý của brand, gói bảo quản và bằng chứng bồi thường, duyệt giấy tờ sản phẩm, chi trả doanh thu, thông báo email, trả hàng/gia hạn/thanh lý, bảo trì phòng ngừa và circuit breaker. Đây là thay đổi nghiệp vụ rộng, một số tác động contract đóng băng; chưa triển khai hoặc tuyên bố hoàn tất trong lần ghép ESP này. Không áp dụng số ADR trong PDF một cách máy móc vì repo đã có quyết định mới hơn.

Không thay đổi schema hay MQTT/OpenAPI contract đóng băng. Không triển khai lên server, nạp ESP hay chạy migration/seed trên database thật trong phiên này. Hướng dẫn vận hành nằm ở `GHEP_ESP32_HE_THONG_THAT.md`.

## Kiểm chứng trong phiên làm việc

Ngày 2026-10-09: unit 159, integration 86, contract 38, admin web 16, kiosk 27 và E2E 10 bài đều qua (336 tổng cộng). Một bài E2E dùng Mosquitto cục bộ và PostgreSQL thử nghiệm để kiểm chứng heartbeat và chống trùng sự kiện qua broker thật; các bài DSP hiện có kiểm chứng luồng lệnh/kết quả. Lint và typecheck qua. Firmware biên dịch thành công với ESP32 core 3.3.12, dùng khoảng 78% bộ nhớ chương trình và 15% RAM tĩnh. Đây là kiểm chứng phần mềm, chưa xác nhận phần cứng, cảm biến, cổng thanh toán hay vận hành production.
