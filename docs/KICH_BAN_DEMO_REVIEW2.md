# Kịch bản demo sau Review 2

Kịch bản trả lời các câu hội đồng hỏi ở Review 2: R2-7 (lượt cuối không đủ liều), R2-8 (trả tiền đúng
slot), R2-10 (thương hiệu không thấy slot của nhau), cửa mở ngoài phiếu (R2-2) và chuỗi chiết, tem niêm
phong (R2-4, R2-5). Theo ADR-0038 mục 9.

Các phần chạy nối nhau theo thứ tự dưới đây trên cùng một bộ dữ liệu mẫu, tổng khoảng 20 phút. Mọi bước đã
chạy thử ngày 2026-12-07 trên dữ liệu mẫu mới nạp.

---

## 0. Chuẩn bị

### 0.1. Dữ liệu và dịch vụ

Chạy một lần trước buổi demo. `db:reset` **xóa sạch** DB dev rồi nạp lại dữ liệu mẫu; bắt buộc nếu DB
còn dữ liệu trước ADR-0038. Seed nạp sẵn hợp đồng khung v2.1 (ADR-0051).

```powershell
docker compose up -d
npm run db:reset
```

Mở 4 cửa sổ terminal ở thư mục gốc, mỗi cửa sổ một lệnh, để chạy suốt buổi:

| Cửa sổ | Lệnh | Ghi chú |
|---|---|---|
| 1 | `npm run api:dev` | API ở `http://localhost:3000` |
| 2 | `npm run admin:dev` | Web quản trị ở `http://localhost:5173` |
| 3 | `npm run kiosk:dev` | Kiosk ở `http://localhost:5174/?serial=M001` |
| 4 | `npm run sim` | Máy M001 giả lập, **không tự bấm nút**: bấm bằng `npm run sim:press <slot>` |

Cửa sổ thứ 5 dùng để gõ các lệnh `pay:mock`, `sim:press`, `sim:telemetry` trong lúc demo.

Không chạy `npm run sim` cùng lúc với ESP32 thật mang serial M001.

### 0.2. Tài khoản mẫu

Mật khẩu chung lấy từ `SEED_DEFAULT_PASSWORD` trong `.env`.

| Email | Vai trò |
|---|---|
| `admin@scentstation.local` | Platform Super Admin |
| `ops@scentstation.local` | Operations Staff |
| `inventory@scentstation.local` | Inventory Staff |
| `admin@maison-aurore.local` | Brand Admin của Maison Aurore |
| `admin@huong-viet.local` | Brand Admin của Nhà Hương Việt |

Nên mở mỗi tài khoản trong một cửa sổ trình duyệt riêng (hoặc một profile riêng) để đổi vai nhanh.

### 0.3. Máy M001 trong dữ liệu mẫu

Mỗi lượt xịt 0,12 ml.

| Slot | Thương hiệu | Sản phẩm |
|---|---|---|
| 1 | Maison Aurore | Aurore Matinale |
| 2 | Maison Aurore | Aurore Nocturne |
| 3 | Nhà Hương Việt | Hương Sen Đồng Tháp |
| 4 | Nhà Hương Việt | Hương Quế Trà Bồng |
| 5 | Nhà Hương Việt | Trầm Hương Khánh Hòa |

Kho có sẵn lô `LOT-HV-2026-01` của Nhà Hương Việt (Hương Sen Đồng Tháp, giấy tờ đã duyệt) với 2 chai gốc
50 ml chưa chiết, dùng cho phần 3.

---

## 1. R2-8: Tiền trả cho slot nào thì slot đó xịt (khoảng 4 phút)

**Ý cần chứng minh:** đơn gắn với slot ngay lúc khách chọn; máy chỉ sáng đèn và chỉ chạy bơm của đúng slot
đó; bấm nhầm nút khác thì máy bỏ qua; khi máy đang chờ khách bấm thì không nhận đơn mới, nên không có
chuyện hai khách trả tiền cho hai slot cùng lúc rồi bị nhầm.

