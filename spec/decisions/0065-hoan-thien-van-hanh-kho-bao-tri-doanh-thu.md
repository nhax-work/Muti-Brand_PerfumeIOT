# ADR-0065 — Hoàn thiện luồng chai rỗng, dung tích từng chai, đổi chế độ máy, bảo trì và báo cáo

Ngày: 20/12/2026. Theo góp ý của người dùng khi chạy thử trang quản trị. Gồm chín mục độc lập; mỗi mục ghi rõ FR bị
ảnh hưởng và phần contract đổi.

## 1. Vô hiệu hóa máy phải có lý do (FR-MCH-11)

`PUT /machines/{id}/mode` với `operatingMode = DISABLED` mà thiếu `reason` (hoặc chỉ có khoảng trắng) trả HTTP 400
`REASON_REQUIRED`, giống ép bảo trì (FR-MNT-17 AC3). Vô hiệu hóa dừng mọi slot của máy và thường kéo dài; lý do
là thứ duy nhất cho biết vì sao máy tắt khi người khác mở lại.

Cùng lúc sửa lỗi pop-up "Đổi chế độ hoạt động máy" ở web: ô "Ép bảo trì khẩn cấp" tự mất tick và ô lý do tự xóa
trong lúc đang nhập. Nguyên nhân là pop-up đặt lại form mỗi khi danh sách máy tải lại (vài giây một lần) vì so
theo object máy. Pop-up nay chỉ đặt lại khi mở, đổi máy hoặc máy đổi chế độ. Thêm: chọn lại đúng chế độ đang
chạy thì nút xác nhận bị khóa; máy đang ở TEST thì phải thoát bảng kiểm tra trước. Chỉ đổi giao diện.

## 2. Bước "Gửi hàng về kho" chờ chai rỗng (giao diện)

Trong pop-up "Các bước để slot bắt đầu bán", bước gửi hàng chỉ mở khi thương hiệu đã xác nhận nhận chai rỗng
(phiếu `RECEIVED` hoặc `DISCREPANCY`, FR-INV-42). Trước đó bước hiện trạng thái chờ và lời nhắc, không có nút
khai báo. Khai báo gửi hàng cần mã tem của chai rỗng đã nhận (ADR-0061), nên mở sớm chỉ dẫn tới khai báo không
gửi được. Không đổi contract.

## 3. Kho không xuất ít hơn số chai yêu cầu (FR-INV-42)

`POST /empty-bottle-issues/{id}/issue` từ chối `issuedQuantity` nhỏ hơn số tối thiểu với `VALIDATION_ERROR` trên
`issuedQuantity` (`inv.emptyIssueQuantityBelowRequested`). Số tối thiểu là số lớn hơn giữa `requestedQuantity` và
`ceil(plannedVolumeMl / PLATFORM_BOTTLE_MAX_ML)`: đủ số thương hiệu xin và đủ chai chứa lượng ml dự kiến. Xuất
nhiều hơn vẫn được. Web đặt sẵn số tối thiểu vào ô số lượng và không cho nhập thấp hơn.

## 4. Đạt kiểm tra sau bảo trì phải thấy đủ bình (FR-MNT-21, mới)

Bảo trì có thể tháo bình ra khỏi slot. Gửi checklist sau bảo trì với `result = PASS` (đóng phiếu, có thể đưa máy
về NORMAL theo FR-MNT-12 AC4) mà công tắc bình của một slot đang có chai báo `ABSENT` thì trả HTTP 409
`BOTTLE_NOT_DETECTED`, kèm danh sách slot thiếu bình. Đây là cùng điều kiện như lúc đóng phiếu nạp (FR-INV-43):

- chỉ xét slot hệ thống ghi đang có chai (`machine_slots.active_bottle_id`);
- `UNKNOWN` (máy không ONLINE, bản tin cũ hơn `MACHINE_OFFLINE_SEC`, chưa đấu công tắc) không chặn;
- `FAIL` không bị chặn: kết quả không đạt không đóng phiếu.

