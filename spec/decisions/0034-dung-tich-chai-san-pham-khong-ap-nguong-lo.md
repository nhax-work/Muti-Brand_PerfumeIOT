# ADR-0034 — Dung tích chai sản phẩm không áp ngưỡng 500 ml của lô gửi hàng

**Ngày:** 2026-11-26 · **Trạng thái:** đề xuất · **Người quyết:** nhóm

Sửa một phần `0029-xac-minh-tai-khoan-va-dung-tich-toi-thieu.md`.

## Bối cảnh

ADR-0029 (phần dung tích) đặt hai ngưỡng 500 ml:

1. Tổng dung tích một lô gửi hàng (dung tích mỗi chai × số lượng) tối thiểu 500 ml —
   `SHIPMENT_MIN_TOTAL_VOLUME_ML`, FR-INV-22.
2. Dung tích chai của **sản phẩm** tối thiểu 500 ml — `PRODUCT_MIN_BOTTLE_VOLUME_ML`, FR-PRD-01/02.

Ngưỡng thứ hai nhầm hai khái niệm. `products.full_bottle_volume_ml` là dung tích **chai bán lẻ** đi kèm
giá bán lẻ chai đầy (`full_bottle_retail_price`) — form sản phẩm ghi rõ hai trường này dùng tính phí lưu
kho khi quá hạn thuê và mức bồi thường khi chai hư hỏng. Chai bán lẻ thường 30–100 ml, nên Brand Admin
không nhập được dung tích thật (ví dụ chai 50 ml giá 2.400.000 đ bị chặn). Yêu cầu "tối thiểu 500 ml" là
của lô hàng gửi đến kho, đã có ngưỡng 1.

## Quyết định

- Bỏ `PRODUCT_MIN_BOTTLE_VOLUME_ML` khỏi `spec/constraints.md`.
- Dung tích chai sản phẩm vẫn **bắt buộc** khi tạo, không xóa được thành null khi sửa (giữ như
  ADR-0029), nhưng chỉ cần **lớn hơn 0**. `openapi.yaml`: `ProductCreate.fullBottleVolumeMl` và
  `ProductUpdate.fullBottleVolumeMl` đổi `minimum: 500` thành `exclusiveMinimum: 0`.
- Mã thông báo lỗi `prd.bottleVolumeMinimum` đổi thành `prd.bottleVolumeInvalid`
  ("Dung tích chai phải lớn hơn 0 ml"), không còn tham số `{min}`.
- Ngưỡng tổng lô `SHIPMENT_MIN_TOTAL_VOLUME_ML = 500` giữ nguyên, kiểm ở cả giao diện và service.

## Hệ quả

- Contract: `spec/constraints.md`, `spec/contracts/openapi.yaml`. Không đổi lược đồ CSDL
  (`chk_product_volume_nonnegative` vẫn đúng).
- API: `PrdService` kiểm `> 0`. Web quản trị: form sản phẩm kiểm `> 0`, bỏ dòng gợi ý trùng với lỗi.
- Sản phẩm đã lưu với dung tích ≥ 500 ml vẫn hợp lệ; Brand Admin sửa lại dung tích thật nếu cần.
