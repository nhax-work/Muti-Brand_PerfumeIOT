# ScentStation — app nhân viên

Ứng dụng Flutter cho nhân viên vận hành (cảnh báo, phiếu bảo trì, máy) và nhân viên kho (việc nạp, yêu
cầu bổ sung, lô hàng, kho chai).

## Chạy thử

```bash
flutter run --dart-define=STAFF_API_BASE_URL=http://<IP máy dev>:3000/api/v1
```

Bỏ `--dart-define` thì máy ảo Android gọi `10.0.2.2:3000`, các nền tảng khác gọi `localhost:3000`.

## Xuất bản cài lên điện thoại

```bash
flutter build apk --release
adb install -r --user 0 build/app/outputs/flutter-apk/app-release.apk
```

Bản release gọi máy chủ đã deploy (`lib/core/config.dart`). Địa chỉ máy chủ chốt lúc build, trong app không
có chỗ xem hay sửa.

## Giao diện

Theo web quản trị (`docs/QUY_TAC_GIAO_DIEN.md` mục 2.1 và 2.4):

- Màu, cỡ chữ, bo góc: `lib/core/theme/app_theme.dart`. Màn hình không tự viết mã màu.
- Thẻ, chip lọc, khung nhắc, trạng thái tải/rỗng/lỗi: `lib/core/widgets/common.dart`.
- Màu trạng thái: `lib/core/widgets/status_badge.dart`. Nhãn tiếng Việt: `lib/core/utils/formatters.dart`.
- Không hiện mã FR/ADR, mã trạng thái tiếng Anh, địa chỉ máy chủ hay mã lỗi.
