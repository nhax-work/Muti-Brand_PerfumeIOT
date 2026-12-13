# Ảnh xuất từ Gerber ScentStation FP2

- Nguồn gia công: `AI gen/Outputs/RevC-USB20-HCT-FP2/ScentStation_RevC_USB20_FP2_Gerber.zip`.
- `FP2_Gerber_top.png`, `FP2_Gerber_bottom.png`: hiển thị lớp đồng, silk, biên và lỗ khoan từ bộ Gerber trên. Mặt dưới nhìn từ phía dưới.
- `FP2_Gerber_top.svg`, `FP2_Gerber_bottom.svg`: bản vector kèm lớp mask, dựng bằng Gerbonara.
- `*_copper.svg`: vector dùng cho ảnh PNG lớp đồng.
- Gerber ZIP gốc không thay đổi. Bản sao tạm cho viewer chuyển bốn lỗ dài G85 inline sang lệnh route tương đương để tương thích bộ đọc; không dùng bản sao đó thay bộ Gerber gia công.
- Vị trí linh kiện cho 3D lấy từ file KiCad FP2 đi kèm; Gerber không chứa model khối linh kiện.

## Bản 3D có linh kiện

- `FP2_3D_top.png`: ảnh gần vuông góc, 2400 × 2000 pixel.
- `FP2_3D_iso.png`: ảnh góc nghiêng, 2400 × 2000 pixel.
- `FP2_3D.html`: mở trực tiếp bằng Edge/Chrome để xoay bằng chuột và phóng to bằng con lăn. Tự chứa dữ liệu, không cần Internet. Bản xem được tối ưu cho mặt trên; ảnh mặt dưới dùng các file Gerber 2D riêng.
- Kích thước bo 136 × 166 mm, dày 1,6 mm; biên, lỗ khoan, đồng, mask và silk từ Gerber FP2. Vị trí/góc linh kiện từ `KiCad/scentstation-rev-c.kicad_pcb` của cùng bộ FP2; đối chiếu `BOM_PCBA_USB20_FP2.csv`.
- 124 linh kiện dùng model KiCad khớp đường dẫn tham chiếu trong file PCB. Bổ sung 21 model thay thế cho vị trí thiếu, cộng một cụm ESP32 DevKitC minh họa. Tám vị trí H1–H8 là lỗ bắt vít, không tự thêm vít.
- Không sửa PCB, sơ đồ hoặc Gerber gia công gốc. Không dùng ảnh AI để vẽ lại đường mạch hay linh kiện.

### Model thư viện thay thế đã được cho phép

| Vị trí | Model dùng để hiển thị | Khác biệt cần biết |
| --- | --- | --- |
| U1, U2 | KiCad SOIC-20W, bước chân 1,27 mm | Thân 7,5 × 12,8 mm, khác thân 5,3 × 12,6 mm của footprint gốc. Chỉ minh họa hình dáng IC 20 chân. |
| 18 đầu nối J12, J5, JBUCKIN1, JPUMP1–5, JVALVE1–5, JLIGHT1–5 | Phoenix Contact MSTBVA 2 chân, bước 5,08 mm, hướng đứng | Cùng loại đầu cắm đực, khác nhà sản xuất/hình vỏ KF2EDG. Không thêm phần giắc cái tháo rời. |
| F1 | Keystone 3568, đế cầu chì mini blade | Khác đế OEM bốn chân trong BOM; không xác nhận tương thích chân/kích thước. Chỉ hiển thị đế, chưa gắn lá cầu chì. |
| ESP32 trên JESPL1/JESPR1 | Adom ESP32-DevKitC v0.2.0, 38 chân | Model DevKitC thư viện, không khẳng định đúng nhà sản xuất bo thực tế. Khoảng cách hai hàng chân model 25,4 mm, socket FP2 25 mm; đặt đồng tâm, không bóp méo model. Độ cao lắp chỉ minh họa. |

Chi tiết từng vị trí trong `model-substitutions.json`. `pcb-placement.json` lưu vị trí **gốc**; không thay đường dẫn model trong PCB gốc. `missing-3d-models.json` liệt kê phần thiếu model chính xác của thiết kế, dù bản xem có model minh họa thay thế. Ảnh phục vụ trình bày, không dùng để kết luận độ vừa cơ khí hoặc chọn linh kiện thay thế điện.

### Nguồn model và dữ liệu

- KiCad packages3D, bản `b8b3cfdfad88ba66f21002b3de51dc6f7d55ba5a`: [kho model](https://github.com/KiCad/kicad-packages3D/tree/b8b3cfdfad88ba66f21002b3de51dc6f7d55ba5a). Từng URL tải và file trong `model-sources.json`. Giữ thông tin tác giả/giấy phép trong các file WRL; model KiCad dùng CC BY-SA với ngoại lệ thiết kế theo header từng file.
- [Adom ESP32-DevKitC](https://wiki.adom.inc/adom/esp32-devkitc/files/README.md), bản 0.2.0: tải model CAD `esp32-devkitc.glb` qua liên kết Download của thư viện. Đây là model thư viện dựng theo dữ liệu Espressif; các chi tiết đại diện do tác giả thư viện nêu trong README nguồn. Không tự tạo hình ESP32 trong lần dựng này.
- Dựng ảnh bằng Gerbonara (đọc Gerber), Three.js (đọc WRL/GLB và kết xuất WebGL), Edge headless (xuất PNG). Đây là bản kết xuất CAD từ dữ liệu, không phải ảnh chụp trực tiếp ứng dụng KiCad.