1. Trên kiosk, chọn **Aurore Matinale (slot 1)**. Trang chi tiết ghi nút số 1 sẽ sáng. Bấm mua.
2. Màn mã QR hiện số tiền, mã thanh toán `ORD-…` và điều khoản "bấm nút số 1 trong 60 giây". Giả lập khách
   quét và trả tiền:

   ```powershell
   npm run pay:mock -- ORD-xxxxxxxx-xxxxxx
   ```

3. Kiosk chuyển sang "Mời bấm nút số 1" kèm đồng hồ đếm ngược. Cửa sổ `npm run sim` in `đèn nút slot 1 sáng`.
4. **Máy đang chờ bấm, khách khác thử mua:** mở thêm một cửa sổ ẩn danh tới
   `http://localhost:5174/?serial=M001`, chọn **Hương Quế Trà Bồng (slot 4)** và bấm mua. Kiosk báo "Máy đang
   phục vụ khách khác", không tạo đơn, không hiện mã QR. Đóng cửa sổ ẩn danh.
5. **Bấm nhầm nút:**

   ```powershell
   npm run sim:press 4
   ```

   Cửa sổ sim in `khách bấm nhầm nút slot 4 → bỏ qua, đèn slot 1 vẫn sáng`. Kiosk vẫn đếm ngược.
6. Bấm đúng nút:

   ```powershell
   npm run sim:press 1
   ```

   Sim in `bơm chạy`, `RESULT OK`; kiosk báo xịt thành công.
7. Đăng nhập `admin@scentstation.local` → **Đơn hàng**: đơn vừa rồi ở slot 1, trạng thái đã xịt, doanh thu
   thuộc Maison Aurore. Mở **Lệnh xịt**: lệnh gửi cho slot 1, đủ ba mốc nhận lệnh, khách bấm nút, kết quả.

**Nói thêm nếu được hỏi:**

- Khách không bấm trong 60 giây thì đơn chuyển "bỏ lượt", không hoàn tiền; điều khoản đã hiện trên màn QR
  trước khi trả tiền.
- Số tiền cổng thanh toán báo về phải khớp đơn. Thử: `npm run pay:mock -- ORD-… --amount 1000` thì đơn không
  chuyển đã thanh toán.

---

## 2. R2-7: Lượt cuối không đủ liều (khoảng 3 phút)

**Ý cần chứng minh:** máy không có cân, lượng còn lại là ước tính = dung tích ban đầu − số lượt thành công ×
liều. Còn dưới một liều thì slot tự ngừng bán, nên không có lượt nào bị xịt thiếu. Phần dư nằm trong chai,
theo chai về kho, không bán (hợp đồng Điều 13 khoản 5).

1. Đăng nhập `inventory@scentstation.local` → **Khai báo & Tồn kho** → tab **Quản lý chai**. Tìm chai đang
   lắp ở slot 3 của M001 → **Điều chỉnh tồn kho**.
2. **Số lượng thực tế mới (ml)** = `0.18` (một lượt rưỡi), lý do "Demo lượt cuối". Xác nhận, nhập lại mật
   khẩu. Giải thích: trong thực tế đây là lúc chai gần cạn.
3. Trên kiosk, mua **Hương Sen Đồng Tháp (slot 3)**, trả tiền bằng `pay:mock`, rồi bấm nút:

   ```powershell
   npm run sim:press 3
   ```

   Lượt này đủ liều nên xịt bình thường.
4. Ngay sau đó:
   - Kiosk về màn chính, slot 3 không mua được nữa.
   - Web, tab **Quản lý chai**: chai slot 3 còn 0,06 ml, trạng thái hết hàng.
   - **Cảnh báo** (Super Admin, Operations Staff, Brand Admin Hương Việt): "Slot 3 đã hết nước hoa", mức
     cao.
5. Phần dư 0,06 ml: khi nạp chai mới ở phần 3, chai này tự tháo về kho cùng phần dư; sau đó trả thương hiệu
   hoặc thanh lý theo quy trình, không bán.

