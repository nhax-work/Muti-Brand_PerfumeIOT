# Bàn giao toàn bộ công việc ScentStation

**Ngày chốt:** 19/11/2026, giờ Việt Nam. **Dự án:** nền tảng quản lý và kinh doanh trải nghiệm nước hoa qua máy IoT đa thương hiệu, theo mô hình cho thuê slot.

Tài liệu này là điểm bắt đầu cho thành viên hoặc người tiếp quản: nắm thiết kế đang dùng, dựng môi trường, xác định mã nguồn liên quan, tiếp tục phần việc còn lại và kiểm chứng trước khi vận hành. Mã nguồn đã có đủ 17 module nghiệp vụ, hai ứng dụng web, landing page, firmware bơm và van cùng hồ sơ PCB. Nghiệm thu phần cứng thật, một số công việc tự động và độ đầy đủ của kiểm thử vẫn cần hoàn tất.

## 1 Thông tin phiên bản và cách sử dụng bộ bàn giao

| Nội dung | Giá trị tại thời điểm bàn giao |
| --- | --- |
| Workspace gốc | `E:\FPT\CapstoneProject` |
| Repository | https://github.com/nhax-work/Muti-Brand_PerfumeIOT |
| Nhánh local | `dev` |
| HEAD | `fa0f1db1361506fcc946fd529c4bb17f33251d6b` |
| Commit cuối của snapshot | `fa0f1db1` ngày 14/11/2026, merge PR #59 về tích hợp ESP32 |
| Lịch sử Git local | 340 commit tính đến HEAD; không thực hiện fetch trong lần bàn giao |
| Quy mô contract | 175 cặp HTTP method và đường dẫn; 46 bảng khai báo trong `schema.sql`; 16 migration SQL |
| Quyết định thiết kế | 30 file ADR, bao gồm hai file cùng mang số 0020 |
| Phần mềm chính | TypeScript và Node.js, npm workspaces, NestJS/Fastify, PostgreSQL, React/Vite, MQTT |
| Firmware hiện dùng | `arduino/ScentStationValveDevice/ScentStationValveDevice.ino` |
| Biến thể PCB mới nhất tìm thấy | `AI gen/Outputs/RevC-USB20-HCT-FP2/` |

Thứ tự đọc đề nghị:

1. Đọc mục 2, 3 và 10 để hiểu trạng thái thật và phần việc ưu tiên.
2. Dựng local theo mục 7; chưa nối tải thật khi chưa kiểm tra phần cứng ở mục 9.
3. Đọc đặc tả module cần sửa, contract và ADR tương ứng trước khi thay code.
4. Đối chiếu kết quả kiểm tra ở mục 11 rồi chạy lại các nhóm cần thiết trên máy tiếp quản.
5. Dùng danh mục API và danh mục file trong gói bàn giao để tìm chính xác tài liệu, bản vẽ và mã nguồn.

Gói ZIP đi kèm giữ cây thư mục `project/` theo workspace hiện tại, bổ sung `evidence/` và trang `BAT_DAU.html`. Đây là snapshot mã nguồn và thiết kế, không chứa `.git`, `node_modules`, cơ sở dữ liệu, bí mật cấu hình đang dùng hoặc thư viện Arduino tải về. Lấy lịch sử Git từ repository; lấy quyền truy cập và bí mật qua chủ sở hữu hệ thống.

## 2 Trạng thái tổng thể

### 2.1 Đã có trong mã nguồn

- Nền tảng xác thực, phân quyền theo permission, xác thực lại thao tác nhạy cảm và cô lập dữ liệu thương hiệu ở mức slot.
- Quản lý thương hiệu, tài khoản, sản phẩm và ảnh; đăng ký thương hiệu, xác minh email, hồ sơ pháp nhân và hợp đồng.
- Danh mục gói thuê và bảo quản, giữ chỗ nhiều slot trong một phiên, thanh toán thuê, gán sản phẩm và giá, hóa đơn, gia hạn, ân hạn, thanh lý và trả chai.
- Kiosk chọn sản phẩm, xem giá, tạo đơn, thanh toán QR, hủy thanh toán, chờ bấm nút, theo dõi kết quả và gửi khiếu nại hoàn tiền.
- Backend thanh toán mock/PayOS; xử lý webhook, chống trùng, tiền về muộn, quy kết doanh thu, đối soát và ghi nhận chi trả thủ công.
- Điều phối lệnh MQTT có chữ ký, TTL, chống lặp; ingestion heartbeat, telemetry, sự kiện và đồng bộ cấu hình thiết bị.
- Kho từ khai báo hàng, ảnh chứng từ, tiếp nhận, lô, duyệt giấy tờ, chai, việc cần nạp, phiên nạp, thay/tháo chai, điều chỉnh và lịch sử.
- Trừ tồn kho ước tính theo lượt xịt thành công; cảnh báo sắp hết/hết; yêu cầu bổ sung, cảnh báo, thông báo, email và phiếu bảo trì.
- Dashboard, báo cáo, truy vết đơn và audit log.
- Firmware 5 kênh cho bơm, đèn, nút và van; điều khiển qua PCF8575, khóa RUN_REQUEST, watchdog, test USB/MQTT và mồi đường ống.
- Hồ sơ PCB USB20, HCT và FP2: KiCad, BOM, Gerber, báo cáo DRC, ảnh và danh sách mua linh kiện.

Các mục trên xác nhận sự hiện diện của code và tài liệu; kết quả test, phần còn thiếu và điều kiện nghiệm thu được ghi riêng bên dưới.

### 2.2 Những điểm phải giữ khi tiếp quản

| Điểm chốt | Ý nghĩa |
| --- | --- |
| Có thay đổi local chưa commit | 14 file firmware cũ đang bị xóa, 6 file được sửa và `arduino/README.md` là file mới. Không dùng HEAD đơn lẻ để đại diện toàn bộ trạng thái bàn giao. |
| Tài liệu cũ có thông tin hết hiệu lực | Những trang ghép ESP từ tháng 10 vẫn chứa các đoạn mô tả phần chưa làm, dù code sau đó đã bổ sung. Ưu tiên code, contract và ADR mới. |
| Thời gian bơm hiện tại là 2000 ms | `PUMP_RUN_MS=2000`, `ACTUATOR_RUN_MS=2000`; hard cutoff 3500 ms. Mốc 800 ms trong thảo luận/phiên bản cũ đã được ADR firmware sau đó thay thế. |
| Không lắp load cell | Theo ADR-0019, tồn kho được tính từ liều hiệu chuẩn và lượt thành công. Không đưa lại các cột khối lượng đã xóa. |
| Cảm biến cửa chưa được bật trong config local | `DOOR_SENSOR_PIN=-1`. Chưa thể nghiệm thu liên động cửa thật theo cấu hình hiện tại. |
| Phần cứng không đi cùng clone Git | `/AI gen/` bị ignore; `hardware/driver15/` hiện không có file. Phải chuyển các bản thiết kế local kèm theo. |
| Có nhiều biến thể PCB | Không trộn BOM/footprint/Gerber USB20 gốc, HCT và FP2. Chọn một bộ tương ứng đúng linh kiện lắp. |
| Hoàn tiền và chi trả không tự chuyển khoản | Code quản lý quy trình và ghi nhận giao dịch; người vận hành thực hiện chuyển tiền và lưu tham chiếu. |

## 3 Kiến trúc và bản đồ mã nguồn

### 3.1 Cách các thành phần nối với nhau

Web quản trị và kiosk gọi HTTP `/api/v1` tới backend. Backend chạy HTTP, kết nối MQTT và scheduler trong cùng một tiến trình Node theo ADR-0003. Dữ liệu nghiệp vụ nằm trong PostgreSQL; backend dùng Kysely để truy vấn. MQTT chuyển cấu hình và lệnh giữa backend với ESP32, đồng thời nhận heartbeat, telemetry, ACK và RESULT. Cổng thanh toán gọi webhook về API. Email đi qua adapter SMTP; ảnh dùng kho local hoặc Cloudflare R2 tùy cấu hình.

Redis có trong Docker Compose local nhưng không phải thành phần được khai báo trong Compose staging hiện tại. Không suy ra rằng mọi job đang chạy bằng queue Redis; các vòng scheduler hiện dùng timer trong tiến trình API.

