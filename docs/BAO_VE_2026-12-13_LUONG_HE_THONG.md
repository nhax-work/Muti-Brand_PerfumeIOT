# ScentStation — Luồng hệ thống và phần bảo vệ của bạn

Ngày rà soát: **12/12/2026**. Mốc code: **`b765e7df`**, nhánh `feat/mqtt-monitor-web-test-controls`.

Tài liệu phục vụ buổi bảo vệ 45 phút ngày 13/12. Phần bạn phụ trách chính là **phiếu nạp, phiếu bảo trì, MQTT và phần cứng**. Các phần còn lại được giải thích để bạn nối được nghiệp vụ từ đầu đến cuối.

Đây là kết quả đối chiếu code, contract, ADR và các bài kiểm thử trong repo. **Có code không đồng nghĩa cloud, APK và ESP đang chạy đúng cùng phiên bản**. Trước demo phải kiểm tra phiên bản thực tế; tài liệu này không xác nhận đã chạy tải trên bo hôm nay.

Đọc tiếp: [Kịch bản 45 phút và hỏi đáp](BAO_VE_2026-12-13_DEMO_HOI_DAP.md) · [Thẻ nhớ trước giờ bảo vệ](BAO_VE_2026-12-13_THE_NHO.md).

## 1. Câu giới thiệu hệ thống nên nói

> ScentStation là nền tảng cho nhiều thương hiệu thuê các slot trên máy trải nghiệm nước hoa. Nền tảng quản lý hợp đồng, tiền thuê, hàng hóa, nạp và bảo trì. Khách chọn sản phẩm, thanh toán trên kiosk rồi bấm nút vật lý để nhận một lượt xịt. Backend quản lý giao dịch; ESP điều khiển bơm, van, đèn và các cơ chế bảo vệ tại máy.

**Mô hình kinh doanh:** nền tảng thu tiền thuê slot và dịch vụ lưu trữ; doanh thu trải nghiệm nước hoa được đối soát cho thương hiệu theo chính sách. Không trình bày thành hệ thống bán máy hoặc nền tảng mặc định ăn phần trăm mỗi lượt xịt. Hàng đã thanh lý có chủ sở hữu doanh thu khác hàng đang thuộc thương hiệu.

### Ai làm gì?

| Tác nhân | Công việc chính | Giới hạn cần nhớ |
|---|---|---|
| Khách tại kiosk | Chọn sản phẩm, trả tiền, bấm nút, gửi phản ánh sự cố | Không cần tài khoản thương hiệu |
| Brand Admin | Đăng ký, hợp đồng, thuê slot, sản phẩm, yêu cầu nạp, xem báo cáo của mình | Không được điều khiển TEST hoặc xem dữ liệu thương hiệu khác |
| Super Admin | Quản trị nền tảng, tài khoản, cấu hình thương mại và máy, đối soát | Thao tác nhạy cảm vẫn có kiểm quyền và xác thực lại |
| Operations Staff | Theo dõi máy, xử lý bảo trì, thử máy, cảnh báo và sự cố | Không mặc nhiên được toàn bộ quyền tài chính |
| Inventory Staff | Nhận hàng, kiểm hàng, chiết chai, nạp, trả hàng, xử lý hư hỏng | TEST theo ngữ cảnh phiếu hợp lệ; không tự quản trị tất cả máy |

Quyền được kiểm ở API. Ẩn nút trên giao diện không phải biện pháp bảo mật duy nhất.

### Kiến trúc đang có

```mermaid
flowchart LR
    Brand[Web thương hiệu] --> HTTP[API NestJS / Fastify]
    Admin[Web quản trị] --> HTTP
    Staff[App nhân viên Flutter] --> HTTP
    Kiosk[Kiosk Android Flutter] --> HTTP
    HTTP <--> DB[(PostgreSQL)]
    HTTP <--> Pay[PayOS / webhook xác thực]
    HTTP <--> Broker[MQTT Mosquitto]
    Broker <--> ESP[ESP32]
    ESP --> Loads[Bơm / van / đèn / còi]
    Inputs[Nút / cảm biến cửa] --> ESP
```

- Backend là **modular monolith**, có các module nghiệp vụ; không gọi là microservices chỉ vì có nhiều thư mục.
- Backend dùng TypeScript, NestJS/Fastify, Kysely và PostgreSQL. Admin web dùng React/Ant Design; kiosk và app nhân viên có bản Flutter.
- HTTP dùng cho web/app gọi nghiệp vụ. MQTT dùng cho trao đổi với ESP. Web không cần giữ tài khoản MQTT của bo.
- Hàng lệnh giao dịch và cơ chế chống trùng dựa chủ yếu vào **PostgreSQL + trạng thái/token**, không nên nói Redis đang là hàng đợi nghiệp vụ nếu không có bằng chứng triển khai.
- Tài liệu hợp đồng giao diện nằm ở [OpenAPI](../spec/contracts/openapi.yaml) và [MQTT](../spec/contracts/mqtt.md). API và firmware phải hiểu cùng phiên bản giao thức.

Nguồn: [AppModule](../apps/api/src/app.module.ts), [cấu trúc dự án](../spec/PROJECT.md), [DashboardPage](../apps/admin-web/src/routes/dashboard/DashboardPage.tsx).

## 2. Sáu luồng chính và cách nối thành một câu chuyện

```mermaid
flowchart TD
    A[1. Tạo tài khoản Brand / xác minh email] --> C[3. Chấp nhận hợp đồng khung]
    C --> B[2. Chọn slot / gói / giữ chỗ]
    B --> D[Chấp nhận phụ lục / thanh toán thuê]
    D --> E[Nhận hàng / kiểm hàng / chiết chai]
    E --> F[4. Phiếu nạp / test / checklist / lắp chai]
    F --> G[Khách mua lượt xịt / MQTT / ESP]
    G --> H[6. Dashboard / tồn kho / cảnh báo]
    H --> I[5. Phiếu bảo trì khi có sự cố]
    I --> J[Xử lý / test / checklist PASS]
    J --> G
```

**Hợp đồng khung phải được chấp nhận trước khi thuê**, dù nhóm gọi hợp đồng là luồng số 3. Đừng demo thứ tự số một cách máy móc.

### Luồng 1 — Tạo tài khoản thương hiệu

1. Người dùng đăng ký thông tin thương hiệu và tài khoản quản trị thương hiệu.
2. Backend kiểm dữ liệu, tính duy nhất và lưu mật khẩu bằng hàm băm; không lưu mật khẩu rõ.
3. Gửi thông tin xác minh email. Xác minh thành công mới đi tiếp các nghiệp vụ yêu cầu email đã xác thực.
4. Đăng nhập lấy access/refresh token; API kiểm quyền và phạm vi thương hiệu.
5. Hoàn thiện hồ sơ, chấp nhận hợp đồng khung hiện hành trước checkout thuê slot.
6. Hồ sơ pháp lý và thông tin nhận tiền được dùng ở bước đối soát theo điều kiện tương ứng. **Không đánh đồng xác minh email với duyệt pháp lý**.