---

## 3. R2-4, R2-5: Chiết, tem niêm phong, lắp chai và chuỗi ml (khoảng 7 phút)

**Ý cần chứng minh:** kho không lắp chai gốc của thương hiệu lên máy. Kho chụp ảnh chai gốc còn niêm phong,
mở và rót hết sang chai của nền tảng, dán tem có mã. Lúc lắp phải gõ đúng mã tem. Thương hiệu xem được từng
phiếu chiết và lượng ml từ lúc khai báo tới lúc xịt.

### 3.1. Chiết và in tem (Inventory Staff)

1. `inventory@scentstation.local` → **Khai báo & Tồn kho** → tab **Chiết chai** → **Tạo phiếu chiết**.
2. **Lô hàng:** `LOT-HV-2026-01`. **Số chai gốc mở ra:** 2 (100 ml). **Chai nền tảng rót ra:** một dòng
   `99`. **Ảnh chai gốc còn niêm phong:** chọn một ảnh bất kỳ. Lưu.
3. Phiếu hiện "Vào 100 ml → ra 99 ml, hao hụt 1 ml (1%)". Không cần ghi chú vì chưa quá 2%.
   - Nếu muốn cho thấy giới hạn: thử ghi `97` (hao hụt 3%) mà để trống ghi chú, hệ thống từ chối và đòi lý
     do. Sau đó sửa lại `99`.
4. Trang in tem mở ra: mỗi chai nền tảng một tem có mã dạng `XXXXX-XXXXX`, mã chai, sản phẩm, dung tích, hạn
   dùng. Ghi lại mã tem (in ra hoặc chép).
5. Tab **Quản lý chai**: hai chai gốc chuyển "đã chiết", có thêm một chai nền tảng 99 ml mang mã tem.

### 3.2. Lắp chai, nhập mã tem (Inventory Staff)

1. Tab **Phiếu nạp nước hoa** → **Mở phiếu nạp**: máy M001, slot 3. Máy dừng bán trong lúc mở phiếu.
2. **Hoàn tất nạp**:
   - **Chai mới:** danh sách chỉ có chai nền tảng, không có chai gốc. Chọn chai 99 ml vừa chiết.
   - **Mã tem trên nắp chai:** cố tình gõ sai, ví dụ `AAAAA-AAAAA` → hệ thống báo "Mã tem không khớp chai đã
     chọn — không lắp chai này".
   - Gõ đúng mã tem, tích **Tem còn nguyên vẹn, không có chữ VOID** và
     **Đã hoàn tất kiểm tra an toàn theo checklist** → xác nhận.
3. Danh sách phiếu nạp hiện nhãn **Cùng người chiết và lắp** vì cùng một tài khoản đã chiết và lắp. Giải
   thích: không cấm, nhưng các phiếu này được ưu tiên khi kiểm tra ngẫu nhiên hằng tháng.
4. Chai hết ở slot 3 (phần 2) đã tự về kho cùng phần dư.
5. **Bật lại slot:** đăng nhập `ops@scentstation.local` → **Quản lý máy** → M001 → thẻ slot 3 → **Bật slot**. Kiosk
   bán lại Hương Sen Đồng Tháp. Xem "Điểm còn mở" ở cuối file.

### 3.3. Thương hiệu xem chuỗi ml (Brand Admin Hương Việt)

1. `admin@huong-viet.local` → **Khai báo & Tồn kho** → tab **Lô hàng & Giấy tờ**, lô `LOT-HV-2026-01`, cột
   **Dung tích**: nhập kho, đã chiết (kèm hao hụt), đã xịt ước tính.
2. Tab **Chiết chai**: thấy phiếu vừa tạo (số chai gốc, ml vào, ml ra, hao hụt, ảnh, người chiết, thời
   điểm). Không thấy mã tem và không có nút tạo phiếu.
