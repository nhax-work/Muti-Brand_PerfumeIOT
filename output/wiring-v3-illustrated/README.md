# ScentStation — wiring minh họa theo mẫu linh kiện và dây màu

Bộ hình thay cách trình bày wiring W01–W04 trước đây bằng kiểu minh họa linh kiện trên nền trắng. Hình bo điều khiển lấy từ bản render PCB Rev C / USB20-HCT-FP2 hiện có. ESP32 vẫn cắm trên FP2, không thay bằng một mạch ESP32 rời. Màn hình vẫn là Android 10,1 inch.

## File chèn report

| Hình | Nội dung | Caption gợi ý |
| --- | --- | --- |
| W01-power-controller | Nguồn 12 V, buck 5 V, FP2, đủ 10 dây JPCF1, đường NC và nguồn riêng của màn Android | **ScentStation power supply and controller wiring diagram** |
| W02-five-pumps-valves | Đủ 5 bơm và 5 van, hai dây riêng cho mỗi tải | **Wiring diagram of the five pumps and solenoid valves** |
| W03-five-illuminated-buttons | Đủ 5 nút và đèn; phân biệt tiếp điểm COM/NO với LED+/LED− | **Wiring diagram of the illuminated pushbuttons** |
| W04-five-bottle-switches | Đủ 5 công tắc bình, kéo lên 10 kΩ và hai tiếp điểm cửa hiện có | **Wiring diagram of the bottle-presence switches and door contacts** |

PNG xuất ở độ phân giải 2×. SVG có thể phóng to; hình linh kiện được nhúng sẵn, không cần truy cập Internet. `ScentStation-illustrated-wiring.drawio` có bốn tab; dây và nhãn chỉnh sửa độc lập được, còn hình linh kiện là ảnh. Mỗi hình cũng có file draw.io riêng. Các file `preview-*.png` chỉ dùng xem nhanh, nên chèn PNG gốc hoặc SVG vào report.

## Cách đọc dây

- W01: đỏ = +12 V, cam = +5 V, tím = +3,3 V, đen = GND; SDA/SCL và P00–P05 là các dây riêng có nhãn ở hai đầu module.
- W02: chân `.1` của JPUMP/JVALVE là `12V_LOAD`; chân `.2` là âm tải đóng/ngắt qua MOSFET, không phải dây GND nối thường trực. Dây âm bơm màu xanh dương, dây âm van màu xanh lá.
- W03: JBTNn.1 → COM/GND; JBTNn.2 → NO/GPIO. JLIGHTn.1 → LED+; JLIGHTn.2 → LED−. Các đường nét đứt mảnh chỉ nhận diện cùng một nút, không phải dây điện.
- W04: NO của công tắc bình 1–5 lần lượt → P11/P12/P13/P14/P15; COM → GND; NC để hở. Mỗi tín hiệu kéo lên 3,3 V qua một điện trở 10 kΩ. Chai chạm cần gạt làm NO nối COM, đầu vào LOW là có bình. P06/P10 giữ chức năng cửa, P07 giữ đường điều khiển còi hiện có.
- Giao cắt có khe trắng là không nối; chấm đặc là mối nối. Số `.1`, `.2` là số terminal của đầu nối trên FP2.

## Dữ liệu và giới hạn của hình

`wire-schedule.csv` liệt kê 86 nhánh dây. Tất cả đầu dây mang tiền tố `FP2:` được đối chiếu với pad/net lấy từ PCB, gồm đúng thứ tự J12, JBUCKIN1, J5, JSTOP1, JPCF1 và các đầu nối tải/nút. Script còn kiểm tra các đoạn dây khác net không bị đặt trùng nhau trên cùng một đường.

Ảnh bơm, van, nút, công tắc, buck và màn hình là minh họa chung, không phải ảnh xác nhận mã sản phẩm thực tế. Các terminal của module và công tắc được trải theo chức năng để dễ đọc; đối chiếu chữ VCC/GND/SDA/SCL và COM/NO/LED trên thiết bị trước khi đấu. Nguồn màn Android theo đúng định mức adapter thực tế; hình không tự gán nguồn màn là 12 V. Nguồn AC, đầu nối quạt chưa xác nhận và chi tiết module đệm còi không được tự suy đoán trong bộ hình này.

Phần công tắc bình chỉ đo có/không có bình; không đo mức nước hoa hay phản hồi điện bơm/van. Đây là xác minh tài liệu theo PCB, chưa phải thử điện trên máy. Bộ hình không thay PCB/Gerber hoặc tự nạp firmware.

Nguồn đối chiếu trong repo: `output/gerber-fp2-20261213/FP2_3D_top.png`, `output/huong-dan-han-fp2/placement.json`, `.tmp/iot-hardware/pads.json` và firmware hiện có. `generate_wiring.py` tái tạo hình trong workspace này.
