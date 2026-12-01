# Giọng nói kiosk

File MP3 thu sẵn, phát qua loa màn hình Android (`lib/core/kiosk_audio.dart`). Mỗi ngôn ngữ một thư
mục, tên file giống nhau. App phát theo ngôn ngữ khách đang chọn; thiếu file thì bỏ qua câu đó.

Không đọc số nút hay số giây: số nút đã hiện trên màn, thời hạn bấm nút lấy từ `spec/constraints.md` và
có thể đổi.

| File | Phát lúc | vi | en |
|---|---|---|---|
| `paid.mp3` | Vừa nhận thanh toán | Thanh toán thành công. | Payment successful. |
| `guide_1.mp3` | Đèn nút sáng, sau âm báo — bước 1 | Đưa cổ tay cách vòi xịt khoảng mười đến mười lăm xăng-ti-mét. | Hold your wrist about ten to fifteen centimeters from the nozzle. |
| `guide_2.mp3` | Bước 2 | Nhấn nút đang sáng đèn trên máy. | Press the lit button on the machine. |
| `guide_3.mp3` | Bước 3 | Giữ yên tay khoảng hai đến ba giây. | Hold still for two to three seconds. |
| `thanks.mp3` | Đã xịt xong | Cảm ơn bạn đã sử dụng ScentStation. Chúc bạn một ngày tràn đầy hương thơm! | Thank you for using ScentStation. Enjoy your fragrance! |

`paid` phải ngắn (khoảng 1–1,5 giây): máy thường chỉ chuẩn bị 1–2 giây rồi sáng đèn, và chuỗi kế tiếp
chờ câu đang đọc xong mới phát nên câu dài sẽ làm trễ âm báo đèn sáng.

Ba câu hướng dẫn phát liền nhau một lần, hình bước tương ứng trên màn sáng theo câu đang đọc. Thu lại:
MP3 44.1 kHz, cắt khoảng lặng hai đầu, các file to đều nhau, cùng một giọng cho cả hai ngôn ngữ.