| Khu vực | Trách nhiệm và điểm bắt đầu |
| --- | --- |
| `apps/api/src/app.module.ts` | Lắp 17 module nghiệp vụ và các adapter dùng chung |
| `apps/api/src/entrypoints/http.ts` | Bootstrap Nest/Fastify, prefix, media, Swagger, MQTT và scheduler |
| `apps/api/src/entrypoints/mqtt.ts` | Kết nối MQTT, khởi động gateway DSP và IOT |
| `apps/api/src/entrypoints/scheduler.ts` | Các vòng điều phối lệnh, hết hạn, thông báo, email, chi trả và cảnh báo |
| `apps/api/src/modules/<mã>/` | Controller `*.http.ts`, nghiệp vụ `*.service.ts`, SQL `*.queries.ts`, module và `index.ts` |
| `apps/api/src/adapters/` | MQTT, email và kho ảnh |
| `apps/api/src/shared/` | Config, database, clock, lỗi, audit, mã hóa, rate limit, scoping |
| `apps/admin-web/` | Web quản trị cho nền tảng, vận hành, kho và thương hiệu |
| `apps/kiosk/` | Giao diện khách tại máy, có serial máy và luồng thanh toán |
| `apps/landing/` | Landing HTML/CSS; liên kết đăng nhập/đăng ký sang admin |
| `packages/contracts/` | Kiểu TypeScript sinh từ OpenAPI |
| `packages/i18n/` | Chuỗi tiếng Việt và tiếng Anh dùng chung |
| `spec/` | Nguồn yêu cầu, glossary, ngưỡng, lỗi, contract, ADR, traceability |
| `migrations/` | 16 migration SQL theo node-pg-migrate |
| `tests/` | Unit, integration, contract, E2E và kiểm tra firmware |
| `scripts/` | Seed, simulator, chuẩn bị/kiểm tra máy, test thiết bị và kiểm tra spec |
| `infra/staging/` | Compose, Dockerfile, Caddy, deploy, provisioning MQTT và vận hành VM |
| `AI gen/` | Thiết kế và kết quả phần cứng local; không được Git theo dõi |
| `seed_document/` | Tài liệu nguồn tuần đầu, cần đọc README trước khi trích dẫn |
| `review_2/` | Bản Design Brief Word trong repository |

### 3.2 Bản đồ 17 module

| Mã | Chức năng đã có | File trọng tâm và giao diện liên quan |
| --- | --- | --- |
| AUTH | Login/refresh/logout, mật khẩu tạm, đổi mật khẩu, khóa tạm, reauth, đăng ký thương hiệu, xác minh email | `auth.service.ts`, `access.guard.ts`, `principal.loader.ts`; login/register/verify-email/change-password |
| USR | Danh sách/tạo/khóa tài khoản, reset mật khẩu | `usr.service.ts`; trang users |
| BND | CRUD thương hiệu, trạng thái, hồ sơ pháp nhân, xác minh, tài khoản nhận tiền mã hóa, logo | `bnd.service.ts`, `brand-logo.service.ts`; brands/brand-profile |
| PRD | CRUD sản phẩm, ngừng bán, ảnh, giá lượt xịt theo sản phẩm | `prd.service.ts`, `product-image.service.ts`; products |
| MCH | Điểm đặt, máy, slot, credential thiết bị, trạng thái máy, mode, dừng bán | `mch.service.ts`, `machine-mode.service.ts`, `sales-stops.service.ts`; locations/machines |
| SLT | Gói thuê/bảo quản, báo giá, checkout nhiều slot, thanh toán, hợp đồng/phụ lục, hóa đơn, gán sản phẩm/giá, đổi slot, gia hạn, ân hạn, thanh lý, đóng | `slt.service.ts`, `slt.jobs.ts`, `catalog.service.ts`, `compensation.service.ts`; pricing/rentals/agreements/my-slots/storage-compensations |
| EXP | Phiếu trả chai, bàn giao hàng, nhắc nhận hàng và xử lý quá hạn | `exp.service.ts`, `exp.jobs.ts`; bottle-returns; lưu ý scheduler ở mục 10 |
| REV | Kỳ chi trả, đối soát, revenue split, trả tiền, tranh chấp và phản hồi | `rev.service.ts`, `rev.http.ts`; revenue/brand-payouts |
| ORD | Danh mục kiosk, đơn hàng, trạng thái, hủy, webhook, tiền về muộn, manual review, khiếu nại/hoàn tiền | `ord.service.ts`, `order-status.ts`, `payment/`, `refund-claims/`; kiosk/orders/refund-claims/claim |
| DSP | Arm đơn đã trả tiền, gửi lệnh, ACK/REJECT/RESULT, timeout/UNKNOWN, xịt chẩn đoán, hoàn tất DRAINING | `dsp.service.ts`, `dsp.jobs.ts`, `dsp.mqtt.ts`, `dispense-outcome.ts`; dispense-commands và chi tiết máy |
| IOT | Heartbeat, telemetry, sự kiện, kết nối, lịch sử và publish cấu hình | `iot.service.ts`, `iot.mqtt.ts`, `iot.messages.ts`; telemetry/device-events trên chi tiết máy |
| INV | Khai báo/nhận hàng, lô, giấy tờ, chai, việc cần nạp, phiên nạp/thay/tháo, điều chỉnh, tiêu thụ | `inv.service.ts`, `refill-worklist.ts`, `dose-consumption.handler.ts`; shipments và các tab kho |
| RFQ | Gửi, duyệt, xếp lịch, hủy yêu cầu bổ sung, liên kết và hoàn tất theo phiếu nạp | `rfq.service.ts`; refill-requests |
| ALR | Cảnh báo, phân công/xác nhận/giải quyết, thông báo, chuông chưa đọc, gửi email và quét trạng thái | `alr.service.ts`; alerts/notifications và header admin |
| MNT | Phiếu bảo trì, phân công, xử lý, post-test và lịch sử hoạt động | `mnt.service.ts`; maintenance-tickets; kế hoạch định kỳ ADR-0027 chưa được triển khai |
| RPT | Dashboard, sơ đồ máy, báo cáo slot/thương hiệu, xếp hạng sản phẩm, doanh số thuê, chuỗi thời gian, tồn kho | `rpt.service.ts`; dashboard/reports và báo cáo kho |
| AUD | Tìm audit log và truy vết một đơn xuyên suốt thanh toán/lệnh/kết quả | `aud.service.ts`; audit-logs và OrderTraceDrawer |

## 4 Các luồng nghiệp vụ để tiếp tục và demo

### 4.1 Thương hiệu đưa sản phẩm lên máy

1. Brand Admin đăng ký và xác minh email; nền tảng xử lý hồ sơ pháp nhân theo quyền.
2. Thương hiệu đọc và chấp nhận phiên bản hợp đồng khung hiện hành.
3. Chọn máy/slot, gói thuê và bảo quản; tạo một checkout chứa một hoặc nhiều slot.
4. Đọc và chấp nhận phụ lục checkout rồi tạo thanh toán. Sau thanh toán, có hóa đơn cho từng slot; slot có thể đang chờ lắp chai đầu tiên.
5. Thương hiệu khai báo sản phẩm, đặt giá lượt xịt, gán sản phẩm vào slot; khai báo gửi hàng kèm ảnh.
6. Kho tiếp nhận số lượng thực; hệ thống tạo lô và tự tạo các chai trong cùng transaction theo ADR-0025. Lô cũ nhận trước thay đổi có thể chưa có chai; không có backfill tự động.
7. Nền tảng duyệt giấy tờ lô. Kho xem việc cần nạp, chọn đúng sản phẩm/chai, mở và đóng phiên nạp.
8. Lắp chai đầu tiên kích hoạt kỳ thuê theo nghiệp vụ SLT. Slot chỉ bán khi máy, mode, phiếu nạp, chai, sản phẩm, giá và liều đáp ứng điều kiện.

Sản phẩm mới yêu cầu dung tích tối thiểu 500 ml. Khai báo gửi hàng yêu cầu tổng dung tích `số chai × dung tích mỗi chai ≥ 500 ml`; đây là hai quy tắc khác nhau theo ADR-0029. Không áp ngưỡng hồi tố lên dữ liệu đã tồn tại.

### 4.2 Khách mua một lượt xịt

1. Kiosk xác định máy từ `?serial=M001` hoặc biến cấu hình; đọc danh mục và trạng thái bán từ backend.
2. Khách chọn mùi, xem giá/điều khoản và tạo đơn. Backend chụp thông tin giao dịch và chủ sở hữu doanh thu; không lấy lại giá hiện tại để sửa lịch sử đơn.
3. Cổng thanh toán tạo QR/link; webhook hợp lệ mới xác nhận đã thanh toán. Chuyển trang phía trình duyệt không phải bằng chứng trả tiền.
4. Scheduler IOT gửi cấu hình, DSP arm và phát lệnh đã ký. ESP kiểm máy, chữ ký, đồng hồ/TTL, token chống lặp, storage và điều kiện an toàn.
5. ESP bật đèn đúng slot và gửi ACK; ACK là sẵn sàng chờ bấm, chưa phải đã xịt.
6. Khách bấm mới vào đúng nút; firmware chọn van, mở khóa tải và chạy đúng bơm. Hết chu kỳ phải tắt tải trước khi lưu kết quả.
7. RESULT thành công đóng lệnh/đơn và gọi handler tiêu thụ kho trong cùng transaction; bản tin gửi lại không trừ tồn lần hai.

Các kết quả cần phân biệt:

| Sự kiện | Xử lý hiện có |
| --- | --- |
| RESULT thành công | Lệnh `SUCCEEDED`, đơn `DISPENSED`, trừ một liều hiệu chuẩn |
| Hết cửa sổ bấm sau ACK | `PRESS_TIMEOUT`, đơn `FORFEITED` theo nghiệp vụ hiện tại |
| Lỗi tác động hoặc từ chối vì thiết bị | Đơn `FAILED`, cần kiểm tra/khiếu nại tùy trường hợp |
| Mất kết quả quá hạn | Lệnh `UNKNOWN`, cần đối soát; không tự suy ra đã giao và không tự phát lại lượt |
| RESULT đến muộn cho lệnh UNKNOWN | DSP còn nhận để đóng theo kết quả thực tế của chu kỳ điều khiển |
| Thiết bị báo `CMD_DUPLICATE` | Bỏ qua báo từ chối bản sao; không đóng nhầm lệnh gốc |
| Tiền về sau khi khách hủy/hết hạn | Đi luồng xem xét/`REFUND_PENDING`, không tự phát thêm lượt |
| Máy đang phục vụ khách khác | Chặn tạo đơn theo cơ chế máy bận; không cho nhiều lượt khách điều khiển cùng lúc |

`success=true` xác nhận chương trình hoàn tất chu kỳ điều khiển. Hệ thống chưa có cảm biến đo thực lượng phun hay chứng minh khách đã nhận đúng lượng nước hoa.

### 4.3 Khiếu nại và hoàn tiền

Khách mở trang `/claim` từ QR sự cố, gửi thông tin liên hệ và tài khoản nhận tiền. Backend kiểm mã khiếu nại, mã hóa thông tin nhạy cảm, quản lý người phụ trách và SLA. Operations xử lý, chuyển khoản bên ngoài rồi ghi nhận mã giao dịch vào hệ thống. Không dùng thao tác đánh dấu hoàn tiền như bằng chứng đã chuyển tiền nếu chưa có giao dịch thực.

### 4.4 Kho và bảo trì

- `GET /refill-worklist` tính việc cần làm từ hóa đơn, RFQ, chai và phiên nạp; không có bảng task kho song song.
- Mở phiếu nạp làm cả máy ngừng nhận đơn theo luật dừng bán an toàn. Có thể hủy phiếu đang mở với lý do; hệ thống giữ chai cũ và gỡ liên kết RFQ trong transaction.
- Banner máy dừng bán dùng cùng logic với kiosk để giảm lệch trạng thái; chuông thông báo hỏi lại định kỳ.
- Test/mồi USB hoặc MQTT là bảo trì cục bộ: không tạo RESULT đơn khách và không tự trừ lượng tồn; phải ghi nhận lượng dùng bảo trì theo quy trình kho.
- Tồn kho là ước tính. Lệch thực tế được xử lý bằng kiểm tra và điều chỉnh kèm lý do; không còn tự phát hiện rò rỉ từ load cell.

## 5 Dữ liệu và nguyên tắc không được làm lệch

### 5.1 Nhóm bảng chính

| Nhóm | Các bảng tiêu biểu |
| --- | --- |
| Tài khoản và phân quyền | `users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `refresh_sessions`, `email_verifications` |
| Thương hiệu và hợp đồng | `brands`, `agreement_versions`, `agreement_acceptances` |
| Máy và sản phẩm | `locations`, `machines`, `machine_slots`, `fragrance_products`, `machine_status_histories`, `device_credentials` |
| Thuê slot | `rental_packages`, `storage_plans`, `slot_rental_requests`, `rental_checkouts`, `slot_rentals`, `storage_compensations`, `brand_payouts`, `bottle_returns` |
| Kho | `brand_shipment_declarations`, `shipment_declaration_photos`, `inventory_batches`, `bottles`, `refill_sessions`, `inventory_adjustments`, `refill_requests` |
| Bán hàng và thiết bị | `orders`, `order_status_histories`, `payments`, `payment_events`, `dispense_commands`, `dispense_results`, `device_events`, `sensor_readings`, `kiosk_interaction_events`, `refund_claims` |
| Vận hành | `alerts`, `maintenance_tickets`, `maintenance_activities`, `notifications`, `audit_logs` |

Danh sách chính thức và quan hệ: `spec/contracts/schema.sql`, `erd.md`, `data-dictionary.md`; kiểu truy vấn: `apps/api/src/shared/db/types.generated.ts`. Bảng dự kiến `maintenance_plans` trong ADR-0027 chưa tồn tại trong schema hiện tại.

### 5.2 Bất biến quan trọng

- Một máy có slot của nhiều thương hiệu. Không gắn `brand_id` cho toàn máy để thay cho việc cô lập từng slot.
- RBAC dựa vào permission từ database; tên vai trò chỉ là dữ liệu. Bốn mã vai trò: `PLATFORM_SUPER_ADMIN`, `OPERATIONS_STAFF`, `INVENTORY_STAFF`, `BRAND_ADMIN`.
- Query lấy dữ liệu phải dùng `BrandScope` và các helper trong `shared/scoping`; đơn sau thanh lý còn lưu brand cũ nhưng quyền xem và doanh thu phụ thuộc `revenue_owner`.
- RLS chưa được bật theo hướng dẫn backend. Scoping ở tầng ứng dụng và các test cô lập dữ liệu vẫn rất quan trọng.
- Unique/exclusion constraint chống thuê chồng slot, webhook trùng và nhiều lệnh đang chạy phải được giữ nguyên.
- Snapshot đơn và lịch sử giao dịch không bị tính lại khi đổi sản phẩm, giá, hợp đồng hoặc quyền sở hữu sau này.
- `audit_logs` có cơ chế append-only; cần kiểm tra quyền database triển khai, vì trigger không thay thế việc thu hồi quyền `TRUNCATE`.
- Inventory consumption phải nằm trong transaction xử lý kết quả đầu tiên; không chuyển sang trừ theo heartbeat/telemetry hoặc trừ khi mới có ACK.
- Cột load cell/khối lượng đã bị migration ADR-0019 xóa. Down migration chỉ khôi phục cấu trúc cột nullable, không khôi phục số đo lịch sử.

### 5.3 Nguồn chuẩn và file sinh

| Sửa ở đâu | Sau đó chạy |
| --- | --- |
| `spec/constraints.md`, `spec/errors.md` | `npm run spec:generate` |
| `spec/contracts/openapi.yaml` | `npm run contracts:generate` và contract tests |
| Migration/schema | Migrate database riêng rồi `npm run db:types`; cập nhật ERD/data dictionary theo thay đổi |
| Chuỗi người dùng | Thêm cả tiếng Việt và tiếng Anh trong `packages/i18n` |
| Contract đã đóng băng | Kèm ADR và đồng bộ implementation, generated files, test và tài liệu |

Hai ADR cùng số 0020 là `0020-firmware-van-revb-va-thoi-gian-bom.md` và `0020-upload-anh-san-pham.md`. Khi trích dẫn dùng cả tên file để tránh hiểu nhầm; không đổi số hàng loạt khi chưa rà các tham chiếu.

## 6 Các quyết định và mốc công việc đã thực hiện

| Thời điểm | Công việc và bằng chứng trong lịch sử |
| --- | --- |
| 07 đến 18/09 | Khởi tạo dự án, đặc tả, contract, acceptance criteria, hạ tầng và nền làm việc; commit đầu `0c96ce45`, các PR #5 đến #7 |
| 23 đến 30/09 | CRUD thương hiệu/tài khoản/sản phẩm, quản lý máy/slot, simulator ESP32, kiểm thử thuê slot, checkout nhiều slot; PR #8 đến #18 |
| 01 đến 07/10 | Hoàn thiện thuê slot, webhook/ORD, Swagger, kiosk catalog và điều phối DSP/MQTT; PR #19 đến #27 |
| 12 đến 21/10 | Catalog/chi tiết/checkout kiosk, sửa lỗi thanh toán đã xác minh, rà soát nghiệp vụ, tích hợp ESP32 và công cụ test thiết bị; PR #28 đến #39 |
| 24 đến 29/10 | Kho, thông báo, bồi thường, bổ sung, vòng đời thuê/ân hạn/thanh lý, bỏ load cell và tính lượng theo lượt thành công; ADR-0017 đến 0019 và PR #40 đến #46 |
| 30/10 | Thêm firmware van Rev B và hồ sơ phần cứng; sau đó chuyển thiết kế phần cứng ra khỏi Git; `cba03047`, `3cfccd64` |
| 02 đến 04/11 | Module boundaries, sửa lỗi màn quản trị, upload ảnh sản phẩm, onboarding và xác minh email; PR #49 đến #53 |
| 10 đến 11/11 | Hạ tầng staging, tên miền, TLS, provisioning máy và landing; PR #54 đến #57 |
| 12 đến 14/11 | Giá theo sản phẩm, ảnh khai báo, tự tạo chai, việc cần nạp, banner dừng bán/hủy phiên nạp/chuông, màn thuê theo máy, hợp đồng và merge firmware; PR #58 đến #63, HEAD `fa0f1db1` |
| Sau HEAD, đang local | Dọn sketch cũ sang Archives; bổ sung README firmware; hồ sơ USB20/HCT/FP2 và BOM mua linh kiện ở `AI gen/` |

Các ADR đáng đọc trước: 0003 kiến trúc; 0007 nút vật lý; 0008 checkout nhiều slot; 0009 snapshot thanh toán; 0011 chống đóng nhầm bản sao; 0012 hoàn tiền; 0013 hợp đồng/thương hiệu/chi trả; 0014 vòng đời thuê; 0015 dừng bán an toàn; 0016 PayOS; 0019 bỏ load cell; 0020 firmware van; 0023 giá theo sản phẩm; 0025/0026/0028 hoàn thiện kho và trạng thái vận hành.

ADR-0025, 0026 và 0028 vẫn ghi trạng thái “đề xuất” trong đầu tài liệu, nhưng đã có implementation và test trong workspace. ADR-0027 cũng là “đề xuất” và hiện chưa có schema/migration/job tương ứng. Cần cập nhật trạng thái quyết định theo xác nhận của nhóm, không coi mọi ADR có mặt là đã triển khai.

## 7 Dựng và chạy trên máy tiếp quản

### 7.1 Chuẩn bị

Node yêu cầu `>=22`; CI dùng Node 22. Máy lập bàn giao chạy Node `v24.12.0`. Dùng npm và giữ `package-lock.json`. Cần Docker Desktop với Linux engine cho PostgreSQL, MQTT và các dịch vụ local. Có thể dùng Git clone đúng commit hoặc giải nén snapshot rồi lấy `.git` qua clone riêng.

Các lệnh sau dùng PowerShell, chạy tại root repository. Chỉ tạo `.env` khi chưa có; người tiếp quản tự điền cấu hình từ mẫu hoặc nhận bí mật qua kênh bàn giao riêng.

```powershell
git clone https://github.com/nhax-work/Muti-Brand_PerfumeIOT.git
Set-Location Muti-Brand_PerfumeIOT
git checkout fa0f1db1361506fcc946fd529c4bb17f33251d6b
npm ci
Copy-Item .env.example .env
docker compose up -d
docker compose ps
npm run db:migrate
npm run db:migrate:test
```

`db:seed` chỉ chạy cho môi trường dev/demo phù hợp, có `SEED_DEFAULT_PASSWORD` và đã kiểm tra database đích. Không chạy reset/seed trên database có dữ liệu cần giữ. `db-test` dùng tmpfs nên cần migrate lại sau khi container được tạo lại.

```powershell
npm run db:seed
npm run api:dev
```

Mở thêm hai terminal ở cùng thư mục:

```powershell
npm run admin:dev
```

```powershell
npm run kiosk:dev
```

| Thành phần local | Địa chỉ mặc định |
| --- | --- |
| API | `http://localhost:3000/api/v1` |
| Swagger nếu được bật | `http://localhost:3000/api/docs` |
| Admin | `http://localhost:5173` |
| Kiosk máy M001 | `http://localhost:5174/?serial=M001` |
| PostgreSQL dev và test | `localhost:5432` và `localhost:5433` |
| MQTT dev | `localhost:1883` |
| Redis và Adminer | `localhost:6379` và `http://localhost:8080` |

