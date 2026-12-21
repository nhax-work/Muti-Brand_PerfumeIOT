# FR-INV — Tồn kho và nạp nước hoa

> Nguồn: `docs/FR_NFR_SCENTSTATION.md` Mục A9 · 41 mục = 39 FR hiệu lực + 2 FR bãi bỏ (mức X); FR-INV-36, 37 thêm ngày 2026-11-12 theo ADR-0026, ADR-0028; FR-INV-38, 39 thêm ngày 2026-11-17 theo ADR-0032; FR-INV-40, 41 thêm ngày 2026-12-07 theo ADR-0038 mục 5; FR-INV-43 thêm ngày 2026-12-20 theo ADR-0062 mục 2  
> Trạng thái AC: **hoàn thành** (FR-INV-04, 30, 31 soát lại và FR-INV-32÷35 thêm ngày 2026-10-17 theo ADR-0013, ADR-0014, ADR-0015; FR-INV-05, 13, 15 sửa và FR-INV-18, 19 bãi bỏ ngày 2026-10-28 theo ADR-0019 — máy không có load cell)  
> Phụ trách: Hoàng (TV4) / Tài  
> Mức chi tiết: AC cho FR có điều kiện; CRUD để dạng phát biểu

Đọc kèm: `spec/glossary.md`, `spec/errors.md`, `spec/constraints.md`,
`spec/decisions/0013-brand-tu-dang-ky-hop-dong-hai-lop-va-chi-tra-doanh-thu.md`,
`spec/decisions/0014-an-han-chu-dong-khong-gia-han-va-doi-slot.md`,
`spec/decisions/0015-dung-ban-an-toan-va-bao-ve-khach-tai-may.md`,
`spec/decisions/0019-dem-luot-xit-thay-load-cell.md`

## FR-INV-01 — Tạo lô nước hoa

**Tuyên bố:** Hệ thống phải cho phép Inventory Staff tạo lô nước hoa với thương hiệu sở hữu, sản phẩm, số lô, số lượng và ngày nhập. Hạn sử dụng của lô do Brand Admin khai (ADR-0048).

**Dấu vết:** BR-005 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho Inventory Staff có quyền quản lý tồn kho, Khi tạo một lô và cung cấp đầy đủ thương hiệu sở hữu, sản phẩm, số lô, số lượng và ngày nhập, Thì hệ thống tạo lô, lưu đầy đủ các thông tin đã cung cấp và để trống hạn sử dụng cho tới khi Brand Admin khai (FR-INV-33 AC4).
- AC2: Cho dữ liệu tạo lô thiếu một thông tin bắt buộc, Khi Inventory Staff gửi yêu cầu tạo lô, Thì hệ thống từ chối thao tác và không tạo lô không đầy đủ.

**Kiểm tra:** `test_FR_INV_01_create_batch`

## FR-INV-02 — Đăng ký từng chai

**Tuyên bố:** Hệ thống phải cho phép đăng ký từng chai nước hoa với một mã định danh duy nhất.

**Dấu vết:** BR-005 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho một chai chưa được đăng ký, Khi Inventory Staff cung cấp mã định danh hợp lệ, Thì hệ thống tạo bản ghi chai với mã đó, hạn dùng theo lô (ADR-0048).
- AC2: Cho mã định danh đã tồn tại, Khi Inventory Staff đăng ký chai khác với cùng mã, Thì hệ thống từ chối và không tạo chai trùng mã.

**Kiểm tra:** `test_FR_INV_02_register_bottle`

## FR-INV-03 — Chủ sở hữu chai

**Tuyên bố:** Hệ thống phải ghi nhận cho mỗi chai chủ sở hữu là một thương hiệu cụ thể hoặc là nền tảng.

**Dấu vết:** BR-005, BR-013 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho chai mới, Khi ghi nhận chủ sở hữu là một thương hiệu hợp lệ, Thì hệ thống lưu đúng thương hiệu đó.
- AC2: Cho chai được nền tảng sở hữu, Khi ghi nhận chủ sở hữu là PLATFORM, Thì hệ thống lưu chủ sở hữu là nền tảng và không gán chai đó cho thương hiệu khác.

**Kiểm tra:** `test_FR_INV_03_bottle_owner`

## FR-INV-04 — Trạng thái chai

**Tuyên bố:** Hệ thống phải quản lý trạng thái chai theo tập: IN_STOCK, INSTALLED, LOW, EMPTY, DAMAGED, EXPIRED, LIQUIDATED, RETURNED_TO_BRAND (ADR-0014).

**Dấu vết:** BR-005, BR-013 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho một chai trong hệ thống, Khi trạng thái được cập nhật theo nghiệp vụ hợp lệ, Thì hệ thống chỉ lưu một giá trị thuộc tập trạng thái đã quy định: `IN_STOCK`, `INSTALLED`, `LOW`, `EMPTY`, `DAMAGED`, `EXPIRED`, `LIQUIDATED`, `RETURNED_TO_BRAND`.
- AC2 (Trả hàng về thương hiệu - ADR-0014): Cho chai thuộc hóa đơn chủ động không gia hạn khi được Inventory Staff tháo khỏi máy, Khi ghi nhận vào phiếu trả hàng, Thì trạng thái chai chuyển thành `RETURNED_TO_BRAND`.
- AC3: Cho một giá trị trạng thái ngoài tập đã quy định, Khi yêu cầu cập nhật trạng thái, Thì hệ thống từ chối giá trị đó.

**Kiểm tra:** `test_FR_INV_04_bottle_status`

## FR-INV-05 — Dung tích ban đầu

**Tuyên bố:** Hệ thống phải ghi nhận dung tích ban đầu của chai khi đăng ký chai (ADR-0019).

**Dấu vết:** BR-005 · **Ưu tiên:** M · **API:** `POST /bottles`

**Tiêu chí xét tuyển**

- AC1: Cho Inventory Staff đăng ký chai với `initialVolumeMl`, Khi hệ thống lưu chai, Thì `initial_volume_ml` bằng giá trị đó và `current_estimated_ml` được đặt bằng chính giá trị đó.
- AC2: Cho yêu cầu đăng ký chai thiếu `initialVolumeMl` hoặc giá trị không lớn hơn 0, Khi gửi yêu cầu, Thì hệ thống từ chối với `VALIDATION_ERROR`.

> Máy không có load cell (ADR-0019): lượng còn lại theo dõi bằng số lượt xịt thành công × liều hiệu chuẩn (FR-INV-09, FR-INV-10), không cân chai.

**Kiểm tra:** `test_FR_INV_05_initial_volume`

## FR-INV-06 — Kiểm tra quyền sở hữu khi gán slot

**Tuyên bố:** Hệ thống phải từ chối gán vào slot chai thuộc thương hiệu không có hóa đơn thuê slot đó.

**Dấu vết:** BR-003, BR-012 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho slot có hóa đơn hiệu lực của Brand A và chai thuộc Brand A, Khi Inventory Staff gán chai vào slot, Thì hệ thống cho phép thao tác.
- AC2: Cho slot có hóa đơn hiệu lực của Brand A và chai thuộc Brand B, Khi Inventory Staff gán chai vào slot, Thì hệ thống từ chối thao tác.

**Kiểm tra:** `test_FR_INV_06_owner_contract`

## FR-INV-07 — Kiểm tra sản phẩm khi gán chai

**Tuyên bố:** Hệ thống phải cảnh báo khi Inventory Staff gán chai có sản phẩm không khớp với sản phẩm cấu hình cho slot.

**Dấu vết:** BR-005 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho chai có sản phẩm trùng sản phẩm cấu hình của slot, Khi Inventory Staff gán chai, Thì hệ thống cho phép tiếp tục thao tác mà không sinh cảnh báo không khớp.
- AC2: Cho chai có sản phẩm khác sản phẩm cấu hình của slot, Khi Inventory Staff gán chai, Thì hệ thống sinh cảnh báo không khớp.

**Kiểm tra:** `test_FR_INV_07_product_mismatch`

## FR-INV-08 — Từ chối chai hết hạn

**Tuyên bố:** Hệ thống phải từ chối gán chai đã quá hạn sử dụng vào slot.

**Dấu vết:** BR-005 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho chai còn hạn sử dụng, Khi Inventory Staff gán chai vào slot hợp lệ, Thì hệ thống không từ chối vì lý do hết hạn.
- AC2: Cho chai đã quá hạn sử dụng, Khi Inventory Staff gán chai vào slot, Thì hệ thống từ chối thao tác.