3. Tab **Quản lý chai**: chai nền tảng ghi lô gốc, mã chai `…-P…` và đang lắp ở slot 3; hai chai gốc ở trạng thái đã chiết.

### 3.4. Chuỗi đầy đủ từ lúc khai báo (nếu còn thời gian)

Thay cho lô có sẵn ở 3.1, đi từ đầu cho lô mới:

1. `admin@huong-viet.local` → tab **Khai báo gửi hàng** → **Khai báo gửi hàng mới**: Hương Sen Đồng Tháp,
   SL khai báo 2, ngày gửi, ảnh lô hàng trước khi đóng gói và ảnh kiện hàng đã đóng gói.
2. `inventory@scentstation.local` → **Tiếp nhận & Đối soát**: SL thực nhận 2, dung tích trên nhãn 50 ml, số
   hiệu lô mới (ví dụ `LOT-HV-DEMO`), hạn dùng. Ghi dung tích khác 50 thì hệ thống đòi ghi chú sai lệch.
3. `admin@huong-viet.local` → tab **Lô hàng & Giấy tờ** → **Nộp giấy tờ chính hãng** cho lô mới.
4. `admin@scentstation.local` → **Duyệt chính hãng**.
5. Làm tiếp 3.1 tới 3.3 với lô mới. Cột **Dung tích** lúc này có cả dòng "Khai báo".

---

## 4. R2-10: Thương hiệu không thấy slot của nhau (khoảng 3 phút)

**Ý cần chứng minh:** hai thương hiệu dùng chung máy M001 nhưng mỗi bên chỉ thấy slot, đơn, chai và lô của
mình. Slot của bên kia chỉ hiện là "không khả dụng", không có tên thương hiệu hay sản phẩm.

1. `admin@maison-aurore.local` → **Slot của tôi**: chỉ có slot 1, 2. Sơ đồ máy M001 hiện slot 3, 4, 5 là
   ô xám không tên.
2. **Đơn hàng**: chỉ có đơn slot 1 (phần 1), không có đơn slot 3 (phần 2).
3. **Khai báo & Tồn kho** → **Lô hàng & Giấy tờ**: chỉ có lô `LOT-MA-2026-01`. Tab **Chiết chai** không có
   phiếu của Hương Việt.
4. **Báo cáo**: chỉ có tab **Xếp hạng sản phẩm**, chỉ có sản phẩm Maison Aurore. Không có tab doanh thu bán
   gói hay thời gian chạy theo máy.
5. Đổi sang `admin@huong-viet.local` và làm lại: thấy slot 3, 4, 5, đơn slot 3, lô và phiếu chiết của mình;
   không thấy gì của Maison Aurore.

**Nếu hội đồng hỏi "gõ thẳng đường dẫn thì sao":** API kiểm phạm vi ở máy chủ, không dựa vào giao diện.
Maison Aurore gọi thẳng đơn, chai hay phiếu chiết của Hương Việt thì bị từ chối "Tài nguyên ngoài phạm vi
slot của thương hiệu" (đã thử ngày 2026-12-07).

---

## 5. R2-2: Cửa mở ngoài phiếu (khoảng 2 phút)

Máy thật chưa lắp công tắc cửa, nên dùng lệnh gửi số đo cảm biến thay cho máy. Lệnh gửi một bản tin
telemetry đúng định dạng máy thật gửi.

1. `ops@scentstation.local` mở trang **Cảnh báo**.
2. Gửi cửa đóng rồi cửa mở:

   ```powershell
   npm run sim:telemetry -- --door closed
   npm run sim:telemetry -- --door open
   ```

3. Trong vài giây có cảnh báo **"Cửa máy bị mở ngoài phiếu nạp và bảo trì"**, mức cao. Gửi `--door open` lần
   nữa: không có cảnh báo thứ hai vì vẫn là lần mở đó.
4. Đóng cửa: `npm run sim:telemetry -- --door closed`. **Nhớ đóng**: để cửa mở quá 5 phút thì có thêm cảnh
   báo cửa mở quá lâu.