Các nhánh cần biết: email trùng, mã hết hạn/sai, gửi lại có giới hạn, đăng nhập sai nhiều lần bị khóa tạm, reset mật khẩu, logout/thu hồi phiên. Refresh token có cơ chế băm và rotation; thay đổi quyền không chỉ thay giao diện.

**Demo:** dùng tài khoản chuẩn bị sẵn để không phụ thuộc email trực tiếp; nếu mở đăng ký thật, tránh tạo nhiều tài khoản rác trên cloud.

Nguồn: [AuthService](../apps/api/src/modules/auth/auth.service.ts), [AccessGuard](../apps/api/src/modules/auth/access.guard.ts), [băm mật khẩu](../apps/api/src/modules/auth/password.ts), [brand scope](../apps/api/src/shared/scoping/brand-scope.ts).

### Luồng 2 — Thuê slot

1. Brand xem máy/địa điểm và slot đủ điều kiện cho thuê.
2. Chọn slot, gói thuê và gói lưu trữ. Có thể gom nhiều slot vào một checkout.
3. Backend kiểm email, hợp đồng hiện hành, giá niêm yết, slot được bật, tình trạng thuê và giữ chỗ.
4. Giữ chỗ có hạn; giao dịch DB và khóa dòng ngăn hai brand cùng chiếm một slot.
5. Xem/chấp nhận phụ lục cho checkout rồi thanh toán.
6. Webhook hợp lệ cập nhật thanh toán cho các rental trong cùng checkout. Mỗi rental có vòng đời riêng sau đó.
7. Đã trả tiền nhưng chưa nạp hàng vẫn có thể là `DRAFT`: cần đọc thêm `paid_at`, không chỉ nhìn tên trạng thái.
8. Lắp chai đầu tiên kích hoạt kỳ thuê; có cơ chế tự kích hoạt sau thời hạn chờ nạp tối đa, không được nói cứ không nạp là thuê không bao giờ tính ngày.

| Điều kiện/chính sách trong repo | Giá trị hoặc ý nghĩa |
|---|---|
| Gói thời hạn | 3 / 6 / 12 tháng |
| Giữ chỗ checkout | 15 phút |
| Giới hạn giữ chỗ chưa thanh toán của brand | 5 slot |
| Chờ nạp tối đa trước tự kích hoạt | 30 ngày |
| Đổi slot mua nhầm | Một lần, trong 48 giờ sau thanh toán, chưa lắp chai, slot đích hợp lệ cùng giá |
| Gần hết hạn / ân hạn | Có nhắc hạn và giai đoạn GRACE theo chính sách, không xóa lịch sử thuê |

**Điểm vừa sửa:** admin tắt slot phải chặn cả danh sách cho thuê, checkout và đổi slot. Cờ bật/tắt quản trị độc lập trạng thái có hàng/rỗng. Không lấy `AVAILABLE` làm điều kiện duy nhất.

Nguồn: [SltService](../apps/api/src/modules/slt/slt.service.ts), [ADR-0014](../spec/decisions/0014-an-han-chu-dong-khong-gia-han-va-doi-slot.md), [ADR-0052](../spec/decisions/0052-slot-switch-machine-events-test-input.md). Các con số chính sách đối chiếu [constraints](../apps/api/src/shared/config/constraints.generated.ts).

### Luồng 3 — Hợp đồng

Phân biệt hai đối tượng:

| Loại | Khi nào | Chứng cứ |
|---|---|---|
| Hợp đồng khung | Brand đồng ý điều khoản nền tảng hiện hành trước thuê | Phiên bản, người chấp nhận, thời điểm, thông tin chấp nhận và hash nội dung |
| Phụ lục checkout | Gắn giao dịch thuê cụ thể | Snapshot slot/gói/giá/thời hạn và lần chấp nhận |

Không sửa bản đã ký để thay giá cho quá khứ. Khi điều khoản thay đổi cần phiên bản mới và quy tắc chấp nhận tương ứng. Lưu vết điện tử/hash **không đồng nghĩa đã tích hợp dịch vụ chữ ký số được chứng thực**.

Nói ngắn: “Hợp đồng khung xác định quan hệ; phụ lục chốt giao dịch thuê cụ thể. Dữ liệu lịch sử là snapshot để cấu hình hiện tại thay đổi không viết lại giao dịch cũ.”

Nguồn: [BND](../spec/modules/BND.md), [SLT](../spec/modules/SLT.md), [SltService](../apps/api/src/modules/slt/slt.service.ts).

## 3. Luồng 4 — Phiếu nạp: phần bạn phải nói kỹ nhất

### 3.1 Phân biệt ba việc dễ bị hỏi lẫn

| Việc | Đối tượng | Đã thay đổi chai lắp trên máy chưa? |
|---|---|---|
| Brand xin bổ sung hàng | `RefillRequest` | Chưa |
| Nhân viên mở phiên nạp | `RefillSession` ở `STARTED` | Chưa ghi nhận hoàn tất lắp chai |
| Đóng phiên nạp hợp lệ | Session `COMPLETED`, cập nhật chai/slot | Có, được ghi nhận trong giao dịch DB |

Yêu cầu nạp là đề nghị nghiệp vụ. Phiên nạp là lần thực hiện thực tế. Không lấy nút “chấp nhận yêu cầu” làm bằng chứng máy đã có chai mới.

### 3.2 Chuỗi hàng hóa trước khi ra máy

```mermaid
flowchart LR
    P[Sản phẩm] --> S[Khai báo gửi hàng / ảnh]
    S --> R[Tiếp nhận thực tế / đối soát chênh lệch]
    R --> B[Lô / chai gốc / kiểm duyệt]
    B --> D[Chiết sang chai nền tảng / niêm phong]
    D --> F[Phiếu nạp]
    F --> I[Chai đang lắp tại slot]
```

- Số lượng khai báo khác số thực nhận phải có lý do. Tổng tối thiểu lô gửi và dung tích từng chai là hai đại lượng khác nhau.
- Chai gốc và chai nền tảng là hai loại. Chai gốc không được dùng thay thẳng chai nền tảng ở bước lắp.
- Lô/chai phải đúng chủ sở hữu, đúng brand, sản phẩm, còn hạn và đủ trạng thái kiểm duyệt.
- Chiết không được tạo tổng dung tích vượt lượng nguồn. Hao hụt vượt ngưỡng cần xác nhận/lý do theo chính sách.
- Mã niêm phong và xác nhận seal được kiểm lúc lắp. Phần mềm kiểm thông tin và xác nhận con người, không tự phân tích hóa học để chứng minh nước hoa thật.

Nguồn: [InvService](../apps/api/src/modules/inv/inv.service.ts), [module INV](../spec/modules/INV.md).

### 3.3 Luồng trên web/app và điều kiện mở phiếu