**Kiểm tra:** `test_FR_INV_08_expired_bottle`

## FR-INV-09 — Ước tính lượng còn lại

**Tuyên bố:** Hệ thống phải ước tính lượng còn lại của mỗi slot dựa trên số lượt xịt thành công và lượng tiêu thụ trung bình đã hiệu chuẩn.

**Dấu vết:** BR-005 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho slot có lượng ban đầu và lượng tiêu thụ trung bình đã hiệu chuẩn, Khi có thêm lượt xịt thành công, Thì hệ thống cập nhật lượng còn lại theo số lượt xịt thành công.
- AC2: Cho lượt xịt thất bại, Khi hệ thống xử lý kết quả lượt xịt, Thì lượt xịt thất bại không được tính vào lượng tiêu thụ ước tính.

**Kiểm tra:** `test_FR_INV_09_estimated_remaining`

## FR-INV-10 — Cập nhật sau lượt xịt

**Tuyên bố:** Hệ thống phải cập nhật lượng còn lại sau mỗi lượt xịt khách hàng hoặc lượt xịt chẩn đoán thành công.

**Dấu vết:** BR-005 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho lượt xịt khách hàng thành công, Khi hệ thống nhận kết quả thành công, Thì lượng còn lại của slot được cập nhật.
- AC2: Cho lượt xịt chẩn đoán thành công, Khi hệ thống nhận kết quả thành công, Thì lượng còn lại cũng được cập nhật.

**Kiểm tra:** `test_FR_INV_10_update_after_dispense`

## FR-INV-11 — Cảnh báo sắp hết

**Tuyên bố:** Hệ thống phải sinh cảnh báo sắp hết khi lượng còn lại xuống dưới ngưỡng đã cấu hình cho slot.

**Dấu vết:** BR-005 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho slot có ngưỡng sắp hết đã cấu hình, Khi lượng còn lại giảm xuống dưới ngưỡng, Thì hệ thống sinh cảnh báo sắp hết.
- AC2: Cho slot có lượng còn lại vẫn bằng hoặc cao hơn ngưỡng, Khi hệ thống cập nhật tồn, Thì hệ thống không sinh cảnh báo sắp hết do điều kiện này.

**Kiểm tra:** `test_FR_INV_11_low_stock_alert`

## FR-INV-12 — Slot không đủ một lượt xịt

**Tuyên bố:** Hệ thống phải chuyển slot sang trạng thái UNAVAILABLE khi lượng còn lại không đủ cho một lượt xịt.

**Dấu vết:** BR-005 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho slot có lượng còn lại nhỏ hơn lượng cần cho một lượt xịt, Khi hệ thống cập nhật tồn, Thì slot chuyển sang UNAVAILABLE.
- AC2: Cho slot có lượng còn lại đủ cho một lượt xịt, Khi hệ thống cập nhật tồn, Thì slot không bị chuyển sang UNAVAILABLE vì lý do thiếu lượng.

**Kiểm tra:** `test_FR_INV_12_slot_unavailable`

## FR-INV-13 — Ghi nhận phiên nạp

**Tuyên bố:** Hệ thống phải lưu cho mỗi phiên nạp: người thực hiện, thời điểm, máy, slot, chai cũ và chai mới. Lượng còn lại của chai cũ lấy từ ước tính `current_estimated_ml` lúc tháo (ADR-0019).

**Dấu vết:** BR-005, BR-008 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho một phiên nạp hoàn tất, Khi Inventory Staff lưu phiên nạp, Thì hệ thống ghi nhận đầy đủ người thực hiện, thời điểm, máy, slot, chai cũ và chai mới.
- AC2: Cho phiên nạp thiếu một trường thông tin bắt buộc, Khi Inventory Staff kết thúc phiên, Thì hệ thống không ghi nhận phiên hoàn tất.

**Kiểm tra:** `test_FR_INV_13_refill_session`

## FR-INV-14 — Checklist nạp nước hoa

**Tuyên bố:** Hệ thống phải cung cấp checklist nạp nước hoa mà Inventory Staff phải hoàn thành trước khi kết thúc phiên nạp.

**Dấu vết:** BR-005 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho Inventory Staff đang thực hiện phiên nạp, Khi mở quy trình nạp, Thì hệ thống cung cấp checklist tương ứng.
- AC2: Cho checklist còn mục chưa hoàn thành, Khi Inventory Staff yêu cầu kết thúc phiên nạp, Thì hệ thống từ chối kết thúc phiên.
- AC3 (ADR-0056): Web và app hiển thị 4 bước kiểm tra. Hoàn tất nạp phải có ít nhất 1 ảnh chứng minh đã lắp chai; tối đa 3 ảnh, 5 MB mỗi ảnh. Ảnh được lưu cùng phiếu và xem lại trong lịch sử.

**Kiểm tra:** `test_FR_INV_14_refill_checklist`

## FR-INV-15 — Tháo chai về kho

**Tuyên bố:** Hệ thống phải cung cấp quy trình tháo chai khỏi slot và trả về kho; lượng còn lại là ước tính `current_estimated_ml` tại thời điểm tháo, không nhập tay (ADR-0019).

**Dấu vết:** BR-005, BR-013 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho chai đang INSTALLED, Khi Inventory Staff thực hiện quy trình tháo chai, Thì hệ thống ghi nhận chai đã tháo; chai còn lượng thì về `IN_STOCK`, hết thì `EMPTY`, giữ nguyên `current_estimated_ml`.
- AC2: Cho lượng thực tế lệch với ước tính, Khi Inventory Staff muốn sửa, Thì sửa bằng điều chỉnh tồn kho kèm lý do (FR-INV-16), không qua thao tác tháo.

**Kiểm tra:** `test_FR_INV_15_remove_to_stock`

## FR-INV-16 — Điều chỉnh tồn kho

**Tuyên bố:** Hệ thống phải cho phép ghi nhận điều chỉnh tồn kho kèm lý do bắt buộc.

**Dấu vết:** BR-005 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho người có quyền điều chỉnh tồn kho, Khi cung cấp giá trị điều chỉnh và lý do, Thì hệ thống lưu điều chỉnh cùng lý do.
- AC2: Cho yêu cầu điều chỉnh không có lý do, Khi gửi yêu cầu, Thì hệ thống từ chối thao tác.

**Kiểm tra:** `test_FR_INV_16_inventory_adjustment`

## FR-INV-17 — Lịch sử vòng đời chai

**Tuyên bố:** Hệ thống phải lưu lịch sử lắp, nạp, tháo, điều chỉnh, thanh lý và hủy bỏ của từng chai.

**Dấu vết:** BR-005, BR-008 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho chai phát sinh một trong các sự kiện lắp, nạp, tháo, điều chỉnh, thanh lý hoặc hủy bỏ, Khi sự kiện hoàn tất, Thì hệ thống lưu sự kiện vào lịch sử chai.
- AC2: Cho chai chưa phát sinh sự kiện thuộc các loại trên, Khi xem lịch sử, Thì hệ thống không tạo bản ghi giả cho sự kiện chưa xảy ra.

**Kiểm tra:** `test_FR_INV_17_bottle_history`

## FR-INV-18 — ~~Đối chiếu tiêu thụ và load cell~~ (bãi bỏ)

**Tuyên bố:** ~~Hệ thống phải so sánh lượng tiêu thụ tính theo số lượt xịt với số đo từ load cell của cùng slot.~~

**Dấu vết:** BR-005 · **Ưu tiên:** X (bãi bỏ theo ADR-0019)

**Lý do:** máy không có load cell; lượng còn lại chỉ có một nguồn là số lượt xịt thành công × liều hiệu chuẩn (FR-INV-09), nên không còn gì để đối chiếu. Lệch thực tế được sửa bằng điều chỉnh tồn kho (FR-INV-16).

## FR-INV-19 — ~~Cảnh báo nghi ngờ rò rỉ~~ (bãi bỏ)

**Tuyên bố:** ~~Hệ thống phải sinh cảnh báo nghi ngờ rò rỉ khi khối lượng đo được giảm quá 20% so với lượng tiêu thụ tính theo số lượt xịt trong cùng khoảng thời gian.~~