Thông tin tài khoản mẫu: `admin@scentstation.local`, `ops@scentstation.local`, `inventory@scentstation.local`, `admin@maison-aurore.local`, `admin@huong-viet.local`. Mật khẩu lấy từ cấu hình seed của môi trường, không nằm trong bộ bàn giao. Seed nền mô tả một máy và bốn slot; phần cứng cần năm slot thì phải kiểm tra/bổ sung cấu hình bằng quy trình MCH và script phù hợp.

### 7.2 Cấu hình cần chuyển giao

| Nhóm | Biến hoặc tài nguyên |
| --- | --- |
| Database | `DB_*`, `DATABASE_URL`, `DATABASE_URL_TEST`; database test phải tách biệt |
| Xác thực | `JWT_SECRET`, `SEED_DEFAULT_PASSWORD` khi seed |
| MQTT và chữ ký | `MQTT_URL`, credential riêng từng máy, `DISPENSE_SIGNING_KEY`, public key phía firmware |
| Thanh toán | `PAYMENT_PROVIDER`, `PAYMENT_WEBHOOK_SECRET`, các `PAYOS_*`, return/cancel URL |
| Khiếu nại | `REFUND_ACCOUNT_ENC_KEY`, `REFUND_CLAIM_TOKEN_SECRET`, `VITE_CLAIM_PAGE_URL` |
| Email | `SMTP_*`, `ADMIN_WEB_BASE_URL`, `DEV_LOG_EMAIL_VERIFICATION_TOKEN` |
| Ảnh | `MEDIA_STORAGE_DRIVER`, `MEDIA_DIR`, `MEDIA_PUBLIC_BASE_URL`; `R2_*` nếu chọn R2 |
| ESP32 | Wi-Fi, serial, broker, TLS/CA, MQTT credential, public key, GPIO/van/cảm biến trong `config.h` |
| Quyền quản trị | GitHub repo/Actions, Azure VM/SSH, DNS, PayOS, SMTP, R2 nếu có |

`VITE_*` là dữ liệu đưa vào frontend. Không đặt bí mật backend dưới tiền tố này. Chưa cấu hình SMTP thì phải kiểm tra adapter và chế độ log trước khi tuyên bố email đã được gửi tới người dùng.

### 7.3 Demo bằng simulator

```powershell
npm run sim -- --press-after 5
```

Đây là simulator TypeScript trong `scripts/device-simulator.ts`, vẫn còn được giữ. Nó khác sketch Arduino `DeviceSimulator` đã chuyển vào Archives. Simulator và ESP thật không được chạy cùng serial cùng lúc. Nếu dùng `PAYMENT_PROVIDER=mock`, xác nhận thanh toán bằng công cụ mock theo tài liệu, không coi là giao dịch ngân hàng thật.

## 8 Tích hợp thiết bị và cấu hình M001

### 8.1 Trạng thái cấu hình local đã xác minh

| Thuộc tính không bí mật | Giá trị |
| --- | --- |
| Serial | `M001` |
| Broker | `mqtt.scentstation.id.vn:8883` |
| TLS | `MQTT_USE_TLS=true`; có CA trong cấu hình |
| Lệnh không chữ ký | `DEV_ALLOW_UNSIGNED_COMMANDS=false` |
| Lệnh diagnostic không cần nút | `ALLOW_DIAGNOSTIC_COMMANDS=false` |
| Khóa công khai kiểm chữ ký | Đã có giá trị 32 byte dạng hex; phải khớp khóa ký backend |
| Khởi tạo lại LittleFS | `INITIALIZE_DEVICE_STORAGE=false` |
| Cảm biến cửa | `DOOR_SENSOR_PIN=-1` |

File `arduino/ScentStationValveDevice/config.h` có trên máy gốc và bị Git ignore. Gói bàn giao chỉ có `config.example.h`; người nhận cần nhận riêng cấu hình bí mật hoặc được cấp credential mới. Không bật lại cờ định dạng LittleFS trên thiết bị đang có dữ liệu cần giữ.

### 8.2 Trình tự nối thiết bị thật

1. Kiểm tra bo, nguồn và liên động theo mục 9 trước khi cấp tải.
2. Đăng ký đúng máy và các slot 1 đến 5; xác định chai, sản phẩm, liều và trạng thái bán.
3. Dừng simulator của cùng serial. Dùng `npm run device:prepare -- --serial M001` theo môi trường đã xác minh; đây là lệnh có thay đổi cấu hình máy.
4. Điền `config.h` riêng cho firmware van. ESP phải truy cập được broker/NTP; `localhost` trên ESP không trỏ về laptop.
5. Build firmware trước; chỉ nạp sau khi đã chọn đúng board/cổng và cấu hình. Mở Serial Monitor 115200 baud.
6. Kiểm tra heartbeat, firmware version, configuration version; cấu hình phải đến trước lệnh khách.
7. Chạy đơn mock, quan sát ACK, đèn, bấm đúng nút và RESULT; so sánh database bằng `npm run device:inspect -- --serial M001`.
8. Thử mất mạng, bản tin trùng, quá hạn bấm, reset và các lỗi driver trước khi chuyển sang tiền thật.

### 8.3 Chân nối và logic

| Kênh | Bơm ESP32 | Đèn ESP32 | Nút ESP32 | Van PCF8575 |
| --- | --- | --- | --- | --- |
| 1 | GPIO25 | GPIO26 | GPIO27 | P00 |
| 2 | GPIO18 | GPIO23 | GPIO34 | P01 |
| 3 | GPIO19 | GPIO32 | GPIO35 | P02 |
| 4 | GPIO21 | GPIO33 | GPIO36 | P03 |
| 5 | GPIO22 | GPIO13 | GPIO39 | P04 |

I²C: SDA GPIO16, SCL GPIO17, địa chỉ `0x20`, PCF cấp 3V3 và pull-up về 3V3. P05 là EXP_READY qua tầng đảo. GPIO14 là RUN_REQUEST; LOW khóa tải qua OE. GPIO4 phát nhịp watchdog CD74HC123. Nút dùng tiếp điểm COM/GND và NO theo chữ trên PCB; GPIO34/35/36/39 cần điện trở ngoài theo thiết kế, không có pull-up nội như GPIO27.