Web hiện trạng thái công tắc của từng slot có chai ngay trong pop-up checklist và khóa nút gửi khi chọn Đạt mà
còn slot thiếu bình. Máy chủ vẫn là nơi quyết định. Thêm FR-MNT-21; không thêm mã lỗi hay ngưỡng (dùng lại
`BOTTLE_NOT_DETECTED`, `MACHINE_OFFLINE_SEC`).

## 5. Doanh thu theo từng slot (FR-REV-04)

`RevenueSplit` thêm `bySlot`: mỗi dòng là một slot (khóa `slot_id`), nhãn "tên máy · #số slot", nhãn phụ là serial
máy và tên các thương hiệu đã bán trên slot trong khoảng. Cùng tập đơn và cùng cách tính với `byMachine`, nên cộng
các dòng ra phần tổng (ADR-0064). Trang Doanh thu có thêm cách xem "Theo slot". Vẫn chỉ Super Admin.

## 6. Báo cáo của Brand Admin (FR-RPT-16, giao diện)

Brand Admin không cần bảng xếp hạng thương hiệu chỉ có một dòng. Tab "Tổng quan thương hiệu" của Brand Admin nay
là một trang riêng: ba số chính (doanh thu và số đơn, slot đang thuê ở máy nào, hóa đơn hết hạn gần nhất), cảnh
báo chỉ hiện khi có việc (hóa đơn quá hạn, phí lưu kho còn nợ, slot sắp hết hàng), rồi bảng từng slot có thể mở
xem lịch sử sản phẩm. Dữ liệu lấy từ `GET /reports/brand-overview` và `/reports/brand-overview/{brandId}/slots`
có sẵn; không đổi contract. Tài khoản nền tảng giữ giao diện cũ.

## 7. Chi tiết thương hiệu trong trang Thương hiệu (giao diện)

Bảng thương hiệu của Super Admin thêm cột: số slot đang thuê và ở những máy nào, doanh thu lượt xịt và số đơn,
việc cần chú ý (quá hạn, phí lưu kho còn nợ, sắp hết hàng; không có thì hiện ngày hết hạn gần nhất). Mở một dòng
thấy thông tin liên hệ và bảng từng slot của thương hiệu đó (cùng bảng với FR-RPT-16 AC5). Dữ liệu lấy từ hai
endpoint tổng quan thương hiệu có sẵn; không đổi contract.

## 8. Dung tích từng chai (FR-INV-22, FR-INV-26)

Thương hiệu tự chiết nên các chai trong một lô thường không cùng dung tích. Khai báo gửi hàng nay ghi dung tích
từng chai.

- `brand_shipment_declarations.declared_bottle_volumes_ml jsonb` (mặc định `[]`): mảng song song với `seal_codes`,
  phần tử thứ i là dung tích chai dán tem thứ i. CHECK: là mảng; rỗng hoặc dài bằng `seal_codes`.
- `POST /shipment-declarations` nhận `declaredBottleVolumesMl` (mảng số). `declaredBottleVolumeMl` thôi bắt buộc;
  gửi một trong hai. Khi gửi mảng: dài đúng `declaredQuantity`, mỗi phần tử `> 0` và `<= PLATFORM_BOTTLE_MAX_ML`;
  `declared_bottle_volume_ml` lưu số lớn nhất để client cũ vẫn đọc được.
- Tiếp nhận một khai báo có mảng: kho không nhập một dung tích chung. Chai sinh ra lấy dung tích theo mã tem thực
  nhận (đúng chai, không theo thứ tự dòng). Chai nào nhãn khác số khai thì kho gửi `receivedBottleVolumesMl` (mảng
  cùng thứ tự `receivedSealCodes`, `null` = đúng như khai); có chai lệch thì phiếu thành `DISCREPANCY` và bắt buộc
  ghi chú như FR-INV-25. `received_bottle_volume_ml` lưu số lớn nhất của các chai đã nhận.