**Dấu vết:** BR-005 · **Ưu tiên:** X (bãi bỏ theo ADR-0019)

**Lý do:** không có số đo khối lượng để so với lượng tiêu thụ tính theo lượt xịt. Hằng số `LEAK_DETECT_THRESHOLD_PCT` bị xóa cùng. Rò rỉ chỉ lộ ra khi Inventory Staff kiểm tra lúc nạp hoặc khi chai hết sớm hơn ước tính (ADR-0019, rủi ro chấp nhận).

## FR-INV-20 — Lô sắp hết hạn

**Tuyên bố:** Hệ thống phải gửi thông báo khi lô nước hoa còn dưới `BATCH_EXPIRY_WARN_DAYS` (30) ngày là hết hạn (ADR-0038 mục 7).

**Dấu vết:** BR-005 · **Ưu tiên:** S

**Tiêu chí xét tuyển**

- AC1: Cho lô còn dưới 30 ngày đến hạn sử dụng và còn ít nhất một chai `IN_STOCK`, `INSTALLED` hoặc `LOW`, Khi job kiểm tra hạn chạy, Thì hệ thống gửi thông báo `BATCH_EXPIRING` trong ứng dụng cho Inventory Staff và Brand Admin của lô, kèm số chai còn lại và nơi đang lắp. Hệ thống không sinh cảnh báo (`alerts`).
- AC2: Cho lô còn từ 30 ngày trở lên đến hạn sử dụng, hoặc đã quá hạn, Khi job chạy, Thì hệ thống không gửi thông báo.
- AC3: Cho lô đã được báo, Khi job chạy lại hoặc nhiều job chạy song song, Thì hệ thống không báo lần nữa.
- AC4: Cho lô không còn chai dùng được, Khi job chạy, Thì hệ thống không gửi thông báo.
- AC5: Hệ thống không tự tháo chai hay chặn bán. Lắp chai đã hết hạn vẫn bị chặn bởi `BOTTLE_EXPIRED`.

**Kiểm tra:** `test_FR_INV_20_batch_expiry_alert`, `test_FR_INV_20_outside_window`, `test_FR_INV_20_notify_once`, `test_FR_INV_20_no_usable_bottles`

## FR-INV-21 — Báo cáo tồn kho

**Tuyên bố:** Hệ thống phải cho phép tạo báo cáo tồn kho theo thương hiệu, sản phẩm, lô, máy, slot và khoảng thời gian.

**Dấu vết:** BR-005, BR-007 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho người dùng có quyền xem báo cáo tồn kho, Khi chọn các bộ lọc thương hiệu, sản phẩm, lô, máy, slot và khoảng thời gian, Thì hệ thống trả về báo cáo theo phạm vi đã chọn.
- AC2: Cho người dùng không có quyền truy cập dữ liệu của thương hiệu/slot, Khi yêu cầu báo cáo chứa dữ liệu ngoài phạm vi, Thì hệ thống không trả về dữ liệu ngoài phạm vi được phép.
- AC3 (Hai loại chai, ADR-0038 mục 5.5): Cho kho có chai gốc chưa chiết, chai nền tảng và chai gốc đã chiết (`DECANTED`), Khi xem tồn kho chai (`GET /bottles`, lọc `kind`) hoặc chuỗi ml của lô, Thì chai gốc và chai nền tảng tách riêng, và tổng ml không cộng chai `DECANTED` (chai đó còn 0 ml). Báo cáo tồn theo slot không đổi vì chỉ chai nền tảng được lắp.

**Kiểm tra:** `test_FR_INV_21_inventory_report`, `test_FR_INV_40_batch_volume_chain`

## FR-INV-22 — Khai báo lô hàng gửi đến kho nền tảng

**Tuyên bố:** Hệ thống phải cho phép Brand Admin khai báo lô hàng gửi đến kho nền tảng, gồm sản phẩm, số lượng chai, dung tích mỗi chai, hạn sử dụng và ngày dự kiến gửi.

**Dấu vết:** BR-005 · **Ưu tiên:** M · **API:** `POST /shipment-declarations`

**Tiêu chí xét tuyển**

- AC1: Cho Brand Admin của thương hiệu `B` và sản phẩm `P` thuộc `B`, Khi khai báo lô hàng với số lượng > 0 và dung tích > 0, Thì hệ thống tạo bản ghi khai báo ở trạng thái `DECLARED` gắn với `B`.
- AC2: Cho sản phẩm `P2` thuộc thương hiệu khác, Khi Brand Admin của `B` khai báo lô hàng cho `P2`, Thì hệ thống từ chối với `PRODUCT_NOT_OWNED`.
- AC3 (Ca biên): Cho số lượng khai báo bằng 0 hoặc âm, Khi gửi khai báo, Thì hệ thống từ chối — ràng buộc `chk_declared_quantity_positive` ở tầng CSDL cũng chặn.
- AC4 (Dung tích chai nền tảng, ADR-0061): Cho khai báo mới, `declaredBottleVolumeMl` bắt buộc `> 0` và `<= PLATFORM_BOTTLE_MAX_ML` (500 ml); vượt ngưỡng trả `VALIDATION_ERROR` (`inv.decantBottleVolumeInvalid`). Tổng dung tích (`declaredBottleVolumeMl × declaredQuantity`) phải `>= SHIPMENT_MIN_TOTAL_VOLUME_ML`.
- AC5 (Hạn sử dụng, ADR-0048): Cho khai báo thiếu hạn sử dụng, hoặc hạn không sau ngày hiện tại theo giờ Việt Nam, hoặc không sau ngày gửi dự kiến, Khi gửi khai báo, Thì hệ thống từ chối với `VALIDATION_ERROR`.
- AC6 (Hệ thống sinh mã tem cho brand in, ADR-0061): Khi khai báo thành công, hệ thống tự sinh đúng `declaredQuantity` mã tem duy nhất (Crockford base32 10 ký tự), không trùng lặp trong khai báo và với `bottles.seal_code`, trả về cho Brand Admin in và dán lên từng chai.

- AC7 (Dung tích từng chai, ADR-0065 mục 8): Cho khai báo gửi `declaredBottleVolumesMl`, Khi mảng dài khác `declaredQuantity`, Thì hệ thống từ chối với `VALIDATION_ERROR` (`inv.bottleVolumeCountMismatch`); phần tử nào `<= 0` hoặc `> PLATFORM_BOTTLE_MAX_ML` cũng bị từ chối như AC4. Khi hợp lệ, mảng lưu cùng thứ tự mã tem và `declaredBottleVolumeMl` là dung tích lớn nhất. Gửi một dung tích chung (`declaredBottleVolumeMl`) vẫn được.

**Kiểm tra:** `test_FR_INV_22_declare_shipment`, `test_FR_INV_22_auto_generates_seal_codes`, `test_FR_INV_22_platform_volume_limit`, `test_FR_INV_22_expiry_declared_by_brand`, `test_FR_INV_22_per_bottle_volumes`

## FR-INV-23 — Trạng thái khai báo gửi hàng

**Tuyên bố:** Hệ thống phải quản lý trạng thái khai báo gửi hàng theo tập: DECLARED, RECEIVED, DISCREPANCY, CANCELLED.

**Dấu vết:** BR-005 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho khai báo vừa tạo, Khi hệ thống lưu bản ghi, Thì trạng thái là `DECLARED`.
- AC2: Cho giá trị trạng thái ngoài tập quy định, Khi yêu cầu cập nhật, Thì hệ thống từ chối giá trị đó (enum `shipment_declaration_status`).

**Kiểm tra:** `test_FR_INV_23_declaration_status_set`

## FR-INV-24 — Đối chiếu số thực nhận với khai báo

**Tuyên bố:** Hệ thống phải cho phép Inventory Staff đối chiếu số lượng thực nhận với khai báo của Brand Admin khi tiếp nhận lô hàng.

**Dấu vết:** BR-005 · **Ưu tiên:** M · **API:** `POST /shipment-declarations/{id}/receive`

**Tiêu chí xét tuyển**