Bit PCF bằng 1 đóng van; bit bằng 0 yêu cầu mở qua tầng đảo. `FFFF` đóng tất cả và tắt EXP_READY; `FFDF` đóng tất cả và bật EXP_READY. Trong vận hành chỉ một van và một bơm hoạt động mỗi lượt. Firmware khóa RUN_REQUEST trước khi đổi van và khi có lỗi.

| Mốc thời gian | Giá trị hiện tại |
| --- | --- |
| Khử dội nút | 30 ms |
| Bơm lượt khách | 2000 ms |
| Hard cutoff toàn chu kỳ tải | 3500 ms |
| Lead và tail của van | Mặc định 0 ms, chưa có số đo cơ khí |
| Nghỉ giữa nhịp mồi | 500 ms |
| Tự thoát test Wi-Fi không hoạt động | 120 giây hoặc mất Wi-Fi |
| Heartbeat | 30 giây; OFFLINE sau 90 giây theo spec |
| Thanh toán đơn | 300 giây |
| TTL lệnh và cửa sổ bấm | Mỗi mốc 60 giây, tính ở các thời điểm khác nhau |
| PAID queue tối đa | 180 giây |

3500 ms tính cả thời gian cấp van và chạy bơm, không phải thời gian bơm cộng thêm 3500 ms. Thay lead/tail hoặc thời gian bơm phải đo lại ml/lượt và kiểm tra giới hạn chu kỳ.

### 8.4 Build và lệnh test

Toolchain theo workflow: ESP32 Arduino core 3.3.12, ArduinoJson 7.4.3, ArduinoMqttClient 0.1.8, Crypto 0.4.0 và Wire từ core.

```text
arduino-cli compile --fqbn esp32:esp32:esp32 arduino/ScentStationValveDevice
```

```text
TEST ON
SHOW
SET 1 1000
RUN 1
PRIME 2 5000
STOP
TEST OFF
```

Các lệnh test có thể chạy tải. Chỉ dùng trên bàn thử có kiểm soát sau kiểm tra phần cứng. Không vào test khi có đơn khách, không coi test/mồi là bán hàng. STOP qua MQTT phụ thuộc thời điểm firmware xử lý mạng; bảo vệ cục bộ vẫn phải hoạt động độc lập.

## 9 Hồ sơ PCB và công việc phần cứng

### 9.1 Phân biệt các phiên bản

| Bộ file | Vai trò |
| --- | --- |
| `AI gen/KiCad/RevC-USB20/` | PCB USB20 gốc, 136 × 166 mm; giữ socket ESP 2 hàng 19 chân, khoảng cách tâm 25 mm |
| `AI gen/Gerber/RevC-USB20/` và `AI gen/BOM/RevC-USB20/` | Gerber và BOM tương ứng USB20 gốc |
| `AI gen/Outputs/RevC-USB20-HCT/` | Biến thể dùng HCT245/HCT04 và AOD4184, có KiCad, BOM, Gerber, kiểm tra logic và DRC |
| `AI gen/Outputs/RevC-USB20-HCT-FP2/` | Bản cập nhật footprint 18 đầu nối và đế cầu chì, có BOM PCBA và danh sách mua; là biến thể mới nhất trong workspace |
| `AI gen/Archives/KiCad/RevC-USB20/` | ZIP KiCad USB20 gốc để lưu trữ |
| `AI gen/Archives/Firmware/` | Sketch cũ để tra lịch sử, không phải firmware dùng cho bo hiện tại |

USB20 thay lựa chọn USB40 trước đó. Vùng USB dự kiến X=16–37 mm, Y=62–85 mm; bo đã kéo dài 20 mm so với kích thước 136 × 146 mm cũ. Cần kiểm tra lại đầu USB thực và kích thước vỏ.

**HCT không phải đổi IC cắm nguyên chân mà không sửa mạch.** U1/U2 HCT245 phải nối DIR chân 1 lên 5V, /OE chân 19 theo OE_N; không giữ cả cách đấu chân 1 của 541. Hồ sơ HCT đã mô tả việc sửa. Kiểm đúng mã và footprint của từng biến thể trước khi mua/lắp.

### 9.2 Thông số và BOM đang bàn giao

- FP2: 136 × 166 mm danh nghĩa, 2 lớp, FR-4 1,6 mm, đồng 1 oz mỗi mặt; thông số đặt mạch ghi HASL không chì, mask xanh, chữ trắng.
- Gerber FP2: `ScentStation_RevC_USB20_FP2_Gerber.zip`; KiCad FP2: `ScentStation_RevC_USB20_FP2_KiCad.zip` trong thư mục biến thể.
- Giữ cả khoan PTH/NPTH và 4 lỗ oval mạ xuyên F1 kích thước 0,9 × 2,2 mm.
- BOM FP2 có 15 AOD4184 cho 5 bơm, 5 đèn và 5 van; số lượng 10 MOSFET thuộc giai đoạn chỉ có bơm và đèn trước khi thêm van.
- U1/U2: cần đúng SN74HCT245NSR, vỏ NS khoảng 5,3 × 12,6 mm, pitch 1,27 mm. U5: 74HCT04D 14 chân; U6: CD74HC123E DIP-16.
- C12: 1000 µF/35V, D12,5 mm, chân 5 mm; C5: 470 µF/10V, D8 mm, chân 3,5 mm. Không dùng lại thông số tụ rời giai đoạn breadboard để suy ra footprint FP2.
- 18 cặp terminal chân thẳng 5,08 mm, lỗ 1,6 mm; đế cầu chì mini blade OEM 4 chân theo footprint FP2.
- Cầu chì dự kiến 5A, tối thiểu 32VDC. Cần đo dòng khởi động thực trước khi chốt, không tự tăng dòng cầu chì để che lỗi quá tải.
- BOM lắp PCB không bao gồm đầy đủ nguồn, ESP32, PCF8575 ngoài, buck 12→5V, bơm, van, nút, dây và vỏ. Dùng đúng danh sách vật tư ngoài bo khi tính ngân sách/lắp ráp.
- Danh sách nguồn mua ghi ngày tra cứu 14/11/2026; tồn kho và mã package phải được kiểm lại khi đặt. Bộ bàn giao không xác nhận tồn hàng hiện tại.

Theo báo cáo thiết kế đi kèm, FP2 đã đổ đồng, DRC 0 lỗi/0 kết nối thiếu, còn 17 cảnh báo chiều cao chữ; 414 chân điện giữ số chân/net so với bản HCT. Đây là kết quả lịch sử được lưu trong hồ sơ, không phải DRC mới chạy ngày 19/11 và không thay thế thử lắp/cấp điện.

### 9.3 Các phép thử phần cứng còn phải nghiệm thu

Design Brief ngày 22/10 đã ghi rủi ro bơm motor chổi than với nước hoa dễ cháy và dự kiến thử bằng nước. Cần xác minh tương thích vật liệu và loại bơm với dung dịch thực trước khi demo bằng nước hoa; việc có Gerber/BOM không giải quyết được rủi ro này.

1. Kiểm đúng package, linh kiện, cực diode, G-D-S MOSFET, socket ESP, đầu nối và đế cầu chì; đo chập/rail trước tải.
2. Kiểm nguồn 12V/5V/3V3, dòng khởi động và kẹt bơm, dây/đường đồng, nhiệt, sụt áp và xung ngược.
3. Boot/reset ESP khi PCF còn nguồn; không có tải tự chạy và không tự tiếp tục lượt cũ.
4. Chạy từng slot bằng tải giả rồi tải thật; chỉ một van/bơm đúng slot, các kênh khác tắt.
5. Rút hoặc treo I²C, PCF sai mức/reset, mất nhịp watchdog, ngắt interlock và giả lập hard cutoff; đo OE, VGS và thời gian cắt tải.
6. Cấp nguồn lệch thứ tự và sụt rail 5V; đánh giá back-power, mức gate tối thiểu và thời gian xả gate.
7. Lắp/kiểm cảm biến cửa; mở cửa lúc chờ/lúc chạy, STOP và mất Wi-Fi trong test phải dừng đúng thiết kế.
8. Đo thời gian van mở/nhả có flyback, chốt lead/tail và hiệu chuẩn liều từng slot bằng phép đo thực.
9. Kiểm trường hợp MOSFET chập: OE/firmware không bảo đảm ngắt được tải khi phần công suất đã chập; xác định cách ngắt nguồn DC độc lập theo yêu cầu vận hành.

Tụ lọc giúp ổn định nguồn, không phải cơ chế định thời làm bơm chạy đến khi tụ hết điện. Cắt lượt hiện do firmware, ISR và khóa/watchdog phần cứng; các cơ chế này phải được đo trên mẫu.

## 10 Việc còn lại và thứ tự tiếp quản