1. Nhân viên vào **Kho & bổ sung → Phiếu nạp** hoặc màn tương ứng trên Staff app.
2. Chọn việc cần nạp. Mở từ dòng công việc thì **máy và slot khóa theo dòng**, không được đổi sang slot khác.
3. Backend khóa dữ liệu máy/slot, kiểm máy có bận không, rental/brand có phù hợp không và có phiên nạp đang mở trên slot không.
4. Ghi session `STARTED`, liên kết yêu cầu nạp nếu có và ghi audit.
5. Từ thời điểm này, **cả máy không nhận đơn mới**. Phiên nạp đang mở là một cổng chặn riêng, không nhất thiết đổi `operating_mode` sang `MAINTENANCE`.
6. Quyền mở cửa phục vụ công việc được gửi xuống máy theo cơ chế cấp quyền có thời hạn; không phải cấp điện tự động cho một chốt khóa cơ chưa được triển khai.

Backend kiểm các trạng thái đơn/lệnh bận theo truy vấn hiện có; đừng nói mở phiếu sẽ tự hủy đơn khách để giành máy. Nên demo khi máy rảnh hoàn toàn.

### 3.4 Thực hiện nạp đến hoàn tất — đúng thứ tự mới

```mermaid
flowchart TD
    A[STARTED / nhận việc] --> B[Tháo chai cũ / lắp chai mới thực tế]
    B --> C[Vào TEST / quan sát bơm van tia xịt]
    C --> D[DỪNG TẢI / thoát TEST]
    D --> E[Người thực hiện xác nhận đã test]
    E --> F[Checklist / chọn chai / xác nhận seal]
    F --> G[Đóng phiếu / transaction]
    G --> H[COMPLETED / cập nhật chai và slot]
    A --> X[Hủy có lý do]
```

**Bước test là lời xác nhận của người thực hiện**, có thể thực hiện bằng giao diện TEST hoặc trực tiếp tại máy. Chỉ mở bảng TEST không được coi là PASS. API yêu cầu `machineTestConfirmed: true` và ghi audit.

Trong giao dịch đóng phiếu, backend kiểm lại thay vì tin toàn bộ lựa chọn cũ trên form:

- Phiếu còn `STARTED`, đúng ngữ cảnh và quyền.
- Máy đã thoát TEST, không hoàn tất phiếu khi tải thử vẫn có thể hoạt động.
- Rental/brand/slot vẫn cho phép nạp.
- Chai mới là chai nền tảng, đúng brand/chủ sở hữu/sản phẩm, còn hạn, `IN_STOCK`, lô được duyệt.
- Mã seal đúng và nhân viên xác nhận niêm phong nguyên vẹn.
- Gỡ liên kết chai cũ, ghi trạng thái chai phù hợp, lắp chai mới và cập nhật lượng còn lại ở slot.
- Ghi session `COMPLETED`, hoàn tất yêu cầu nạp liên quan và kích hoạt kỳ thuê đầu tiên nếu đủ điều kiện.
- Audit và dữ liệu nghiệp vụ cùng transaction: lỗi giữa chừng phải rollback, không để session xong nhưng slot chưa có chai.

**Hủy phiếu:** phải có lý do; không giả lập đã lắp chai. Hủy liên kết/phiên theo nghiệp vụ. Cổng chặn máy chỉ hết khi không còn công việc chặn khác; không mặc định hủy một phiếu là máy luôn bán lại ngay.

### 3.5 Vì sao không được chọn slot khác trong TEST của phiếu nạp?

Một phiếu là một công việc được phép trên slot xác định. Cho đổi sang slot khác sẽ vượt phạm vi công việc và có thể tiêu hao hàng brand khác. Backend kiểm ngữ cảnh `REFILL` và slot của phiếu, áp dụng cả tài khoản quyền cao. Muốn kiểm toàn máy thì vào phiên TEST ngữ cảnh máy với quyền phù hợp.

### 3.6 Tồn kho sau khi xịt được tính thế nào?

Tồn kho là **ước tính**, dựa trên lượng chai và liều đã hiệu chuẩn `ml/lượt`. Khi có kết quả thành công của lượt khách hoặc chẩn đoán nghiệp vụ, backend trừ liều trong giao dịch, cập nhật số lượt còn lại và cảnh báo thấp/hết.

Ví dụ thực nghiệm của bạn: `500 / 2933 ≈ 0,17047 ml/lượt`. Đây là trung bình của phép thử đó; không tự áp dụng cho mọi bơm, dung dịch, điện áp và thời gian xịt. Khi đổi thời gian phải hiệu chuẩn lại.

**TEST/PRIME bảo trì có thể dùng nước hoa thật nhưng không đi qua cơ chế trừ tồn của lượt khách như một đơn bán hàng.** Cần kiểm kê/hiệu chuẩn phù hợp; không tuyên bố mọi lượng tiêu hao thực tế đều được tự đo. Máy hiện chưa có cảm biến lưu lượng.

Nguồn mở khi phản biện: [open/close refill trong InvService](../apps/api/src/modules/inv/inv.service.ts), [truy vấn và khóa](../apps/api/src/modules/inv/inv.queries.ts), [dose consumption](../apps/api/src/modules/inv/dose-consumption.handler.ts), [ADR-0051](../spec/decisions/0051-test-truoc-checklist.md), [RefillTab](../apps/admin-web/src/routes/shipments/RefillTab.tsx), [test refill](../tests/integration/test_inv_refill_sessions.test.ts).

## 4. Luồng 5 — Phiếu bảo trì: phần bạn phải trình bày

### 4.1 Nguồn tạo phiếu và vòng đời

Phiếu có thể do nhân viên tạo, từ cảnh báo/sự cố, lịch kiểm tra hoặc cơ chế tự tạo theo chính sách. Khi chuyển bảo trì bằng thao tác vận hành, hệ thống có cơ chế tạo/tái dùng phiếu `OPERATOR_MAINTENANCE` phù hợp, tránh máy vào bảo trì mà không có việc để xử lý.

Phân biệt **tạo phiếu** và **bắt đầu bảo trì**: bản ghi `OPEN` không đồng nghĩa mọi máy lập tức ngừng hoạt động. Bắt đầu công việc và chuyển chế độ mới kích hoạt điều phối máy tương ứng.

```mermaid
flowchart TD
    O[OPEN / tiếp nhận / phân công] --> I[IN_PROGRESS / bắt đầu xử lý]
    I --> W[Chờ linh kiện hoặc bảo hành nếu cần]
    W --> I
    I --> R[Lưu chẩn đoán / cách khắc phục]
    R --> P[POST_TEST]
    P --> T[Test thực tế / STOP / thoát TEST]
    T --> C[Xác nhận đã test / checklist]
    C --> PASS[PASS → RESOLVED]
    C --> FAIL[FAIL → IN_PROGRESS]
    PASS --> G[Kiểm tất cả phiếu và mốc bảo trì]
    G --> N[Nếu đủ điều kiện mới khôi phục NORMAL]
```