- AC1: Cho khai báo `D` ở trạng thái `DECLARED` và Inventory Staff nhập số thực nhận bằng số khai báo, Khi xác nhận tiếp nhận, Thì khai báo chuyển `RECEIVED` và hệ thống ghi `received_by`, `received_at`.
- AC2: Cho người dùng không phải Inventory Staff, Khi xác nhận tiếp nhận, Thì hệ thống từ chối với `FORBIDDEN_SCOPE`.
- AC3: Cho khai báo đã ở trạng thái `RECEIVED` hoặc `CANCELLED`, Khi xác nhận tiếp nhận lần nữa, Thì hệ thống từ chối thao tác.
- AC4 (Dung tích thực nhận, ADR-0038 mục 4.2): Cho số thực nhận lớn hơn 0, Khi xác nhận tiếp nhận mà thiếu dung tích ghi trên nhãn chai thực nhận, Thì hệ thống từ chối với `VALIDATION_ERROR` (`inv.receivedVolumeRequired`) và không đổi khai báo. Nhận 0 chai thì không cần dung tích.
- AC5 (Đối chiếu mã tem, ADR-0061 mục 3 cập nhật 2026-12-21): Inventory Staff thấy `sealCodes` đã khai để đối chiếu với chai vật lý. Khi tiếp nhận khai báo mới (`seal_codes` khác rỗng), `receivedSealCodes` phải đủ `receivedQuantity` mã và không trùng nhau, sai trả `VALIDATION_ERROR`. Mã sau chuẩn hóa không thuộc danh sách đã khai thì khai báo thành `DISCREPANCY`, bắt buộc ghi chú (`inv.discrepancyNotesRequired`); chai tạo ra mang đúng mã kho đọc được. Khai báo đã nhận trả `receivedSealCodes`, `receivedBottleVolumesMl`.

**Kiểm tra:** `test_FR_INV_24_reconcile_shipment`, `test_FR_INV_24_received_volume_required`, `test_FR_INV_24_inventory_sees_declared_seals`, `test_FR_INV_24_undeclared_seal_is_discrepancy`

## FR-INV-25 — Ghi chú bắt buộc khi lệch số lượng hoặc dung tích

**Tuyên bố:** Hệ thống phải chuyển khai báo sang trạng thái DISCREPANCY và yêu cầu ghi chú bắt buộc khi số lượng thực nhận hoặc dung tích chai thực nhận khác khai báo (ADR-0038 mục 4.2).

**Dấu vết:** BR-005 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho số thực nhận khác số khai báo và có ghi chú lệch, Khi xác nhận tiếp nhận, Thì khai báo chuyển `DISCREPANCY` (không phải `RECEIVED`) và lưu `discrepancy_notes`.
- AC2: Cho số thực nhận khác số khai báo nhưng thiếu ghi chú, Khi xác nhận tiếp nhận, Thì hệ thống từ chối thao tác và không đổi trạng thái khai báo.
- AC3 (Ca biên - Nhận thiếu hoàn toàn): Cho số thực nhận bằng 0 kèm ghi chú, Khi xác nhận, Thì khai báo chuyển `DISCREPANCY` và hệ thống không tạo lô nước hoa nào.
- AC4 (Lệch dung tích): Cho số thực nhận bằng số khai báo nhưng dung tích chai thực nhận khác dung tích khai, Khi xác nhận, Thì áp như AC1, AC2; thông báo cho thương hiệu ghi cả dung tích khai và dung tích thực nhận.
- AC5 (Tem rách hoặc mất khi tiếp nhận, ADR-0061): Khi chai có tem rách hoặc mất tem, kho không nhập mã của chai đó → `receivedQuantity < declaredQuantity`, khai báo chuyển `DISCREPANCY` kèm ghi chú và bằng chứng (ADR-0055).

**Kiểm tra:** `test_FR_INV_25_shipment_discrepancy`, `test_FR_INV_25_volume_discrepancy`, `test_FR_INV_25_broken_seal_discrepancy`

## FR-INV-26 — Tự động tạo lô khi tiếp nhận

**Tuyên bố:** Hệ thống phải tự động tạo lô nước hoa theo FR-INV-01, liên kết với khai báo gửi hàng, khi Inventory Staff xác nhận đã tiếp nhận.

**Dấu vết:** BR-005, BR-008 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho khai báo `D` được xác nhận tiếp nhận, Khi hệ thống xử lý, Thì trong cùng một transaction hệ thống tạo `InventoryBatch` với `source_declaration_id = D.id`, `brand_id` và `fragrance_product_id` lấy từ khai báo, `quantity_received` bằng số thực nhận.
- AC2: Cho lô được tạo tự động, Khi kiểm tra bản ghi, Thì `source_declaration_id` khác NULL — phân biệt được với lô nhập thủ công.
- AC3 (Ràng buộc cùng thương hiệu): Cho nỗ lực tạo lô với `fragrance_product_id` thuộc thương hiệu khác `brand_id`, Khi ghi vào CSDL, Thì composite foreign key `fk_batch_product_same_brand` từ chối thao tác.
- AC4 (Tự tạo chai, ADR-0025 & ADR-0061): Cho khai báo `D` được tiếp nhận với số thực nhận `N > 0` và số lô `L`, Khi hệ thống tạo lô, Thì trong cùng transaction hệ thống tạo đúng `N` chai `IN_STOCK` thuộc lô đó, mã `{sku}-{L}-{số thứ tự}` đệm 0 ít nhất 3 chữ số, `initial_volume_ml` bằng `D.received_bottle_volume_ml`, hạn dùng theo lô. Với khai báo mới (`seal_codes` khác rỗng), chai tạo ra là `PLATFORM` (`decant_session_id = NULL`, `seal_code` từ `receivedSealCodes`); khai báo cũ (`seal_codes = []`) vẫn tạo chai `ORIGINAL`.
- AC5 (Mã chai trùng, ADR-0025): Cho một chai của thương hiệu đã có mã trùng với mã sẽ sinh, Khi xác nhận tiếp nhận, Thì hệ thống từ chối với `VALIDATION_ERROR` trên `batchNumber` và không đổi khai báo, không tạo lô, không tạo chai nào.

- AC6 (Chuỗi ml, ADR-0038 mục 4.3 & ADR-0061): Cho một lô, Khi thương hiệu hoặc kho xem lô, Thì hệ thống trả ml khai báo (số chai khai × dung tích khai, rỗng với lô nhập thủ công), ml nhập kho (tổng dung tích ban đầu các chai gốc hoặc chai nền tảng do brand tự chiết `decant_session_id IS NULL`), ml đã chiết và hao hụt (tổng của các phiếu chiết, FR-INV-40) và ml đã xịt ước tính (tổng liều đã trừ khỏi các chai, FR-INV-09).
- AC7 (Hạn sử dụng, ADR-0048): Cho khai báo có hạn sử dụng `E`, Khi Inventory Staff tiếp nhận, Thì lô và chai có `expires_at` là hết ngày `E` theo giờ Việt Nam; Inventory Staff chỉ xem, hạn do kho gửi lên bị bỏ qua. Khai báo tạo trước ADR-0048 chưa có hạn thì vẫn tiếp nhận được và lô chưa có hạn.
- AC8 (Dung tích từng chai, ADR-0065 mục 8): Cho khai báo có dung tích từng chai, Khi Inventory Staff tiếp nhận, Thì không cần dung tích chung; mỗi chai lấy `initial_volume_ml` theo dung tích khai của đúng mã tem thực nhận (không theo thứ tự dòng), hoặc theo `receivedBottleVolumesMl` cùng vị trí khi kho ghi dung tích nhãn khác. Có chai lệch thì phiếu thành `DISCREPANCY` và bắt buộc ghi chú (FR-INV-25). Ml khai báo của lô (AC6) là tổng các dung tích khai.

**Kiểm tra:** `test_FR_INV_26_auto_create_batch_on_receive`, `test_FR_INV_26_auto_create_bottles_on_receive`, `test_FR_INV_26_creates_platform_bottles`, `test_FR_INV_26_legacy_declaration`, `test_FR_INV_26_batch_volume_chain`, `test_FR_INV_26_expiry_from_declaration`

## FR-INV-27 — Brand Admin xem lịch sử gửi hàng

**Tuyên bố:** Hệ thống phải cho phép Brand Admin xem trạng thái và lịch sử các lần gửi hàng của thương hiệu mình.

**Dấu vết:** BR-005 · **Ưu tiên:** M · **API:** `GET /shipment-declarations`

**Tiêu chí xét tuyển**