| Ưu tiên | Công việc | Điểm bắt đầu | Điều kiện hoàn tất |
| --- | --- | --- | --- |
| P0 | Tiếp nhận đủ firmware local và thiết kế ngoài Git | Snapshot, `evidence/git-status-before.txt`, `AI gen/` | Giải nén mở được đúng KiCad/BOM/Gerber; xác định một biến thể để chế tạo; không mất thay đổi chưa commit |
| P0 | Nghiệm thu nguồn, driver, watchdog và liên động cửa trên bo thật | Mục 9, README firmware van, `ValveDriver.h` | Có biên bản đo, lỗi tải được thử, cấu hình cửa đúng và liều từng slot được hiệu chuẩn |
| P1 | Nối job trả hàng EXP vào scheduler | `exp.jobs.ts`, `entrypoints/scheduler.ts` | Runtime tự gọi nhắc nhận và xử lý quá hạn, bù downtime và chống trùng được test |
| P1 | Xử lý endpoint kết thúc thuê trước hạn | `POST /slot-rentals/{id}/terminate` có trong OpenAPI; chưa thấy handler/service tương ứng | Quyết định phạm vi theo FR-SLT-13, triển khai/test hoặc cập nhật contract qua quy trình ADR |
| P1 | Hoàn thiện kiểm thử và truy vết FR | Mục 11, `spec/traceability.csv`, `tests/integration/test_rental_scheduler.test.ts` | Các FR còn thiếu có test đúng cơ chế, dọn TODO trùng/cũ và có kết quả tích hợp trên DB test |
| P1 | Chẩn đoán exit code của test admin | 229/229 assertion đạt trong JSON nhưng lệnh npm kết thúc exit 1 | Xác định nguyên nhân tiến trình, xử lý và có một lần chạy test admin exit 0 |
| P1 | Xác nhận staging và một vòng end-to-end thực | `docs/DEPLOY_STAGING.md`, máy M001, PayOS/SMTP | Ghi đúng commit đang deploy, TLS, credential, webhook, email và một đơn thật nhỏ; kiểm tra hoàn tiền theo quy trình |
| P1 | Bàn giao quyền quản trị và sao lưu | Chủ repo/VM/DNS/PayOS/SMTP/R2 | Người nhận truy cập được, có backup và thử phục hồi; không phụ thuộc duy nhất máy cũ |
| P1 | Hoàn thiện hồ sơ giao nộp và xử lý góp ý review | Report 6/7, Note review, bảng Testing, mục 14 | Hướng dẫn sử dụng và báo cáo cuối hết placeholder; các góp ý có phương án, bằng chứng và trạng thái retest rõ ràng |
| P2 | Quyết định và triển khai bảo trì định kỳ ADR-0027 | ADR, module MNT | Được nhóm chốt, có migration/contract/jobs/UI/test cho kế hoạch theo ngày/lượt |
| P2 | Sửa cấu hình test local để không quét bản sao trong thư mục tạm | `vitest.config.ts` | Lệnh mặc định không chạy test của bản sao cũ; kết quả đúng phạm vi repo |
| P2 | Cập nhật tài liệu và trạng thái ADR | Các mục 12 và 13 | Hướng dẫn chỉ đúng firmware/path, không còn liệt kê thiếu những phần đã có |
| P2 | Rà phạm vi LOCATION/MACHINE cho Operations và các cổng CI | `Principal.scope`, guards/queries, `ci.yml` | Quyết định mức hỗ trợ, test quyền tương ứng; chốt thời điểm bật coverage/traceability enforcement |
| P3 | Dọn metadata và cấu hình công cụ | `package.json`, harness config | Bỏ script key bị lặp bằng thay đổi riêng; hướng dẫn phản ánh Vitest thực tế; xử lý trùng số ADR nếu nhóm thống nhất |

Phát hiện scheduler EXP dựa trên đối chiếu source: `ExpJobs` được đăng ký provider nhưng không thấy `startScheduler` lấy provider hay gọi `processReminders/processForfeitures`; class không có lifecycle tự lập lịch. Các job SLT hết hạn/ân hạn đã được gọi trong scheduler, nên không ghi toàn bộ hệ job thuê là “chưa làm”.

Không sửa các phát hiện trên trong lần lập bàn giao. Cần giữ chúng thành backlog rõ ràng để tránh thay đổi nghiệp vụ ngoài phạm vi của tài liệu.

## 11 Kiểm thử và giới hạn xác minh

Kết quả chi tiết của lần kiểm tra ngày 19/11 được ghi trong `evidence/verification-summary.json` và bảng tóm tắt trong trang HTML đi kèm. Đọc trạng thái từng nhóm thay vì suy ra toàn bộ hệ thống đã được nghiệm thu.

<!-- CHECKS:START -->
| Nhóm kiểm tra ngày 19/11 | Kết quả |
| --- | --- |
| Unit source hiện hành | 348/348 đạt, 26 file |
| Contract source hiện hành | 46/46 đạt, 3 file |
| Admin web | 229/229 assertion đạt trong JSON, nhưng npm exit 1; chưa đạt cổng kiểm tra |
| Kiosk | 66/66 đạt, 10 file |
| Lint và typecheck | Exit 0; ESLint 0 lỗi, 21 cảnh báo; typecheck root/API/admin/kiosk đạt |
| OpenAPI | Hợp lệ, exit 0 |
| Traceability | Exit 1; 203/293 FR mức M được nhận diện có test, còn 90 |
| Integration và E2E | Chưa chạy vì chưa có hạ tầng test truy cập được |
| Build firmware và thử bo | Chưa chạy lại trong lần bàn giao |
<!-- CHECKS:END -->

### 11.1 Những điểm cần biết khi chạy test

- `npm test` gồm unit, integration, contract và web. E2E là lệnh riêng; firmware C++/build Arduino là workflow riêng.
- Test admin trả JSON 229/229 assertion đạt, nhưng lệnh npm/Vitest kết thúc exit 1. Có nhiều cảnh báo jsdom về getComputedStyle/canvas; chưa đủ bằng chứng kết luận chúng gây exit 1. Không ghi nhóm này là đã đạt cổng kiểm thử.
- Vitest root hiện chỉ exclude `node_modules` và `dist`. Khi trong `.tmp/merge-dev/work/` còn một bản sao project, `npm run test:unit` và `test:contract` quét cả test cũ của bản sao.
- Lần chạy contract mặc định đã có 4 assertion lỗi đều từ bản sao `.tmp`; chạy lại chỉ source hiện hành bằng `--exclude '.tmp/**'` cho 46/46 test đạt. Không diễn giải các lỗi bản sao thành lỗi contract hiện tại.
- Lần unit mặc định cũng quét bản sao cũ, gồm test đọc sketch đã bị dọn. Dùng kết quả scoped trong báo cáo đi kèm.
- Docker Desktop Linux engine không chạy ở thời điểm kiểm tra. Thử kết nối DB test local bị môi trường từ chối (`EACCES`). Chưa chạy integration/E2E, migration hay seed trong lần bàn giao.
- Không thực hiện deploy, nạp ESP32, test tải, giao dịch PayOS, gửi email hay DRC phần cứng mới trong lần bàn giao.
- Kiểm tra truy vết hiện báo 293 FR ưu tiên M, 203 đã có test được nhận diện, 90 còn thiếu. Đây là phép dò tên/mapping, không phải đo code coverage và không tự chứng minh 90 chức năng chưa tồn tại.
- File `test_rental_scheduler.test.ts` còn 10 `it.todo`. Một số job đã có code và test ở file khác; cần đối chiếu để viết phần thiếu hoặc dọn TODO cũ, tránh làm lại nghiệp vụ đã triển khai.
- Test Python pinmap trỏ tới `AI gen/KiCad/RevC/` hiện không có; decorator skip khi thiếu file. Nó chưa kiểm chứng PCB USB20/HCT/FP2. Muốn kiểm phiên bản mới phải cập nhật đường dẫn và kỳ vọng pinmap phù hợp, không chỉ bỏ skip.
- Script `check:screens` là phân tích tĩnh, có bỏ sót controller không prefix. `/settlements`, `/revenue/split`, `/dispense-commands` và `/orders/{id}/dispense-command` có code dù báo cáo có thể báo thiếu. Endpoint terminate được kiểm riêng ở mục 10.

### 11.2 Lệnh kiểm tra đề nghị

```powershell
npm run lint
npm run test:unit -- --exclude '.tmp/**'
npm run test:contract -- --exclude '.tmp/**'
npm run test:web
npm run check:openapi
npm run check:traceability
npm run check:screens
```

Sau khi có database test riêng và broker local:

```powershell
npm run db:migrate:test
npm run test:integration -- --exclude '.tmp/**'
npm run test:e2e -- --exclude '.tmp/**'
```

Không cho integration fallback vào database dev có dữ liệu cần giữ. Helper hiện chặn fallback nếu tên database không chứa `test`; vẫn cần kiểm tra `DATABASE_URL_TEST` đích vì biến explicit được ưu tiên. Firmware C++ chạy theo lệnh trong README/workflow; build Arduino bằng cấu hình mẫu trước khi dùng cấu hình riêng.

## 12 Staging và vận hành

Các địa chỉ dưới đây được cấu hình/mô tả trong repository, chưa được kiểm tra online trong lần bàn giao:

| Thành phần | Địa chỉ |
| --- | --- |
| Landing | https://scentstation.id.vn |
| Admin | https://admin.scentstation.id.vn |
| Kiosk M001 | https://kiosk.scentstation.id.vn/?serial=M001 |
| API | https://api.scentstation.id.vn |
| MQTT TLS | `mqtt.scentstation.id.vn:8883` |