Đây là luồng theo code hiện tại, có `POST_TEST`; sơ đồ ngắn trong glossary cũ chưa thể hiện hết. Đừng khẳng định PASS luôn đổi thẳng mọi phiếu sang `CLOSED`: `submitPostTest` hiện đặt **`RESOLVED` khi PASS**, `IN_PROGRESS` khi FAIL.

### 4.2 DRAINING giải quyết việc gì?

| Chế độ | Ý nghĩa |
|---|---|
| `NORMAL` | Có thể bán nếu các điều kiện khác đều hợp lệ |
| `DRAINING` | Chặn đơn mới, xử lý nốt phần việc khách đã được chấp nhận theo luồng trước khi bảo trì |
| `MAINTENANCE` | Ngừng bán để bảo trì |
| `TEST` | Phiên thử của nhân viên; chặn luồng khách, điều khiển thử theo quyền/ngữ cảnh |
| `DISABLED` | Vô hiệu hóa theo quản trị |

`DRAINING` là trạng thái điều phối backend; không nên nói ESP bắt buộc có một mode DRAINING giống y hệt. Có thao tác ép bảo trì khẩn cấp với lý do/xác thực lại; cần xử lý đơn dang dở theo nghiệp vụ sự cố, không che mất quyền lợi khách.

**ONLINE/OFFLINE là tình trạng kết nối, không phải chế độ vận hành.** Máy ONLINE vẫn có thể MAINTENANCE; NORMAL không bảo đảm máy đang online.

### 4.3 Thứ tự thao tác demo

1. Mở/nhận phiếu; xem máy, lỗi, người phụ trách và lịch sử.
2. Bắt đầu xử lý; quan sát chế độ máy và kiosk dừng nhận đơn mới.
3. Ghi **chẩn đoán, cách khắc phục**, linh kiện/chi phí/chứng cứ nếu có. Lưu trước khi gửi kết quả test.
4. Mở bảng TEST từ đúng phiếu; thử đèn, một lượt và luồng nút → bơm/van. Dùng thời gian ngắn đã xác nhận phù hợp.
5. DỪNG TẢI, rồi **Dừng và thoát TEST**. STOP đơn thuần chưa thoát TEST.
6. Xác nhận đã quan sát test; hoàn thành bốn mục checklist hiện tại: **nguồn điện và kết nối mạng ổn định; khoang máy khô ráo/cửa đóng kín; kiểm tra áp suất và xịt thử đạt chuẩn; vệ sinh đầu vòi và khu vực xung quanh**. Đây là xác nhận kiểm tra của nhân viên, không phải bốn phép đo cảm biến tự động.
7. Gửi PASS hoặc FAIL, có ghi chú/ảnh theo yêu cầu.
8. FAIL quay lại xử lý. PASS hoàn tất phần hậu kiểm của phiếu, nhưng chỉ mở bán khi tất cả điều kiện khôi phục máy đều đạt.

### 4.4 Vì sao PASS rồi máy vẫn chưa bán?

- Còn phiếu khác chưa xong trên cùng máy.
- PASS đó là phiếu cũ, không phải bằng chứng sau lần vào bảo trì hiện tại.
- Chưa thoát TEST, còn cửa mở hoặc driver lỗi.
- Slot bị tắt, hết hàng, hết hạn hoặc rental/brand không đủ điều kiện.
- Mất kết nối hoặc cấu hình chưa xuống thiết bị.

Backend không đơn giản dùng `if PASS then NORMAL`. Có kiểm quyền sở hữu phiên bảo trì, phiếu cuối cùng và thời điểm PASS. Điều này tránh mở lại máy khi một nhân viên xong việc nhưng người khác còn đang sửa.

### 4.5 Bảo hành và giới hạn tự động

Hai ô “Nhà cung cấp bảo hành” và “Mã phiếu bảo hành” đã được bỏ khỏi yêu cầu nhập trên giao diện theo thay đổi gần đây. Thông tin cũ/API tương thích không có nghĩa luồng mới bắt nhân viên nhập lại.

Mất heartbeat đến ngưỡng OFFLINE **khác** ngưỡng tự tạo phiếu offline lâu. Repo đang có ngưỡng offline 90 giây và chính sách mở phiếu sau thời gian dài hơn, chẳng hạn 30 phút. Tránh nói mất một gói tin là tự sinh phiếu ngay.

Nguồn: [MntService](../apps/api/src/modules/mnt/mnt.service.ts), [truy vấn trạng thái](../apps/api/src/modules/mnt/mnt.queries.ts), [MachineModeService](../apps/api/src/modules/mch/machine-mode.service.ts), [AutoTicketService](../apps/api/src/modules/mnt/auto-ticket.service.ts), [ADR-0050](../spec/decisions/0050-tu-tao-phieu-khi-chuyen-bao-tri.md), [ADR-0051](../spec/decisions/0051-test-truoc-checklist.md), [test bảo trì](../tests/integration/test_mnt_maintenance.test.ts).

## 5. MQTT — dữ liệu đi từ web tới bo như thế nào?

### 5.1 Topic thực tế cho máy M001

| Topic sau tiền tố `scentstation/M001/` | Chiều | QoS | Retain | Mục đích |
|---|---|---:|---|---|
| `heartbeat` | ESP → BE | 0 | Không | Online, uptime, firmware, config version |
| `telemetry` | ESP → BE | 0 | Không | Trạng thái phần cứng, cửa, driver và số liệu |
| `event` | ESP → BE | 1 | Không | Sự kiện thiết bị |
| `command` | BE → ESP | 1 | **Không** | Lệnh xịt nghiệp vụ |
| `command/result` | ESP → BE | 1 | Không | ACK và kết quả lệnh |
| `config` | BE → ESP | 1 | **Có** | Cấu hình để thiết bị lấy lại khi kết nối |
| `test/command` | BE → ESP | 1 | **Không** | Lệnh TEST có chữ ký và thời hạn |
| `test/result` | ESP → BE | 0 | Không | Snapshot/phản hồi phiên TEST |

Serial trong topic là `M001`, **không phải UUID khóa chính DB**. Cổng thật theo contract là TLS 8883, cổng dev 1883. ACL giới hạn thiết bị theo topic được cấp.

**Không retain lệnh:** tránh khởi động/kết nối lại nhận một yêu cầu bật tải cũ. Retain config vì thiết bị cần trạng thái cấu hình mới nhất. Không chỉ dựa vào retain để an toàn; còn TTL, serial, chữ ký, token và trạng thái máy.

### 5.2 Thanh toán đến xịt — nói theo từng xác nhận