- AC1: Cho thương hiệu `B` có nhiều khai báo ở các trạng thái khác nhau, Khi Brand Admin của `B` truy vấn, Thì hệ thống trả về đầy đủ khai báo của `B` kèm trạng thái, số thực nhận và ghi chú lệch nếu có.
- AC2 (Cô lập dữ liệu): Cho thương hiệu `B2` cũng có khai báo, Khi Brand Admin của `B1` truy vấn, Thì kết quả không chứa khai báo nào của `B2`.

**Kiểm tra:** `test_FR_INV_27_list_own_shipments`

## FR-INV-28 — Thông báo khai báo gửi hàng mới

**Tuyên bố:** Hệ thống phải thông báo cho Inventory Staff khi có khai báo gửi hàng mới.

**Dấu vết:** BR-005 · **Ưu tiên:** S

**Tiêu chí xét tuyển**

- AC1: Cho Brand Admin tạo khai báo gửi hàng mới, Khi khai báo được lưu, Thì hệ thống sinh thông báo cho các tài khoản Inventory Staff.
- AC2: Cho khai báo chỉ được cập nhật chứ không phải tạo mới, Khi lưu thay đổi, Thì hệ thống không sinh thông báo "khai báo mới" lần nữa.

**Kiểm tra:** `test_FR_INV_28_notify_new_shipment`

## FR-INV-29 — Mở phiếu nạp trước khi thao tác

**Tuyên bố:** Hệ thống phải cho phép Inventory Staff mở phiếu nạp cho một slot trước khi thao tác, ghi nhận máy, slot, người thực hiện và thời điểm mở phiếu.

**Dấu vết:** BR-005 · **Ưu tiên:** M · **API:** `POST /refill-sessions`

**Tiêu chí xét tuyển**

- AC1: Cho Inventory Staff và slot `S` trên máy `M`, Khi mở phiếu nạp, Thì hệ thống tạo `RefillSession` trạng thái `STARTED` ghi `machine_id`, `slot_id`, `performed_by` và `started_at`.
- AC2: Cho phiếu vừa mở, Khi kiểm tra bản ghi, Thì `new_bottle_id` được phép là NULL — chai thay thế chọn sau, tại thời điểm đóng phiếu.
- AC3: Cho Brand Admin, Khi gọi endpoint mở phiếu nạp, Thì hệ thống từ chối với `FORBIDDEN_SCOPE` (FR-RFQ-11 — thương hiệu không trực tiếp thực hiện phiên nạp).

**Kiểm tra:** `test_FR_INV_29_open_refill_session`

## FR-INV-30 — Tạm ngưng cảnh báo cửa mở và dừng nhận đơn khi phiếu nạp đang mở
**Tuyên bố:** Hệ thống phải, khi máy có phiếu nạp còn mở: tạm ngưng cảnh báo cửa mở quá hạn theo FR-ALR-03, từ chối tạo đơn mới trên cả máy và không tạo lệnh xịt cho đơn đang chờ lượt (ADR-0015).

**Dấu vết:** BR-005, BR-006, BR-010 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1 (Tạm ngưng cảnh báo): Cho tồn tại `RefillSession` trạng thái `STARTED` trên máy `M`, Khi thiết bị báo cửa mở liên tục quá `DOOR_OPEN_ALERT_MIN`, Thì hệ thống không sinh cảnh báo FR-ALR-03 — kể cả khi máy đang ở chế độ NORMAL.
- AC2: Cho máy `M` không có phiếu nạp nào đang mở và không ở chế độ MAINTENANCE, Khi cửa mở quá `DOOR_OPEN_ALERT_MIN`, Thì hệ thống sinh cảnh báo bình thường.
- AC3 (Từ chối tạo đơn mới - ADR-0015): Cho máy `M` đang có phiếu nạp trạng thái `STARTED`, Khi kiosk gửi yêu cầu tạo đơn mới (`POST /kiosk/machines/{serialNumber}/orders`), Thì hệ thống từ chối với HTTP 409 `MACHINE_IN_MAINTENANCE` (hoặc `MACHINE_BUSY`).
- AC4 (Không tạo lệnh xịt đơn chờ lượt - ADR-0015): Cho đơn hàng đã thanh toán `PAID` đang chờ lượt trên máy `M`, Khi máy có phiếu nạp mở, Thì hệ thống tạm giữ đơn trong hàng đợi, tuyệt đối không tạo và gửi lệnh xịt xuống máy cho tới khi phiếu nạp được đóng.
- AC5 (Kiosk báo trước cho khách): Cho máy `M` đang có phiếu nạp trạng thái `STARTED`, Khi kiosk hỏi danh mục, Thì danh mục trả `operatingMode = MAINTENANCE` và kiosk hiện màn tạm ngưng trong `KIOSK_CATALOG_POLL_SEC`, không đợi khách đặt đơn; đóng hoặc hủy phiếu thì trở lại `NORMAL`.

> Ngoại lệ thứ hai của FR-ALR-03, bổ sung cho ngoại lệ chế độ MAINTENANCE.

**Kiểm tra:** `test_FR_INV_30_suppress_door_alert_during_refill`

---

## FR-INV-31 — Đóng phiếu nạp và khôi phục giám sát
**Tuyên bố:** Hệ thống phải yêu cầu Inventory Staff đóng phiếu nạp khi hoàn tất; tại thời điểm đóng phiếu, hệ thống khôi phục giám sát cảnh báo cửa mở và cho máy nhận đơn trở lại (ADR-0015).

**Dấu vết:** BR-005, BR-006 · **Ưu tiên:** M · **API:** `POST /inventory/refill-sessions/{id}/close`

**Tiêu chí xét tuyển**

- AC1: Cho phiếu nạp `F` trạng thái `STARTED`, checklist đã hoàn thành và đã chọn chai mới hợp lệ, Khi đóng phiếu, Thì `F` chuyển `COMPLETED`, ghi `completed_at`, và `new_bottle_id` khác NULL.
- AC2 (Cổng checklist): Cho checklist chưa hoàn thành, Khi yêu cầu đóng phiếu, Thì hệ thống từ chối (FR-INV-14).
- AC3 (Chai chưa chọn): Cho `new_bottle_id` chưa được cung cấp, Khi yêu cầu đóng phiếu, Thì hệ thống từ chối.
- AC4 (Khôi phục giám sát): Cho phiếu `F` vừa chuyển `COMPLETED`, Khi cửa tiếp tục mở quá `DOOR_OPEN_ALERT_MIN` sau thời điểm đóng phiếu, Thì hệ thống sinh cảnh báo FR-ALR-03 trở lại.
- AC5 (Mở nhận đơn trở lại - ADR-0015): Cho phiếu nạp trên máy `M` vừa đóng thành công, Khi kiosk tạo đơn hàng mới hoặc scheduler quét đơn `PAID` đang chờ lượt, Thì hệ thống cho phép tạo đơn và tiếp tục phát lệnh xịt bình thường.
- AC6 (Tem niêm phong, ADR-0038 mục 5.4): Khi đóng phiếu, yêu cầu phải kèm `sealCode` và `sealIntact = true`; chai mới phải là chai nền tảng và mã tem phải khớp (FR-INV-41).

**Kiểm tra:** `test_FR_INV_31_close_refill_session`, `test_FR_INV_41_*`

---

## FR-INV-32 — Chặn mở phiếu nạp khi máy đang bận
**Tuyên bố:** Hệ thống phải từ chối mở phiếu nạp trên máy còn lệnh xịt khách hàng đang hiệu lực hoặc đơn đang chờ thanh toán (ADR-0015).

**Dấu vết:** BR-002, BR-010 · **Ưu tiên:** M · ADR-0015 mục 4 · **API:** `POST /inventory/refill-sessions`

**Tiêu chí xét tuyển**

- AC1 (Có lệnh xịt đang hiệu lực): Cho máy `M` đang có lệnh xịt khách hàng ở trạng thái `SENT` hoặc `ACKED` (chưa nhận kết quả hoàn tất hoặc timeout), Khi Inventory Staff gửi yêu cầu mở phiếu nạp trên máy `M`, Thì hệ thống từ chối với HTTP 409 `MACHINE_BUSY`.
- AC2 (Có đơn chờ thanh toán): Cho máy `M` đang tồn tại đơn hàng ở trạng thái `CREATED` hoặc `PENDING_PAYMENT`, Khi Inventory Staff gửi yêu cầu mở phiếu nạp, Thì hệ thống từ chối với HTTP 409 `MACHINE_BUSY`.
- AC3 (Thành công): Cho máy `M` không còn đơn chờ thanh toán và không còn lệnh xịt nào đang hiệu lực, Khi Inventory Staff gửi yêu cầu mở phiếu nạp, Thì hệ thống chấp nhận tạo phiếu.