5. **Mở cửa có lý do:** `inventory@scentstation.local` mở phiếu nạp cho một slot của M001, rồi gửi lại
   `--door open`. Không có cảnh báo, vì đang có phiếu nạp. Gửi `--door closed`, rồi **Hủy phiếu** nạp (lý do "demo").

**Tự tạo phiếu bảo trì khi cơ cấu xịt lỗi (R2-11, nếu còn thời gian):**

```powershell
npm run sim:telemetry -- --door closed --fault 2
```

Có cảnh báo lỗi cơ cấu slot 2 mức cao, và trang **Phiếu bảo trì** có ngay một phiếu ưu tiên cao gắn với cảnh
báo đó. Cảnh báo cửa mở thì không tự tạo phiếu.

---

## 6. Phần ngắn khác (nếu hội đồng hỏi)

- **Báo cáo thời gian chạy (R2-1):** `admin@scentstation.local` → **Báo cáo** → **Thời gian chạy theo máy**
  → **Xuất CSV**, mở bằng Excel thấy đúng tiếng Việt. Sơ đồ luồng báo cáo ở
  [srs-report-flow.drawio](srs-report-flow.drawio).
- **Phiếu bảo hành (R2-11):** **Phiếu bảo trì** → tạo phiếu, hạng mục "Bảo hành", bắt buộc nhập nhà cung cấp.
- **Bảo quản theo nhiệt độ (R2-9):** hợp đồng Điều 15 khoản 1, nhân viên kiểm lúc khảo sát và ở bước
  checklist. Máy không đo nhiệt độ.
- **Biết máy đã xịt (R2-6):** ba mốc nhận lệnh, khách bấm, kết quả ở trang **Lệnh xịt**; không có cảm biến
  tia xịt; khiếu nại đi qua phiếu khiếu nại và hình camera.

---

## 7. Khi có sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| `pay:mock` báo không có payment mang mã đó | Gõ lại đúng mã trên màn QR. `pay:mock` đọc `DATABASE_URL` trong `.env`, phải cùng DB với API |
| Kiosk đứng ở "Đang gửi lệnh" | Cửa sổ `npm run sim` không chạy hoặc mất kết nối broker. Chạy lại `npm run sim` |
| Kiosk báo máy bận dù không ai mua | Còn đơn chờ bấm: bấm đúng nút bằng `sim:press`, hoặc chờ hết 60 giây cho đơn bỏ lượt |
| Slot vẫn không bán sau khi nạp | Bật slot ở **Quản lý máy** → M001 (bước 3.2.5) |
| Không còn chai gốc để chiết | Chạy lại `npm run db:reset`, hoặc làm theo 3.4 để có lô mới |
| Muốn chạy lại từ đầu | Tắt API, chạy `npm run db:reset`, mở lại API |

---

## Điểm còn mở (chưa sửa, cần quyết)

- **Slot hết hàng không tự bán lại sau khi nạp.** Hết liều thì slot chuyển `UNAVAILABLE`; phiếu nạp lắp chai
  mới nhưng không chuyển slot về `AVAILABLE`, nên phải bật tay (bước 3.2.5). FR-MCH-16 nói hệ thống tự chuyển
  khi đủ điều kiện "và slot không bị tắt thủ công". Hiện `UNAVAILABLE` dùng chung cho cả "hết hàng" lẫn "bị
  tắt tay", nên tự bật lại có thể mở bán một slot nhân viên cố ý tắt. Muốn sửa cần phân biệt hai lý do.
- **Cảnh báo cửa mở ngoài phiếu vẫn hiện trong danh sách cảnh báo của Brand Admin** có slot trên máy đó
  (cảnh báo mức máy). Thương hiệu không nhận thông báo, đúng FR-ALR-18 AC4. Nếu "nội bộ" nghĩa là ẩn cả khỏi
  danh sách thì cần lọc thêm ở danh sách cảnh báo.
