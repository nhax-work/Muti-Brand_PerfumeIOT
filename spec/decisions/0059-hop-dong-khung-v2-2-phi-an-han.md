# ADR-0059 — Hợp đồng khung v2.2: thu phí lưu kho ân hạn cùng gia hạn

**Ngày:** 2026-12-13 · **Trạng thái:** người dùng yêu cầu 2026-12-13, chờ TV1 xác nhận lời văn · **Người quyết:** TV1

## Bối cảnh

ADR-0058 cộng phí ân hạn còn nợ vào hóa đơn gia hạn. Hợp đồng khung v2.1 lại ghi phí "không cộng vào hóa đơn gia
hạn", nên hệ thống thu khác với điều thương hiệu đã đồng ý.

## Quyết định

- Điều 8 khoản 5 viết lại cách thu: gia hạn thì cộng phần còn nợ vào tiền gia hạn; chưa gia hạn thì trừ vào kỳ chi
  trả như trước; mỗi khoản chỉ thu một lần; phiên hủy hoặc hết giờ thì phí vẫn còn nợ; phí phát sinh sau lúc tạo phiên
  trừ vào kỳ chi trả. Quy tắc không thu phần còn thiếu sau thanh lý giữ nguyên.
- Điều 4 khoản 3, Điều 5 khoản 4, Điều 8 khoản 2 và Điều 17 khoản 4 sửa theo cho khớp.
- Điều 23 khoản 2 thêm ngoại lệ. Hóa đơn đang ân hạn có thể đã trả theo v2.1, mà hóa đơn cũ vẫn theo bản cũ. Không có
  ngoại lệ này thì không có căn cứ thu phí của chính hóa đơn đó khi gia hạn.
- Phát hành thành **v2.2**, không sửa tại chỗ v2.1, vì bản đã công bố không sửa được (FR-SLT-48). Thương hiệu phải đồng
  ý v2.2 trước phiên gia hạn kế tiếp (FR-SLT-49).

## Hệ quả

- Không đổi lược đồ, API hay cách tính phí; phần đó thuộc ADR-0058.
- **Công bố v2.2 cùng lúc triển khai API có ADR-0058.** API mới chạy trước thì thương hiệu mới đồng ý v2.1 vẫn gia hạn
  được và bị cộng phí trái hợp đồng.
- DB đã có v2.1: chạy `npx tsx scripts/seed-agreement.ts` (chỉ dùng cho dữ liệu mẫu vì script ghi nhận luôn hai thương
  hiệu mẫu đã đồng ý), hoặc Super Admin tạo và công bố v2.2 trên trang Hợp đồng khung. Không cần dựng lại DB.
- Phụ lục của hóa đơn không thu phí qua gia hạn vẫn ghi phí mỗi ngày "trừ vào kỳ chi trả doanh thu", để không đổi mã băm
  của phụ lục đã đồng ý. Cách thu theo Hợp đồng (Điều 4 khoản 4).

Kiểm thử: `test_FR_EXP_12_agreement_collects_grace_fee_on_renewal`.