**Kiểm tra:** `test_FR_INV_32_reject_open_refill_when_machine_busy`

---

## FR-INV-33 — Nộp giấy tờ chứng minh hàng chính hãng
**Tuyên bố:** Hệ thống phải cho phép Brand Admin nộp giấy tờ chứng minh hàng chính hãng cho lô hàng gửi đến kho trong `RENTAL_MAX_STOCKING_DAYS` ngày kể từ lúc thanh toán hóa đơn (ADR-0013).

**Dấu vết:** BR-005, BR-008 · **Ưu tiên:** M · ADR-0013 mục 2 · **API:** `POST /inventory-batches/{id}/authenticity-documents`

**Tiêu chí xét tuyển**

- AC1 (Nộp giấy tờ): Cho Brand Admin của thương hiệu `B` sở hữu lô hàng `L`, thời gian từ lúc thanh toán hóa đơn `<= RENTAL_MAX_STOCKING_DAYS = 30` ngày, Khi gửi tệp tài liệu / chứng từ chứng minh hàng chính hãng (`documentUrl`, `documentType`), Thì hệ thống lưu thông tin chứng từ vào lô hàng `L`, đặt trạng thái xác minh `authenticity_status = 'PENDING'` và ghi AuditLog.
- AC2 (Phân quyền): Cho Brand Admin của thương hiệu khác, Khi nộp giấy tờ cho lô hàng `L`, Thì hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
- AC3 (Quá hạn nộp giấy tờ): Cho thời gian kể từ lúc thanh toán hóa đơn đã vượt quá `RENTAL_MAX_STOCKING_DAYS`, Khi gửi yêu cầu nộp giấy tờ, Thì hệ thống từ chối với HTTP 409 `DOCUMENT_SUBMISSION_EXPIRED`.
- AC4 (Hạn sử dụng, ADR-0048): Cho lô chưa có hạn, Khi nộp giấy tờ không kèm `expiryDate`, Thì hệ thống từ chối với `VALIDATION_ERROR` (`inv.batchExpiryRequired`). Cho lô chưa được duyệt, Khi nộp giấy tờ kèm `expiryDate`, Thì lô và mọi chai của lô mang hạn mới.

**Kiểm tra:** `test_FR_INV_33_submit_authenticity_documents`, `test_FR_INV_33_brand_sets_batch_expiry`

---

## FR-INV-34 — Phê duyệt giấy tờ chính hãng của lô hàng
**Tuyên bố:** Hệ thống phải cho phép Platform Super Admin duyệt hoặc từ chối giấy tờ chính hãng của lô hàng, kèm lý do bắt buộc khi từ chối (ADR-0013).

**Dấu vết:** BR-005, BR-008 · **Ưu tiên:** M · ADR-0013 mục 2 · **API:** `POST /inventory-batches/{id}/approve-authenticity`, `POST /inventory-batches/{id}/reject-authenticity`

**Tiêu chí xét tuyển**

- AC1 (Duyệt thành công): Cho lô hàng `L` đang có giấy tờ ở trạng thái `PENDING`, Khi Platform Super Admin gửi `POST /inventory-batches/{id}/approve-authenticity`, Thì lô chuyển sang `authenticity_status = 'APPROVED'`, ghi nhận `verified_by = current_user_id`, `verified_at = CURRENT_TIMESTAMP`, và thông báo cho Brand Admin.
- AC2 (Từ chối có lý do): Cho lô hàng `L` đang `PENDING`, Khi Platform Super Admin gửi `POST /inventory-batches/{id}/reject-authenticity` kèm `reason = "Chứng từ mờ không hợp lệ"`, Thì lô chuyển sang `authenticity_status = 'REJECTED'`, lưu lý do từ chối và thông báo cho Brand Admin.
- AC3 (Từ chối thiếu lý do): Cho yêu cầu từ chối nhưng không cung cấp trường `reason`, Khi gửi yêu cầu, Thì hệ thống từ chối với HTTP 400 `REASON_REQUIRED`.
- AC4 (Phân quyền): Cho người dùng không phải Platform Super Admin gọi duyệt/từ chối, Khi gửi yêu cầu, Thì hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.

**Kiểm tra:** `test_FR_INV_34_review_authenticity_documents`

---

## FR-INV-35 — Chặn lắp chai chưa có giấy tờ chính hãng được duyệt
**Tuyên bố:** Hệ thống phải từ chối lắp vào slot chai thuộc lô hàng chưa có giấy tờ chính hãng được duyệt (ADR-0013).

**Dấu vết:** BR-005, BR-008 · **Ưu tiên:** M · ADR-0013 mục 2 · **API:** `POST /inventory/refill-sessions/{id}/close`

**Tiêu chí xét tuyển**

- AC1 (Chặn lắp chai chưa duyệt): Cho chai `C` thuộc lô hàng `L` có `authenticity_status != 'APPROVED'` (`PENDING`, `REJECTED`, hoặc chưa nộp giấy tờ), Khi Inventory Staff chọn chai `C` để lắp vào slot trong phiên nạp (`new_bottle_id = C`), Thì hệ thống từ chối với HTTP 409 `BATCH_NOT_APPROVED` và ngăn không cho đóng phiên nạp.
- AC2 (Cho phép khi đã duyệt): Cho chai `C` thuộc lô hàng đã có `authenticity_status = 'APPROVED'`, Khi chọn chai `C` để nạp vào slot, Thì hệ thống chấp nhận lắp chai và đóng phiên nạp thành công.

**Kiểm tra:** `test_FR_INV_35_reject_install_unapproved_batch_bottle`

## FR-INV-36 — Việc cần nạp

**Tuyên bố:** Hệ thống phải liệt kê cho Inventory Staff các slot cần lắp hoặc thay chai, kèm lý do chưa làm được và chai gợi ý lắp (ADR-0026).

**Dấu vết:** BR-005, BR-008 · **Ưu tiên:** M · ADR-0026 · **API:** `GET /refill-worklist`

**Tiêu chí xét tuyển**

- AC1 (Lắp chai đầu tiên): Cho slot có hóa đơn `DRAFT` đã thanh toán, Khi Inventory Staff xem việc cần nạp, Thì slot có mặt với loại `FIRST_INSTALL`.
- AC2 (Yêu cầu bổ sung): Cho slot có yêu cầu bổ sung đang mở, Khi xem việc cần nạp, Thì slot có loại `REFILL_REQUEST`; yêu cầu còn `SUBMITTED` thì lý do chặn là `REQUEST_NOT_APPROVED`.
- AC3 (Sắp hết): Cho slot đang bán dưới ngưỡng sắp hết và không có yêu cầu bổ sung, Khi xem việc cần nạp, Thì slot có loại `LOW_STOCK`. Slot đang bán còn đủ không có trong danh sách.
- AC4 (Lý do chặn): Cho việc chưa làm được, Khi xem việc cần nạp, Thì lý do là `PRODUCT_NOT_ASSIGNED` nếu chưa gán sản phẩm, `NO_STOCK` nếu kho không có chai còn hạn của sản phẩm, `NEEDS_DECANT` nếu kho chỉ có chai gốc chưa chiết (ADR-0038 mục 5.4), `DOCS_NOT_APPROVED` nếu có chai nền tảng nhưng không lô nào đã duyệt giấy tờ.
- AC5 (Chai gợi ý lắp được): Cho kho có nhiều chai lắp được của sản phẩm, Khi xem việc cần nạp, Thì chai gợi ý là chai nền tảng hết hạn sớm nhất, và đóng phiếu nạp với chai đó thì máy chủ chấp nhận.
- AC6 (Quyền): Cho tài khoản không có `inventory.manage`, Khi gọi `GET /refill-worklist`, Thì hệ thống trả 403.

**Kiểm tra:** `test_FR_INV_36_*` (`tests/integration/test_inv_refill_worklist.test.ts`)

## FR-INV-37 — Hủy phiếu nạp

**Tuyên bố:** Hệ thống phải cho phép Inventory Staff hủy phiếu nạp đang mở mà không lắp chai, kèm lý do bắt buộc (ADR-0028).