Hồ sơ staging mô tả Azure VM Ubuntu 24.04, IP `104.208.90.228`, user `azureuser`, code tại `/opt/scentstation/app`, bí mật tại `/opt/scentstation/secrets`. Người nhận xác minh lại hạ tầng đang dùng trước thao tác. Compose staging gồm Caddy/web, API, PostgreSQL và Mosquitto. Database chỉ bind loopback VM theo cấu hình, truy cập quản trị qua SSH tunnel.

CI trên nhánh dev có job lint, test, contract, spec rồi deploy staging nếu đủ secrets `STAGING_SSH_*`. Thiếu secret thì job deploy cảnh báo và bỏ qua; vì vậy CI xanh không tự chứng minh server đã cập nhật. `ENFORCE_COVERAGE` và `ENFORCE_TRACEABILITY` trong workflow hiện đều là `false`.

Lệnh vận hành đọc/kiểm tra, chạy trên VM sau khi có quyền:

```bash
cd /opt/scentstation/app
bash infra/staging/run.sh ps
bash infra/staging/run.sh logs --tail 200 api
git rev-parse HEAD
```

Deploy script có bước chạy migration trước khi up API/web. Trước một lần deploy có migration, phải có backup và kiểm tra cách quay lại: checkout code cũ đơn lẻ không đảm bảo tương thích schema mới. Hướng dẫn đầy đủ nằm trong `docs/DEPLOY_STAGING.md` và các script `infra/staging/`.

Tài liệu PayOS hiện lưu ý dùng API thật, kiểm thử tự động dùng webhook test và không gọi cổng thật. Trước một đợt thử tiền thật, người vận hành đọc lại tài liệu/điều kiện hiện hành của nhà cung cấp, dùng số tiền nhỏ và ghi kết quả. Hệ thống không gọi API hoàn tiền PayOS; giữ quy trình chuyển khoản và ghi nhận thủ công.

## 13 Các thay đổi local và tài liệu cần chỉnh tiếp

### 13.1 Đợt dọn firmware chưa commit

| Nhóm | Trạng thái bàn giao |
| --- | --- |
| `arduino/DeviceSimulator/` | 5 file tracked bị xóa; bản lưu local nằm trong Archives |
| `arduino/ScentStationDevice/` | 3 file tracked bị xóa; bản bơm cũ nằm trong Archives |
| `arduino/Test5Buttons/` | 3 file tracked bị xóa |
| `arduino/Test5ButtonsStandalone/` | 2 file tracked bị xóa |
| `arduino/TestPump1/TestPump1.ino` | 1 file tracked bị xóa |
| `arduino/ScentStationValveDevice/README.md` | Đổi tham chiếu bản bơm cũ sang Archives |
| 4 tài liệu ghép/test ESP trong `docs/` | Thêm cảnh báo đầu trang chỉ firmware hiện tại |
| `tests/unit/firmware-maintenance-guards.test.ts` | Chỉ kiểm sketch van còn dùng |
| `arduino/README.md` | File mới, chọn firmware van cho Rev B/Rev C |

Chi tiết byte và trạng thái: `evidence/git-status-before.txt`, `evidence/local-changes.patch`, `evidence/file-manifest.csv`. Patch lấy trước khi thêm tài liệu bàn giao. Nếu áp lên clone đúng HEAD, đọc patch rồi dùng `git apply --check` trước; file mới `arduino/README.md` có trong snapshot, không nằm trong diff tracked. Snapshot đã phản ánh các thay đổi này, không áp patch lần nữa lên snapshot.

### 13.2 Nội dung đã cũ cần xử lý

- `docs/GHEP_ESP32_HE_THONG_THAT.md`, `RA_SOAT_GHEP_ESP32.md` và các trang ghép/test khác có đoạn còn nói chưa có hủy đơn, khiếu nại, queue timeout hoặc trừ kho. Những phần này đã được bổ sung trong ORD/DSP/INV/ADR sau đó.
- README firmware vẫn trỏ tới `AI gen/Documents/RevC/README.md`, `AI gen/KiCad/RevC/` và các đường `hardware/driver15/rev-b` không có trong snapshot. Dùng bản đồ file ở mục 9 để tìm thiết kế thật.
- README firmware mô tả tầng AHCT541 kế thừa; PCB HCT/FP2 dùng HCT245 đã sửa DIR/OE. Cần bổ sung bảng tương thích từng biến thể bằng review riêng.
- `docs/HUONG_DAN_BACKEND.md` phần cuối còn liệt kê MQTT/scheduler/thu hồi credential chưa có, trong khi implementation hiện tại đã có gateway, scheduler và `revokeDeviceCredential`.
- `spec/PROJECT.md` có mô tả giai đoạn chưa có test; hiện bộ test đã lớn. Lệnh và package metadata thực dùng Vitest, dù harness config ghi testRunner Jest.
- ADR-0027 mô tả một migration dự kiến `1791700000000_adr-0027-bao-tri-dinh-ky.sql`; file này chưa có. Không đưa migration dự kiến vào checklist “đã chạy”.

## 14 Tài liệu và tài nguyên cần nhận đủ

| Mục đích | Tài nguyên |
| --- | --- |
| Nắm nghiệp vụ | `spec/PROJECT.md`, `glossary.md`, `modules/*.md`, `constraints.md`, `errors.md` |
| API và MQTT | `spec/contracts/openapi.yaml`, `mqtt.md`, `README.md` |
| Dữ liệu | `schema.sql`, `erd.md`, `data-dictionary.md`, `migrations/` |
| Quyết định | Toàn bộ `spec/decisions/` |
| Hướng dẫn code | `docs/HUONG_DAN_BACKEND.md`, `HUONG_DAN_FRONTEND.md`, `QUY_TAC_GIAO_DIEN.md` kèm ghi chú lỗi thời ở mục 13 |
| Thanh toán | `docs/PAYOS.md`, `THANH_TOAN_WEBHOOK.md`, `THANH_TOAN_KIOSK_ESP.md` và ADR liên quan |
| Thiết bị | `arduino/README.md`, README sketch van, `config.example.h`, `ValveDriver.h`, scripts prepare/inspect/test |
| Staging | `docs/DEPLOY_STAGING.md`, `infra/staging/`, `.github/workflows/` |
| Đồ án và hình minh họa | `review_2/SWP490_R2_BM01_Design_Brief_1.docx`, `seed_document/`, `docs/stitch-screens/` |
| Thiết kế chế tạo | Toàn bộ KiCad, BOM, Gerber, Reports, Images, Outputs tương ứng trong `AI gen/` |
| Trạng thái chuyển tiếp | Git HEAD, status trước bàn giao, patch local, manifest file và kết quả kiểm tra |
| Tài nguyên ngoài snapshot | Database thực/backup, thư mục ảnh local runtime hoặc bucket R2, cấu hình bí mật, tài khoản dịch vụ và thiết bị vật lý |

### 14.1 Báo cáo và công việc của Nhã trên Drive

Đã đọc TASKS, Note review, bảng Testing Capstone Project và nội dung Report 1 đến 7 trong thư mục dự án. Trạng thái dưới đây phân biệt ghi nhận của bảng task với kết quả kiểm chứng tại thời điểm bàn giao.

| Phần việc của Nhã | Trạng thái ghi trên TASKS và hướng tiếp quản |
| --- | --- |
| ERD và Data Dictionary | Ghi Done; tiếp tục đồng bộ với schema 46 bảng hiện tại, đặc biệt các thay đổi sau ADR-0019 và ảnh khai báo |
| Report 1 mục Existing Systems | Ghi Done; giữ trong bản Report 1 chính thức |
| Report 2 mục Project Deliverables và Responsibility Assignments | Ghi Done; cần đồng bộ thuật ngữ và mốc nghiệm thu với hiện trạng |
| Report 3 mục 3.1.4 Non-Screen Functions và 3.1.5 ERD | Ghi Done trong đợt task sau; bản SRS có nội dung non-screen và các nhóm ERD. Không viết lại từ đầu, cập nhật theo code/contract mới |
| Bàn thử nút, đèn, bơm và ghép máy thật | Ghi Done ở các đợt trước; không thay thế nghiệm thu bo/van/nguồn phiên bản FP2 hiện tại |
| Firmware MQTT, chữ ký, TTL và nút | Ghi Done; dòng task còn ghi trần 800 ms nhưng firmware hiện tại dùng 2000/3500 ms và Ed25519 |
| Gerber, đặt/gửi gia công PCB | Một số dòng ghi Done; chưa có bằng chứng nhận và thử tải bo FP2 trong lần bàn giao |
| Đo bình 250 ml | TASKS có ghi “Số lần: 60”; thiếu điều kiện đo, thời gian bơm và biên bản nên chưa dùng làm liều hiệu chuẩn cho firmware hiện tại |
| Report 4 package firmware và hai luồng thiết bị | Package diagram ghi Done; phần chi tiết được giao gồm Execute Dispense on Device và Report Device Status. Bản SDD đã có mô tả firmware/Ed25519/I²C; cần đối chiếu sơ đồ với phiên bản van và PCB đang chọn |

