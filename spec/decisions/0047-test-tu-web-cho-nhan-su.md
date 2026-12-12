# ADR-0047 — TEST từ web cho nhân sự vận hành và kho

Ngày: 11/12/2026. Người dùng yêu cầu thử máy từ phiếu nạp/bảo trì và chuyển chế độ; giữ xịt một lượt, lặp/đếm lượt, PRIME và chạy vô hạn ON liên tục không nghỉ. Đã đồng ý nạp firmware bổ sung một lần; các lần điều khiển/chỉnh thời gian sau qua web.

## Các thao tác

| Chức năng web | Hành vi |
| --- | --- |
| Xịt một lượt | Bơm + van đúng slot; thời gian slot nhận từ web, NULL dùng 100 ms trên bo |
| Thử qua nút | Đèn chờ; nhả/nhấn đúng nút để chạy một lượt như trên |
| Lặp xịt | Chỉnh riêng thời gian một lượt 1–3499 ms cho phiên REPEAT; để trống dùng thời gian slot. Nghỉ 500 ms; tự đếm lượt hoàn tất; có hạn thời gian hoặc đến STOP |
| PRIME | Bơm giữ ON liên tục 1–60000 ms; van mở suốt, không chia nhịp nghỉ |
| Chạy liên tục | Bơm giữ ON và van mở tới STOP, trong khi phiên điều khiển còn sống |
| Thử đèn | Đúng đèn, bơm/van tắt; tối đa 3000 ms |
| Dừng / xem trạng thái | STOP ưu tiên, trạng thái và bộ đếm tự cập nhật |

Không đưa ô lệnh tùy ý, SET ghi thời gian test vào flash, quét I2C/Wi-Fi hoặc bỏ khóa lỗi vào giao diện nhân viên. FLOW kiểu cũ giữ cho USB để tương thích, không dùng làm chạy ON liên tục trên web.

## Quyền và vòng đời

Cập nhật 12/12/2026: dùng `durationMs` tùy chọn của action REPEAT để chuyển thành `REPEAT n ms`, áp dụng riêng cho phiên hiện tại. USB nhận cùng cú pháp; `REPEAT n` vẫn dùng cấu hình slot/100 ms khi NULL. Đây là mở rộng tương thích: firmware cũ từ chối cú pháp có ms; cần nạp firmware bổ sung để dùng thời gian riêng. Giá trị này không ghi NVS hoặc đổi cấu hình bán hàng. Tổng thời gian lặp vẫn là `runForMs`, độc lập thời gian mỗi lượt.

- Thêm quyền machine.test cho Super Admin, Operations Staff, Inventory Staff. Quyền thử máy không cấp quyền quản trị cấu hình máy/chỉnh liều/thay khóa MQTT.
- Phiên có owner và ngữ cảnh MACHINE, REFILL hoặc MAINTENANCE; Inventory cần phiếu nạp đang mở của mình hoặc phiếu bảo trì được giao. Operations/Super Admin có thể mở phiên độc lập khi máy rảnh. Kiểm lại ngữ cảnh trước thao tác/gia hạn; Brand không được sử dụng.
- TEST là chế độ máy riêng, chặn đơn mới/thanh toán/xịt khách. Khóa cùng dòng máy với ORD/DSP khi bắt đầu; không ngắt đơn đang phục vụ. Không đóng phiếu hoặc đổi chế độ vòng qua TEST đang hoạt động.
- Phiên/lệnh có lưu DB, audit, một phiên còn hiệu lực/máy; không chỉ dựa vào tab trình duyệt. Trình duyệt gia hạn phiên ngắn; backend cấp keepalive có chữ ký cho ESP. Đóng tab/mất mạng hoặc STOP chỉ dừng tải và giữ TEST; TEST OFF hoặc Dừng và thoát TEST mới kết thúc. Mất quyền/ngữ cảnh thu hồi phiên; không tự tiếp tục tải sau reset.

## Firmware và bộ ngắt

Cập nhật 12/12/2026 theo yêu cầu vận hành: trong phiên TEST thực sự (`testMode=true`, USB hoặc web), cửa mở/đóng không chặn bắt đầu hoặc dừng thao tác thử. Áp dụng xịt lẻ, CYCLE, đèn, REPEAT, PRIME, FLOW và CONTINUOUS, cả lúc đang chạy. TEST USB/web tạm tắt còi; trạng thái cửa, quyền web và telemetry vẫn báo thật. Chỉ thoát TEST mới khôi phục cảnh báo cửa chưa được cấp quyền; hết lease dừng tải nhưng giữ TEST và tạm tắt còi. Ngoài TEST, giao dịch khách và DIAGNOSTIC vẫn yêu cầu cửa đóng; thoát TEST khi cửa còn mở thì backend giữ MAINTENANCE. Quyền mở cửa và phiên TEST là hai khái niệm riêng.

- Giữ cutoff 3500 ms cho lượt khách, xịt lẻ và từng nhịp lặp. Không tăng cutoff bán hàng để hỗ trợ PRIME.
- Chỉ phiên TEST có chữ ký thật được chạy ON liên tục. Có lease ngắn (tối đa 8 giây) được gia hạn bằng keepalive ký thật, đúng machine/session/sequence và chưa hết hạn. ISR vẫn trực tiếp hạ GPIO/OE khi lease hết hoặc vòng điều khiển treo; watchdog và lỗi driver vẫn cắt tải. Điều kiện cửa chỉ được bỏ trong phiên TEST theo cập nhật trên.
- Khi ON liên tục, firmware xử lý STOP/keepalive MQTT nhưng không ghi NVS/LittleFS. Chống replay bằng sequence trong RAM của phiên đã bắt tay; reset xóa phiên và không tự chạy lại. Khởi động chế độ bán hàng/lượt lẻ luôn đặt lại timer 3500 ms.
- Backend chờ phản hồi mỗi lệnh 5 giây, riêng TEST ON 15 giây (sửa ngày 12/12/2026). Bản `service-test-1` quét lịch sử chống phát lại trên flash trước khi trả lời TEST ON, nên phiên có thể bị hủy dù ESP đã vào TEST. Chờ lâu hơn không bật tải: TEST ON giữ bơm/van/đèn tắt, khung ký vẫn hết hạn sau 5 giây và lease 8 giây trên ESP không đổi. Từ `service-test-2`, lịch sử nằm trong RAM và chỉ đọc flash lúc khởi động.
- Phản hồi test gồm capability version, trạng thái tải, số lượt hoàn tất phần mềm và snapshot driver. Backend không điều khiển liên tục nếu chưa xác nhận firmware hỗ trợ; publish/ACK không được coi là đo được lượng nước hoa thực tế.
- Chưa deploy/flash/chạy tải trong quá trình triển khai mã. Phải kiểm thử phần mềm, biên dịch firmware và thử STOP/mất mạng/cửa mở trên bo thực sau khi người vận hành nạp bản mới.

Cập nhật tiếp 12/12/2026: TEST ON giữ mở tới khi chọn thoát trên web/app hoặc TEST OFF qua USB. STOP chỉ dừng tải. Lease vẫn chặn tải, ngăn phát lại lệnh và cấp quyền điều khiển ngắn, không còn là thời hạn chế độ TEST. Giữ owner/context và khóa bán hàng khi ACTIVE; gia hạn lại phiên hết lease phải xếp STOP trước mọi lệnh mới. Reset ESP vẫn tắt tải và xóa phiên RAM. Còi vẫn tạm tắt trong TEST kể cả khi điều khiển đang tạm dừng.
