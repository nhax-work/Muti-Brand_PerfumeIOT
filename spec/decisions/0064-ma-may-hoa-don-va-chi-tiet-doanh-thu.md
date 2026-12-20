# ADR-0064 — Mã máy trong hóa đơn thuê slot và chi tiết doanh thu tách hai nguồn

Ngày: 20/12/2026. Theo yêu cầu người dùng: chi tiết hóa đơn của thương hiệu phải có mã máy; trang Doanh thu của Super Admin phải hiện chi tiết, không chỉ hai con số tổng. Mở rộng FR-SLT-41 (chi tiết hóa đơn) và FR-REV-04 (doanh thu tách hai nguồn).

## Quyết định

- `RentalInvoice` thêm `machineSerial` (tùy chọn): số serial của máy chứa slot, cạnh `machineDisplayName`. Thương hiệu dùng mã này để đối chiếu đúng máy khi liên hệ nền tảng hay gửi hàng. Tên hiển thị có thể trùng giữa các địa điểm; serial thì không.
- `RevenueSplit` thêm `forfeitedCount` và bốn mảng chi tiết `byDay`, `byBrand`, `byMachine`, `byProduct`, mỗi dòng là `RevenueBreakdownRow` (khóa, nhãn, nhãn phụ, tiền và số đơn theo hai nguồn, số đơn bỏ lượt).
  - Mọi dòng tính trên đúng tập đơn của phần tổng (DISPENSED hoặc FORFEITED, theo `paid_at`, cùng khoảng và cùng bộ lọc máy), nên cộng các dòng luôn ra phần tổng.
  - `byDay` theo ngày giờ Việt Nam như kỳ chi trả (ADR-0013 mục 3), cũ trước. Các mảng còn lại xếp theo tổng tiền giảm dần.
  - `byBrand` nhóm theo `orders.brand_id` (thương hiệu sở hữu sản phẩm lúc tạo đơn). Phần PLATFORM của một thương hiệu là tiền bán hàng của thương hiệu đó sau thanh lý (FR-REV-02); tiền vẫn thuộc nền tảng theo `revenue_owner`.
- Endpoint mới `GET /revenue/orders`: từng đơn của cùng tập, mới trước, phân trang, lọc thêm theo `brandId` và `revenueOwner`. Mỗi dòng (`RevenueOrder`) có máy, serial, số slot, thương hiệu, tên sản phẩm chụp lúc tạo đơn, kết quả, người hưởng và số tiền.
- Cả hai endpoint doanh thu vẫn chỉ cho Super Admin (`revenue.manage`, phạm vi UNRESTRICTED). Brand Admin gọi nhận FORBIDDEN_SCOPE như trước: chi tiết theo thương hiệu và danh sách đơn chứa phần PLATFORM (FR-REV-06, FR-EXP-20).

## Tương thích

Chỉ thêm trường và thêm endpoint; client cũ bỏ qua trường mới. Không có migration. Câu truy vấn chi tiết đọc `orders` kèm `brands`, `machines`, `machine_slots`, trong module REV (QT3).

## Kiểm chứng

Test tích hợp `test_rev_payouts`: chi tiết theo ngày, thương hiệu, máy, sản phẩm khớp phần tổng, không gồm đơn FAILED/REFUND_*; đơn sau thanh lý nằm ở cột nền tảng của đúng thương hiệu; `/revenue/orders` xếp mới trước, lọc theo người hưởng và chặn Brand Admin. Unit test SLT có `machineSerial` trong bản ghi chi tiết hóa đơn. Test web của trang Doanh thu, chi tiết hóa đơn.