- Ml khai báo của lô (FR-INV-26 AC6) là tổng mảng khi có mảng.
- Web: ô dung tích từng chai có hai cách nhập nhanh, một dung tích cho mọi chai hoặc dán danh sách số theo thứ tự,
  rồi sửa riêng chai nào khác. Chọn phiếu chai rỗng thì gợi ý chia đều ml dự kiến. Kho ghi dung tích nhãn sau mã
  tem ("AB3K7-9XQ2M 470").

App nhân viên (Flutter, đã nộp) chưa gửi mảng: khi nhận khai báo có mảng, dung tích chung app gửi bị bỏ qua và chai
lấy đúng dung tích khai theo tem. Khai báo cũ và client chỉ gửi một dung tích giữ nguyên hành vi.

## 9. Kiosk làm mờ slot đang thuê bị tạm ngừng (FR-ORD-01)

Trước đây slot không bán được (rút chai, bảo trì slot, chưa hiệu chuẩn, chưa lắp chai) biến thành ô trống trên
kiosk, khách tưởng máy hỏng hoặc mùi đó đã bị gỡ. `GET /kiosk/machines/{serial}/catalog` nay vẫn trả thương hiệu,
sản phẩm và giá cho slot đang có hóa đơn thuê (`revenueOwner` xác định được) gắn sản phẩm chưa xóa, với
`available = false`. Kiosk web hiện thẻ mờ kèm nhãn "Tạm ngừng" và không cho bấm. Slot không có thương hiệu
thuê vẫn trả `brandName`, `product` là null.

Không trái BR-012: đây là màn hình công khai cho khách, đúng thông tin kiosk đã hiện lúc slot còn bán (giới hạn
đã nêu của BR-012). Sơ đồ máy của Brand Admin (FR-RPT-12) không đổi. Tạo đơn vẫn chỉ dựa vào điều kiện bán
được (`SLOT_UNAVAILABLE`). App kiosk Flutter vẫn dựa vào `available` để chặn bấm nên không cần sửa; nó chỉ chưa
hiện thông tin của thẻ tạm ngừng.

## Tương thích

- Migration `1797840000000_adr-0065-dung-tich-tung-chai.sql` (mục 8), chỉ thêm cột và CHECK; khai báo cũ có `[]`.
- openapi: mô tả `KioskCatalogItem` (mục 9, chỉ đổi ý nghĩa, không đổi kiểu); `ShipmentDeclaration.declaredBottleVolumesMl`, `ShipmentDeclarationCreate.declaredBottleVolumesMl` (bỏ
  `declaredBottleVolumeMl` khỏi `required`), `ShipmentReceive.receivedBottleVolumesMl`, `RevenueSplit.bySlot`. Chỉ
  thêm trường hoặc nới ràng buộc.
- `spec/errors.md`: thêm trường hợp cho `REASON_REQUIRED` (mục 1) và `BOTTLE_NOT_DETECTED` (mục 4); không có mã mới.
- Mục 1 và 3 siết ràng buộc cũ: client gửi vô hiệu hóa không lý do, hoặc xuất ít chai hơn yêu cầu, nay bị từ chối.

## Kiểm chứng

Test tích hợp: `test_FR_MCH_11_disable_requires_reason`; `test_FR_MNT_21_pass_requires_bottles_present`,
`test_FR_MNT_21_unknown_presence_does_not_block`, `test_FR_MNT_21_fail_not_blocked`; xuất ít hơn yêu cầu bị từ chối
trong `test_inv_brand_decant`; `test_FR_INV_22_per_bottle_volumes`, `test_FR_INV_26_per_bottle_volumes_on_receive`;
`bySlot` cộng ra phần tổng trong `test_rev_payouts`; catalog kiosk trả thông tin slot tạm ngừng nhưng vẫn từ
chối tạo đơn trong `test_ord_orders`. Test web: pop-up đổi chế độ (tải lại không mất tick và lý do,
vô hiệu hóa bắt buộc lý do), pop-up checklist khóa Đạt khi thiếu bình, bước gửi hàng chờ chai rỗng, khai và nhận
dung tích từng chai, doanh thu theo slot, báo cáo Brand Admin, trang Thương hiệu.
