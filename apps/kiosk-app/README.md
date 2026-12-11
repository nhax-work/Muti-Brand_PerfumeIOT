# Ứng dụng kiosk ScentStation (Android)

Ứng dụng Flutter chạy trên màn hình Android gắn ở máy (Android 12, 1280×800, đặt ngang) — ADR-0033.
Hành vi từng màn chép từ bản web `apps/kiosk`; bản web là bản tham chiếu tới khi bản này qua nghiệm thu
trên máy thật.

## Nguồn dữ liệu — không sửa tay

| File | Sinh từ | Lệnh (chạy ở gốc repo) |
|---|---|---|
| `assets/i18n/vi.json`, `en.json` | `packages/i18n` | `npm run kiosk-app:i18n` |
| `lib/generated/constraints.g.dart` | `spec/constraints.md` | `npm run spec:generate` |

Model API trong `lib/core/api/models.dart` viết tay theo `spec/contracts/openapi.yaml` (chỉ các endpoint
`/kiosk/*`). Chuỗi hướng người dùng chỉ lấy qua `context.t('kiosk.xxx')` — thêm khóa ở `packages/i18n`
(cả `vi` lẫn `en`) rồi chạy lại lệnh sinh.

## Cấu trúc

```
lib/
  main.dart              khởi động: khóa ngang, màn luôn sáng, ẩn thanh hệ thống
  core/                  cấu hình máy, i18n, client API, định dạng giá, ghi nhớ đơn chờ
  flow/                  trạng thái: phiên, danh mục, vòng đời đơn (order_flow), phaseOf
  ui/shell.dart          header, tự về màn chờ, màn tạm ngưng, lối vào cài đặt ẩn
  ui/screens/            màn chờ, danh mục, chi tiết, QR, nhận lượt xịt, nhấn nút, cài đặt
test/                    test đặt tên test_FR_<MODULE>_<số>_... (scripts/check-traceability.mjs quét)
```

## Chạy khi phát triển

```bash
flutter pub get
flutter test
# Máy Android cắm USB (đã bật Gỡ lỗi USB), API dev chạy ở máy tính cùng mạng:
flutter run --dart-define=KIOSK_API_BASE_URL=http://<IP máy dev>:3000/api/v1 \
            --dart-define=KIOSK_MACHINE_SERIAL=M001
```

Bản debug in lệnh `npm run pay:mock -- <mã đơn>` ở góc màn QR để giả lập thanh toán.

## Cài đặt trên máy thật

1. **Cấu hình máy:** lần đầu mở app sẽ vào thẳng màn cài đặt (số serial, địa chỉ API, kênh hỗ trợ,
   trang khiếu nại). Muốn sửa sau này: giữ logo trên header 5 giây. Bản phát hành nên build với
   `--dart-define=KIOSK_SETTINGS_PIN=<mã>` để màn cài đặt hỏi PIN.
2. **Bản phát hành:** `flutter build apk --release --dart-define=KIOSK_API_BASE_URL=https://...`.
   Bản phát hành chỉ gọi được HTTPS (NFR-SEC-01).
3. **Màn hình chính:** Cài đặt → Ứng dụng → Ứng dụng mặc định → Ứng dụng màn hình chính → chọn
   *ScentStation Kiosk*. Bật máy là vào kiosk, nút Home cũng quay về kiosk.
4. **Giờ hệ thống:** bật *Ngày và giờ tự động* — đồng hồ đếm ngược trừ theo giờ của máy.
5. **Khóa hẳn máy (Lock Task Mode):** đặt app làm chủ thiết bị, trên máy chưa đăng nhập tài khoản nào:
   ```bash
   adb shell dpm set-device-owner vn.scentstation.scentstation_kiosk/.KioskAdminReceiver
   ```
   Từ đó mỗi lần lên màn hình app tự khóa: khách không kéo được thanh thông báo, không dùng được
   Home/đa nhiệm/menu nguồn và không mở được app khác. Vuốt từ mép vẫn có thể làm thanh lóe lên nhưng
   không bấm được gì (giới hạn của Android). Mở khóa ở màn cài đặt (sau PIN):
   - **Tạm mở khóa** — có hiệu lực tới khi rời app rồi quay lại kiosk thì tự khóa lại.
   - **Gỡ quyền chủ thiết bị** — tắt hẳn; muốn khóa lại phải chạy lại lệnh trên. Phải gỡ trước khi
     gỡ cài đặt app, nếu không chỉ còn cách khôi phục cài đặt gốc.

## Còn thiếu so với bản web

- Hình ba bước ở màn nhấn nút đang là icon tạm (`_stepIcons` trong `press_screen.dart`).
