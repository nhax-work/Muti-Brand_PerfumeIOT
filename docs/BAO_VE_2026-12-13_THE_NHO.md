# Thẻ nhớ bảo vệ — Nạp, bảo trì, MQTT, phần cứng

Mốc code: `b765e7df`, rà soát 12/12/2026. Bản đầy đủ: [luồng hệ thống](BAO_VE_2026-12-13_LUONG_HE_THONG.md) · [demo và 70 câu hỏi](BAO_VE_2026-12-13_DEMO_HOI_DAP.md).

## 1. Câu mở phần của bạn

> Em phụ trách các công việc tại máy và kết nối thiết bị: nạp đúng chai vào đúng slot; bảo trì theo thứ tự xử lý, test rồi checklist; truyền lệnh có kiểm soát qua MQTT và theo dõi phản hồi ESP. Backend quản lý quyền và giao dịch, ESP điều khiển và bảo vệ tải tại máy. Phần mềm hiện chưa đo lưu lượng từng lượt nên em phân biệt kết quả điều khiển với lượng thực tế.

## 2. Bốn đường đi phải thuộc

**Nạp:** yêu cầu Brand → hàng qua kho/kiểm duyệt/chiết → mở session STARTED → cả máy chặn đơn mới → thay chai thực tế → TEST → STOP + thoát TEST → người thực hiện xác nhận → checklist/seal/chai hợp lệ → transaction đóng phiếu → COMPLETED, cập nhật chai/slot/tồn, kích hoạt thuê nếu phù hợp.

**Bảo trì:** tạo/nhận phiếu → bắt đầu → DRAINING/MAINTENANCE phù hợp → lưu chẩn đoán/cách khắc phục → POST_TEST → test máy → STOP + thoát TEST → xác nhận/checklist → PASS thành RESOLVED hoặc FAIL về IN_PROGRESS → chỉ mở NORMAL khi hết công việc chặn và đúng mốc PASS.

**Khách:** chọn sản phẩm → tạo đơn/QR → webhook xác thực → PAID → command ký/token/TTL → MQTT → ESP kiểm → ACK/đèn chờ → khách nhả rồi bấm đúng nút → bơm + van → RESULT → backend chốt đơn/trừ liều ước tính.

**Đổi thời gian:** web lưu slot → config version mới → MQTT config retained → ESP kiểm/áp dụng → heartbeat báo version. NULL = 100 ms trên bo; số cụ thể = override slot. Thời gian test riêng không đổi cấu hình bán hàng.

## 3. Mười câu dễ bị bắt bẻ

| Hỏi | Trả lời gọn |
|---|---|
| ACK có nghĩa xịt xong? | Không, nhận/chấp nhận và chờ nút |
| RESULT đo đủ ml? | Không, chu trình điều khiển; chưa có cảm biến lưu lượng |
| QoS 1 chống trùng? | Có thể giao lặp; token + DB + firmware chống áp dụng lặp |
| Mất mạng sau xịt? | UNKNOWN/đối soát/kết quả muộn; không tự xịt bù |
| Mở phiếu nạp đổi mode? | STARTED là cổng chặn riêng, không nhất thiết MAINTENANCE |
| Một phiếu PASS mở bán? | Còn kiểm phiếu khác, mốc PASS, mode và điều kiện máy/slot |
| TEST bỏ mọi bảo vệ? | Cho cửa mở/tắt còi, vẫn giữ bảo vệ driver/timer/lease phù hợp |
| STOP = thoát TEST? | Không; TEST OFF / Dừng và thoát TEST mới kết thúc chế độ |
| OFFLINE là mất điện? | Chỉ biết mất liên lạc nếu chưa có đo nguồn độc lập |
| CI xanh là bo chạy tốt? | Chỉ chứng minh các kiểm tra phần mềm đã chạy ở commit đó |

## 4. TEST cần nhớ

| Thao tác | Bản chất |
|---|---|
| Một lượt | Một chu trình thử, thời gian nhập riêng hoặc cấu hình theo chức năng |
| Thử bằng nút | Đèn chờ → nhả/bấm đúng nút → một lượt |
| LIGHT | Chỉ đèn, bơm/van OFF |
| REPEAT | Nhịp xịt + nghỉ 500 ms, đếm lượt, giới hạn tổng hoặc tới STOP |
| PRIME trên web | ON liên tục theo thời gian, tối đa 60 giây |
| CONTINUOUS trên web | ON liên tục đến STOP khi quyền điều khiển còn hợp lệ |

TEST giữ tới khi thoát, nhưng tải không được phép chạy bất chấp mất mạng. Web/app renew khoảng 10 giây; client lease 40 giây; ESP lease liên tục 8 giây. Mất keepalive → tải OFF, vẫn TEST, không tự chạy lại.

Ô thời gian thử mặc định 0, người dùng nhập giá trị hợp lệ. UI một số thập phân: 0,1 / 1,1; số nguyên là 1. Nhịp ngắn web tối đa 3,4 giây; PRIME 60 giây; không nhầm với biên API ms.

