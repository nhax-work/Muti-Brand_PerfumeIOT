# ADR-0058: Thu phí ân hạn còn nợ cùng thanh toán gia hạn

Ngày 2026-12-13. Chủ dự án chọn thu phí cùng gia hạn và không trừ lại khoản đã thu vào kỳ chi trả. Thay quy tắc chỉ khấu trừ doanh thu của ADR-0037 cho phần đã đưa vào hóa đơn gia hạn.

- Tại lúc tạo checkout gia hạn, khóa thương hiệu, slot, hóa đơn cũ và các dòng phí; ghi đủ khoảng phí đã bắt đầu. Chỉ cộng phần chưa miễn, chưa trừ qua kỳ chi trả, chưa thu qua gia hạn khác. Cộng tiền bằng PostgreSQL numeric.
- `grace_fee_amount` của H2 là phần phí chốt tại checkout; `total_amount` của H2/checkout/QR = thuê + bảo quản + phần phí đó. Phụ lục mới có thu phí nêu rõ khoản này; không sửa hợp đồng đã công bố hay phụ lục cũ không thu phí.
- Sổ phí giữ `renewal_checkout_id` và `renewal_amount`. QR còn hạn giữ khoản phí để job chi trả không phân bổ đồng thời; paid_at của checkout xác định đã thu. QR hủy/hết hạn giải phóng phần giữ. Mọi lần thu đều kiểm lại dưới khóa phí.
- Webhook lặp dùng cơ chế idempotency hiện có. Tiền vào QR cũ nhưng khoản phí đã được khấu trừ, miễn hoặc chuyển giữ cho checkout khác sẽ vào REFUND_PENDING với lý do CHECKOUT_GRACE_FEE_CHANGED; không kích hoạt lại hóa đơn và không thu hai lần.
- Phí mới phát sinh giữa lúc chốt checkout và lúc trả tiền được ghi riêng khi H1 rời GRACE. Chúng không tự đổi số tiền QR đã phát hành và vẫn có thể trừ vào kỳ chi trả. Khoản đã thu qua gia hạn tuyệt đối không trừ lại.
- Tổng phí: accrued = deducted (qua kỳ chi trả) + paidViaRenewal + outstanding. Phí đã thu qua gia hạn được tính trong báo cáo doanh thu theo hóa đơn đã thanh toán; phí đã trừ qua chi trả được ghi riêng như trước, không cộng lại cùng một khoản.
- Bù ngày vẫn ghi tổng phí đã thu (cả hai nguồn) cần xử lý hoàn ngoài hệ thống. Không sửa lùi giao dịch đã chốt.
- Checkout cũ có phí 0 giữ nguyên, không tăng số tiền QR đã phát hành. Hợp đồng khung đang công bố không tự sửa/công bố lại; cần cập nhật bản hợp đồng mới theo quy trình quản trị khi triển khai chính sách này.

Migration: `1797235260000_renewal-grace-fees.sql`. Kiểm thử: `test_FR_EXP_12_renewal_includes_grace_fee`, các ca ADR-0058 trong `test_exp_grace_expiry.test.ts`, `test_exp_grace_fees.test.ts`.
