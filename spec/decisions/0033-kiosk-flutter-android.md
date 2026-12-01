# ADR-0033 — Kiosk chuyển sang ứng dụng Flutter chạy trên màn hình Android

**Ngày:** 2026-11-26 · **Trạng thái:** đề xuất · **Người quyết:** nhóm

## Bối cảnh

ADR-0003 chốt kiosk là ứng dụng React (`apps/kiosk`) chạy trong trình duyệt ở chế độ kiosk. Nhóm đã
quyết định thêm ứng dụng di động: `apps/staff-app` (Flutter) cho nhân sự kho và vận hành, và kiosk cũng
chuyển sang ứng dụng cài trên màn hình Android gắn ở máy.

Dữ kiện về thiết bị: màn hình Android 12, 1280×800, đặt ngang, ngôn ngữ hệ thống tiếng Việt.

Ba yêu cầu không đổi khi đổi nền tảng:

- Kiosk chỉ đọc trạng thái máy chủ trả, không tự suy nghiệp vụ (QT5, ADR-0003); hành vi từng màn phải
  khớp bản web đã nghiệm thu (FR-ORD-01..40, FR-IOT-13, NFR-USA-02..07).
- Chuỗi hướng người dùng chỉ lấy từ `packages/i18n`, đủ `vi` và `en`, đổi ngôn ngữ ngay (NFR-USA-07).
- Ngưỡng số chỉ lấy từ `spec/constraints.md` (spec/PROJECT.md Mục 3).

## Phương án đã cân nhắc

1. **Giữ kiosk web, mở bằng Chrome ở chế độ kiosk trên Android** — rẻ nhất, nhưng không khóa được máy
   (thanh điều hướng, nút Home, thông báo hệ thống), không tự mở lại khi khởi động, phụ thuộc phiên
   bản Chrome cài trên máy.
2. **Bọc kiosk web trong WebView** — khóa được máy, nhưng vẫn là hai tầng (Android + web), lỗi khó dò,
   và nhóm đã chọn Flutter cho `staff-app` nên WebView là công nghệ thứ ba phải duy trì.
3. **Viết lại kiosk bằng Flutter** — cùng công nghệ với `staff-app`, khóa máy bằng Lock Task Mode, chạy
   làm launcher, font và tài nguyên đóng gói sẵn không phụ thuộc mạng.

## Quyết định

Chọn **phương án 3**, ứng dụng riêng ở `apps/kiosk-app/` (không gộp vào `staff-app`: kiosk không đăng
nhập, nhận diện máy bằng số serial, chạy toàn màn hình và khóa máy).

1. **API:** chỉ gọi các endpoint `/kiosk/*` (`security: []`), model Dart viết tay theo
   `spec/contracts/openapi.yaml`. Không đổi contract.
2. **i18n:** `scripts/gen-kiosk-app-i18n.ts` sinh `apps/kiosk-app/assets/i18n/{vi,en}.json` từ
   `packages/i18n` (toàn bộ catalog, vì lỗi máy chủ trả `messageKey` ở mọi vùng). Không viết chuỗi
   thẳng trong widget.
3. **Ngưỡng:** `npm run spec:generate` sinh thêm `apps/kiosk-app/lib/generated/constraints.g.dart`.
4. **Nhận diện máy:** số serial và địa chỉ API nhập ở màn cài đặt ẩn (giữ logo 5 giây, nhập mã PIN),
   lưu trong bộ nhớ máy; bản build có thể đặt sẵn bằng `--dart-define`.
5. **Hành vi:** chuyển nguyên logic trạng thái (`phaseOf`, đếm theo hạn máy chủ, hủy đơn mồ côi khi khởi
   động — ADR-0015 mục 3, tự về màn chờ sau `KIOSK_IDLE_TIMEOUT_SEC`). Test Dart đặt tên
   `test_FR_<MODULE>_<số>_...` như test TypeScript.
6. **Thiết bị:** khóa hướng ngang, giữ màn sáng, ẩn thanh hệ thống; Lock Task Mode và chạy làm
   launcher cấu hình khi lắp máy (`adb shell dpm set-device-owner`).
7. **Bản web** giữ nguyên làm bản tham chiếu và dự phòng tới khi bản Flutter qua nghiệm thu trên máy thật.

## Hệ quả

- `scripts/check-traceability.mjs` phải quét thêm test Dart, nếu không các FR kiosk bị tính là thiếu
  test. CI cần job `flutter analyze` + `flutter test` cho `apps/kiosk-app` (và `apps/staff-app`).
- Đồng hồ đếm ngược trừ theo giờ của máy Android: máy phải bật tự đồng bộ giờ mạng.
- `docs/HUONG_DAN_FRONTEND.md` cần thêm mục cho `apps/kiosk-app`.
