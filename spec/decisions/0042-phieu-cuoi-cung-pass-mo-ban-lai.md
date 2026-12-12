# ADR-0042 — Phiếu chưa xong cuối cùng đạt PASS thì máy tự mở bán lại

**Ngày:** 2026-12-11 · **Trạng thái:** đã chọn phương án 2026-12-11, chờ TV1 xác nhận · **Người quyết:** TV1

> ADR-0050 (2026-12-12) thay phần "máy vào bảo trì bằng nút hay bị ép bảo trì thì Operations Staff tự chuyển về
> `NORMAL`": hệ thống tự tạo phiếu cho lần bảo trì đó, nên máy tự mở bán theo quy tắc dưới đây.

## Bối cảnh

ADR-0037 mục 1.1 và FR-MNT-12 AC4 chốt: checklist `PASS` chỉ tự đưa máy về `NORMAL` khi
`machines.maintenance_ticket_id` là **chính phiếu đó** và máy không còn phiếu nào chưa xong. Phiếu khác đạt
`PASS` không tự mở bán.

Khi chạy với máy thật phát sinh tình huống sau. Nhân viên mở phiếu A tại máy, máy vào `MAINTENANCE`. Trong lúc
bảo trì, hệ thống tự tạo thêm phiếu B, C (FR-ALR-13): bơm của vài slot báo lỗi khi thử, máy mất kết nối khi
khởi động lại. Nhân viên làm xong phiếu A và checklist đạt `PASS`, nhưng máy không về `NORMAL` vì còn B, C chưa
xong. Màn hình không nói lý do.

Nhân viên xử lý tiếp B, C và cả hai đều `PASS`, nhưng máy vẫn không tự về `NORMAL`, vì B, C không phải phiếu đã
đưa máy vào bảo trì. Nhân viên phải tự vào trang máy để chuyển chế độ. Không ai biết bước này, nên máy và web
đứng ở "đang bảo trì" dù mọi phiếu đã đạt.

## Phương án đã cân nhắc

1. **Giữ quy tắc, chỉ hiện lý do trên giao diện.** Loại: người dùng biết vì sao máy dừng, nhưng vẫn phải chuyển
   tay sau khi phiếu cuối cùng đạt.
2. **Mọi phiếu `PASS` đều được mở bán nếu không còn phiếu chưa xong.** Loại: máy vào bảo trì bằng nút hay bị ép
   bảo trì (FR-MNT-17) cũng sẽ tự mở bán, trái ý của ADR-0037: người vận hành đã tự dừng máy thì phải tự mở.
3. **Phiếu `PASS` cuối cùng được mở bán, nếu phiếu đã đưa máy vào bảo trì đã `PASS` (chọn).** Máy vào bảo trì
   nhờ một phiếu thì phiếu đó vẫn là điều kiện. Chỉ bỏ yêu cầu phiếu đó phải là phiếu cuối cùng.

## Quyết định

Khi một phiếu đạt `PASS`, máy tự về `NORMAL` trong cùng transaction nếu đủ cả bốn điều kiện:

- `machines.maintenance_ticket_id` khác NULL, tức máy vào bảo trì nhờ một phiếu (không phải nút đổi chế độ hay
  ép bảo trì).
- Phiếu đó đã `PASS`. Đó có thể là chính phiếu vừa `PASS`, hoặc đã `PASS` từ trước.
- Máy đang `MAINTENANCE` hoặc `DRAINING`.
- Máy không còn phiếu nào chưa xong (chưa đóng và chưa `PASS`).

Các quy tắc còn lại của ADR-0037 giữ nguyên. Máy vào bảo trì bằng nút hay bị ép bảo trì thì Operations Staff
vẫn tự chuyển về `NORMAL`. Đổi chế độ bằng nút vẫn gán `maintenance_ticket_id` về NULL. Chặn về `NORMAL` khi còn
phiếu chưa xong hoặc thiếu `PASS` sau lần vào `MAINTENANCE` gần nhất (mục 1.3) không đổi.

## Hệ quả

- Thay câu "Checklist `PASS` chỉ tự đưa máy về `NORMAL` khi `maintenance_ticket_id` là chính phiếu đó…" của
  ADR-0037 mục 1.1.
- Viết lại FR-MNT-12 AC4; câu FR giữ nguyên. Thống kê không đổi.
- Không đổi contract: không migration, không đổi `schema.sql`, `openapi.yaml`, mã lỗi hay ngưỡng.
- Máy đang kẹt vì dữ liệu cũ sẽ tự về `NORMAL` khi phiếu chưa xong cuối cùng của nó đạt `PASS`.

**Ngoài phạm vi:** hiện lý do máy chưa mở bán trên giao diện; hủy hay đóng phiếu tự tạo không còn đúng.
