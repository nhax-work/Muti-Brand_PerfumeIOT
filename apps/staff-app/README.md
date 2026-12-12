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

## Thử thiết bị (TEST)

- Vận hành: **Máy & Slot → chọn máy → TEST thiết bị**, hoặc **Đổi chế độ → Thử thiết bị**.
- Bảo trì: mở phiếu đang xử lý hoặc kiểm tra sau bảo trì → **TEST thiết bị**.
- Kho: phiếu nạp đang mở → **TEST thiết bị**; chỉ điều khiển slot của phiếu theo quyền backend.

Bảng TEST dùng cùng theme, thẻ và nhãn trạng thái với giao diện mới. Có xịt một lượt, thử từ nút nhấn,
đèn, REPEAT và bộ đếm, PRIME liên tục, chạy đến Dừng. Thanh Dừng nằm cố định dưới màn hình.
Rời màn hình ngoài ý muốn hoặc chuyển app chỉ yêu cầu STOP tải, ngừng gia hạn và giữ TEST; không tự chạy lại. Quay lại có nút Tiếp tục điều khiển TEST. Nút Dừng và thoát TEST mới kết thúc phiên.
Xem [hướng dẫn chi tiết](../../docs/CAP_NHAT_DIA_DIEM_MAY_VA_BAO_TRI_APP.md).