```mermaid
sequenceDiagram
    participant K as Kiosk
    participant B as Backend
    participant P as PayOS
    participant Q as MQTT
    participant E as ESP
    participant U as Khách
    K->>B: Tạo đơn / idempotency key
    B-->>K: Đơn + QR thanh toán
    P->>B: Webhook có xác thực
    B->>B: Transaction: payment + order PAID
    B->>B: Tạo command bền vững / token / TTL
    B->>Q: Command đã ký
    Q->>E: Giao lệnh
    E->>E: Kiểm serial / chữ ký / hạn / trùng / trạng thái
    E->>Q: ACK, bật đèn chờ đúng slot
    Q->>B: ACK
    U->>E: Nhả rồi bấm đúng nút
    E->>E: Bơm + van chạy theo thời gian slot
    E->>Q: RESULT
    Q->>B: Kết quả
    B->>B: Chốt trạng thái / trừ tồn ước tính nếu thành công
    K->>B: Lấy trạng thái đơn
    B-->>K: Kết quả phục vụ
```

- **PAID:** backend đã xác nhận thanh toán, chưa có nghĩa đã xịt.
- **ACK:** ESP đã chấp nhận và chuẩn bị phục vụ/chờ nút; chưa phải hoàn tất giao hàng.
- **RESULT thành công:** firmware hoàn thành chu trình điều khiển và không phát hiện lỗi theo cơ chế hiện có; chưa phải phép đo ml thực nhận.
- Kiosk quay về màn thành công hoặc redirect thanh toán không có quyền tự đặt đơn PAID. Webhook phải được kiểm chữ ký và đối chiếu giao dịch.
- Nhấn nút ngoài lệnh hợp lệ ở chế độ chính không được tự do bật bơm.

### 5.3 Chống trùng, mất mạng và lệnh không rõ kết quả

| Tình huống | Cơ chế / kết quả cần giải thích |
|---|---|
| HTTP tạo đơn bị gửi lại | Idempotency key và ràng buộc nghiệp vụ tránh tạo nhiều giao dịch tương đương |
| Webhook bị gửi lại | Khóa/định danh giao dịch và transaction tránh ghi nhận tiền hai lần |
| MQTT QoS 1 giao lệnh lặp | Command token và trạng thái; ESP kiểm lịch sử token trước khi chờ nút |
| RESULT gửi lặp | Backend khóa command, chỉ áp dụng chuyển trạng thái/tiêu hao hợp lệ một lần |
| Mất mạng sau khi đã phát lệnh | Không suy ra chắc chắn chưa xịt; có thể chuyển `UNKNOWN` và cần đối soát |
| Có RESULT đến trễ cho UNKNOWN | Có nhánh xử lý kết quả muộn; không tự tạo một lượt bù trước đó |
| Khách không bấm trong cửa sổ | `FORFEITED` theo chính sách, khác lỗi kỹ thuật; không trừ dung dịch như lượt thành công |
| ESP reset | Khởi động tải OFF, không tự chạy lại lệnh đang dở |
| Đã nhận tiền sau lúc đơn hết hạn | Xử lý theo luồng thanh toán muộn/hoàn tiền, không tự bật tải tùy tiện |

**QoS 1 là giao ít nhất một lần, không phải bảo đảm chỉ xịt một lần.** Hiệu ứng nghiệp vụ một lần cần phối hợp DB, token, firmware và đối soát. Không thể cam kết giao dịch nguyên tử xuyên qua DB, mạng và cơ cấu phun cơ học.

### 5.4 Bảo vệ lệnh

- MQTT TLS bảo vệ đường truyền; tài khoản/ACL giới hạn quyền kết nối/topic.
- Lệnh điều khiển nghiệp vụ dùng chữ ký **Ed25519**: backend giữ private key, ESP kiểm public key.
- Kiểm đúng máy, phiên bản payload, hạn và trạng thái; chống nhận lệnh của máy khác/lệnh cũ.
- HMAC của webhook PayOS là cơ chế khác, không gọi chung tất cả là “mã hóa SHA”.
- Token được nhớ trước khi arm để hạn chế phát lại sau reset. Bộ nhớ/lịch sử có giới hạn; không nên tuyên bố chống replay vô hạn trong mọi điều kiện.

Nguồn: [MQTT contract](../spec/contracts/mqtt.md), [DspService](../apps/api/src/modules/dsp/dsp.service.ts), [payment webhook](../apps/api/src/modules/ord/payment/payment-webhook.service.ts), [firmware](../arduino/ScentStationValveDevice/ScentStationValveDevice.ino), [test dispatch](../tests/integration/test_dsp_dispatch.test.ts).

## 6. TEST, PRIME và thời gian xịt

### 6.1 Bảng so sánh để không nói nhầm

Bảng dưới mô tả chức năng trên web/app và luồng khách. Lệnh USB cũ không phải tất cả đều có cùng cách thực thi: PRIME/FLOW USB còn cơ chế chia nhịp; không lấy chúng làm bằng chứng PRIME web bị chia nhịp.

| Chức năng | Nút vật lý? | Bơm/van | Có nghỉ giữa lượt? | Kết thúc |
|---|---|---|---|---|
| Khách thanh toán | Có | Một lượt cấu hình slot | Không lặp | RESULT / timeout / lỗi |
| Xịt một lượt trong TEST | Không bắt buộc bấm nút | Một lượt thử | Không lặp | Xong lượt |
| Thử bằng nút | **Có** | Chờ đúng nút, chạy một lượt | Không lặp | Xong lượt / hủy |
| Thử đèn | Không | Bơm/van OFF, chỉ đèn | Không áp dụng | Hết thời gian |
| REPEAT | Không | Nhiều lượt ngắn, có đếm | **Nghỉ 500 ms** | Hết tổng thời gian hoặc STOP |
| PRIME | Không | Bơm ON, van mở liên tục | **Không nghỉ** | Hết thời gian, tối đa 60 giây/lệnh |
| CONTINUOUS | Không | Bơm ON, van mở liên tục | **Không nghỉ** | STOP hoặc cơ chế bảo vệ/lease |

**Hai thời gian của REPEAT:** thời gian bơm ON cho một lượt, và tổng thời gian của bài thử. Tích “đến khi Dừng” bỏ giới hạn tổng bài thử, không biến REPEAT thành dòng chảy liên tục. Bộ đếm là số chu trình firmware hoàn tất, không phải số lần đã đo đủ ml.

### 6.2 Cách dùng web/app

1. Vào đúng máy hoặc phiếu, chọn TEST bằng tài khoản có quyền.
2. Máy phải đủ điều kiện bắt đầu phiên: online, đường MQTT/key hợp lệ, không phục vụ khách, đúng ngữ cảnh.
3. Chọn slot. Trong phiếu nạp, slot cố định theo phiếu.
4. Nhập thời gian. Các ô thời gian thử mặc định 0 để người dùng tự nhập; **0 không có nghĩa bơm được phép chạy 0 giây**. Ô dùng cho lệnh cần thời gian phải có giá trị hợp lệ.
5. Giao diện thử dùng một chữ số thập phân: 0,1; 1,1; số nguyên hiển thị 1 thay vì 1,000. Giây trên UI chuyển thành ms ở API/firmware.
6. Với một lượt/nhịp lặp trên web, giới hạn hiển thị hiện tại đến 3,4 giây. Giao thức ms có biên nhỏ hơn 3500 ms; không đánh đồng hai cách nhập.
7. Nhấn chức năng và xem phản hồi ESP, tải đang ON/OFF, slot, bộ đếm.
8. **DỪNG TẢI** chỉ STOP. **Dừng và thoát TEST** mới kết thúc chế độ để quay lại quy trình phiếu/bán hàng.

