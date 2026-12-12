# Nghi vấn kiểm tra PCF gây khóa tải trên bo FP2

Ngày ghi nhận: **07/12/2026**.

Trạng thái: **nghi vấn cần kiểm chứng, chưa kết luận nguyên nhân hiện tại và chưa sửa firmware**.

## 1. Hiện tượng và thông tin từ người dùng

- Nút, bơm và van chưa hoạt động như mong đợi.
- Người dùng xác nhận đã dùng đồng hồ đo **đầu ra U1/U2 (HC245)** và thấy IC có hoạt động. Chưa có số đo điện áp bật/tắt, chân đo và lệnh test tương ứng trong cập nhật mới nhất.
- Trước đây Serial nhiều lần báo `healthy=0`, `firstFault=READ_MISMATCH` và chặn TEST/LIGHT.
- Ảnh module đã gửi trước đây đọc được mã **PCF8575CTS** của Philips. Chưa xác nhận module đang lắp và cách cấp nguồn hiện tại có thay đổi hay không.

Phép đo người dùng cung cấp được ghi nhận; không mặc định HC245 hỏng hoặc yêu cầu thay IC. Tuy nhiên, số đo đầu ra chưa xác nhận toàn bộ đường gate MOSFET, nguồn tải và hoạt động bơm/van.

## 2. Điều đã xác nhận trong mã nguồn

Các đường dẫn bên dưới tương đối với thư mục gốc repo.

| Vị trí | Hành vi đang có |
|---|---|
| `arduino/ScentStationValveDevice/ValveDriver.h`, hàm `transfer()` | Ghi 16 bit, đọc lại 16 bit, so sánh `actual != value`. Bất kỳ bit nào khác cũng gọi `trip()` và trả về lỗi. |
| Cùng file, hàm `check()` | So sánh toàn bộ từ đọc với `shadow_`; sai khác sẽ khóa driver. |
| Cùng file, hàm `begin()` | Kiểm tra lần lượt `ALL_OFF = 0xFFFF` và `READY_CLOSED = 0xFFDF`. Chỉ khi cả hai giao dịch thành công mới bỏ trạng thái lỗi khởi tạo. |
| Cùng file, hàm `close()` | Một lần đóng thành công không xóa lỗi đã chốt. |
| `arduino/ScentStationValveDevice/ScentStationValveDevice.ino`, `ValveBus::read()` | Lưu `READ_MISMATCH` khi từ đọc khác `lastWritten`. `firstFault` lưu lỗi đầu tiên từ khi khởi động, không phải lúc nào cũng là lỗi gần nhất. |
| Cùng file, `serviceDriver()` và `prepareValve()` | Driver lỗi sẽ giữ RUN_REQUEST thấp và không cho bắt đầu chu kỳ tải. |
| Cùng file, `runTestLight()` | Test đèn cũng yêu cầu driver khỏe; lỗi PCF có thể chặn cả đèn. |

Đối chiếu PCB thực tế trong repo:

`AI gen/Outputs/RevC-USB20-HCT-FP2/KiCad/scentstation-rev-c.kicad_pcb`

- JPCF1 nối sáu tín hiệu **PCF_P00–PCF_P05**.
- P00–P04 đi qua U5 để điều khiển van 1–5.
- P05 đi qua U5 để tạo **EXP_READY**, tham gia điều kiện cho phép tải.
- Mười bit còn lại không được nối qua JPCF1 theo thiết kế FP2. Chưa xác nhận chúng có được đấu thêm trên module thực tế hay không.

## 3. Nghi vấn chính

**Việc kiểm tra bằng nhau trên cả 16 bit có thể chặn tải vì các chân không dùng đọc khác mức mong đợi, dù sáu chân điều khiển đang dùng đọc đúng.**

Đây là vấn đề cần đối chiếu giữa giả định của firmware, đúng loại PCF và cách đấu điện thực tế; chưa phải bằng chứng rằng mọi lần khóa đều là lỗi phần mềm.

