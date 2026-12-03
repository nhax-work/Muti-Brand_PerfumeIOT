# FR-PRD — Danh mục sản phẩm

> Nguồn: `docs/FR_NFR_SCENTSTATION.md` mục A4 · 7 FR
> Trạng thái AC: **một phần** (FR-PRD-07, ADR-0037)
> Phụ trách: TV4
> Mức chi tiết: AC cho FR có điều kiện; CRUD để dạng phát biểu

Đọc kèm: `spec/glossary.md`, `spec/errors.md`, `spec/constraints.md`
Mẫu định dạng AC: xem `spec/modules/SLT.md`

---

<!-- Chép FR từ docs/ mục A4, bổ sung Acceptance criteria theo mẫu:

## FR-PRD-01 — <tên ngắn>

**Statement:** ...
**Traces:** BR-xxx · **Priority:** M

**Acceptance criteria**
- AC1: Given ..., When ..., Then ...
- AC2: Given ..., When ..., Then ... (ca biên)

**Test:** `test_FR_PRD_01_<mo_ta>`

-->

## FR-PRD-07 — Kiosk hiển thị chất dễ gây dị ứng

**Tuyên bố:** Hệ thống phải hiển thị trên kiosk, trước khi khách thanh toán, các chất dễ gây dị ứng mà thương hiệu đã khai, hoặc "Chưa có thông tin" khi chưa khai (ADR-0037).

**Dấu vết:** BR-001, BR-010 · **Ưu tiên:** M · **API:** `POST /products`, `PATCH /products/{id}`, `GET /kiosk/machines/{serial}/catalog`

**Tiêu chí xét tuyển**

- AC1: Cho Brand Admin, Khi chọn chất trong danh sách 26 chất, nhập chất khác (tối đa 500 ký tự) hoặc bỏ trống cả hai, Thì sản phẩm lưu được. Mã lạ hoặc mã trùng bị từ chối; chuỗi chỉ có khoảng trắng lưu thành null.
- AC2: Cho sản phẩm đã khai, Khi khách mở trang chi tiết trên kiosk web hoặc app kiosk, Thì danh sách chất và chất khác hiện dưới cảnh báo chung, trên nút thanh toán. Tên chất giống nhau ở hai ngôn ngữ.
- AC3: Cho sản phẩm chưa khai (cả hai trường trống), Khi khách mở trang chi tiết, Thì kiosk hiện "Chưa có thông tin" / "No information available" và vẫn giữ cảnh báo chung.
- AC4: Cho danh sách dài trên màn thấp, Khi hiển thị, Thì danh sách cuộn trong khối cảnh báo và nút thanh toán vẫn nằm trong màn.

**Kiểm tra:** `test_FR_PRD_07_kiosk_declared_allergens`, `test_FR_PRD_07_kiosk_undeclared_allergens`, `test_FR_PRD_07_kiosk_shows_declared`, `test_FR_PRD_07_allergen_codes_match`