**USB cũ:** FLOW và PRIME tại chỗ có cơ chế chia nhịp; không mô tả chúng như PRIME/CONTINUOUS liên tục trên web. Chỉ dùng một nơi điều khiển khi demo.

## 5. Topic và các con số nên nhớ

Tiền tố: `scentstation/M001/`, serial không phải UUID DB.

| Topic | QoS / retain |
|---|---|
| heartbeat, telemetry | 0 / không |
| event, command, command/result | 1 / không |
| config | 1 / **có** |
| test/command | 1 / không |
| test/result | 0 / không |

| Con số | Ý nghĩa |
|---|---|
| 100 ms = 0,1 s | Mặc định bơm nếu slot NULL |
| < 3500 ms | Biên chu trình ngắn theo bảo vệ; không áp dụng như giới hạn tổng mọi bài TEST |
| 60 giây | Cửa sổ khách bấm nút; đồng thời PRIME web tối đa cũng 60 giây, hai khái niệm khác nhau |
| 30 / khoảng 60 / 90 giây | Chu kỳ heartbeat / ngưỡng thiếu nhịp UNSTABLE / OFFLINE |
| 15 phút | Giữ chỗ checkout thuê |
| 48 giờ, một lần | Đổi slot trả tiền nhưng chưa nạp, đủ điều kiện |
| 30 ngày | Chờ nạp tối đa trước tự kích hoạt kỳ thuê |

## 6. Phần cứng và log

- SDA16/SCL17, PCF cấu hình 0x20.
- P00–P04 van; P05 READY; P06 cửa 1; P10 **bit 8** cửa 2; P07 còi chung qua tầng lái phù hợp.
- LOW=đóng/HIGH=mở theo tiếp điểm đã đo và cách cấu hình hiện tại. Hai cửa báo riêng; quyền dịch vụ dùng chung.
- `healthy=1`, `firstFault=NONE`: driver báo khỏe, chưa chứng minh mọi cơ cấu/đường ống tốt.
- `raw=1`: thả nút; `raw=0`: bấm.
- `READ_MISMATCH`: so output mask và mạch thực, không bỏ khóa.
- `WRITE_ERROR`: kiểm bus/nguồn/chân; scan ACK không tự chứng minh đọc/ghi tải tốt.
- `lastWritten != lastRead` ở bit input cửa có thể hợp lệ.
- Buzzer=1 là lệnh phần mềm; muốn biết có kêu thật phải quan sát.
- Chỉ nói linh kiện đúng bo thực tế; config mẫu AHCT không xác nhận bo cầm trên tay đã hàn cùng loại.

## 7. Mở code ở đâu khi được hỏi?

| Vấn đề | File/method |
|---|---|
| Mở/đóng phiếu nạp | [InvService](../apps/api/src/modules/inv/inv.service.ts): `openRefillSession`, `closeRefillSession` |
| Kiểm máy bận khi nạp | [InvQueries](../apps/api/src/modules/inv/inv.queries.ts): `machineIsBusy` |
| Xử lý/hậu kiểm bảo trì | [MntService](../apps/api/src/modules/mnt/mnt.service.ts): `resolveTicket`, `submitPostTest` |
| Vì sao chưa mở NORMAL | [MachineModeService](../apps/api/src/modules/mch/machine-mode.service.ts): `restoreAfterPass` |
| TEST và owner/context | [DeviceTestService](../apps/api/src/modules/iot/device-test.service.ts) |
| ACK/RESULT/UNKNOWN | [DspService](../apps/api/src/modules/dsp/dsp.service.ts): `handleDeviceResult`, `sweepTimeouts` |
| Trừ tồn | [Dose consumption](../apps/api/src/modules/inv/dose-consumption.handler.ts) |
| Cửa/config/heartbeat | [IotService](../apps/api/src/modules/iot/iot.service.ts) |
| Logic trên bo | [Sketch chính](../arduino/ScentStationValveDevice/ScentStationValveDevice.ino), [ValveDriver](../arduino/ScentStationValveDevice/ValveDriver.h) |

## 8. Nếu đứng hình lúc trả lời

Dùng cấu trúc: **hiện có gì → giới hạn gì → cải tiến thế nào**.

Ví dụ: “Hiện nhóm dùng token và trạng thái để chống áp dụng lặp. Với kết quả mất sau khi máy đã chạy, nhóm không tự bơm lại mà đưa vào đối soát. Muốn xác nhận mức giao hàng cao hơn cần bổ sung phép đo thực và thử nghiệm các tình huống mất kết nối.”

Trước lên trình bày: đúng M001/API, driver khỏe, mạng ổn, không còn TEST/phiếu cũ chặn ngoài ý muốn; chai và đường ống sẵn; STOP nhìn thấy; có lịch sử/clip dự phòng. Khi lỗi, nói rõ đang kẹt ở tầng nào, không giấu bằng cách sửa trạng thái DB.
