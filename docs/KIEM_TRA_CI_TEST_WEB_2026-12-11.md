# Kiểm tra CI — MQTT monitor và TEST từ web

Ngày 11/12/2026, chạy tại workspace Windows. Đã rà `.github/workflows/ci.yml`, `firmware-valves.yml`, `kiosk-app.yml`. Chưa commit/push, nên đây là kết quả local theo workflow, không phải trạng thái GitHub Actions của một commit mới. Không deploy cloud, nạp ESP hoặc chạy tải thật.

| Kiểm tra | Kết quả |
| --- | --- |
| ESLint toàn repo | 0 lỗi; 21 cảnh báo có sẵn |
| TypeScript gốc, API, admin web, kiosk web | Đạt; kiểm lại các file sửa cuối |
| Prettier như checkout Linux CI | 742 file đạt khi chuẩn hóa CRLF thành LF trong bộ nhớ; không sửa hàng loạt file. Git Windows đang `core.autocrlf=true`, khác môi trường runner Linux |
| Unit | 495 test đạt / 38 file |
| Contract | 64 test đạt / 6 file |
| Integration toàn bộ | 777 đạt; 10 TODO trong 1 file được skip có sẵn |
| TEST session bổ sung | 14 test đạt sau khi thêm ca mất phạm vi, publish lỗi, khóa phiếu và phục hồi mode/phiếu bảo trì |
| E2E với MQTT broker thật trên localhost | 11 test đạt / 3 file; gồm thanh toán kiosk đúng slot, webhook trùng và lưu heartbeat/sự kiện |
| Admin web | Đã chạy toàn bộ 380 test. Ba lỗi ở modal chế độ và test validation đăng ký đã sửa; chạy lại 21 test liên quan đều đạt; các file còn lại đã đạt trong lần toàn bộ |
| Kiosk web | 70 test đạt / 10 file |
| Android kiosk | Dart format 38 file không đổi, analyzer không lỗi, 29 test đạt |
| OpenAPI | Hợp lệ; 1 cảnh báo component chưa dùng có sẵn |
| Firmware với config mẫu | Biên dịch đạt, 1.164.973 byte / 1.310.720 (88%) |
| Firmware với config riêng hiện có | Biên dịch đạt, 1.257.857 byte / 1.310.720 (95%); RAM 54.592 byte (16%) |
| C++ policy/driver | Kiểm tra cú pháp C++17 với `-Wall -Wextra -Werror -pedantic` đạt cho lease TEST, repeat, pump timing, door alarm, valve driver; các `static_assert` được kiểm tra khi biên dịch |
| `git diff --check` | Không lỗi whitespace |

Firmware local dùng toolchain ESP32 4.0.0 đang có trên máy. Workflow vẫn pin 3.3.12 và sẽ biên dịch lại đúng bản đó trên GitHub; chưa chạy runner Linux ở đây. Đã bổ sung test lease, thời gian slot và cửa vào workflow firmware. Thử cấp điện, xác nhận ON liên tục, STOP, mất mạng và cửa mở trên bo thật vẫn cần làm sau khi nạp.

Đã sửa lỗi modal tính lựa chọn rỗng cho người chỉ có quyền xem máy; giữ kiểm thử quyền MQTT; test đăng ký chờ đầy đủ kết quả validation bất đồng bộ. ESLint bỏ qua build/cache Flutter sinh tự động; Prettier bỏ qua hồ sơ xuất tự động trong `output/`.

Kiểm tra truy vết hiện còn 79 FR ưu tiên M chưa được script ghi nhận test, ngoài phạm vi tính năng này. Workflow đang để `ENFORCE_TRACEABILITY=false` và `ENFORCE_COVERAGE=false`, nên chúng là cảnh báo. Chưa tạo báo cáo coverage mới trong lần chạy này.

Broker tạm chỉ lắng nghe localhost, cùng PostgreSQL test, đã tắt sau khi kiểm tra. Hướng dẫn triển khai và dùng các thao tác: [TEST web và giám sát MQTT](HUONG_DAN_TEST_WEB_VA_GIAM_SAT_MQTT.md).