One-shot có thời gian nhập riêng trên web dùng cơ chế REPEAT trong cửa sổ đủ một nhịp, ngắn hơn lúc bắt đầu nhịp thứ hai. Vì vậy lịch sử kỹ thuật có thể ghi REPEAT và completed=1. Không phải hệ thống đã thay thời gian bán hàng của slot.

### 6.3 Giữ TEST đến khi thoát có an toàn gì?

**Thời gian tồn tại chế độ** khác **thời gian được phép cấp tải**:

- TEST ON giữ tới thao tác thoát; STOP hoặc mất keepalive không tự đưa máy về bán hàng.
- Web/app gia hạn quyền điều khiển; backend kiểm owner, quyền và ngữ cảnh.
- Client lease hiện 40 giây; khung quyền điều khiển liên tục xuống ESP có lease 8 giây và keepalive có chữ ký. Lease hết thì tải OFF, không tự tiếp tục khi mạng về.
- Vì vậy “chạy đến Dừng” trên web vẫn bị dừng nếu mất phiên điều khiển; không phải chạy bất chấp mạng và lỗi phần cứng.
- Lỗi driver/watchdog/cutoff phù hợp vẫn được giữ. Chế độ khách/từng nhịp ngắn có giới hạn 3500 ms; lệnh dịch vụ ON liên tục dùng chính sách lease riêng.
- USB là điều khiển tại chỗ, không nên gán cho USB đầy đủ cùng bảo đảm client lease của trình duyệt. Khi demo chỉ dùng một nơi điều khiển.

### 6.4 Cửa và còi trong TEST

Trong TEST thực sự, cửa mở không chặn thao tác thử và còi được tạm tắt. Trạng thái cửa vẫn báo thật lên cloud. Ngoài TEST, cửa mở có thể chặn xịt khách/chẩn đoán và báo còi nếu không được cấp phép.

Khi thoát TEST mà cửa vẫn mở, backend giữ chế độ bảo trì theo quy tắc; không tự đưa máy đang mở cửa ra phục vụ khách.

### 6.5 Đổi thời gian bán hàng qua web

| Giá trị `machine_slots.actuator_run_ms` | ESP dùng gì? |
|---|---|
| `NULL` | Mặc định trên bo: **100 ms = 0,1 giây** |
| Số hợp lệ, ví dụ 800 | Slot đó dùng 800 ms = 0,8 giây |
| Bỏ trường trong PATCH/PUT theo contract hiện hành | Không có nghĩa tự xóa giá trị đang lưu; phải gửi NULL khi muốn xóa override |

Luồng: lưu cấu hình slot → backend sinh version/fingerprint mới → MQTT config retained → ESP kiểm và áp dụng → heartbeat báo configuration version. Cần chờ thiết bị xác nhận; “lưu web thành công” chưa đủ chứng minh bo đã nhận.

Đổi thời gian thử chỉ áp dụng bài thử; đổi cấu hình slot mới ảnh hưởng lượt khách. Không cần nạp lại firmware mỗi lần đổi số khi đã có firmware hỗ trợ. Đổi serial ESP sang M002 là chuyện khác: hiện serial được nạp ở cấu hình thiết bị, không phải chỉ sửa địa điểm M001 trên web.

Nguồn: [DeviceTestDrawer](../apps/admin-web/src/routes/machines/components/DeviceTestDrawer.tsx), [DeviceTestService](../apps/api/src/modules/iot/device-test.service.ts), [service test policy](../apps/api/src/shared/device/service-test-policy.ts), [ADR-0047](../spec/decisions/0047-test-tu-web-cho-nhan-su.md), [ADR-0045](../spec/decisions/0045-thoi-gian-bom-tung-slot.md).

## 7. Phần cứng: giải thích theo vai trò, đừng chỉ đọc tên IC

| Khối | Vai trò |
|---|---|
| ESP32 | Wi-Fi/MQTT, kiểm lệnh, trạng thái, thời gian và điều khiển |
| PCF8575 | Mở rộng chân I/O qua I2C cho các tín hiệu trên thiết kế |
| Bộ đệm/đảo mức logic | Chuyển/đệm tín hiệu tới tầng điều khiển theo thiết kế PCB |
| MOSFET | Đóng cắt dòng tải bơm/van/đèn; ESP không cấp trực tiếp dòng động cơ |
| Diode bảo vệ tải cảm | Hạn chế xung khi ngắt tải cảm theo cách mắc trên sơ đồ |
| Cảm biến từ | Tiếp điểm báo cửa đóng/mở |
| Buzzer và tầng lái | Báo mở cửa không được phép; PCF chỉ điều khiển tín hiệu phù hợp tầng lái |
| Timer/watchdog/RUN gate | Giới hạn thời gian và điều kiện bật tải, không chỉ phụ thuộc vòng lặp giao diện |

**Chú ý phiên bản bo:** code mẫu hiện mô tả Rev C với AHCT04/AHCT541. Lịch sử bạn đã thử HC245/HCT245 và nhiều bo khác. Không suy ra linh kiện thực đang hàn đúng chỉ từ tên trong tài liệu. HC/HCT/AHCT và các package không tự động thay thế nhau. Khi hội đồng hỏi linh kiện cụ thể, chỉ vào đúng bo/sơ đồ thực tế đang demo.

### Mapping được thể hiện trong firmware hiện tại

| Tín hiệu | Chân |
|---|---|
| I2C SDA / SCL | GPIO16 / GPIO17 |
| Địa chỉ cấu hình PCF | `0x20` |
| Van slot 1–5 | PCF P00–P04 qua tầng logic thiết kế |
| READY | PCF P05 |
| Cửa 1 | PCF P06, bit 6 |
| Cửa 2 | PCF P10, **bit 8**, không phải bit 10 |
| Một còi chung | PCF P07, bit 7, tín hiệu điều khiển active LOW qua tầng phù hợp |
| RUN_REQUEST / watchdog | GPIO14 / GPIO4 |

Hai cửa độc lập gửi trạng thái riêng nhưng cùng một quyền mở dịch vụ và một còi chung. Khi đo tiếp điểm, bạn đã xác nhận cặp tiếp điểm đóng khi đưa nam châm sát; nối theo hành vi thực đã đo: COM về GND, tiếp điểm đóng khi cửa đóng về input. Trong cấu hình này LOW=đóng, HIGH=mở. Nhãn NO/NC trên một cảm biến cụ thể không nên thay thế phép đo đã làm.

Không nối 12 V trực tiếp vào chân PCF/ESP. Không cấp dòng còi theo suy đoán từ một ảnh thiếu thông số. Đây là phần giải thích thiết kế, không phải yêu cầu đấu lại dây ngay trước buổi bảo vệ.