| Tài liệu chính thức | Link và tình trạng cần lưu ý |
| --- | --- |
| Thư mục dự án | https://drive.google.com/drive/folders/18i08zNW6b9eoT_JyL5gj-7E2jE4mnChk |
| TASKS | https://docs.google.com/spreadsheets/d/1Zwz5aTITH2g4iCFXGOdOVHTVaSWdz5jxS41DjpsFnxw/edit ; sửa cuối theo metadata 05/11/2026, không coi mọi dòng Done là kiểm chứng mới |
| Report 1 | https://docs.google.com/document/d/1S1wiygM3b8zEt41gEVITvkzX21Jmrh6t/edit ; đã có nội dung giới thiệu dự án |
| Report 2 | https://docs.google.com/document/d/1Pef7RoFeZpPOx0bR9BapgoJ22J8TY-Qd/edit ; còn câu về load cell/rò rỉ và HMAC ký lệnh, cần cập nhật |
| Report 3 SRS | https://docs.google.com/document/d/1bDoX7whLQQ8F8KpnbePcAMaZOizC-riL/edit ; đã có non-screen, ERD, Ed25519 và ước tính lượng theo lượt |
| Report 4 SDD | https://docs.google.com/document/d/1pHbnoZ6NlOUzm6g9g8REFyu5x9cmCIx3/edit ; đã có mô tả firmware van Rev B, cần so phiên bản PCB mới |
| Report 5 Test Documentation | https://docs.google.com/document/d/1TGN6bV3WtluDtFJhDpt_GiK7gj1tCMHn/edit ; kết quả lịch sử khác snapshot hiện tại, một số đoạn vẫn ghi chưa test TLS/tài khoản riêng |
| Report 6 User Guides | https://docs.google.com/document/d/15Ug-7EyV1gzWwWbf3JyGY7x0VURgYoMo/edit ; bản đọc được vẫn chủ yếu là mẫu có chỗ giữ nội dung, cần viết hướng dẫn thực tế |
| Report 7 Final Project Report | https://docs.google.com/document/d/17mG9pigLyC9kCU5_qVApwiqZIes3UtWh/edit ; metadata sửa 18/11 nhưng còn nhiều placeholder, cả định nghĩa PWM sai. Chưa thể coi báo cáo cuối đã hoàn thiện |
| Bảng lỗi kiểm thử | https://docs.google.com/spreadsheets/d/19MOGSvKKctnV7U66ST4LVww4VPSGUnPGI85jc7wqzNc/edit ; cột trạng thái xử lý các dòng đọc được còn trống |
| Góp ý review | https://docs.google.com/document/d/1jTktQ5pmCOXvBx2nk8QTV5EeoSAiAKbMg9MJcBw6H4I/edit ; metadata sửa 17/11/2026 |

Link logo đã tạo ngày 16/11: https://chatgpt.com/library?file_id=libfile_c6eb3ff300e48191b0ae7810a89e9114&account_id=personal . Đây là bản tham khảo riêng, không tự coi là tài sản thương hiệu đã được nhóm duyệt.

Các file Drive và logo không được nhúng vào snapshot code. `evidence/external-sources.md` lưu đường dẫn và các lưu ý bàn giao; người nhận cần được cấp quyền các tài nguyên gốc.

### 14.2 Các góp ý review còn phải đối chiếu

Note review nêu các câu hỏi về báo cáo thống kê, chống trộm/tráo nước hoa, trách nhiệm bồi thường, ảnh/video sau bảo trì, quản lý dung tích nhận nhiều đợt, xác minh phun thành công khi khiếu nại, liều cuối không đủ, xác định slot được thanh toán và bảo quản theo nhiệt độ. Một phần đã có cơ chế phần mềm nhưng vẫn cần chứng minh vận hành:

- Thống kê đã có module RPT và màn reports; cần xác nhận bộ số liệu và màn hình đáp ứng câu hỏi review, không kết luận “chưa có thống kê” chỉ từ note.
- Lô/chai/dung tích, giấy tờ chính hãng, audit và phiên nạp đã có; chúng chưa tự chứng minh không xảy ra tráo nước hoa vật lý.
- Thiếu một liều thì handler tồn kho chuyển slot UNAVAILABLE; độ chính xác phụ thuộc hiệu chuẩn và ước tính, cần thử liều cuối.
- Liên kết đơn, slot, payment reference, chữ ký lệnh và trace giúp xác định đúng slot; cần trình diễn dữ liệu xuyên suốt.
- Post-test bảo trì đã có; yêu cầu ảnh/video minh chứng sau sửa cần chốt và đối chiếu schema/UI, chưa có xác nhận hoàn tất trong lần bàn giao.
- Không có cảm biến đo lượng giao thực tế; chưa có bằng chứng nghiệm thu kiểm soát nhiệt độ tủ hoặc chống trộm vật lý. Cần quyết định phạm vi, phương án và trách nhiệm với nhóm.

Bảng Testing còn ghi quên mật khẩu, thông báo hàng về/duyệt giấy tờ và lỗi chọn chai. Những mục như xem đủ tài khoản ngân hàng của Super Admin và ngưỡng dung tích đã có thay đổi code/ADR-0029; cần retest rồi cập nhật trạng thái trên bảng. Luồng quên mật khẩu tự phục vụ chưa có endpoint trong contract hiện tại; reset bởi quản trị viên là luồng riêng.

## 15 Checklist hoàn tất bàn giao

- [ ] Người nhận lấy được đúng commit và hiểu phần thay đổi chưa commit.
- [ ] Nhận và mở được bản vẽ PCB/BOM/Gerber cùng biến thể; không thiếu thư viện footprint local.
- [ ] Nhận quyền GitHub, VM, DNS và các dịch vụ đang dùng; có người phụ trách từng tài khoản.
- [ ] Nhận cấu hình bí mật qua kênh riêng hoặc được cấp lại; khóa công khai ESP khớp backend.
- [ ] Có backup database và ảnh; thử phục hồi trên môi trường riêng.
- [ ] Chạy local được API, admin, kiosk và simulator; xác nhận 5 slot nếu demo phần cứng 5 kênh.
- [ ] Chạy lint/unit/contract/web và integration/E2E trên database test; ghi các lỗi còn lại.
- [ ] Thử đủ phân quyền và cô lập dữ liệu hai thương hiệu trên cùng máy.
- [ ] Thử thanh toán, hủy, tiền về muộn, máy bận, bản tin trùng và mất kết quả.
- [ ] Hoàn tất scheduler EXP và xác định phạm vi terminate/bảo trì định kỳ.
- [ ] Nghiệm thu nguồn, watchdog, cảm biến cửa, van và liều thực trên thiết bị.
- [ ] Chốt commit staging thật và kiểm tra TLS/webhook/email trước demo hoặc pilot.
- [ ] Nhận bản Report/slide/logo và tài liệu giao nộp chính thức từ người phụ trách.

## 16 Nội dung gửi cho người hoặc AI tiếp quản

> Tiếp quản dự án ScentStation tại `E:\FPT\CapstoneProject`, repository `nhax-work/Muti-Brand_PerfumeIOT`, nhánh dev, HEAD `fa0f1db1361506fcc946fd529c4bb17f33251d6b`. Đọc tài liệu bàn giao này, `spec/PROJECT.md`, contract và ADR của phần việc trước khi sửa. Giữ thay đổi local dọn firmware cũ; firmware đang dùng là ScentStationValveDevice cho hệ 5 bơm/đèn/nút/van. Chu kỳ khách hiện 2000 ms, cutoff 3500 ms; không quay lại mốc 800 ms hoặc load cell của phiên bản cũ. Config M001 dùng MQTT TLS, chữ ký bắt buộc; không đưa bí mật vào commit. Thiết kế PCB USB20/HCT/FP2 nằm ngoài Git ở AI gen và phải nhận cùng bộ bàn giao. Ưu tiên nghiệm thu phần cứng/cảm biến cửa, nối EXP jobs vào scheduler, xử lý endpoint terminate, chạy kiểm thử còn thiếu và xác nhận staging. ADR-0027 bảo trì định kỳ còn là đề xuất. Không áp dụng các mục “chưa có” trong tài liệu tháng 10 mà không đối chiếu code hiện tại. Khi chạy Vitest root, exclude `.tmp/**` để tránh test từ bản sao cũ. Mọi kết luận hoàn thành phải kèm kiểm chứng đúng môi trường.

## 17 Nguồn đối chiếu

Tài liệu được đối chiếu với cây file hiện tại, trạng thái và lịch sử Git, OpenAPI/schema/MQTT, 17 module backend và các entrypoint, router admin/kiosk, handler thanh toán/xịt/tiêu thụ kho, config mẫu và các thuộc tính không bí mật của config thiết bị, workflow CI, hướng dẫn staging, firmware van, README và báo cáo các biến thể PCB. Danh mục file trong gói bàn giao có SHA-256 để đối chiếu các byte được chuyển. Các kết quả đo phần cứng và kiểm tra online phải được bổ sung bằng biên bản sau khi thực hiện trên môi trường tương ứng.
