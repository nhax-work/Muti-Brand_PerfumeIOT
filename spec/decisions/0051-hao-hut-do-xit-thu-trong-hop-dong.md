# ADR-0051 — Hợp đồng khung v2.1: hao hụt nước hoa do xịt thử

**Ngày:** 2026-12-12 · **Trạng thái:** người dùng yêu cầu 2026-12-12, chờ TV1 xác nhận lời văn · **Người quyết:** TV1

## Bối cảnh

Từ ADR-0049, mỗi lần nạp hay bảo trì đều phải thử máy trước khi làm checklist. Mồi ống và xịt thử lấy nước hoa từ
chai của thương hiệu, nhưng hợp đồng khung v2.0 không nói tới phần hao hụt này. Hệ thống cũng chưa ghi nhận đủ:
lượt chẩn đoán (`DIAGNOSTIC`) trừ một liều khỏi lượng còn lại, còn phiên TEST từ web hoặc USB (ADR-0047) thì không
trừ. Vì vậy lượng ước tính thương hiệu xem được có thể cao hơn lượng thực tế trong chai.

## Quyết định

- Điều 13 thêm khoản 6: mỗi lần nạp, thay chai, kiểm tra định kỳ hoặc sửa chữa đều có hao hụt do mồi ống dẫn và
  xịt thử; chỉ xịt ở mức cần thiết; không tính doanh thu, không thu phí, không hoàn lại, không bồi thường; lượng
  còn lại trên hệ thống là số ước tính.
- Điều 16 khoản 5 thêm phần hao hụt này vào danh sách không bồi thường.
- Phát hành thành **v2.1**, không sửa tại chỗ v2.0, vì bản đã công bố không sửa được (FR-SLT-48). Thương hiệu phải
  đồng ý v2.1 trước phiên thanh toán kế tiếp (FR-SLT-49); hóa đơn đã trả theo v2.0 vẫn theo v2.0.
- Không ghi con số ml tối đa cho mỗi lần thử. Hệ thống chưa đo lượng này, và ngưỡng mới phải được duyệt rồi thêm vào
  `spec/constraints.md` trước.

## Hệ quả

- Không đổi lược đồ, API hay cách trừ tồn kho.
- DB đã có v2.0: chạy `npx tsx scripts/seed-agreement.ts` (chỉ dùng cho dữ liệu mẫu vì script ghi nhận luôn hai
  thương hiệu mẫu đã đồng ý), hoặc Super Admin tạo và công bố v2.1 trên trang Hợp đồng khung. Không cần dựng lại DB.