### Tại sao I2C có ACK mà tải vẫn bị chặn?

ACK tại 0x20 chỉ chứng minh có thiết bị trả lời địa chỉ. Driver còn kiểm được ghi/đọc, output mask, gate, timer và lỗi đã chốt. `READ_MISMATCH` hoặc `WRITE_ERROR` vẫn có thể giữ driver unhealthy. Ngược lại, `lastWritten` khác `lastRead` ở **bit đầu vào cửa** có thể hoàn toàn hợp lệ; phải so theo mask, không so cả word rồi kết luận hỏng.

Khi lỗi được chốt, sửa dây/nguồn xong có thể vẫn cần reset theo quy trình để phục hồi. Không bỏ khóa tải chỉ để demo chạy. Đọc `firstFault`, expected/actual/detail để khoanh vùng.

Nguồn: [config mẫu không chứa bí mật](../arduino/ScentStationValveDevice/config.example.h), [ValveDriver](../arduino/ScentStationValveDevice/ValveDriver.h), [sketch chính](../arduino/ScentStationValveDevice/ScentStationValveDevice.ino).

## 8. Luồng 6 — Dashboard và theo dõi máy

Dashboard chọn dữ liệu theo **quyền báo cáo** và phạm vi, không chỉ theo tên vai trò. Inventory có báo cáo tồn kho; Brand xem dữ liệu thuộc mình; tài khoản nền tảng có các số liệu tổng hợp theo quyền.

Các nhóm hiện có trong code: máy theo tình trạng kết nối/chế độ; đơn theo trạng thái/doanh thu; kết quả xịt; cảnh báo và phiếu đang mở; biểu đồ thời gian; báo cáo slot/sản phẩm/tồn kho và uptime. Khi demo hãy đọc chính bộ lọc ngày và định nghĩa metric trên giao diện, không dùng một con số tổng làm mọi loại doanh thu.

**Phân biệt:** tiền thuê slot, doanh thu trải nghiệm, tiền đã thanh toán, doanh thu đủ điều kiện đối soát và số tiền đã chuyển cho Brand là các đại lượng khác nhau.

### Xem tín hiệu ESP ở đâu?

1. Admin → Quản lý máy → Chi tiết máy.
2. Xem firmware/config version, heartbeat, trạng thái kết nối/chế độ.
3. Mở phần **Telemetry và sự kiện thiết bị**, lịch sử sự kiện và giám sát MQTT theo quyền.
4. Chọn đúng M001, lọc topic/chiều và xem payload/timestamp. Mở TEST để xem phản hồi thử và snapshot driver.
5. Serial USB là nguồn chẩn đoán tại chỗ, không đồng nghĩa dữ liệu đó đã được lưu cloud.

### Những sự kiện nào được lưu và chúng chứng minh gì?

| Sự kiện | Ý nghĩa | Không được tự suy ra |
|---|---|---|
| Kết nối chập chờn | Thiếu heartbeat đến ngưỡng UNSTABLE | Chắc chắn mất điện |
| Mất liên lạc | Quá hạn OFFLINE | Biết chính xác lúc rút điện |
| Kết nối lại | Nhận lại heartbeat sau mất/chập chờn | Mọi lệnh đang dở đều chưa chạy |
| ESP khởi động lại | Có boot event hoặc dấu hiệu uptime giảm | Chắc chắn reset do nguồn thay vì watchdog/nút reset |
| Cửa mở/đóng | Trạng thái cảm biến và quyền tại thời điểm sự kiện | Người nào thực sự đã mở cửa nếu không có chứng cứ khác |
| Lỗi driver | Firmware phát hiện lỗi điều khiển được hỗ trợ | Tự xác định chính xác IC nào cháy |

Heartbeat mặc định 30 giây, UNSTABLE sau hai nhịp thiếu và OFFLINE khoảng 90 giây theo cấu hình. Phát hiện theo scheduler không có nghĩa timestamp mất điện chính xác đến mili giây.

**Hai loại lịch sử:** sự kiện/telemetry nghiệp vụ được ghi DB; màn giám sát MQTT có bộ đệm giới hạn trong RAM (hiện tối đa 100 bản tin/máy, 200 máy, TTL một giờ), không phải kho lưu trữ vô hạn mọi packet. Restart backend có thể làm mất bộ đệm monitor nhưng không xóa sự kiện DB.

Nguồn: [IotService](../apps/api/src/modules/iot/iot.service.ts), [RPT service](../apps/api/src/modules/rpt/rpt.service.ts), [RPT queries](../apps/api/src/modules/rpt/rpt.queries.ts), [ADR-0046](../spec/decisions/0046-giam-sat-mqtt-admin.md), [ADR-0052](../spec/decisions/0052-slot-switch-machine-events-test-input.md).

## 9. Các luồng phụ cần biết để trả lời liên hệ

| Luồng phụ | Nối với luồng nào? | Điều quan trọng |
|---|---|---|
| Sản phẩm/giá/liều | Thuê, nạp, kiosk | Giá đơn có snapshot; đổi giá không viết lại đơn cũ; liều ml cần hiệu chuẩn |
| Nhận hàng/chiết chai | Phiếu nạp | Truy nguồn chai/lô/niêm phong, không tự chứng nhận hóa học |
| Yêu cầu nạp của Brand | Phiếu nạp | RFQ khác session thực hiện |
| Gần hết/hết hàng | Tồn kho/MQTT | Ước tính từ liều; chặn bán theo điều kiện đủ hàng |
| Gia hạn/không gia hạn/thanh lý | Rental/Inventory | Phân biệt hàng Brand và hàng đã chuyển doanh thu nền tảng |
| Trả hàng, hư hỏng, bồi thường | Kho/hợp đồng | Chứng cứ, lý do, trạng thái và chính sách; không tự xóa chai khỏi lịch sử |
| Đối soát Brand | Doanh thu/dashboard | Chốt kỳ, xác nhận và ghi nhận chuyển tiền; không tự động chuyển ngân hàng chỉ vì bấm nút |
| Hoàn tiền khách | Kiosk/thanh toán/sự cố | Phiếu phản ánh và kiểm tra, chứng cứ thanh toán, không tự xịt bù UNKNOWN |
| Khiếu nại Brand | Hợp đồng/đối soát | Khác phiếu hoàn tiền của khách và khác phiếu bảo trì |
| Cảnh báo/thông báo | Mọi luồng | Có lifecycle và tránh trùng; email không thay thế dữ liệu nghiệp vụ |
| Nhật ký audit | Mọi thao tác quan trọng | Ai, làm gì, lúc nào, trước/sau; không log khóa bí mật |
| Đổi địa điểm máy | Quản lý máy | M001 vẫn là M001, thay địa điểm hiện có/tạo mới; không biến thành M002 |
| Vô hiệu hóa slot | Quản trị/thuê/bán | Cờ admin không được stock sync vô tình bật lại |
| TEST trên app/web | Nạp/bảo trì | Cùng backend kiểm quyền/context; bản app cần cùng contract |