**Dấu vết:** BR-005, BR-010 · **Ưu tiên:** M · ADR-0028 · **API:** `POST /refill-sessions/{id}/cancel`

**Tiêu chí xét tuyển**

- AC1 (Máy bán lại ngay): Cho phiếu `STARTED` là phiếu mở duy nhất trên máy, Khi Inventory Staff hủy kèm lý do, Thì phiếu chuyển `CANCELLED`, lý do ghi vào ghi chú và nhật ký, slot giữ nguyên chai cũ, và máy nhận đơn mới ngay.
- AC2 (Bắt buộc lý do): Cho yêu cầu hủy có lý do rỗng, Khi gửi, Thì hệ thống từ chối với `VALIDATION_ERROR` và phiếu vẫn `STARTED`.
- AC3 (Chỉ phiếu đang mở): Cho phiếu không còn `STARTED`, Khi hủy, Thì hệ thống từ chối với `REFILL_SESSION_NOT_OPEN`.
- AC4 (Gỡ yêu cầu bổ sung): Cho phiếu đã gắn yêu cầu bổ sung (FR-RFQ-08), Khi hủy phiếu, Thì yêu cầu giữ trạng thái và không còn gắn phiếu nào, và gắn được với phiếu mở sau.
- AC5 (Quyền): Cho Brand Admin, Khi gọi hủy phiếu, Thì hệ thống trả 403.

**Kiểm tra:** `test_FR_INV_37_*` (`tests/integration/test_adr_0028_sales_stop_cancel_bell.test.ts`)

---

## FR-INV-38 — Bằng chứng camera cho phiếu nạp

**Tuyên bố:** Hệ thống phải cho Operations Staff hoặc Platform Super Admin, không phải người đã nạp, gắn đoạn video hoặc ảnh từ camera an ninh vào phiếu nạp; Brand Admin xem được bằng chứng phiếu nạp của thương hiệu mình (ADR-0032).

**Dấu vết:** BR-005, BR-012 · **Ưu tiên:** M · ADR-0032 · **API:** `GET /refill-sessions/{id}/evidence-window`, `GET|POST /refill-sessions/{id}/evidence`

**Tiêu chí xét tuyển**

- AC1 (Không tự làm chứng): Cho phiếu nạp do một nhân sự thực hiện, Khi chính người đó tải bằng chứng, Thì hệ thống trả 403 `EVIDENCE_SELF_REVIEW`; người khác có `machine.operate` thì tải được.
- AC2 (Inventory Staff): Cho Inventory Staff, Khi tải lên hoặc xem bằng chứng phiếu nạp, Thì hệ thống trả 403.
- AC3 (Khung giờ): Khoảng ghi phải giao khoảng từ lúc mở tới lúc đóng (hoặc hủy) phiếu, nới `CAMERA_WINDOW_PADDING_SEC`; không giao thì 400.
- AC4 (Phạm vi thương hiệu): Cho Brand Admin của thương hiệu sở hữu phiếu, Khi xem, Thì thấy bằng chứng kèm đường dẫn có hạn; thương hiệu khác trả `FORBIDDEN_SCOPE`. Brand Admin không tải lên được.
- AC5 (Hạn lưu): Bằng chứng phiếu nạp tải lên quá `CAMERA_REFILL_EVIDENCE_RETENTION_DAYS` ngày bị job xóa tệp, dòng còn `purged_at`.
- AC6 (Sự kiện chai): Bằng chứng gắn được với một sự kiện chai (FR-MCH-23) theo cùng quy tắc: người chịu trách nhiệm sự kiện không tự làm chứng (`EVIDENCE_SELF_REVIEW`), khung giờ từ lúc rút tới lúc mở khóa nới `CAMERA_WINDOW_PADDING_SEC`, cùng hạn lưu với bằng chứng phiếu nạp (ADR-0066 mục 5).

**Kiểm tra:** `test_FR_INV_38_*` (`tests/integration/test_evd_camera_evidence.test.ts`)

---

## FR-INV-39 — Yêu cầu trích hình phiếu nạp

**Tuyên bố:** Hệ thống phải cho Brand Admin yêu cầu trích hình một phiếu nạp của thương hiệu mình trong `CAMERA_FOOTAGE_REQUEST_MAX_DAYS` ngày, và thông báo kết quả: đã đính hình hoặc không có hình kèm lý do (ADR-0032).

**Dấu vết:** BR-005, BR-012 · **Ưu tiên:** M · ADR-0032 · **API:** `POST /refill-sessions/{id}/footage-requests`, `GET /footage-requests`, `POST /footage-requests/{id}/resolve`

**Tiêu chí xét tuyển**

- AC1 (Gửi yêu cầu): Cho phiếu nạp của thương hiệu mình mở chưa quá `CAMERA_FOOTAGE_REQUEST_MAX_DAYS` ngày, Khi Brand Admin gửi kèm lý do, Thì yêu cầu `OPEN` và mọi tài khoản nền tảng có `machine.operate` nhận thông báo; quá hạn trả `FOOTAGE_REQUEST_EXPIRED`; phiếu của thương hiệu khác trả `FORBIDDEN_SCOPE`.
- AC2 (Một yêu cầu mở): Cho phiếu đã có yêu cầu đang mở, Khi gửi thêm, Thì `FOOTAGE_REQUEST_ALREADY_OPEN` (cưỡng chế bằng `uq_footage_request_open`).
- AC3 (Đã đính hình): Đóng `FULFILLED` khi phiếu nạp chưa có bằng chứng còn hiệu lực trả `EVIDENCE_REQUIRED`; có thì đóng được và Brand Admin đã gửi nhận thông báo.
- AC4 (Không có hình): Đóng `UNAVAILABLE` bắt buộc ghi lý do (thiếu thì 400); Brand Admin nhận thông báo kèm lý do.
- AC5 (Khóa bằng chứng): Sau khi một yêu cầu của phiếu đã đóng, bằng chứng của phiếu không gỡ được (`EVIDENCE_TARGET_CLOSED`).
- AC6 (Danh sách): Brand Admin chỉ thấy yêu cầu của thương hiệu mình; Inventory Staff không xem được.
- AC7 (Giao người): Yêu cầu giao người vận hành phụ trách máy (FR-MCH-22), trừ khi người đó là người đã nạp; người được giao nhận thông báo. Hệ thống tự tạo thêm yêu cầu cho sự kiện chai (FR-MCH-23 AC5) với `requestedBy` rỗng; lọc được theo `slotBottleEventId` (ADR-0066 mục 5).

**Kiểm tra:** `test_FR_INV_39_*` (`tests/integration/test_evd_camera_evidence.test.ts`)

---

## FR-INV-40 — Chiết chai gốc sang chai nền tảng (khóa tạo mới với Inventory Staff theo ADR-0061)

**Tuyên bố:** Hệ thống lưu trữ lịch sử các phiếu chiết chai gốc sang chai nền tảng (ADR-0038 mục 5.2, 5.3, ADR-0041). Theo ADR-0061, quy trình cũ được giữ để xem lịch sử, nhưng Inventory Staff không còn được tạo phiếu chiết mới (`POST /decant-sessions` trả `FORBIDDEN_SCOPE`) và không được xem mã tem trên hệ thống.

**Dấu vết:** BR-005, BR-008 · **Ưu tiên:** M · ADR-0038, ADR-0041 · **API:** `POST /decant-sessions`, `GET /decant-sessions`, `GET /decant-sessions/{id}`, `GET /decant-sessions/{id}/seal-labels`, `POST /decant-sessions/{id}/cancel`

**Tiêu chí xét tuyển**