Theo [datasheet Philips/NXP PCF8575C](https://www.nxp.com/docs/en/data-sheet/PCF8575C.pdf), mục 6.1, sau xung kéo lên ngắn lúc ghi HIGH, chân I/O trở về trạng thái trở kháng cao. Nếu không có đường kéo lên phù hợp, không thể mặc định chân đó luôn đọc là 1. Firmware đang đọc trạng thái chân, không đơn thuần đọc một thanh ghi lưu dữ liệu đã ghi.

Ngoài ra, datasheet này quy định nguồn **4,5–5,5 V** cho PCF8575C, còn chân 1 JPCF1 trên PCB là **3V3**. Nếu vẫn dùng bản C và cấp theo cấu hình này thì có cả vấn đề nguồn ngoài dải bảo đảm. Không tự đổi module sang 5 V khi chưa đối chiếu đường VCC/VDD và mức kéo lên SDA/SCL để tránh đưa 5 V về ESP32.

## 4. Phân tích các log cũ đã được gửi

Các mẫu này đến từ những thời điểm khác nhau; không coi chúng là trạng thái mới nhất hoặc cùng một lần chạy.

Quy ước phân tích:

```text
diff = expected XOR actual
used_diff   = diff AND 0x003F    # P00–P05
unused_diff = diff AND 0xFFC0    # Các bit ngoài sáu tín hiệu của FP2
```

| Expected | Actual | Sai khác P00–P05 | Sai khác ngoài P00–P05 | Diễn giải |
|---|---|---|---|---|
| `0xFFFF` | `0xF03F` | `0x00` | `0x0FC0` | Sáu chân đang dùng đọc đúng trong mẫu này; phép so sánh 16 bit vẫn gây lỗi vì các bit ngoài phạm vi đó. Đây là bằng chứng cụ thể hỗ trợ nghi vấn. |
| `0xFFFF` | `0xFC1F` | `0x20` | `0x03C0` | P05 cũng sai: mong 1 nhưng đọc 0. Liên quan EXP_READY; không thể giải thích chỉ bằng các chân không dùng. |
| `0xFFDF` | `0xC004` | `0x1B` | `0x3FC0` | Nhiều chân điều khiển đang dùng cũng sai. Cần kiểm tra module, nguồn, kéo lên, đấu dây và mối hàn. |

`lastRead` có thể thay đổi sau khi lỗi đầu tiên được lưu. Khi đối chiếu nguyên nhân đầu tiên, dùng cặp **`expected`/`actual` đi cùng `firstFault`**, không ghép tùy ý với `lastWritten`/`lastRead` ở thời điểm sau.

## 5. Các điều kiện code khác có thể làm nút không chạy tải

- Ngoài chế độ TEST, nút chỉ kích hoạt chu kỳ khi có lệnh khách hợp lệ đang chờ đúng slot. Log `Button ... ignored: no matching armed command` không tự chứng minh nút hỏng.
- Khi vừa vào TEST, firmware yêu cầu nút được nhả rồi mới nhận lần nhấn tiếp theo.
- Chu kỳ test có thể bị chặn khi driver lỗi, bộ ngắt thời gian chưa tạo được, quá thời gian, cửa mở nếu có cấu hình cảm biến, đang bận hoặc đang trong khoảng nghỉ.
- `TEST ON` được chấp nhận không đồng nghĩa driver khỏe hoặc tải đã được cho phép.
- Có ACK ở địa chỉ `0x20` không chứng minh đọc/ghi PCF đúng và không tự xóa lỗi đã chốt.

## 6. Kiểm chứng đã thực hiện

Đã chạy trong phiên rà soát:

```text
python tests/firmware/test_revc_pinmap.py
Ran 4 tests ... OK
```

Bốn kiểm tra đối chiếu GPIO/net PCB, chân PCF/U5, DIR và /OE của U1/U2, cùng các kết nối nguồn trong thiết kế đều đạt. Phép giải mã XOR/mask của ba mẫu log ở mục 4 cũng đã được tính lại.

Các kết quả này **không kiểm chứng** chất lượng hàn, điện áp thực tế, hoạt động module PCF8575C, ngưỡng logic HC245 hoặc khả năng chạy tải. Chưa biên dịch/nạp bản firmware mới và chưa thử một bản sửa trên phần cứng trong lần rà soát này.

## 7. Dữ liệu cần thu tiếp và hướng xử lý

1. Lấy log boot và kết quả `SHOW` mới ngay sau reset, trước khi chạy tải. Giữ đủ ba dòng `DRIVER`, `PCF` và `BUTTON raw`.
2. Xác nhận mã module đang dùng, nguồn tại VCC/VDD và các kết nối thêm ngoài P00–P05. Không mặc định module hiện tại vẫn giống ảnh cũ.
3. Phân loại sai khác theo mục 4: chỉ các bit không dùng hay có cả P00–P05.
4. Nếu chỉ các bit không dùng sai, đánh giá việc dùng mặt nạ kiểm tra riêng sáu bit điều khiển trong toàn bộ đường kiểm tra. Đây là phương án xem xét, chưa được áp dụng. Cần đồng bộ phần chẩn đoán để tránh vẫn báo lỗi từ phép so sánh cũ.
5. Nếu P00–P05 sai, xử lý đúng nguồn, trạng thái kéo lên, dây và mối hàn; không bỏ qua sai khác ở các chân điều khiển.
6. Chỉ khi driver khỏe mà tải vẫn không hoạt động mới tiếp tục đối chiếu trạng thái TEST/lệnh hợp lệ, /OE, điện áp gate MOSFET, cầu chì, nguồn 12 V và dây tải.

Nếu triển khai sửa firmware, phải kiểm chứng cả trường hợp bit không dùng lệch và các lỗi thực trên chân đang dùng, mất I2C, reset PCF và quá thời gian. Giữ khả năng ngắt tải, watchdog và lỗi chốt cho các tình huống thực sự không an toàn.

## 8. Phạm vi của ghi nhận này

- Chỉ bổ sung tài liệu điều tra; không thay đổi code, cấu hình riêng, bo hoặc dây nối.
- Chưa kết luận nguyên nhân hiện tại là HC245, PCF hay firmware.
- Chưa có quyết định bỏ khóa tải hoặc thêm tầng MOSFET rời.