Phân tách dữ liệu Brand đang được thực thi bằng phạm vi truy vấn ở ứng dụng. **Không tuyên bố PostgreSQL RLS đã được bật**: mã `brand-scope.ts` mô tả rõ cách kiểm phạm vi hiện tại. Lịch sử doanh thu dùng snapshot brand/chủ sở hữu, không suy từ người đang thuê slot hôm nay.

## 10. Bằng chứng và giới hạn cần trình bày trung thực

### Có thể chứng minh từ repo

- API kiểm quyền/phạm vi, validation, reauth cho thao tác tương ứng.
- Transaction/khóa dòng và xử lý trạng thái cho thuê, thanh toán, nạp, bảo trì, xịt.
- MQTT contract, chữ ký, token, TTL, ACK/RESULT, firmware safe startup và cơ chế test lease.
- Giao diện web và Staff app cho các công việc đã triển khai; test tự động có các nhánh lỗi.
- Tại mốc code rà soát, các run CI đã ghi nhận thành công: [CI](https://github.com/nhax-work/Muti-Brand_PerfumeIOT/actions/runs/48986430237), [Staff app](https://github.com/nhax-work/Muti-Brand_PerfumeIOT/actions/runs/48986430233), [Kiosk app](https://github.com/nhax-work/Muti-Brand_PerfumeIOT/actions/runs/48986430275). Deploy staging trong PR bị bỏ qua không phải bằng chứng cloud đã cập nhật.

### Cần chứng minh bằng môi trường hoặc bo thật

- Cloud/API/web/APK/ESP đúng phiên bản và nhận cấu hình mới.
- Bơm/van/đèn/còi hoạt động điện và cơ học, nút/cửa báo đúng trạng thái.
- Liều thực, độ lặp lại, độ trễ, STOP/mất mạng/reset an toàn với tải thực.
- Khả năng chịu tải và vận hành nhiều máy, cấu hình TLS/ACL/backup production thực tế.

### Những câu không nên nói

| Không nói | Nói chính xác hơn |
|---|---|
| “MQTT bảo đảm chỉ xịt đúng một lần” | QoS 1 có thể trùng; hệ thống phối hợp chống trùng và đối soát |
| “ACK là khách đã nhận nước hoa” | ACK là thiết bị chấp nhận/chờ nút |
| “RESULT đo đủ ml” | RESULT phản ánh chu trình điều khiển; tồn kho tính ước lượng |
| “Mở phiếu nạp luôn đổi MAINTENANCE” | Phiếu STARTED tự chặn đơn mới qua cổng nghiệp vụ riêng |
| “Một PASS mở bán ngay” | Phải hết công việc chặn và đạt quy tắc khôi phục máy |
| “Có TEST thì bỏ mọi bảo vệ” | TEST cho mở cửa/tắt còi nhưng giữ bảo vệ driver, timer và lease tương ứng |
| “Mất heartbeat là mất điện” | Mất liên lạc; chưa đủ bằng chứng kết luận nguyên nhân |
| “CI xanh tức đã test mọi phần cứng” | CI xác nhận các kiểm tra phần mềm đã chạy; bo cần kiểm thử riêng |
| “Có Redis nghĩa đã sẵn sàng nhiều replica” | Cần đánh giá job leader, trạng thái RAM và điều phối khi scale |
| “Chữ ký điện tử này là chữ ký số chứng thực” | Hiện lưu phiên bản/chấp nhận/hash; không suy rộng giá trị chứng thực |

Nếu bị hỏi phần chưa làm, dùng ba câu: **hiện có gì → giới hạn ở đâu → hướng mở rộng cụ thể**. Ví dụ: “Hiện nhóm dùng liều hiệu chuẩn để ước lượng tồn. Chưa có cảm biến xác nhận lưu lượng mỗi lượt. Hướng mở rộng là thêm phép đo và đối soát lượng thực với chu trình điều khiển.”

## 11. Bản đồ API và màn hình cho phần bạn phụ trách

Các path dưới đây nằm sau tiền tố API của môi trường (cloud hiện dùng `/api/v1`). `id` máy trong HTTP là UUID; MQTT dùng serial. Không tráo hai loại định danh.

| Việc | HTTP | Nơi kiểm chính |
|---|---|---|
| Danh sách công việc nạp | `GET /refill-worklist` | Inventory service/queries |
| Mở phiên nạp | `POST /refill-sessions` | `slotId`, `refillRequestId` tùy chọn; kiểm máy/slot/rental |
| Hoàn tất nạp | `POST /refill-sessions/{id}/close` | `machineTestConfirmed`, `checklistCompleted`, `newBottleId`, `sealCode`, `sealIntact` |
| Hủy phiên nạp | `POST /refill-sessions/{id}/cancel` | Quyền, trạng thái, lý do |
| Bắt đầu bảo trì | `POST /maintenance-tickets/{id}/start` | Phiếu/máy, trạng thái và chuyển mode |
| Lưu xử lý | `POST /maintenance-tickets/{id}/resolve` | Chẩn đoán/cách khắc phục và dữ liệu liên quan |
| Hậu kiểm | `POST /maintenance-tickets/{id}/post-test` | PASS/FAIL, xác nhận test, checklist và khôi phục máy |
| Xem phiên TEST | `GET /machines/{id}/test-session` | Quyền xem và phạm vi |
| Mở phiên TEST | `POST /machines/{id}/test-session` | Quyền `machine.test`, reauth, context, broker/máy |
| Gửi thao tác thử | `POST /machines/{id}/test-session/{sessionId}/commands` | Action/slot/thời gian/owner/context |
| Gia hạn | `POST /machines/{id}/test-session/{sessionId}/keepalive` | Owner, quyền và ngữ cảnh còn hiệu lực |

STOP tải là action `STOP`; giao diện còn có đường kết thúc phiên. Khi mở Network panel, phân biệt tên action và vòng đời session thay vì suy ra mọi endpoint có chữ stop đều chỉ làm một việc giống nhau.

Màn hình web: [RefillTab](../apps/admin-web/src/routes/shipments/RefillTab.tsx), [MaintenanceTicketsPage](../apps/admin-web/src/routes/maintenance-tickets/MaintenanceTicketsPage.tsx), [DeviceTestDrawer](../apps/admin-web/src/routes/machines/components/DeviceTestDrawer.tsx). App nhân viên: [nạp](../apps/staff-app/lib/features/inventory/open_refill_screen.dart), [TEST controller](../apps/staff-app/lib/features/device_test/device_test_controller.dart), [TEST screen](../apps/staff-app/lib/features/device_test/device_test_screen.dart).

API chứng cứ: [Inventory controller](../apps/api/src/modules/inv/inv.http.ts), [Maintenance controller](../apps/api/src/modules/mnt/mnt.http.ts), [TEST controller](../apps/api/src/modules/iot/device-test.http.ts).