- AC1 (Chiết): Cho lô có ít nhất `n` chai gốc `IN_STOCK`, Khi Inventory Staff tạo phiếu chiết với `originalCount = n`, các dung tích rót ra và ít nhất một ảnh, Thì trong một transaction `n` chai gốc (xếp theo mã) chuyển `DECANTED` còn 0 ml, và mỗi dung tích rót ra thành một chai nền tảng `IN_STOCK` cùng lô, cùng hạn dùng, có mã tem riêng. Một chai gốc ra nhiều chai nền tảng, và nhiều chai gốc vào một chai, đều được.
- AC2 (Cân ml): Cho tổng ml rót ra lớn hơn tổng ml của các chai gốc, Khi tạo phiếu, Thì hệ thống từ chối với `VALIDATION_ERROR` và không chai nào đổi.
- AC3 (Hao hụt): Cho hao hụt vượt `DECANT_LOSS_MAX_PERCENT` phần trăm ml vào, Khi tạo phiếu không có ghi chú, Thì hệ thống từ chối; có ghi chú thì tạo được và Brand Admin của thương hiệu nhận thông báo.
- AC4 (Đầu vào sai): Không đủ chai gốc `IN_STOCK`, thiếu ảnh, hoặc một chai nền tảng vượt `PLATFORM_BOTTLE_MAX_ML` ml thì hệ thống trả `VALIDATION_ERROR`.
- AC5 (Đồng thời): Cho hai phiếu chiết cùng lúc trên một lô, Khi cả hai chạy, Thì không chai gốc nào bị dùng hai lần.
- AC6 (Phạm vi): Brand Admin chỉ xem phiếu chiết của thương hiệu mình và không thấy mã tem; phiếu của thương hiệu khác trả `FORBIDDEN_SCOPE`. Chỉ Inventory Staff và Super Admin in lại tem.
- AC7 (Không lộ mã tem): Mã tem không có trong AuditLog và thông báo.
- AC8 (Hủy phiếu nhập sai, ADR-0041): Cho phiếu chưa hủy mà mọi chai nền tảng còn `IN_STOCK` và chưa dùng ml nào, Khi Inventory Staff xác thực lại và hủy phiếu kèm lý do, Thì trong một transaction chai gốc về `IN_STOCK` với đúng số ml lúc chiết, chai nền tảng của phiếu bị xóa, phiếu ghi người hủy, lý do và các chai đã đổi, và lô không còn cộng phiếu này vào ml đã chiết. Phiếu chiết sau đó của lô đánh số chai nền tảng tiếp theo, không dùng lại mã đã xóa. Phiếu đã hủy, hoặc có chai nền tảng đã lắp, đã dùng hay đã điều chỉnh, thì trả `DECANT_NOT_CANCELLABLE` và không chai nào đổi; thiếu lý do trả `VALIDATION_ERROR`.

**Kiểm tra:** `test_FR_INV_40_*` (`tests/integration/test_inv_decant.test.ts`)

## FR-INV-41 — Chỉ lắp chai nền tảng có tem nguyên vẹn

**Tuyên bố:** Hệ thống phải chỉ cho lắp vào slot chai nền tảng, và yêu cầu nhân viên nhập đúng mã tem niêm phong trên nắp chai và xác nhận tem còn nguyên vẹn khi đóng phiếu nạp (ADR-0038 mục 5.4).

**Dấu vết:** BR-005, BR-008 · **Ưu tiên:** M · ADR-0038 · **API:** `POST /refill-sessions/{id}/close`

**Tiêu chí xét tuyển**

- AC1 (Chai gốc): Cho chai mới là chai gốc, Khi đóng phiếu nạp, Thì hệ thống từ chối với `BOTTLE_NOT_DECANTED` (409).
- AC2 (Mã tem): Cho mã tem không khớp chai đã chọn, Khi đóng phiếu, Thì hệ thống từ chối với `SEAL_CODE_INVALID` (409) và không lắp. Mã so sánh không phân biệt hoa thường, bỏ dấu gạch và khoảng trắng.
- AC3 (Tem nguyên vẹn): Cho `sealIntact` khác `true`, Khi đóng phiếu, Thì hệ thống trả `VALIDATION_ERROR`.
- AC4 (Cùng người chiết và lắp): Cho người lắp cũng là người đã chiết chai đó, Khi đóng phiếu, Thì vẫn lắp được, và phiếu nạp, lịch sử chai hiện nhãn "cùng người chiết và lắp".

**Kiểm tra:** `test_FR_INV_41_*` (`tests/integration/test_inv_refill_sessions.test.ts`)

## FR-INV-42 — Cấp chai nền tảng rỗng cho thương hiệu

**Tuyên bố:** Hệ thống phải quản lý quy trình cấp chai nền tảng rỗng theo số lượng: Brand Admin gửi yêu cầu (hoặc hủy khi còn `REQUESTED`), Inventory Staff xác nhận xuất chai rỗng (`ISSUED`, hoặc tạo thẳng phiếu xuất), và Brand Admin xác nhận số lượng thực nhận (`RECEIVED` hoặc `DISCREPANCY` bắt buộc ghi chú) (ADR-0061).

**Dấu vết:** BR-005 · **Ưu tiên:** M · ADR-0061 · **API:** `GET /empty-bottle-issues`, `POST /empty-bottle-issues`, `POST /empty-bottle-issues/{id}/issue`, `POST /empty-bottle-issues/{id}/confirm-receipt`, `POST /empty-bottle-issues/{id}/cancel`

**Tiêu chí xét tuyển**

- AC1 (Yêu cầu & xuất): Brand Admin tạo yêu cầu `REQUESTED` (`requestedQuantity > 0`), Inventory Staff nhận thông báo và xác nhận xuất (`ISSUED`, `issuedQuantity > 0`).
- AC2 (Xác nhận nhận & lệch số lượng): Brand Admin xác nhận nhận đủ chuyển `RECEIVED`; nhận khác số đã xuất chuyển `DISCREPANCY` và bắt buộc `discrepancyNotes`.
- AC3 (Không xuất ít hơn yêu cầu, ADR-0065 mục 3): Cho yêu cầu `REQUESTED`, Khi Inventory Staff xác nhận xuất với `issuedQuantity` nhỏ hơn số lớn hơn giữa `requestedQuantity` và `ceil(plannedVolumeMl / PLATFORM_BOTTLE_MAX_ML)`, Thì hệ thống từ chối với `VALIDATION_ERROR` (`inv.emptyIssueQuantityBelowRequested`). Xuất nhiều hơn vẫn được.
- AC4 (Bước gửi hàng, ADR-0065 mục 2): Cho slot chưa có phiếu chai rỗng đã nhận (`RECEIVED` hoặc `DISCREPANCY`), Khi Brand Admin xem các bước để slot bắt đầu bán, Thì bước gửi hàng về kho ở trạng thái chờ và không có nút khai báo.

**Kiểm tra:** `test_FR_INV_42_empty_bottle_issue_flow`

## FR-INV-43 — Đóng phiếu nạp phải thấy bình

**Tuyên bố:** Hệ thống phải từ chối đóng phiếu nạp khi công tắc bình của slot báo không có bình, và lưu trên phiếu trạng thái công tắc lúc đóng cùng việc có thấy bình được rút ra rồi cắm lại trong lúc phiếu mở; công tắc chưa xác định thì vẫn cho đóng và ghi rõ máy không xác nhận được bình (ADR-0062 mục 2).

**Dấu vết:** BR-005, BR-008 · **Ưu tiên:** M · ADR-0062 · **API:** `POST /refill-sessions/{id}/close`; bằng chứng ở `RefillSession.bottlePresenceAtClose`, `bottleSwapObserved`

**Tiêu chí xét tuyển**

- AC1 (Không thấy bình): Cho công tắc của slot báo `ABSENT` (bản tin gần nhất của máy `ONLINE`, không cũ quá `MACHINE_OFFLINE_SEC`), Khi đóng phiếu, Thì hệ thống từ chối với 409 `BOTTLE_NOT_DETECTED`, phiếu vẫn `STARTED`, không lắp chai. Kiểm sau mã tem (FR-INV-41).
- AC2 (Thấy bình): Cho công tắc báo `PRESENT`, Khi đóng phiếu, Thì phiếu lưu `bottle_presence_at_close = PRESENT`, và `bottle_swap_observed = true` nếu trong lúc phiếu mở máy đã báo `ABSENT` rồi sau đó báo `PRESENT`, ngược lại `false`.
- AC3 (Chưa xác định): Cho công tắc báo `UNKNOWN`, bản tin cũ, máy không `ONLINE` hoặc chưa có bản tin, Khi đóng phiếu với mã tem và ảnh như FR-INV-41, Thì phiếu đóng được, lưu `bottle_presence_at_close = UNKNOWN`, web hiện "máy không xác nhận được bình".
- AC4: Đóng phiếu gỡ khóa slot của FR-MCH-21. Phiếu đóng trước ADR-0062 để trống hai cột bằng chứng.

**Kiểm tra:** `test_FR_INV_43_*` (`tests/integration/test_adr0062_bottle_removal.test.ts`, `tests/unit/bottle-presence.test.ts`)
