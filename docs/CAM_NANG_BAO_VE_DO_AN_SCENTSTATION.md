# 🎓 CẨM NANG BẢO VỆ ĐỒ ÁN TOÀN TẬP — DỰ ÁN SCENTSTATION (`Muti-Brand_PerfumeIOT`)

> Cập nhật 12/12/2026: để ôn đúng luồng mới về TEST, hậu kiểm và MQTT, ưu tiên [luồng hệ thống đã đối chiếu code](BAO_VE_2026-12-13_LUONG_HE_THONG.md), [demo 45 phút và hỏi đáp](BAO_VE_2026-12-13_DEMO_HOI_DAP.md), [thẻ nhớ](BAO_VE_2026-12-13_THE_NHO.md). Phần bên dưới là tài liệu tổng quan cũ, có mô tả/sơ đồ chưa cập nhật hết các thay đổi mới.

> **Tài liệu ôn tập chuyên sâu dành cho bảo vệ Đồ án Tốt nghiệp**
> **Góc nhìn biên soạn:** Kỹ sư Kiến trúc Hệ thống (System Architect) · Kỹ sư CSDL & IoT · Giảng viên Phản biện Hội đồng
> **Mục tiêu:** Giúp bạn hiểu **từ gốc tới ngọn** toàn bộ kiến trúc, cơ chế truy vấn CSDL, giao thức MQTT/ESP32, lý do đằng sau từng quyết định thiết kế (ADR), và tự tin trả lời mọi câu hỏi xoáy của Hội đồng.

---

## 📌 MỤC LỤC NHANH

1. [Phần 1: Bức tranh Toàn cảnh & Tư duy Kiến trúc (3 Nguyên lý Cốt lõi)](#phần-1-bức-tranh-toàn-cảnh--tư-duy-kiến-trúc)
2. [Phần 2: Giải phẫu Cơ sở dữ liệu & Cách Backend Truy vấn Lấy Thông tin](#phần-2-giải-phẫu-cơ-sở-dữ-liệu--cách-backend-truy-vấn-lấy-thông-tin)
3. [Phần 3: Luồng Hoạt động End-to-End Từng Phân hệ (UI → API → DB → MQTT → ESP32)](#phần-3-luồng-hoạt-động-end-to-end-từng-phân-hệ)
4. [Phần 4: Bộ 25 Câu hỏi Phản biện Hội đồng Giảng viên & Đáp án Mẫu Điểm A+](#phần-4-bộ-25-câu-hỏi-phản-biện-hội-đồng-giảng-viên--đáp-án-mẫu)
5. [Phần 5: Kịch bản Demo 10 Phút & Bí quyết Ghi điểm Trước Hội đồng](#phần-5-kịch-bản-demo-10-phút--bí-quyết-ghi-điểm-trước-hội-đồng)

---

## PHẦN 1: BỨC TRANH TOÀN CẢNH & TƯ DUY KIẾN TRÚC

### 1.1. Dự án ScentStation giải quyết bài toán thực tế gì?
ScentStation là **nền tảng máy trải nghiệm nước hoa tự động đa thương hiệu (Multi-Brand Perfume Sampling IoT Platform)** hoạt động theo mô hình **B2B2C cho thuê ngăn chứa (Slot-Rental Marketplace)**:
- **Chủ nền tảng (Platform):** Đầu tư phần cứng máy xịt nước hoa IoT (ESP32 điều khiển van/vòi xịt + nút bấm vật lý có đèn LED + màn hình cảm ứng Kiosk), đặt tại các trung tâm thương mại, sân bay, rạp phim (`Location`), vận hành kho bãi và bảo trì kỹ thuật.
- **Thương hiệu nước hoa (Brand — B2B):** Tự đăng ký tài khoản, ký hợp đồng khung điện tử, tự chọn thuê các ngăn trống (`MachineSlot`) theo gói trả trước **3, 6 hoặc 12 tháng** kèm **gói bảo hiểm hàng hóa (`StoragePlan`)**, gửi chai nước hoa kèm chứng từ chính hãng về kho nền tảng để lắp lên máy. **100% doanh thu lượt xịt thuộc về Thương hiệu** (nền tảng thu tiền thuê slot + phí gói bảo quản trả trước, không cắt phần trăm hoa hồng trên từng lượt xịt — theo `ADR-0006`).
- **Khách hàng vãng lai (Customer — B2C):** Đứng trước màn hình Kiosk cảm ứng, lướt xem các mùi hương đang mở bán, quét mã **VietQR (PayOS)** thanh toán 1 lượt xịt thử (ví dụ 15.000đ – 35.000đ), đưa cổ tay vào vòi và **bấm nút vật lý đang phát sáng** trên thân máy để nhận đúng 1 liều xịt đã hiệu chuẩn (ví dụ `0.12 ml`).

---

### 1.2. Kiến trúc Kỹ thuật Toàn hệ thống (Monorepo Workspaces)

```mermaid
flowchart TB
    subgraph Client["TẦNG GIAO DIỆN & NGƯỜI DÙNG"]
        LP["Public Landing Page<br/>(apps/landing - HTML/CSS tĩnh)"]
        AW["Admin Web Portal + Trang /claim<br/>(apps/admin-web - React 19 + Antd 6 - Port 5173)"]
        KW["Customer Kiosk Touchscreen<br/>(apps/kiosk - React 19 + CSS Modules - Port 5174)"]
        PHONE["Điện thoại Khách hàng<br/>(App Ngân hàng VietQR / Quét QR Hoàn tiền)"]
    end

    subgraph Core["TẦNG BACKEND (apps/api - Port 3000)"]
        HTTP["NestJS 10 + Fastify<br/>REST API (/api/v1)"]
        SCHED["10 Background Scheduler Jobs<br/>(scheduler.ts - 1s / 30s / 60s / 5m)"]
        MQTTC["MQTT Adapter + Ed25519 Signer<br/>(dsp.mqtt.ts / iot.mqtt.ts)"]
    end

    subgraph Infra["TẦNG DỮ LIỆU & HẠ TẦNG"]
        PG[("PostgreSQL 16<br/>31 Enums · 46+ Bảng · Kysely<br/>(Port 5432)")]
        REDIS[("Redis 7<br/>(Port 6379)")]
        MOSQ["Eclipse Mosquitto 2 Broker<br/>(MQTT 1883 / TLS 8883)"]
        PAYOS["Cổng thanh toán PayOS<br/>(VietQR + HMAC Webhook)"]
        SMTP["SMTP / R2 Storage<br/>(Email Pháp lý & Kho Ảnh/Video)"]
    end

    subgraph Hardware["TẦNG PHẦN CỨNG IOT"]
        ESP["Mạch ESP32 + 5 Slot Van Xịt<br/>+ 5 Nút Vật lý Có Đèn LED + Cảm biến Cửa"]
    end

    LP -->|"/login, /register"| AW
    AW <-->|"JSON + JWT + X-Reauth-Token"| HTTP
    KW <-->|"Poll 1s/30s + Idempotency-Key"| HTTP
    PHONE -->|"Chuyển khoản"| PAYOS
    PAYOS -->|"Webhook HMAC"| HTTP
    PHONE -->|"Mở /claim?o=...&t=..."| AW
    HTTP <-->|"SQL thuần / Kysely Transaction"| PG
    SCHED <--> PG
    MQTTC <-->|"scentstation/{serial}/..."| MOSQ
    MOSQ <-->|"MQTT QoS 0/1"| ESP
    HTTP --> SMTP
```

#### 💡 Vì sao chọn bộ công nghệ này? (Điểm rất hay được Hội đồng hỏi!)
1. **PostgreSQL 16 + SQL Migration thuần (`node-pg-migrate`) + Kysely (KHÔNG dùng Prisma hay TypeORM):**
   - Dự án sử dụng rất sâu các tính năng nâng cao của PostgreSQL mà ORM thông thường hỗ trợ rất kém hoặc sinh câu lệnh không tối ưu: **GiST Exclusion Constraint (`tstzrange`)**, **Partial Unique Indexes (`WHERE ...`)**, **Composite Foreign Keys cùng thương hiệu**, **Deferred Constraint Triggers (`DEFERRABLE INITIALLY DEFERRED`)**, và **Append-Only Triggers**.
   - **Kysely** là Type-safe SQL Query Builder: lấy kiểu dữ liệu trực tiếp từ schema PostgreSQL thật (`kysely-codegen` → `types.generated.ts`). Viết tới đâu có gợi ý cột và kiểm tra kiểu lúc biên dịch (`tsc`) tới đó, nhưng câu SQL chạy dưới DB rõ ràng 100%, không có lỗi *N+1 query* ngầm.
2. **Contract-First & Single Source of Truth:**
   - API được khóa trước ở `spec/contracts/openapi.yaml` → tự sinh TypeScript types cho cả Backend, Admin Web và Kiosk (`@scentstation/contracts`).
   - Toàn bộ ngưỡng thời gian/nghiệp vụ (`300s`, `60s`, `15m`, `48h`, `500ml`...) đặt duy nhất tại `spec/constraints.md` → lệnh `npm run spec:generate` sinh tự động ra hằng số cho cả 3 app. Đổi 1 chỗ là đồng bộ toàn hệ thống, không bao giờ lệch giữa Frontend và Backend.
3. **Kiosk tách riêng khỏi Admin Web (Không dùng Ant Design cho Kiosk):**
   - Kiosk chạy trên màn hình cảm ứng công cộng dọc/ngang lớn, chữ tối thiểu `18px`, thao tác chạm ngón tay, cần hiệu ứng mượt (`60fps`) và gói bundle siêu nhẹ → viết bằng CSS Modules riêng, kiến trúc **Single-Screen (`CatalogScreen`)** để khi chuyển từ Chi tiết sang QR không bị unmount làm mất đơn hàng đang mở.

---

### 1.3. "BA NGUYÊN LÝ VÀNG" Không Được Hiểu Sai Khi Đi Bảo Vệ

> [!IMPORTANT]
> Chỉ cần nắm chắc 3 nguyên lý dưới đây (từ `spec/glossary.md`), bạn sẽ không bao giờ bị rối dù giảng viên hỏi bất kỳ bảng nào!

1. **Nguyên lý 1 — `machines` KHÔNG CÓ cột `brand_id`:**
   - Máy thuộc sở hữu của **Nền tảng (Platform)**. Một máy có nhiều ngăn (`machine_slots`, ví dụ 5 ngăn), ngăn 1 của Chanel, ngăn 2 của Dior, ngăn 3 đang trống.
   - Mọi mối liên kết giữa Thương hiệu và Máy **bắt buộc đi qua bảng `slot_rentals` (Hóa đơn thuê slot)**. Ai viết câu SQL `WHERE machines.brand_id = ...` là hiểu sai toàn bộ kiến trúc!
2. **Nguyên lý 2 — Tách biệt `RentalCheckout` (Phiên thanh toán) và `SlotRental` (Hóa đơn từng slot):**
   - Một thương hiệu có thể chọn thuê **3 slot cùng lúc** trong giỏ và **quét VietQR trả tiền đúng 1 lần** (`rental_checkouts` gom tổng tiền & giữ chỗ 15 phút).
   - Nhưng hệ thống vẫn sinh **3 dòng `slot_rentals` riêng biệt** (mỗi slot 1 số hóa đơn `HD-...`). Vì sau khi trả tiền, slot 1 có thể lắp chai trước, slot 2 đổi sang ngăn khác trong 48h, slot 3 gia hạn còn slot 1 trả chai — mỗi slot phải có **vòng đời độc lập**!
3. **Nguyên lý 3 — `orders` chụp ảnh dữ liệu bất biến (Immutable Snapshot) ngay lúc tạo đơn:**
   - Khi khách bấm thanh toán trên Kiosk, bảng `orders` chụp cứng ngay lập tức: `brand_id`, `slot_rental_id`, `fragrance_product_id`, `product_name_snapshot`, `amount` (giá lúc bấm), và **`revenue_owner` (`BRAND` hoặc `PLATFORM`)**.
   - Vì sao? Vì 2 tháng sau thương hiệu có thể đổi giá sản phẩm, hết hạn hợp đồng, hoặc bị **thanh lý hàng tồn (`LIQUIDATED` → hàng thuộc `PLATFORM`)**. Nếu lúc tính tiền cuối tháng mới JOIN ngược về `machine_slots` để suy ra chủ sở hữu thì toàn bộ doanh thu lịch sử sẽ bị tính sai hết!

---

## PHẦN 2: GIẢI PHẪU CƠ SỞ DỮ LIỆU & CÁCH BACKEND TRUY VẤN LẤY THÔNG TIN

### 2.1. Sơ đồ Quan hệ Thực thể Cốt lõi (46 Bảng chia làm 6 Nhóm Dễ Nhớ)

Toàn bộ CSDL PostgreSQL 16 có **31 kiểu `ENUM`** và **46+ bảng**, nhưng bạn chỉ cần nhớ theo **6 cụm nghiệp vụ** sau:

| Cụm phân hệ | Các bảng chính trong PostgreSQL | Nhiệm vụ chính |
|---|---|---|
| **1. Định danh & Bảo mật** | `brands`, `users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `refresh_sessions`, `email_verifications`, `password_reset_tokens` | Quản lý tài khoản, RBAC động + `permission_version`, phiên đăng nhập lưu băm SHA-256, hồ sơ pháp nhân & STK mã hóa của thương hiệu. |
| **2. Địa điểm, Máy & Thuê Slot** | `locations`, `machines`, `machine_slots`, `machine_status_histories`, `rental_packages`, `storage_plans`, `rental_checkouts`, `slot_rentals`, `agreement_versions`, `agreement_acceptances` | Quản lý máy, các ngăn xịt, bảng giá gói thuê/bảo hiểm, phiên giữ chỗ thanh toán gộp, hóa đơn thuê từng slot, hợp đồng khung & phụ lục điện tử. |
| **3. Sản phẩm, Kho & Nạp hàng** | `fragrance_products`, `brand_shipment_declarations`, `shipment_declaration_photos`, `inventory_batches`, `bottles`, `refill_requests`, `refill_sessions`, `inventory_adjustments`, `storage_compensations`, `bottle_returns` | Danh mục mùi hương, khai báo gửi hàng + ảnh, lô nhập & duyệt giấy tờ chính hãng, vòng đời từng chai lẻ, phiên mở cửa nạp chai an toàn, bồi thường chai vỡ, trả chai cuối kỳ. |
| **4. Đơn hàng Kiosk, Thanh toán & Lệnh xịt** | `orders`, `order_status_histories`, `payments`, `payment_events`, `dispense_commands`, `dispense_results`, `refund_claims`, `kiosk_interaction_events` | Đơn hàng 1 lượt xịt, đối soát webhook PayOS chống trùng, hàng đợi lệnh xịt ký Ed25519, kết quả xịt từ ESP32, phiếu khiếu nại hoàn tiền mã hóa PII, thống kê lượt xem/chạm trên Kiosk. |
| **5. Cảnh báo, Bảo trì & Camera** | `alerts`, `maintenance_tickets`, `camera_evidence`, `footage_requests` | Cảnh báo tự động (mất mạng, cửa mở >5p, cạn chai, lỗi van liên tiếp), quy trình sửa chữa có cổng kiểm tra sau bảo trì, bằng chứng trích xuất camera an ninh. |
| **6. Tài chính, Thông báo & Kiểm toán** | `brand_payouts`, `notifications`, `audit_logs`, `device_credentials`, `device_events`, `sensor_readings` | Chốt doanh thu tháng cho thương hiệu, hàng đợi gửi email pháp lý có retry, nhật ký kiểm toán bất biến (append-only), khóa thiết bị và dữ liệu cảm biến/sự kiện IoT. |

```mermaid
erDiagram
    LOCATIONS ||--o{ MACHINES : "đặt tại"
    MACHINES ||--|{ MACHINE_SLOTS : "có các ngăn (1..N)"
    BRANDS ||--o{ USERS : "nhân sự thương hiệu"
    BRANDS ||--o{ FRAGRANCE_PRODUCTS : "sở hữu danh mục"
    BRANDS ||--o{ RENTAL_CHECKOUTS : "tạo phiên thanh toán"
    RENTAL_CHECKOUTS ||--|{ SLOT_RENTALS : "gom 1..5 hóa đơn"
    MACHINE_SLOTS ||--o{ SLOT_RENTALS : "cho thuê theo kỳ"
    FRAGRANCE_PRODUCTS ||--o{ INVENTORY_BATCHES : "nhập theo lô"
    INVENTORY_BATCHES ||--|{ BOTTLES : "sinh mã từng chai"
    BOTTLES |o--o| MACHINE_SLOTS : "active_bottle_id"
    SLOT_RENTALS ||--o{ ORDERS : "chụp snapshot lúc mua"
    ORDERS ||--o{ PAYMENTS : "thanh toán QR"
    RENTAL_CHECKOUTS ||--o{ PAYMENTS : "thanh toán gói thuê"
    ORDERS ||--o| DISPENSE_COMMANDS : "sinh lệnh xịt CUSTOMER"
    DISPENSE_COMMANDS ||--o| DISPENSE_RESULTS : "ESP32 trả kết quả"
    ORDERS ||--o| REFUND_CLAIMS : "khiếu nại sự cố"
    BRANDS ||--o{ BRAND_PAYOUTS : "quyết toán hàng tháng"
```

---

### 2.2. Backend Truy vấn Lấy Thông tin Như Thế Nào? (Phân tích 5 Câu Query Đắt Giá Nhất)

Trong dự án, tầng `*.service.ts` giữ logic nghiệp vụ (không biết HTTP hay SQL), còn mọi câu lệnh truy vấn nằm gọn trong các file `*.queries.ts` dùng **Kysely**. Dưới đây là 5 cách truy vấn quan trọng nhất bạn cần nắm để giải thích cho Giảng viên:

#### 🔍 Truy vấn 1: Kiosk lấy danh sách mùi hương của 1 máy như thế nào? (`ord.queries.ts` → `listSlotOffers`)
Khi màn hình Kiosk (`?serial=M001`) gọi `GET /api/v1/kiosk/machines/M001/catalog`:
1. **Bước 1:** Truy vấn bảng `machines` JOIN `locations` theo `serial_number = 'M001'` để lấy `machine.id`, trạng thái mạng (`status`), chế độ (`operating_mode`), và chạy thêm 1 subquery `EXISTS` kiểm tra xem máy có đang mở phiên nạp nước hoa nào (`refill_sessions.status = 'STARTED'`) hay không.
2. **Bước 2:** Lấy toàn bộ các ngăn của máy đó kèm thông tin sản phẩm đang bán bằng chuỗi `LEFT JOIN`:
   ```sql
   SELECT ms.id AS slot_id, ms.slot_number, ms.status AS slot_status, ms.calibrated_dosage_ml,
          sr.id AS rental_id, sr.status AS rental_status, sr.price_per_spray,
          b.name AS brand_name, b.status AS brand_status,
          fp.id AS product_id, fp.name AS product_name, fp.image_url, fp.fragrance_notes
   FROM machine_slots ms
   LEFT JOIN slot_rentals sr
          ON sr.slot_id = ms.id
         AND sr.status IN ('ACTIVE', 'EXPIRING', 'GRACE', 'LIQUIDATED') -- Chỉ lấy hợp đồng đang chiếm slot!
   LEFT JOIN brands b ON b.id = sr.brand_id
   LEFT JOIN fragrance_products fp ON fp.id = sr.fragrance_product_id
   WHERE ms.machine_id = :machineId
   ORDER BY ms.slot_number ASC;
   ```
3. **Điểm tinh tế cần nói với Hội đồng:**
   - **Tại sao câu `LEFT JOIN slot_rentals` này đảm bảo không bao giờ làm nhân đôi (duplicate) số dòng slot?** Vì dưới PostgreSQL đã có Partial Unique Index `uq_slot_active_rental` khóa cứng: tại mọi thời điểm, 1 `slot_id` chỉ có **tối đa 1 bản ghi** nằm trong tập `('ACTIVE', 'EXPIRING', 'GRACE', 'LIQUIDATED')`!
   - **Bảo mật chống lộ thông tin thương hiệu (`BR-012`):** Sau khi query xong, hàm `isSellable(offer)` ở `ord.service.ts` kiểm tra đủ điều kiện (slot `AVAILABLE`, có hiệu chuẩn `calibrated_dosage_ml`, có hóa đơn chiếm chỗ, có gán sản phẩm `ACTIVE`, thương hiệu `ACTIVE` — hoặc nếu hợp đồng đã `LIQUIDATED` thì vẫn bán bình thường vì hàng đã thuộc nền tảng!). Nếu **bất kỳ điều kiện nào không đạt**, API trả về `available: false` và **xóa sạch `brandName: null, product: null, pricePerSpray: null`** để trên Kiosk không lộ danh tính thương hiệu đang hết hàng hay chưa mở bán.

---

#### 🔍 Truy vấn 2: Hệ thống cô lập dữ liệu Đa thương hiệu (Multi-Tenant Isolation) ra sao? (`brand-scope.ts`)
Đây là "trái tim bảo mật" của dự án. Một máy có 5 slot của 5 hãng khác nhau — làm sao đảm bảo hãng Chanel đăng nhập vào tuyệt đối không xem được doanh thu, chai nước hoa hay cảnh báo của hãng Dior trên cùng máy đó?

Hệ thống **cấm các dev tự gõ `WHERE brand_id = ...` rải rác**, mà ép mọi câu query phải đi qua **Chốt chặn duy nhất `shared/scoping/brand-scope.ts` (`resolveBrandScope`)**:
- Nếu user là nhân sự nền tảng (`Super Admin`, `Ops Staff`, `Inventory Staff` → `user.brand_id IS NULL`): `scope = { kind: 'UNRESTRICTED' }` → điều kiện lọc sinh ra `WHERE true` (thấy toàn sàn).
- Nếu user là `Brand Admin` (`user.brand_id = '<UUID>'`): `scope = { kind: 'BRAND', brandId }` → chia các bảng thành **2 loại để lọc**:

| Phân loại bảng | Các bảng tiêu biểu | Cách sinh điều kiện `WHERE` trong Kysely | Lý do kỹ thuật |
|---|---|---|---|
| **Bảng Loại A** *(Có cột `brand_id` chụp lúc tạo)* | `fragrance_products`, `slot_rentals`, `bottles`, `inventory_batches`, `refill_requests`, `notifications`... | `WHERE table.brand_id = :brandId` (`brandScopedByColumn`) | Cột `brand_id` đã được chụp bất biến lúc tạo bản ghi nên tự động thỏa mãn cả ràng buộc thời gian. |
| **Bảng `orders` (Ngoại lệ cực kỳ quan trọng của Loại A!)** | `orders` | `WHERE orders.brand_id = :brandId AND orders.revenue_owner = 'BRAND'` (`brandScopedOrders`) | **Cực hay:** Khi hợp đồng quá hạn ân hạn bị **thanh lý (`LIQUIDATED`)**, chai tồn thuộc về Nền tảng và máy vẫn tiếp tục bán. Đơn mới sinh ra vẫn giữ `orders.brand_id` gốc để truy xuất nguồn gốc lô hàng, nhưng `revenue_owner = 'PLATFORM'`. Nếu quên lọc `revenue_owner = 'BRAND'`, thương hiệu cũ sẽ nhìn thấy doanh thu bán hàng thanh lý của Nền tảng! |
| **Bảng Loại B** *(Gắn với Máy/Slot, KHÔNG có `brand_id`)* | `sensor_readings`, `device_events`, `machine_status_histories`, `alerts` mức máy | Sinh mệnh đề `EXISTS` nối sang `slot_rentals` kèm **khoảng thời gian hợp đồng** (`brandScopedBySlotAndTime`):<br/>`EXISTS (SELECT 1 FROM slot_rentals sr WHERE sr.slot_id = t.slot_id AND sr.brand_id = :brandId AND t.measured_at >= sr.starts_at AND t.measured_at < COALESCE(sr.grace_ends_at, sr.ends_at))` | Cùng Slot số 1: Quý 1 Chanel thuê, Quý 2 Dior thuê. Chanel chỉ được thấy sự kiện/cảm biến của Slot 1 **xảy ra đúng trong khoảng thời gian hợp đồng của Chanel**, không thấy dữ liệu Quý 2 của Dior! |

---

#### 🔍 Truy vấn 3: Chống 2 khách cùng quét QR hoặc bấm đúp tạo 2 đơn trên Kiosk như thế nào? (`createOrder`)
Khi khách bấm nút **"Thanh toán"** trên Kiosk (`POST /api/v1/kiosk/orders` kèm header `Idempotency-Key`):
1. **Chống bấm đúp / rớt mạng gửi lại (Idempotency):** Query `SELECT * FROM orders WHERE idempotency_key = :key`. Nếu đã có đơn → trả lại ngay đúng mã QR cũ (`HTTP 200`, `replayed = true`), không tạo đơn mới.
2. **Khóa bi quan (Pessimistic Row Locking — `SELECT ... FOR UPDATE`):**
   Trong 1 Database Transaction (`db.transaction().execute(...)`), Backend chạy:
   ```sql
   SELECT m.id, m.status, m.operating_mode,
          EXISTS(SELECT 1 FROM refill_sessions rs WHERE rs.machine_id = m.id AND rs.status = 'STARTED') AS has_open_refill
   FROM machines m
   JOIN locations l ON l.id = m.location_id
   WHERE m.serial_number = 'M001'
   FOR UPDATE OF m; -- Khóa cứng dòng máy M001 cho tới khi tạo đơn xong!
   ```
   **Vì sao phải `FOR UPDATE OF m`?** Vì cùng tích tắc đó, Nhân viên kho có thể bấm *"Mở phiên nạp nước hoa"* hoặc Nhân viên vận hành bấm *"Ép bảo trì khẩn cấp"*. Cả 3 luồng này đều khóa dòng `machines` trước tiên → PostgreSQL xếp hàng tuần tự, không bao giờ có chuyện vừa mở cửa nạp chai vừa lọt đơn mới của khách!
3. **Chốt chặn cuối cùng ở DB (`uq_machine_open_order`):**
   Nếu 2 request tới gần như đồng thời, Partial Unique Index `CREATE UNIQUE INDEX uq_machine_open_order ON orders (machine_id) WHERE status IN ('CREATED', 'PENDING_PAYMENT')` sẽ ném mã lỗi PostgreSQL `23505` cho người chậm hơn vài mili-giây → Backend bắt lỗi này và trả về thông báo lịch sự `MACHINE_BUSY` (*"Máy đang phục vụ khách khác"*).

---

#### 🔍 Truy vấn 4: Máy KHÔNG dùng cảm biến cân nặng (Load Cell), vậy tính và trừ ml nước hoa ra sao để không lệch số? (`dose-consumption.handler.ts`)
Theo quyết định kỹ thuật `ADR-0019`, dự án bỏ cảm biến cân nặng Load Cell (vì Load Cell bị trôi số đo theo nhiệt độ, rung chấn khi khách đập tay vào máy và chi phí cao), thay bằng **Đếm liều hiệu chuẩn định lượng (`calibrated_dosage_ml`)**:
1. Khi ESP32 gửi kết quả `stage = 'RESULT', success = true`, trong **cùng một DB Transaction** đóng lệnh `SUCCEEDED`:
2. Backend khóa dòng slot & chai đang gắn (`SELECT ... FOR UPDATE`), lấy `current_estimated_ml` (kiểu `numeric(14,4)`) và `calibrated_dosage_ml` (ví dụ `0.1200`).
3. **Kỹ thuật chống sai số dấu chấm động (Floating-Point Precision Bug):**
   Trong JavaScript, `0.3 - 0.1 = 0.19999999999999998`. Nếu trừ `0.12` vài nghìn lần bằng số thực `float`, lượng tồn sẽ bị lệch! Vì vậy code quy đổi toàn bộ sang **số nguyên phần vạn ml (`1 ml = 10.000 đơn vị`)**:
   ```ts
   const before = Math.round(Number(stock.currentEstimatedMl) * 10_000); // VD: 50.0000 ml -> 500000
   const dosage = Math.round(Number(stock.calibratedDosageMl) * 10_000); // VD: 0.1200 ml  -> 1200
   const after  = Math.max(before - dosage, 0);                          // 498800 -> "49.8800" ml
   const sprays = Math.floor(after / dosage);                            // Số lượt xịt ước tính còn lại
   ```
4. Cập nhật đồng thời `bottles.current_estimated_ml` và `machine_slots.estimated_remaining_ml`:
   - Nếu `after < threshold` (vừa chạm ngưỡng cảnh báo sắp hết): đổi chai sang `LOW` và tạo cảnh báo `LOW_STOCK` với khóa khử trùng `deduplication_key = 'LOW_STOCK:<slotId>'` (`ON CONFLICT DO NOTHING` nhờ index `uq_alert_dedup_unresolved` — chỉ báo 1 lần duy nhất lúc vượt ngưỡng, không spam 100 cảnh báo cho 100 lượt xịt tiếp theo!).
   - Nếu `after < dosage` (không đủ cho 1 lượt xịt kế tiếp): đổi chai sang `EMPTY`, tự chuyển slot từ `AVAILABLE` sang `UNAVAILABLE` (ngừng bán ngay lập tức trên Kiosk) và phát cảnh báo mức cao `SLOT_EMPTY`.
5. Nếu thực tế bay hơi hoặc sai số cơ khí sau vài tháng, `Inventory Staff` cân/đo thực tế rồi dùng chức năng **Điều chỉnh tồn kho (`POST /bottles/{id}/adjust` + `X-Reauth-Token`)** để hiệu chỉnh lại `current_estimated_ml` và lưu vết vào bảng `inventory_adjustments`.

---

#### 🔍 Truy vấn 5: Tính doanh thu và chốt bảng kê hằng tháng (`brand_payouts`) như thế nào?
- Doanh thu của Thương hiệu được tính trên bảng `orders` theo công thức truy vấn:
  ```sql
  SELECT COUNT(*) AS order_count, COALESCE(SUM(amount), 0) AS amount
  FROM orders
  WHERE brand_id = :brandId
    AND revenue_owner = 'BRAND'
    AND status IN ('DISPENSED', 'FORFEITED')
    AND created_at >= :monthStartUtc AND created_at < :nextMonthStartUtc; -- Theo múi giờ Asia/Ho_Chi_Minh
  ```
- **Chú ý cực kỳ quan trọng:**
  - Đơn **`DISPENSED`** (đã xịt) VÀ đơn **`FORFEITED`** (khách đã trả tiền, đèn nút đã sáng 60s nhưng khách bỏ đi không bấm) **ĐỀU được tính vào doanh thu cho Thương hiệu**.
  - Đơn `FAILED` (lỗi máy), `REFUND_PENDING`, `REFUNDED` **KHÔNG** tính vào doanh thu.
  - Trong tháng đang chạy, dòng `brand_payouts` ở trạng thái `DRAFT` được job cập nhật cộng dồn liên tục. Bước sang ngày mồng 1 tháng sau (giờ VN), job tự động khóa sổ chuyển `DRAFT → CONFIRMED` (từ lúc này con số bất biến).

---

### 2.3. "7 Lớp Giáp Sắt" Ở Tầng PostgreSQL (Vũ khí Ghi điểm Tuyệt đối Khi Vấn đáp)

Nếu Giảng viên hỏi: *"Làm sao em chắc chắn dữ liệu không bị lỗi hay lệch tiền khi code Backend có bug hoặc nhiều request chạy song song?"*, hãy trình bày **7 cơ chế bảo vệ cứng ngay trong PostgreSQL (`spec/contracts/schema.sql`)**:

1. **GiST Exclusion Constraint chống trùng kỳ hạn thuê slot (`excl_slot_rental_overlap`):**
   - Dùng extension `btree_gist` với toán tử giao khoảng thời gian `tstzrange(starts_at, ends_at, '[)') WITH &&` trên các hóa đơn `('DRAFT', 'ACTIVE', 'EXPIRING', 'GRACE', 'LIQUIDATED')`.
   - **Tác dụng:** Chặn tuyệt đối 2 thương hiệu cùng bấm giữ chỗ (`DRAFT`) 1 slot trống ở cùng mili-giây! Dùng khoảng nửa mở `'[)'` để hóa đơn gia hạn có `starts_at` trùng khít với `ends_at` của hóa đơn cũ vẫn nối tiếp mượt mà, không bị báo trùng.
2. **Bộ 6 Partial Unique Indexes điều phối trạng thái thực thi:**
   - `uq_slot_active_rental`: Mỗi slot tối đa 1 hợp đồng đang chiếm dụng.
   - `uq_machine_open_order`: Mỗi máy tối đa 1 màn hình QR đang chờ khách thanh toán.
   - `uq_machine_active_customer_command`: Mỗi máy tối đa 1 đèn nút vật lý đang sáng chờ khách bấm (không bao giờ sáng 2 đèn làm khách bấm nhầm slot của nhau).
   - `uq_order_active_command`: Mỗi đơn hàng tối đa 1 lệnh xịt đang chạy.
   - `uq_payment_event`: Chống PayOS bắn lại webhook trùng (`(provider, provider_event_id)`).
   - `uq_slot_active_bottle`: Một chai vật lý không thể gắn lên 2 slot cùng lúc.
3. **Khóa ngoại Kép Cùng Thương hiệu — Composite Foreign Keys (`§10b`):**
   - Trên hàng loạt bảng (`orders`, `slot_rentals`, `inventory_batches`, `bottles`, `payments`, `storage_compensations`, `refund_claims`...), khóa ngoại không chỉ trỏ vào `(id)` mà trỏ vào cặp **`(id, brand_id)`**!
   - Ví dụ: `FOREIGN KEY (fragrance_product_id, brand_id) REFERENCES fragrance_products (id, brand_id)`. Dù code Backend có bị bug truyền nhầm ID sản phẩm của hãng B vào slot của hãng A, PostgreSQL cũng chặn đứng ngay lập tức!
4. **Deferred Constraint Triggers kiểm tra chéo bảng lúc `COMMIT` (`§10d`):**
   - `trg_rental_checkouts_consistency` (`DEFERRABLE INITIALLY DEFERRED`): Chờ tới cuối transaction mới kiểm tra bảng cha `rental_checkouts` và bảng con `slot_rentals`, đảm bảo: (a) phiên có ít nhất 1 hóa đơn, (b) `checkout.total_amount == SUM(slot_rentals.total_amount)` không lệch 1 xu, (c) trạng thái thanh toán/hủy của phiên và mọi hóa đơn con đồng bộ 100%.
5. **Immutable Snapshot Triggers chặn sửa lịch sử (`§10e`, `§10g`):**
   - `trg_orders_snapshot_immutable`: Cấm tuyệt đối lệnh `UPDATE` chạm vào 12 cột ảnh chụp của `orders` (`amount`, `revenue_owner`, `brand_id`, `slot_rental_id`...).
   - `trg_agreement_versions_published_immutable`: Hợp đồng khung đã bấm *Công bố (`published_at IS NOT NULL`)* thì không ai (kể cả Super Admin) sửa được chữ nào nữa — muốn đổi điều khoản phải phát hành phiên bản mới!
6. **Append-Only Bảo vệ Kép cho Nhật ký Kiểm toán & Bằng chứng Ký Hợp đồng (`§10g`, `§11`):**
   - Cả hai bảng `audit_logs` và `agreement_acceptances` (lưu IP, User-Agent, mã băm SHA-256 văn bản lúc Brand Admin tick đồng ý) đều gắn Trigger chặn mọi lệnh `UPDATE` / `DELETE`, đồng thời `REVOKE UPDATE, DELETE, TRUNCATE` khỏi role kết nối của ứng dụng (`scent_app`).
7. **Ràng buộc Cưỡng bức Xóa Tài khoản Ngân hàng Khách hàng khi Đóng Phiếu (`§10f`):**
   - Bảng `refund_claims` có `CHECK (status = 'OPEN' OR (account_ciphertext IS NULL AND account_purged_at IS NOT NULL))`. Nghĩa là bất kỳ đoạn code nào đổi trạng thái phiếu sang `REFUNDED`, `REJECTED` hay `EXPIRED` mà **quên xóa trắng cột `account_ciphertext` về `NULL`** thì PostgreSQL sẽ rollback toàn bộ transaction, không cho phép đóng phiếu!

---

## PHẦN 3: LUỒNG HOẠT ĐỘNG END-TO-END TỪNG PHÂN HỆ

### 3.1. Luồng 1: Mua Lượt Xịt Trên Kiosk → Webhook → Outbox MQTT → Bấm Nút Vật Lý → Hoàn Tiền Sự Cố

Đây là luồng quan trọng số 1 khi demo bảo vệ đồ án. Hãy quan sát sơ đồ tuần tự từ đầu tới cuối:

```mermaid
sequenceDiagram
    autonumber
    actor Cust as Khách hàng
    participant Kiosk as Kiosk Web (5174)
    participant API as Backend API & Jobs (3000)
    participant DB as PostgreSQL 16
    participant PayOS as Cổng PayOS (VietQR)
    participant MQTT as Mosquitto Broker
    participant ESP as Mạch ESP32 (M001)

    Cust->>Kiosk: Chạm màn chờ -> Lướt băng chuyền -> Chọn Slot #1
    Kiosk->>Cust: Hiện tầng hương + Cảnh báo bấm nút trong 60s
    Cust->>Kiosk: Bấm "Thanh toán 25.000đ"
    Kiosk->>API: POST /kiosk/orders (Idempotency-Key)
    API->>DB: TX: Lock máy -> Insert orders (PENDING_PAYMENT, TTL 300s) + payments (PENDING)
    API->>PayOS: Tạo link thanh toán VietQR
    API-->>Kiosk: Trả mã QR + expiresAt (đếm ngược 300s)

    Cust->>PayOS: Quét QR chuyển khoản trên App Ngân hàng
    PayOS->>API: POST /webhooks/payments/payos (Kèm chữ ký HMAC)
    API->>DB: TX: Kiểm HMAC -> Insert payment_events -> Update payments=SUCCEEDED, orders=PAID
    Note over API,DB: KHÔNG gửi MQTT ngay trong TX Webhook! (Outbox Pattern)

    loop Nhịp Job DSP mỗi 1 giây (scheduler.ts)
        API->>DB: TX (armQueuedOrders): Lấy đơn PAID cũ nhất của máy rảnh -> orders=DISPENSE_REQUESTED + Insert dispense_commands (CREATED, ký Ed25519, TTL 60s)
        API->>MQTT: Publish scentstation/M001/command (QoS 1, retain=false)
        API->>DB: Update dispense_commands = SENT
    end

    MQTT->>ESP: Nhận bản tin command
    Note over ESP: Kiểm 7 bước: Chữ ký Ed25519 -> Serial -> TTL -> Chống trùng -> Cửa đóng -> Không bảo trì -> Slot còn hàng
    ESP->>ESP: Bật sáng đèn LED nút bấm vật lý số 1 (đếm timer 60s trong RAM)
    ESP->>MQTT: Publish command/result (stage = ACK)
    MQTT->>API: Nhận ACK -> Update command = ACKNOWLEDGED
    Kiosk->>API: Poll 1s GET /kiosk/orders/{id}
    API-->>Kiosk: Đổi màn tối: Phát âm báo + "Mời bấm nút phát sáng số 1" (60s)

    alt Trường hợp A: Khách bấm nút vật lý số 1 trong 60s
        Cust->>ESP: Đưa cổ tay 10-15cm & Bấm nút sáng số 1
        Note over ESP: Kiểm an toàn LẦN 2 (cửa đóng, không bảo trì, slot không rỗng)
        ESP->>ESP: Tắt đèn -> Mở van xịt liều hiệu chuẩn (<= 350ms, cắt cứng <= 3500ms)
        ESP->>MQTT: Publish command/result (stage = RESULT, success = true, pressed_at, executed_at)
        MQTT->>API: Nhận RESULT
        API->>DB: TX: command=SUCCEEDED, order=DISPENSED, consumeDose (-0.12ml ở bottles & machine_slots)
        Kiosk-->>Cust: "Cảm ơn bạn! Chúc một ngày thơm ngát" -> 60s tự về màn chờ
    else Trường hợp B: Quá 60s khách KHÔNG bấm nút
        ESP->>ESP: Tắt đèn LED, lưu command_token vào danh sách đã xử lý
        ESP->>MQTT: Publish command/result (stage = REJECT, failure_code = PRESS_TIMEOUT)
        MQTT->>API: Nhận REJECT (PRESS_TIMEOUT)
        API->>DB: TX: command=REJECTED, order=FORFEITED (Không trừ kho, KHÔNG hoàn tiền, vẫn tính doanh thu!)
    else Trường hợp C: Lỗi van / Mở cửa / Mất điện / Chuyển khoản sau khi QR hết hạn
        API->>DB: order = FAILED (needs_manual_review=true) hoặc REFUND_PENDING
        API-->>Kiosk: Trả kèm claimToken ký HMAC
        Kiosk-->>Cust: Hiện mã QR Sự cố dẫn tới http://localhost:5173/claim?o={id}&t={token}
    end
```

#### 💡 3 Điểm thiết kế siêu đắt giá trong Luồng 1:
1. **Vì sao dùng Outbox Pattern (Webhook chỉ ghi `PAID` vào DB, rồi Job 1 giây mới tạo lệnh gửi MQTT) mà không bắn MQTT ngay trong hàm xử lý Webhook?**
   - Giả sử hàm Webhook bắn MQTT xong, ESP32 nhận được và xịt nước hoa luôn, nhưng đúng lúc đó DB bị rớt kết nối khiến transaction Webhook bị **Rollback**! Khi đó PayOS gửi lại Webhook lần 2 → máy lại xịt lần 2 (mất 2 liều cho 1 lần trả tiền, vi phạm `BR-002`). Tách thành 2 bước qua bảng `orders` / `dispense_commands` đảm bảo: tiền phải `COMMIT` chắc chắn vào DB rồi mới sinh lệnh xịt!
2. **Vì sao khi máy đang sáng đèn cho Khách 1, Khách 2 trả tiền xong (nếu có) vẫn an toàn?**
   - Hệ thống có hàng đợi `PAID`: khi trên máy đang tồn tại 1 lệnh `CUSTOMER` ở trạng thái `CREATED / SENT / ACKNOWLEDGED`, đơn của Khách 2 giữ nguyên ở `PAID` (màn hình hiện *"Bạn là lượt tiếp theo"*). Ngay giây Khách 1 bấm xong (hoặc hết 60s), nhịp Job 1s tiếp theo mới lấy đơn `PAID` của Khách 2 ra bật đèn. Nếu chờ quá **`180 giây` (`PAID_QUEUE_MAX_SEC`)** mà máy bị kẹt chưa tới lượt, đơn tự chuyển sang `FAILED (QUEUE_TIMEOUT)` và hiện QR hoàn tiền cho Khách 2!
3. **Luồng Hoàn tiền Sự cố (`/claim` trên cổng `5173`):**
   - PayOS chỉ hỗ trợ cổng thu hộ VietQR, không tự biết số tài khoản gốc để hoàn tiền tự động.
   - Do đó hệ thống **tuyệt đối không thu hay lưu STK ngân hàng của khách ở bảng `payments`**. Chỉ khi có sự cố thật (`FAILED`, `REFUND_PENDING`, hoặc chuyển khoản thừa `EXTRA_TRANSFER`), Kiosk mới sinh QR chứa `claimToken` ký HMAC dẫn tới trang công khai `/claim`.
   - Khách nhập SĐT/email + Ngân hàng + STK + tick đồng ý xử lý dữ liệu cá nhân → hệ thống mã hóa **AES-256-GCM** (`12-byte IV + 16-byte AuthTag + Ciphertext`) lưu vào `refund_claims` kèm mã tra cứu công khai `KN-XXXXX-XXXXX`.
   - Nhân viên vận hành (`Operations Staff`) bấm **Nhận xử lý (`Take over`)**, phải **nhập lại mật khẩu (`X-Reauth-Token`)** mới giải mã xem được STK (hành động xem bị ghi cảnh báo `WARNING` vào `audit_logs`), chuyển khoản hoàn tay qua ngân hàng, nhập mã giao dịch → ngay khi bấm hoàn tất, cột `account_ciphertext` bị **xóa trắng về `NULL` vĩnh viễn**!

---

### 3.2. Luồng 2: Thương Hiệu Tự Thuê Nhiều Slot, Hợp Đồng Điện Tử 2 Tầng, Đổi Slot 48h & Kết Thúc Hợp Đồng

```mermaid
stateDiagram-v2
    [*] --> DRAFT_UNPAID: Brand chọn 1..5 slot & bấm Giữ chỗ (15 phút)<br/>[DB: DRAFT, paid_at = NULL | UI: AWAITING_PAYMENT]
    DRAFT_UNPAID --> CANCELLED: Quá 15p chưa trả tiền hoặc Brand bấm Hủy
    DRAFT_UNPAID --> DRAFT_PAID: Ký Phụ lục ANNEX + Thanh toán VietQR thành công<br/>[DB: DRAFT, paid_at != NULL, cấp mã HD-... | UI: AWAITING_STOCK]

    note right of DRAFT_PAID
      - Được Đổi slot 1 lần trong 48h (cùng máy, cùng giá thuê)
      - Gán sản phẩm (giá xịt tự lấy theo sản phẩm)
    end note

    DRAFT_PAID --> ACTIVE: Kho lắp chai đầu tiên HOẶC tự kích hoạt sau 30 ngày
    ACTIVE --> EXPIRING: Còn <= 7 ngày trước ends_at (Nhắc hạn mốc T-7 và T-3)
    ACTIVE --> TERMINATED: Chấm dứt trước hạn

    EXPIRING --> RENEWED: Gia hạn sớm trước ends_at (Hóa đơn mới nối tiếp sang ACTIVE)
    EXPIRING --> CLOSED: Đã báo Không gia hạn + Kho tháo chai lập Phiếu trả hàng (14 ngày)
    EXPIRING --> GRACE: Tới ends_at mà KHÔNG gia hạn & KHÔNG báo trả slot (Ân hạn 7 ngày, phí 5%/ngày)

    GRACE --> RENEWED: Gia hạn muộn (Cộng dồn phí lưu kho ân hạn vào tiền thanh toán)
    GRACE --> LIQUIDATED: Hết ân hạn (Chai tồn chuyển owner = PLATFORM, 100% doanh thu về Nền tảng)
    LIQUIDATED --> CLOSED: Đã bán cạn chai tồn (0 ml) & Super Admin bấm Đóng hóa đơn
```

#### 💡 Các quy tắc cốt lõi cần nhớ trong Luồng 2:
- **Hợp đồng điện tử 2 tầng (`ADR-0013`):**
  1. **Tầng 1 — Hợp đồng khung (`FRAMEWORK`):** Do Super Admin soạn và công bố trên `/agreements`. Brand Admin ký đồng ý 1 lần cho phiên bản hiện hành (nếu Super Admin công bố phiên bản mới, lần thuê slot tiếp theo Brand Admin phải đồng ý bản mới).
  2. **Tầng 2 — Phụ lục phiên thanh toán (`ANNEX`):** Tự động sinh từ ảnh chụp giá thuê, thời hạn, chiết khấu, hạn mức bảo hiểm của đúng các slot trong phiên `RentalCheckout` đó. Brand Admin phải tick đồng ý Phụ lục (hệ thống băm **SHA-256** đúng văn bản đã hiển thị + lưu IP + User-Agent vào bảng bất biến `agreement_acceptances`) thì nút **Pay Now** mới cho tạo QR thanh toán!
- **Giới hạn chống đầu cơ giữ chỗ:** Mỗi thương hiệu chỉ được giữ tối đa **5 slot chưa thanh toán** cộng dồn trên mọi phiên mở (`BRAND_MAX_HELD_SLOTS = 5`).
- **Đổi slot khi mua nhầm (`48h`):** Chỉ được đổi **đúng 1 lần** (`swapped_from_slot_id IS NULL`), trong vòng **48 giờ** kể từ `paid_at`, khi chưa lắp chai nào, sang một slot trống **trên cùng máy và có cùng giá thuê niêm yết hằng tháng**.
- **Khóa đổi sản phẩm trên slot (`ADR-0035`):** Brand Admin không được tự ý đổi sản phẩm đang gán trên slot nếu slot đang lắp chai (`INSTALLED`), còn chai của sản phẩm cũ tồn kho hoặc đang có `RefillRequest` / `RefillSession` mở — tránh việc trên máy đang lắp chai A mà Kiosk hiển thị tên và giá chai B!

---

### 3.3. Luồng 3: Chuỗi Cung Ứng Kho, Kiểm Duyệt Chính Hãng, Nạp Chai An Toàn & Bằng Chứng Camera

1. **Khai báo gửi hàng (`Brand Admin`):**
   - Khai báo sản phẩm, số lượng chai, dung tích chai (tổng dung tích tối thiểu **`>= 500 ml`**), tải lên ảnh trước đóng gói (`BEFORE_PACKING`) và ảnh kiện hàng đã niêm phong (`PACKED`, tối đa 3 ảnh/loại, tự nén WebP).
2. **Nhận hàng & Sinh mã định danh từng chai (`Inventory Staff`):**
   - Khi kiện hàng tới kho, nhân viên kho đếm thực tế và bấm **Receive & Audit**.
   - Nếu lệch số lượng so với khai báo (`received != declared`), bắt buộc ghi `discrepancy_notes` và trạng thái chuyển sang **`DISCREPANCY`** (nếu khớp thì **`RECEIVED`**).
   - Ngay trong cùng 1 transaction, hệ thống tự tạo lô `inventory_batches` và sinh từng dòng chai lẻ trong bảng `bottles` với mã định danh duy nhất `<SKU>-<BatchNumber>-001, -002...` ở trạng thái `IN_STOCK`.
3. **Cổng chặn Hàng giả / Hàng không rõ nguồn gốc (`Super Admin`):**
   - Lô hàng mới nhận có `authenticity_status = 'NOT_SUBMITTED'`. Brand Admin nộp link chứng từ (Hóa đơn mua hàng / CO / Giấy ủy quyền phân phối) → chuyển sang `'PENDING'`.
   - **Chỉ `Platform Super Admin`** mới có quyền `inventory.verify` để bấm **Approve (`APPROVED`)** hoặc **Reject (`REJECTED`)**.
   - Hàm `assertInstallable` ở Backend kiểm tra cứng: lô chưa `APPROVED` thì **nhân viên kho không thể chọn chai đó lắp vào máy** (`BATCH_NOT_APPROVED`).
4. **Cơ chế Khóa liên động An toàn khi Nạp chai tại Máy (`RefillSession Interlock`):**
   - Nhân viên kho tới máy phải bấm **Open Refill Session (`STARTED`)** trên điện thoại/tablet trước khi mở cánh cửa tủ máy:
     - Nếu máy đang có khách mở QR hoặc đang sáng đèn chờ bấm nút → chặn ngay lỗi `MACHINE_BUSY`.
     - Khi phiên nạp đã mở (`STARTED`): **(1)** Kiosk của máy đó tự động tạm ngưng nhận khách mới, **(2)** Hệ thống tự động **tạm ngưng cảnh báo `DOOR_OPEN` quá 5 phút** cho máy/slot đó để nhân viên thao tác.
   - Sau khi tháo chai cũ, gắn chai mới và tick xác nhận `checklist_completed = true` để đóng phiên (`COMPLETED`):
     - Nếu hóa đơn thuê slot đang ở `DRAFT` (*Chờ nạp hàng*), hệ thống **tự động kích hoạt hợp đồng sang `ACTIVE`** và tính ngày bắt đầu/kết thúc chính thức ngay thời điểm lắp chai đầu tiên!
5. **Bồi thường hư hỏng (`StorageCompensation`) & Bằng chứng Camera (`camera_evidence` — `ADR-0032`):**
   - Nếu chai nước hoa của thương hiệu bị nứt/vỡ/rò rỉ khi nền tảng đang giữ (trong kho hoặc trên máy), nhân viên kho gọi ghi nhận chai hỏng (cần `X-Reauth-Token`). Hệ thống tự tính tiền bồi thường = `min(coverage_percent × full_bottle_retail_price, hạn_mức_còn_lại_của_hóa_đơn)` và tạo phiếu `PENDING` chờ Super Admin chuyển khoản.
   - Thương hiệu có quyền gửi yêu cầu trích xuất hình ảnh camera an ninh (`footage_requests`) cho một phiên nạp cụ thể; nhân viên tải đoạn cắt video lên kho riêng tư kèm mã băm **SHA-256** và độ lệch đồng hồ camera (`clock_offset_sec`) để minh bạch chống gian lận tráo hàng.

---

### 3.4. Luồng 4: Vận Hành Máy IoT, Chế Độ Rút Đơn (`DRAINING`) & Cổng An Toàn Bảo Trì

1. **Hai trục trạng thái độc lập của Máy:**
   - **Trục kết nối (`machines.status`):** Do thiết bị quyết định qua `heartbeat` mỗi `30s`. Hụt 2 bản tin (`60s`) → `UNSTABLE`; im lặng quá `90s` → `OFFLINE` (tự sinh Alert & Kiosk báo tạm ngưng).
   - **Trục chế độ vận hành (`machines.operating_mode`):** Do con người điều khiển: `NORMAL`, `DRAINING`, `MAINTENANCE`, `DISABLED`.
2. **Tại sao cần trạng thái trung gian `DRAINING`?**
   - Nếu kỹ thuật viên bấm chuyển máy sang `MAINTENANCE` đúng lúc một vị khách vừa quét QR trả tiền xong 2 giây trước, chuyển đột ngột sẽ làm hỏng lượt xịt của khách!
   - Vì vậy, chuyển bảo trì thông thường sẽ đưa máy vào **`DRAINING`**: Kiosk ngừng nhận khách mới, nhưng **trên MQTT gửi xuống ESP32 vẫn giữ `operating_mode = NORMAL`** để máy phục vụ nốt các đơn `PAID` / `DISPENSE_REQUESTED` còn tồn. Ngay khi đơn cuối cùng hoàn tất, hàm `completeDraining()` tự động lật máy sang `MAINTENANCE`, đẩy `config` mới xuống ESP32 và gửi thông báo cho các Brand Admin có slot trên máy!
   - Chỉ khi chập điện/rò rỉ khẩn cấp, nhân viên mới tick **Force emergency maintenance (`force = true`)** để ngắt ngay lập tức và đẩy các đơn đang chờ sang luồng hoàn tiền.
3. **Tự động cô lập Slot hỏng (`Auto-Maintenance`):**
   - Nếu 1 slot có **`3` lệnh khách hàng liên tiếp** bị lỗi phần cứng (`FAILED`, `UNKNOWN`, hoặc `REJECTED` khác `PRESS_TIMEOUT`), hệ thống tự động khóa riêng **slot đó sang `MAINTENANCE`** (4 slot còn lại của thương hiệu khác trên cùng máy vẫn bán bình thường!).
4. **Cổng an toàn đưa máy trở lại `NORMAL` (`Post-Maintenance Safety Gate`):**
   - Vòng đời phiếu bảo trì: `OPEN → ASSIGNED → IN_PROGRESS → POST_TEST → RESOLVED` (nếu Checklist = `PASS`; nếu `FAIL` thì quay lại `IN_PROGRESS`).
   - Khi kỹ thuật viên bấm chuyển máy từ `MAINTENANCE` về `NORMAL`, Backend quét kiểm tra: nếu máy còn **bất kỳ phiếu bảo trì nào chưa vượt qua `POST_TEST = PASS`**, lệnh mở bán lại bị chặn cứng với lỗi `MACHINE_IN_MAINTENANCE`!

---

### 3.5. Luồng 5: Xác Thực Đa Lớp (`permission_version` + `X-Reauth-Token`) & 10 Background Jobs Tự Động

#### 🔐 Cơ chế Bảo mật Xác thực Tinh gọn mà Cực Mạnh:
- **Mật khẩu:** Băm bằng **Argon2id**; khi đăng nhập với email không tồn tại, hệ thống vẫn chạy `burnPasswordCheck` (băm giả một mật khẩu mồi) để thời gian phản hồi bằng hệt lúc sai mật khẩu — **chống tấn công đo thời gian (Timing Attack) dò email**.
- **Khóa tài khoản không dùng bộ đếm dễ lỗi:** Khi sai mật khẩu **5 lần liên tiếp**, khóa **15 phút** bằng cách truy vấn đếm trực tiếp các sự kiện `auth.login.failed` trong bảng `audit_logs` kể từ lần đăng nhập đúng gần nhất (theo tài khoản, không theo IP để chống kẻ tấn công xoay IP brute-force).
- **Thu hồi quyền tức thì trên JWT không cần Redis Blacklist cho từng token (`permission_version`):**
  - Access Token JWT sống 60 phút có nhúng số nguyên `pv` (`users.permission_version`). Mỗi khi Super Admin đổi vai trò, vô hiệu hóa tài khoản, hoặc user đổi mật khẩu, cột `permission_version` tăng thêm `+1`. Middleware xác thực đối chiếu `jwt.pv === db.permission_version` → lệch là từ chối ngay lập tức!
- **Xác thực lại bước 2 (`X-Reauth-Token` sống 300 giây):**
  - Mọi thao tác rủi ro cao (giải mã xem STK khách hoàn tiền, ghi nhận chuyển khoản hoàn tiền/chi trả doanh thu/bồi thường, điều chỉnh ml tồn kho, báo chai hỏng, xịt chẩn đoán, đổi chế độ máy, hiệu chuẩn liều xịt, cấp khóa MQTT, công bố hợp đồng khung, thanh lý hợp đồng, xác minh pháp nhân thương hiệu) đều bắt buộc nhập lại mật khẩu để lấy `X-Reauth-Token` hiệu lực 5 phút.

#### ⚙️ Bảng Tổng hợp 10 Tiến trình Nền Tự động (`apps/api/src/entrypoints/scheduler.ts`)

| STT | Chu kỳ chạy | Tiến trình (`Job`) | Tác vụ tự động thực hiện dưới CSDL & MQTT |
|---|---|---|---|
| **1** | **Mỗi `1 giây`** | Điều phối Lệnh xịt & Cấu hình (`DspJobs`) | Đẩy `config` MQTT cho máy lệch version; lấy đơn `PAID` tạo lệnh ký Ed25519; publish lệnh `CREATED`; quét lệnh quá hạn sang `EXPIRED`/`UNKNOWN`; đánh `FAILED (QUEUE_TIMEOUT)` đơn chờ >180s; chuyển máy `DRAINING` hết đơn sang `MAINTENANCE`. |
| **2** | **Mỗi `30 giây`** | Hết hạn Đơn Kiosk (`OrdJobs`) | Chuyển các đơn Kiosk `PENDING_PAYMENT` quá `300 giây` chưa thanh toán sang `EXPIRED`. |
| **3** | **Mỗi `30 giây`** | Gửi Hàng đợi Email (`dispatchDueEmails`) | Gửi các email pháp lý/thông báo đang `PENDING` qua SMTP; nếu lỗi mạng tự thử lại tối đa `5 lần`, mỗi lần cách nhau `10 phút`. |
| **4** | **Mỗi `60 giây`** | Hủy Giữ chỗ Thuê Slot (`SltJobs.expireHolds`) | Quét `rental_checkouts` quá `15 phút` chưa trả tiền → chuyển phiên và toàn bộ hóa đơn con sang `CANCELLED`, nhả slot trống ngay. |
| **5** | **Mỗi `60 giây`** | Tự Kích hoạt Hợp đồng Chờ nạp hàng (`autoActivate`) | Hóa đơn `DRAFT` đã thanh toán quá `30 ngày` mà thương hiệu chưa gửi/lắp chai đầu tiên → tự kích hoạt sang `ACTIVE` và bắt đầu tính thời hạn thuê. |
| **6** | **Mỗi `60 giây`** | Vòng đời Hợp đồng & Phí Ân hạn (`SltJobs`) | Chuyển `ACTIVE → EXPIRING` (còn <=7 ngày); nối tiếp hợp đồng gia hạn (`RENEWED`); đẩy hợp đồng hết hạn sang `GRACE` (7 ngày); cộng phí lưu kho `5%/ngày`; hết ân hạn tự thanh lý sang `LIQUIDATED` (lật `bottles.owner = 'PLATFORM'`). |
| **7** | **Mỗi `60 giây`** | Quét Cảnh báo Vận hành (`sweepAlerts`) | Phát cảnh báo cửa máy mở liên tục quá `5 phút` (trừ khi máy đang `MAINTENANCE` hoặc có `RefillSession` `STARTED`) và cảnh báo slot cạn nước hoa. |
| **8** | **Mỗi `5 phút`** | Nhắc Hạn Hợp đồng (`sweepExpiringRentals`) | Gửi thông báo & email nhắc gia hạn cho Brand Admin ở đúng 2 mốc `T-7 ngày` và `T-3 ngày` trước khi hết hạn. |
| **9** | **Mỗi `5 phút`** | Bảo trì Phiếu Khiếu nại Hoàn tiền (`RefundClaimJobs`) | Cảnh báo vi phạm SLA nếu phiếu mở quá `24 giờ`; tự đóng `EXPIRED` + xóa STK cho phiếu treo quá `30 ngày`; xóa nốt SĐT/email liên hệ sau `30 ngày` kể từ lúc đóng phiếu. |
| **10** | **Định kỳ (5–15p)** | Chốt Kỳ Chi trả & Tịch thu Chai Trả hàng (`RevService` / `ExpJobs`) | Cập nhật doanh thu nháp và chốt sổ `DRAFT → CONFIRMED` khi sang tháng mới; nhắc hạn nhận lại chai trước `3 ngày` và tịch thu sang `PLATFORM` nếu quá `14 ngày` thương hiệu không tới nhận. |

---

## PHẦN 4: BỘ 25 CÂU HỎI PHẢN BIỆN HỘI ĐỒNG GIẢNG VIÊN & ĐÁP ÁN MẪU

> [!TIP]
> **Nguyên tắc vàng khi trả lời Hội đồng:**
> 1. Trả lời thẳng vào kết luận ở câu đầu tiên (*"Dạ, hệ thống em đã chặn trường hợp này ở cả 2 lớp: tầng nghiệp vụ và tầng ràng buộc CSDL..."*).
> 2. Đọc đúng tên kỹ thuật (ví dụ: `SELECT ... FOR UPDATE`, Partial Unique Index `uq_machine_open_order`, thuật toán ký `Ed25519`, mã hóa `AES-256-GCM`, Outbox Pattern).
> 3. Nêu ngắn gọn hậu quả nếu không làm như vậy — Giảng viên sẽ thấy ngay bạn thực sự làm chủ hệ thống chứ không học vẹt!

---

### NHÓM A — Kiến trúc Hệ thống & Lựa chọn Công nghệ

#### Câu 1: Tại sao nhóm em không dùng Prisma hay TypeORM như đa số đồ án khác mà lại dùng SQL thuần (`node-pg-migrate`) kết hợp với Kysely?
- **Ý đồ Giảng viên:** Kiểm tra xem bạn chọn công nghệ theo phong trào hay có lý do kỹ thuật sâu sắc.
- **Câu trả lời mẫu:**
  > Dạ thưa thầy/cô, hệ thống đa thương hiệu và thanh toán IoT của tụi em phụ thuộc rất mạnh vào các ràng buộc toàn vẹn nâng cao của PostgreSQL 16 mà Prisma/TypeORM không hỗ trợ đầy đủ hoặc phải lách rất phức tạp, cụ thể là: **GiST Exclusion Constraint (`tstzrange`)** chống trùng kỳ hạn giữ chỗ slot, **6 Partial Unique Indexes** có điều kiện `WHERE`, **Composite Foreign Keys `(id, brand_id)`** chặn gán nhầm dữ liệu chéo thương hiệu, và **Deferred Constraint Triggers (`DEFERRABLE INITIALLY DEFERRED`)** đối soát tổng tiền lúc `COMMIT`.
  > Tụi em viết schema bằng SQL thuần để kiểm soát 100% cấu trúc bảng và index, sau đó dùng `kysely-codegen` sinh tự động kiểu TypeScript từ chính PostgreSQL thật cho **Kysely**. Nhờ vậy tụi em vừa có kiểm tra kiểu chặt chẽ lúc biên dịch (`type-safety`), vừa kiểm soát chính xác từng câu `JOIN` và `SELECT ... FOR UPDATE`, hoàn toàn không bị lỗi *N+1 query* ngầm của ORM truyền thống ạ.

#### Câu 2: Làm sao nhóm đảm bảo khi sửa một quy tắc (ví dụ thời gian chờ thanh toán 300s hay hạn đổi slot 48h), cả Backend, Admin Web và Kiosk không bị lệch nhau?
- **Ý đồ Giảng viên:** Kiểm tra tính bảo trì (Maintainability) và nguyên lý Single Source of Truth.
- **Câu trả lời mẫu:**
  > Dạ tụi em áp dụng kiến trúc **Contract-First và Spec-Driven Generation**:
  > 1. Toàn bộ API được định nghĩa duy nhất tại `spec/contracts/openapi.yaml` và sinh tự động package `@scentstation/contracts` cho cả Backend và 2 ứng dụng Frontend.
  > 2. Toàn bộ ngưỡng nghiệp vụ được khai báo tập trung tại một nơi duy nhất là `spec/constraints.md`. Lệnh `npm run spec:generate` sẽ tự động sinh các file `constraints.generated.ts` cho cả API, Admin Web và Kiosk. Không một lập trình viên nào được phép hardcode con số `300` hay `60` trong code giao diện hay backend ạ.

#### Câu 3: Tại sao Module Lệnh xịt (`DSP`) và Module Tồn kho (`INV`) lại phải giao tiếp qua `DOSE_CONSUMER` (Dependency Inversion) thay vì import trực tiếp `InvService`?
- **Ý đồ Giảng viên:** Kiểm tra tư duy thiết kế phần mềm sạch (Clean/Modular Architecture, chống Circular Dependency).
- **Câu trả lời mẫu:**
  > Dạ vì trong miền nghiệp vụ có chuỗi phụ thuộc một chiều: `INV` (Kho) cần gọi `SLT` (Hóa đơn thuê slot để kích hoạt hợp đồng khi lắp chai đầu tiên) → `SLT` cần `MCH` (Máy/Slot) → `MCH` cần `DSP` (kiểm tra máy rảnh trước khi chuyển bảo trì). Nếu `DSP` lại import ngược `INV` để trừ nước hoa sau khi xịt thành công thì sẽ tạo thành **vòng lặp phụ thuộc (Circular Dependency)**. Vì vậy tụi em định nghĩa interface `DoseConsumer` ngay tại `DSP`, và `INV` cung cấp implementation `InvDoseConsumer` qua Dependency Injection token `DOSE_CONSUMER`, đồng thời truyền chung đối tượng transaction `tx` để việc đóng lệnh xịt và trừ ml nước hoa diễn ra nguyên tử (atomic) trong cùng một giao dịch CSDL ạ.

---

### NHÓM B — Thiết kế CSDL, Truy vấn & Xử lý Đồng thời (Concurrency / Race Condition)

#### Câu 4: Giả sử có 2 thương hiệu A và B cùng nhìn thấy Slot số 1 trên máy M001 đang trống và bấm nút "Giữ chỗ & Thanh toán" ở cùng một mili-giây. Hệ thống xử lý thế nào để không bán trùng 1 slot cho 2 bên?
- **Ý đồ Giảng viên:** Câu hỏi kinh điển về Race Condition trong bài toán đặt chỗ (Booking/Rental).
- **Câu trả lời mẫu:**
  > Dạ tụi em chặn ngay ở tầng CSDL bằng ràng buộc loại trừ **GiST Exclusion Constraint (`excl_slot_rental_overlap`)** sử dụng extension `btree_gist` của PostgreSQL trên bảng `slot_rentals`:
  > `EXCLUDE USING gist (slot_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE (status IN ('DRAFT', 'ACTIVE', 'EXPIRING', 'GRACE', 'LIQUIDATED'))`.
  > Khi tạo phiên giữ chỗ 15 phút, hóa đơn sinh ra ở trạng thái `DRAFT` đã mang ngay khoảng thời gian dự kiến. Nếu 2 transaction chạy song song cùng `INSERT` vào cùng `slot_id` có khoảng thời gian giao nhau (`&&`), PostgreSQL tự động khóa ở tầng chỉ mục GiST: người đến trước thành công, người chậm hơn vài micro-giây nhận lỗi vi phạm ràng buộc và Backend trả về mã lỗi `SLOT_OCCUPIED` ngay lập tức, tuyệt đối không thể lọt 2 bản ghi giữ chỗ cùng một slot ạ.

#### Câu 5: Tại sao trong bảng `orders` em lại lưu lặp lại `brand_id`, `fragrance_product_id`, `product_name_snapshot`, `amount` và `revenue_owner`? Như vậy có vi phạm chuẩn hóa CSDL (3NF) không?
- **Ý đồ Giảng viên:** Kiểm tra sự hiểu biết giữa Chuẩn hóa (Normalization) và Dữ liệu lịch sử tài chính (Immutable Financial Snapshot).
- **Câu trả lời mẫu:**
  > Dạ đây là **thiết kế chủ đích cho dữ liệu chứng từ tài chính (Historical Snapshot — `ADR-0009`)**, không phải lỗi dư thừa dữ liệu ạ.
  > Trên thực tế, sau khi khách mua 1 lượt xịt vào ngày 10/10: đến ngày 15/10 Brand Admin có thể đổi giá sản phẩm từ 25.000đ lên 35.000đ, hoặc đến ngày 20/10 hợp đồng hết hạn bị thanh lý khiến chai nước hoa trên slot chuyển quyền sở hữu sang Nền tảng (`PLATFORM`), hoặc tháng sau slot đó đã cho thương hiệu khác thuê.
  > Nếu bảng `orders` chỉ lưu `slot_id` rồi lúc tính tiền mới `JOIN` ngược ra để lấy giá và chủ sở hữu hiện tại, toàn bộ báo cáo tài chính quá khứ sẽ bị sai lệch! Không những thế, tụi em còn đặt Trigger `trg_orders_snapshot_immutable` dưới PostgreSQL để cấm mọi lệnh `UPDATE` sửa các cột ảnh chụp này sau khi đơn đã tạo ạ.

#### Câu 6: Nếu một khách hàng đang mở mã QR trên Kiosk nhưng chưa chuyển khoản mà bỏ đi luôn, khách thứ hai bước tới máy có mua được không?
- **Ý đồ Giảng viên:** Kiểm tra trải nghiệm thực tế và bài toán kẹt máy (Deadlock nghiệp vụ trên Kiosk công cộng).
- **Câu trả lời mẫu:**
  > Dạ tụi em giải quyết bằng 3 cơ chế phối hợp:
  > 1. Trên một máy tại một thời điểm chỉ cho phép tối đa 1 đơn chờ thanh toán (`uq_machine_open_order`) để tránh việc Khách 1 đang quét QR mà Khách 2 tạo đơn mới khiến tiền Khách 1 về làm sáng đèn cho Khách 2 bấm mất.
  > 2. Nếu Khách 1 đổi ý bấm nút *Quay lại / Hủy*, Kiosk gọi ngay `POST /kiosk/orders/{id}/cancel` để chuyển đơn sang `EXPIRED` (`CUSTOMER_CANCELLED`) và giải phóng máy ngay lập tức.
  > 3. Nếu Khách 1 bỏ đi thẳng không bấm gì cả: bộ đếm **Idle Timeout `60 giây`** của `KioskShell` (khi không chạm màn hình ở các màn ngoài QR, hoặc nút Hủy/hết hạn `300 giây` ở màn QR) sẽ tự động hủy đơn chờ và đưa Kiosk về màn hình chờ cho khách tiếp theo. Còn nếu Khách 1 lỡ chuyển khoản muộn sau khi đơn đã hết hạn/hủy, tiền về sẽ tự động chuyển đơn sang `REFUND_PENDING` để hoàn tiền lại cho Khách 1 ạ.

#### Câu 7: Tại sao khi nhận Webhook thanh toán thành công từ PayOS, Backend không gửi lệnh MQTT xuống ESP32 ngay trong hàm xử lý Webhook mà phải chờ Scheduler 1 giây?
- **Ý đồ Giảng viên:** Kiểm tra kiến thức về Distributed Systems & Transactional Outbox Pattern.
- **Câu trả lời mẫu:**
  > Dạ tụi em áp dụng **Transactional Outbox Pattern** để bảo vệ quy tắc cốt lõi *"Một giao dịch thanh toán chỉ được xịt tối đa một lần" (`BR-002`)*.
  > MQTT Broker nằm ngoài transaction của PostgreSQL và không thể rollback. Nếu em publish lệnh MQTT bên trong transaction của Webhook, lỡ ESP32 nhận lệnh và xịt nước hoa xong xuôi nhưng bước `COMMIT` xuống DB gặp sự cố mạng bị rollback, thì đơn hàng vẫn chưa ghi nhận là `PAID`. Khi PayOS gửi lại Webhook lần 2, hệ thống sẽ lại bắn lệnh MQTT và xịt lần thứ 2!
  > Vì vậy, Webhook chỉ làm đúng 1 việc trong DB transaction là xác thực chữ ký HMAC, chống trùng qua `uq_payment_event`, và chốt cứng `orders.status = 'PAID'`. Sau khi transaction đã `COMMIT` an toàn, tiến trình `armQueuedOrders` chạy mỗi 1 giây mới đọc các đơn `PAID` từ DB để ký và phát lệnh MQTT ạ.

#### Câu 8: Nếu PayOS bị nghẽn mạng và bắn cùng 1 Webhook thanh toán tới Backend 3 lần liên tiếp thì khách có được xịt 3 lần hay cộng doanh thu 3 lần không?
- **Ý đồ Giảng viên:** Kiểm tra tính lũy đẳng (Idempotency) khi tích hợp cổng thanh toán bên thứ ba.
- **Câu trả lời mẫu:**
  > Dạ hoàn toàn không ạ! Tụi em chặn trùng ở **3 tầng liên tiếp**:
  > - **Tầng 1 (`payment_events`):** Unique Index `uq_payment_event (provider, provider_event_id)` bắt các sự kiện trùng mã sự kiện, ghi nhận đã xử lý và trả `200 OK` ngay để PayOS ngừng retry.
  > - **Tầng 2 (`payments` & `orders`):** Kiểm tra chuyển trạng thái có điều kiện (`WHERE status = 'PENDING'`); lần gọi thứ 2 thấy payment đã `SUCCEEDED` và đơn đã rời `PENDING_PAYMENT` nên bỏ qua.
  > - **Tầng 3 (`dispense_commands`):** Unique Index `uq_order_active_command` khóa cứng mỗi `order_id` tối đa 1 lệnh hiệu lực, cộng thêm phía mạch ESP32 lưu danh sách `command_token` đã thực thi trong bộ nhớ bền vững để từ chối mọi bản tin MQTT gửi lặp (`CMD_DUPLICATE`).

---

### NHÓM C — Đa Thương Hiệu (Multi-Tenancy) & Bảo Mật Dữ Liệu

#### Câu 9: Máy thuộc Nền tảng nhưng chứa nước hoa của nhiều Thương hiệu. Khi hợp đồng của Thương hiệu A hết hạn ân hạn và bị Thanh lý (`LIQUIDATED`), dữ liệu đơn hàng sau đó xử lý thế nào? Thương hiệu A có còn nhìn thấy các đơn bán chai nước hoa cũ đó không?
- **Ý đồ Giảng viên:** Đây là câu hỏi phân loại sinh viên Xuất sắc — kiểm tra độ hiểu sâu về `brand_id` vs `owner` / `revenue_owner`.
- **Câu trả lời mẫu:**
  > Dạ thưa thầy/cô, đây là điểm tụi em thiết kế rất kỹ trong `brand-scope.ts` và `schema.sql`:
  > Khi hợp đồng chuyển sang `LIQUIDATED`, quyền sở hữu các chai còn tồn trên slot lật sang `bottles.owner = 'PLATFORM'` (nhưng `bottles.brand_id` vẫn giữ nguyên là Thương hiệu A để truy xuất nguồn gốc lô hàng). Slot đó vẫn tiếp tục bán trên Kiosk.
  > Mỗi đơn hàng phát sinh lúc này sẽ chụp `orders.brand_id = A` nhưng **`orders.revenue_owner = 'PLATFORM'`**.
  > Ở tầng truy vấn, hàm chốt chặn `brandScopedOrders()` bắt buộc lọc kép: `WHERE orders.brand_id = :brandId AND orders.revenue_owner = 'BRAND'`. Tương tự, sơ đồ máy của Brand Admin dùng hàm `brandHoldsSlotNow` (chỉ lấy `ACTIVE, EXPIRING, GRACE`, loại bỏ `LIQUIDATED`). Nhờ đó, Thương hiệu A **hoàn toàn không nhìn thấy đơn hàng, lượng tồn hay doanh thu** phát sinh từ hàng đã thanh lý thuộc về Nền tảng ạ!

#### Câu 10: Nếu lập trình viên viết thiếu kiểm tra quyền ở một API khiến Brand A gửi ID sản phẩm hoặc ID chai của Brand B vào hợp đồng của Brand A thì sao?
- **Ý đồ Giảng viên:** Kiểm tra nguyên lý Defense-in-Depth (Phòng thủ chiều sâu dưới DB).
- **Câu trả lời mẫu:**
  > Dạ ngay cả khi tầng code ứng dụng bị thiếu câu lệnh `if`, PostgreSQL vẫn chặn đứng lỗi này nhờ hệ thống **11 Khóa ngoại Kép Cùng Thương hiệu (`Composite Foreign Keys` ở mục `§10b` của `schema.sql`)**.
  > Tụi em khai báo `UNIQUE (id, brand_id)` trên các bảng gốc và dùng `FOREIGN KEY (fragrance_product_id, brand_id) REFERENCES fragrance_products (id, brand_id)` trên bảng `slot_rentals`, tương tự cho `orders`, `bottles`, `payments`, `storage_compensations`. Hai cột `brand_id` mà không khớp nhau thì PostgreSQL từ chối ghi ngay lập tức ở mức vật lý ạ.

#### Câu 11: Hệ thống lưu số tài khoản ngân hàng của khách hàng khi hoàn tiền sự cố như thế nào để tuân thủ bảo mật dữ liệu cá nhân (PII)? Nếu lộ file backup DB hoặc lộ log thì có lộ STK khách không?
- **Ý đồ Giảng viên:** Kiểm tra bảo mật dữ liệu nhạy cảm, mã hóa và vòng đời dữ liệu (Data Retention / Purge).
- **Câu trả lời mẫu:**
  > Dạ tụi em tuân thủ nghiêm ngặt thiết kế `ADR-0012`:
  > 1. Bảng `payments` và `payment_events` lọc bỏ hoàn toàn thông tin tài khoản người chuyển. `refund_claims` là bảng **duy nhất** được phép giữ tạm STK nhận hoàn tiền, và khách phải tick đồng ý (`consented_at`).
  > 2. Trước khi lưu vào DB, STK được mã hóa tầng ứng dụng bằng thuật toán xác thực **AES-256-GCM** (`12-byte IV` ngẫu nhiên + `16-byte AuthTag` + `pii_key_version` hỗ trợ xoay khóa) lưu dạng nhị phân `bytea`. Nếu lộ file dump DB mà không có khóa bí mật trên biến môi trường server thì không giải mã được; và dữ liệu này tuyệt đối không bao giờ ghi vào `audit_logs` hay console log.
  > 3. Chỉ đúng nhân viên `Operations Staff` đang được phân công (`assigned_to`) mới xem được sau khi nhập lại mật khẩu (`X-Reauth-Token`), và mỗi lần bấm xem đều bị ghi cảnh báo `WARNING` vào `audit_logs`.
  > 4. Đặc biệt nhất, ngay trong cùng transaction khi nhân viên đóng phiếu (`REFUNDED` hoặc `REJECTED`), cột `account_ciphertext` bị đặt về **`NULL` vĩnh viễn** — điều này được cưỡng chế cứng bằng `CHECK constraint` `chk_refund_claim_account_purged_on_close` dưới PostgreSQL!

#### Câu 12: JWT là stateless (không lưu trạng thái), vậy khi Super Admin khóa tài khoản hoặc đổi quyền của một nhân viên, làm sao vô hiệu hóa ngay lập tức Access Token còn hạn 60 phút của người đó?
- **Ý đồ Giảng viên:** Điểm yếu kinh điển của JWT trong các bài bảo vệ đồ án.
- **Câu trả lời mẫu:**
  > Dạ tụi em gắn cột `permission_version` (số nguyên mặc định là `1`) vào bảng `users` và nhúng giá trị `pv` này kèm `sid` (ID phiên `refresh_sessions`) vào trong payload của JWT Access Token.
  > Khi Super Admin đổi vai trò, khóa tài khoản (`DISABLED`), hoặc người dùng đổi/đặt lại mật khẩu, hệ thống tăng `permission_version = permission_version + 1` và thu hồi dòng `refresh_sessions` (`revoked_at = now()`). Ở mỗi request, Auth Guard đối chiếu `token.pv === user.permission_version` và phiên chưa bị revoke — hễ lệch là từ chối `401 Unauthorized` ngay lập tức mà không phải chờ hết 60 phút ạ!

---

### NHÓM D — Phần Cứng IoT ESP32, Giao Thức MQTT & An Toàn Vận Hành

#### Câu 13: Nếu kẻ xấu kết nối được vào mạng MQTT Broker và giả mạo bản tin publish vào topic `scentstation/M001/command` để bắt máy xịt nước hoa miễn phí liên tục thì mạch ESP32 chống đỡ ra sao?
- **Ý đồ Giảng viên:** Kiểm tra bảo mật IoT (IoT Security: Authentication, Integrity, Replay Attack, Hardware Safety).
- **Câu trả lời mẫu:**
  > Dạ mạch ESP32 được bảo vệ bởi **4 lớp phòng thủ độc lập**:
  > 1. **Tầng Broker ACL & TLS:** Ở môi trường chạy thật, MQTT bắt buộc đi qua TLS cổng `8883`; mỗi máy dùng tài khoản riêng và Mosquitto ACL chặn hoàn toàn quyền publish vào nhánh `/command` từ phía thiết bị hay tài khoản lạ.
  > 2. **Chữ ký số bất đối xứng `Ed25519`:** Backend giữ khóa bí mật (`DISPENSE_SIGNING_KEY`), còn trên mạch ESP32 chỉ nạp **khóa công khai (Public Key)**. Mọi lệnh xịt đều được chuẩn hóa JSON (sắp xếp key theo bảng chữ cái) và ký `Ed25519`. Bước kiểm tra số 1 trên ESP32 là xác thực chữ ký: kẻ tấn công dù chiếm được cả MQTT Broker cũng không có Private Key để tạo chữ ký hợp lệ (`CMD_INVALID_SIGNATURE`).
  > 3. **Chống phát lại (Anti-Replay Attack):** Kẻ xấu có bắt lại (sniff) một gói tin hợp lệ cũ để phát lại cũng vô dụng vì ESP32 kiểm tra `machine_serial`, kiểm tra hạn sống `expires_at` (`60 giây`), và đối chiếu `command_token` với danh sách các lệnh đã thực thi lưu trong bộ nhớ Flash bền vững (`CMD_DUPLICATE`).
  > 4. **Giới hạn phần cứng cứng (`ACTUATOR_MAX_MS = 3500ms`):** Dù payload có bị truyền `dosage_ml` lớn bất thường, firmware ESP32 có bộ ngắt cứng độc lập cắt nguồn van bơm tối đa ở `3,5 giây`, không bao giờ bơm tràn gây cháy van hay cạn chai ạ.

#### Câu 14: Tại sao topic `scentstation/{serial}/config` thì bật cờ `retain = true`, còn topic `scentstation/{serial}/command` bắt buộc `retain = false`?
- **Ý đồ Giảng viên:** Kiểm tra hiểu biết bản chất giao thức MQTT (`QoS` và `Retained Message`).
- **Câu trả lời mẫu:**
  > Dạ:
  > - Với `/config`, bật `retain = true` (kèm `configuration_version` tăng đơn điệu) để khi mạch ESP32 vừa khởi động lại sau khi mất điện và kết nối vào Broker, nó nhận được ngay cấu hình mới nhất của máy mà không cần chờ Backend gửi lại.
  > - Ngược lại, `/command` **tuyệt đối phải đặt `retain = false`**: vì nếu bật retain, Broker sẽ giữ lại lệnh xịt cuối cùng; khi ESP32 bị mất điện rồi khởi động lại sau đó, Broker sẽ đẩy lại lệnh cũ khiến máy tự sáng đèn hoặc xịt nhầm thêm một lần nữa!

#### Câu 15: Điều gì xảy ra nếu khách đã trả tiền, đèn nút trên máy ESP32 đang sáng chờ khách bấm mà máy đột ngột bị mất điện hoặc đứt mạng WiFi?
- **Ý đồ Giảng viên:** Kiểm tra xử lý lỗi biên (Edge Case / Fault Tolerance) giữa phần mềm và phần cứng.
- **Câu trả lời mẫu:**
  > Dạ tụi em thiết kế theo nguyên tắc **Fail-Safe (An toàn khi lỗi — `FR-DSP-25`, `FR-DSP-18`, `FR-DSP-19`)**:
  > - Phía ESP32: trạng thái chờ bấm nút **chỉ lưu trên RAM**. Khi mất điện và có điện lại, ESP32 khởi động ở chế độ an toàn, đèn không tự sáng lại và van tuyệt đối không tự xịt.
  > - Phía Backend: Tiến trình quét timeout thấy lệnh đã `ACKNOWLEDGED` nhưng quá `60s (chờ bấm) + 60s (chờ kết quả) = 120s` không nhận được phản hồi sẽ chuyển lệnh sang trạng thái **`UNKNOWN`** và bật cờ `needs_manual_review = true` trên đơn hàng.
  > - **Quy tắc sống còn:** Backend **tuyệt đối không tự sinh lệnh xịt mới** cho đơn đang ở `UNKNOWN` (vì nhỡ khách đã bấm và máy đã xịt ngay trước giây đứt mạng WiFi, gửi lệnh mới sẽ xịt thành 2 lần; còn nếu chỉ đứt mạng mà chưa mất điện, ESP32 lưu kết quả vào bộ đệm offline `>= 500` sự kiện và gửi bù kèm `device_event_id` khi có mạng lại). Nếu thật sự mất điện chưa xịt được, Kiosk hiện mã QR sự cố để khách nhận hoàn tiền 100% ạ!

#### Câu 16: Tại sao dự án không gắn cảm biến cân nặng (Load Cell) dưới mỗi chai nước hoa để đo lượng ml còn lại mà lại tính bằng số lượt xịt hiệu chuẩn?
- **Ý đồ Giảng viên:** Câu hỏi thực tế về phần cứng IoT và chi phí sản xuất.
- **Câu trả lời mẫu:**
  > Dạ trong quá trình phân tích kỹ thuật (`ADR-0019`), tụi em nhận thấy gắn 5 cảm biến Load Cell + mạch khuếch đại HX711 cho mỗi máy gặp 3 nhược điểm lớn: (1) Load Cell bị hiện tượng *trôi điểm không (creep/drift)* khi chịu tải tĩnh của chai thủy tinh suốt nhiều tháng và nhạy cảm với nhiệt độ/độ rung khi khách bấm nút vật lý, (2) trọng lượng vỏ chai thủy tinh của các thương hiệu khác nhau chênh lệch rất lớn nên khó quy đổi chính xác ra `0.12 ml` mỗi nhát xịt, và (3) tăng giá thành phần cứng cũng như điểm hỏng hóc.
  > Thay vào đó, mỗi slot được hiệu chuẩn liều bơm cố định (`calibrated_dosage_ml`), Backend trừ chính xác theo số nguyên phần vạn ml (`1/10.000 ml`) cho mỗi lệnh `SUCCEEDED`, kết hợp chức năng **Kiểm kê & Điều chỉnh tồn kho (`inventory_adjustments`)** khi nhân viên kho đi nạp hàng thực tế. Giải pháp này vừa ổn định, chi phí thấp, vừa minh bạch kiểm toán hơn ạ.

---

### NHÓM E — Nghiệp Vụ Thương Mại, Kho Bãi, Tài Chính & Quy Trình Vận Hành

#### Câu 17: Tại sao khi khách không bấm nút trong 60 giây (`FORFEITED`), hệ thống lại KHÔNG hoàn tiền cho khách và vẫn tính doanh thu cho Thương hiệu?
- **Ý đồ Giảng viên:** Kiểm tra tính hợp lý của quy tắc kinh doanh (Business Rule) và chống phá hoại (Abuse Prevention).
- **Câu trả lời mẫu:**
  > Dạ có 2 lý do thực tế (`ADR-0007`, `FR-ORD-25`, `FR-ORD-27`):
  > 1. **Chống chiếm dụng máy (DoS vật lý):** Nếu không bấm nút mà vẫn được hoàn tiền tự động hoặc khiếu nại hoàn tiền, đối thủ cạnh tranh hoặc người trêu chọc có thể liên tục quét QR khóa cứng máy suốt cả giờ cao điểm rồi bỏ đi không bấm mà chẳng mất chi phí nào, đồng thời làm nghẽn đội ngũ nhân viên hoàn tiền thủ công.
  > 2. **Minh bạch trước khi mua:** Ngay trên màn Chi tiết sản phẩm trước khi bấm *Thanh toán*, Kiosk đã hiển thị nổi bật hộp quy định *"Sau khi thanh toán, bấm nút phát sáng trong 60 giây — Quá giờ không bấm sẽ mất lượt và không hoàn tiền"*; khi đèn sáng Kiosk còn phát âm thanh chime báo hiệu và bật màn hình đếm ngược lớn. Máy và Thương hiệu đã hoàn thành nghĩa vụ chuẩn bị sẵn sàng vòi xịt cho khách, nên đơn `FORFEITED` được ghi nhận doanh thu nhưng **không trừ lượng nước hoa tồn kho** vì van chưa mở ạ.

#### Câu 18: Khi Nhân viên kho mở cánh cửa máy ra để thay chai nước hoa mới, làm sao hệ thống không báo động giả "Cửa máy bị cạy mở trái phép" và không có khách nào quét QR mua đúng lúc đang tháo ống dẫn?
- **Ý đồ Giảng viên:** Kiểm tra sự ăn khớp giữa thao tác thực địa (Field Operations) và phần mềm.
- **Câu trả lời mẫu:**
  > Dạ đó chính là vai trò của **Phiên nạp nước hoa (`RefillSession` — `FR-INV-29, 30`)**:
  > Trước khi tra chìa khóa mở cửa máy, nhân viên kho bắt buộc bấm *Open Refill Session* trên hệ thống. Backend khóa dòng `machines` (`FOR UPDATE`) kiểm tra không có khách nào đang giao dịch rồi mới tạo phiên `status = 'STARTED'`.
  > Khi tồn tại phiên `STARTED` này, 2 chốt khóa liên động tự động kích hoạt:
  > 1. Trên Kiosk và API tạo đơn, hàm `assertMachineAcceptsOrders` thấy `hasOpenRefillSession = true` sẽ tạm ngưng nhận đơn mới ngay lập tức.
  > 2. Ở tiến trình quét cảnh báo cảm biến `sweepDoorOpenAlerts`, điều kiện lọc loại trừ mọi máy đang ở `MAINTENANCE` **hoặc** đang có `refill_sessions.status = 'STARTED'`, nên nhân viên mở cửa thao tác 10–15 phút cũng không phát sinh cảnh báo giả `DOOR_OPEN` ạ.

#### Câu 19: Phân biệt sự khác nhau giữa việc Thương hiệu "Không làm gì khi hết hạn hợp đồng" và "Chủ động bấm Báo không gia hạn trước khi hết hạn"?
- **Ý đồ Giảng viên:** Kiểm tra nắm vững luồng vòng đời hợp đồng (`ADR-0014`).
- **Câu trả lời mẫu:**
  > Dạ hai nhánh kết thúc này rất khác nhau về quyền lợi tài chính của Thương hiệu:
  > - **Nhánh 1 — Im lặng để trôi qua `ends_at`:** Hợp đồng rơi vào trạng thái **Ân hạn (`GRACE`, mặc định 7 ngày)** và bị tính **phí lưu kho ân hạn hằng ngày = `5% × giá bán lẻ chai đầy × số chai trên slot`**. Nếu gia hạn muộn trong 7 ngày này thì phải đóng bù khoản phí ân hạn đó; nếu hết 7 ngày vẫn không gia hạn thì bị **Thanh lý (`LIQUIDATED`)** — toàn bộ chai nước hoa còn lại chuyển quyền sở hữu sang Nền tảng!
  > - **Nhánh 2 — Chủ động báo Không gia hạn (`Non-renewal`) trước `ends_at`:** Thương hiệu chọn trước cách nhận lại hàng (tự tới kho lấy `WAREHOUSE_PICKUP` hoặc gửi trả `SHIP_TO_BRAND`). Khi tới `ends_at`, hợp đồng **không bị đẩy vào `GRACE`, không bị phạt phí 5%/ngày**, và vẫn giữ bán cho Thương hiệu tới tận lúc Nhân viên kho tới tháo chai lập **Phiếu trả hàng (`BottleReturn`)** (hạn nhận lại hàng trong **14 ngày**).

#### Câu 20: Làm sao hệ thống chứng minh về mặt pháp lý rằng Thương hiệu đã thực sự đọc và đồng ý Hợp đồng khung cũng như Phụ lục giá của từng lần thuê slot?
- **Ý đồ Giảng viên:** Kiểm tra tính chặt chẽ thương mại B2B (Non-repudiation / Chống chối bỏ).
- **Câu trả lời mẫu:**
  > Dạ tụi em thiết kế cơ chế chống chối bỏ 3 lớp (`ADR-0013`):
  > 1. Bảng `agreement_versions` một khi đã công bố (`published_at IS NOT NULL`) thì bị Trigger `trg_agreement_versions_published_immutable` khóa cứng không cho sửa nội dung.
  > 2. Với mỗi phiên thanh toán `RentalCheckout`, hệ thống dựng văn bản Phụ lục (`ANNEX`) từ ảnh chụp giá của đúng các slot trong giỏ, tính mã băm mật mã **`SHA-256` (`content_hash`)** của đúng chuỗi văn bản người dùng nhìn thấy trên màn hình.
  > 3. Khi Brand Admin tick đồng ý, hệ thống ghi vào bảng `agreement_acceptances` gồm: `accepted_by`, `accepted_at`, `ip_address`, `user_agent`, và `content_hash`. Bảng này được gắn Trigger **Append-Only** và `REVOKE UPDATE, DELETE, TRUNCATE` y hệt bảng `audit_logs`, nên không một ai có thể sửa hay xóa bằng chứng đã ký ạ.

---

### NHÓM F — Kiểm Thử, Xử Lý Sự Cố & Mở Rộng Hệ Thống (Scalability)

#### Câu 21: Nếu không có mạch ESP32 thật mang lên phòng bảo vệ hoặc muốn kiểm thử chịu tải 50 máy chạy cùng lúc thì nhóm test bằng cách nào?
- **Ý đồ Giảng viên:** Kiểm tra năng lực kiểm thử tự động và công cụ giả lập (Simulation & Testing).
- **Câu trả lời mẫu:**
  > Dạ tụi em xây dựng sẵn bộ công cụ giả lập đầy đủ giao thức thật trong thư mục `scripts/`:
  > - `npm run sim` (`scripts/device-simulator.ts`): giả lập một mạch ESP32 thật kết nối vào Mosquitto Broker, gửi `heartbeat` mỗi 30s, tự kiểm tra chữ ký `Ed25519` thật khi nhận lệnh `command`, trả `ACK` sáng đèn, và kết hợp với `npm run sim:press <slot>` để giả lập hành động khách bấm nút vật lý trên thân máy.
  > - `npm run sim:many`: giả lập đồng thời **50 máy (`SIM-001` đến `SIM-050`)** gửi dữ liệu về hệ thống để kiểm thử tải.
  > - `npm run pay:mock -- <paymentRef>`: giả lập cổng thanh toán bắn webhook ký chuẩn xác khi demo offline không cần chuyển tiền ngân hàng thật.
  > - Ngoài ra bộ test tự động gồm đầy đủ 4 tầng: `test:unit`, `test:integration` (chạy trên container Postgres RAM `db-test` cổng 5433), `test:contract` (đối chiếu OpenAPI & MQTT schema) và `test:web` / `test:e2e`.

#### Câu 22: Giả sử sau này hệ thống mở rộng lên 1.000 máy và chạy 3 instance Backend API song song (Horizontal Scaling) sau Load Balancer, các Background Jobs trong `scheduler.ts` chạy ở cả 3 instance có bị xung đột xử lý trùng một đơn hàng không?
- **Ý đồ Giảng viên:** Câu hỏi nâng cao cực hay để đánh giá tư duy Senior/Production-ready!
- **Câu trả lời mẫu:**
  > Dạ thưa thầy/cô, ngay trong thiết kế hiện tại của tụi em, các câu lệnh cập nhật trạng thái trong Job đều đã được viết theo kiểu **Idempotent Conditional Update + Database Unique Constraints + Row-Level Locking (`FOR UPDATE`)**. Ví dụ trong `DspService.armQueuedOrders()`, nếu 2 instance cùng nhặt 1 đơn `PAID` để tạo lệnh xịt, Unique Index `uq_order_active_command` và `uq_machine_active_customer_command` sẽ cho đúng 1 instance thắng, còn instance kia bắt mã lỗi `23505 (UNIQUE_VIOLATION)` và tự `continue` bỏ qua an toàn (dòng 188 `dsp.service.ts`).
  > Tuy nhiên, khi scale lên 1.000 máy với nhiều instance API, để tránh lãng phí tài nguyên các instance cùng quét bảng mỗi giây, hướng nâng cấp chuẩn tiếp theo là tụi em tách `entrypoints/scheduler.ts` ra chạy trên **1 tiến trình Worker chuyên biệt duy nhất** (hoặc dùng khóa phân tán Redis Leader Election / `FOR UPDATE SKIP LOCKED` của PostgreSQL — hạ tầng Redis 7 đã có sẵn trong `docker-compose.yml` của dự án) ạ!

#### Câu 23: Nếu chai nước hoa của Thương hiệu đang lưu trong kho của Nền tảng (chưa lắp lên máy nào cả) mà bị nhân viên kho làm rơi vỡ, hệ thống biết áp dụng gói bảo hiểm của hóa đơn nào để tính tiền bồi thường?
- **Ý đồ Giảng viên:** Kiểm tra một góc khuất nghiệp vụ rất dễ bị bí nếu không đọc kỹ `schema.sql` dòng 991!
- **Câu trả lời mẫu:**
  > Dạ câu hỏi này tụi em đã xử lý rất rõ trong `CompensationService` và `schema.sql`:
  > - Nếu chai bị hỏng khi **đang lắp trên một slot**, hệ thống áp dụng đúng gói bảo quản (`StoragePlan`) của hóa đơn đang giữ slot đó.
  > - Nếu chai bị hỏng khi **đang nằm trong kho (`IN_STOCK`)** chưa gắn cố định vào slot nào, hệ thống tự động tìm tất cả các hóa đơn đang còn hiệu lực của thương hiệu đó và **chọn hóa đơn có tỷ lệ bồi thường (`coverage_percent`) cao nhất** còn hạn mức khả dụng để tính tiền bồi thường có lợi nhất cho thương hiệu, với công thức `min(coverage_percent × full_bottle_retail_price, coverage_cap - đã_bồi_thường_trên_hóa_đơn_đó)`. Đồng thời index `uq_compensation_bottle` đảm bảo mỗi chai hỏng chỉ được bồi thường đúng 1 lần duy nhất ạ.

#### Câu 24: Tại sao Kỹ thuật viên sửa máy xong (`IN_PROGRESS`), hệ thống không cho chuyển máy về chế độ bán bình thường (`NORMAL`) ngay mà bắt đi qua bước `POST_TEST`?
- **Ý đồ Giảng viên:** Kiểm tra quy trình kiểm soát chất lượng an toàn vận hành (Safety Interlock).
- **Câu trả lời mẫu:**
  > Dạ vì sửa phần cứng vòi xịt hoặc nguồn điện xong mà chưa xịt thử nghiệm thực tế thì rất dễ xảy ra lỗi kẹt van hoặc xịt sai liều cho vị khách đầu tiên vừa mở máy lại.
  > Vì vậy tụi em thiết kế **Cổng an toàn sau bảo trì (`Post-Maintenance Safety Gate`)**: Kỹ thuật viên đang ở chế độ `MAINTENANCE` vẫn được phép bắn **Lượt xịt chẩn đoán (`Diagnostic spray`)** để kiểm tra vòi, sau đó phải nộp *Post-Maintenance Checklist*. Nếu kết quả là `FAIL`, phiếu tự lùi về `IN_PROGRESS` bắt sửa tiếp; chỉ khi mọi phiếu bảo trì trên máy đều đạt `POST_TEST = PASS` thì API đổi chế độ máy `PUT /machines/{id}/mode` mới mở khóa cho phép đưa máy trở lại `NORMAL` ạ.

#### Câu 25: Điểm khác biệt cốt lõi nhất làm nên giá trị của đồ án nhóm em so với một website bán nước hoa hay máy bán nước ngọt tự động thông thường là gì?
- **Ý đồ Giảng viên:** Câu hỏi chốt hạ để bạn tự tổng kết điểm sáng của đồ án.
- **Câu trả lời mẫu:**
  > Dạ có **4 điểm khác biệt cốt lõi** tạo nên chiều sâu của ScentStation:
  > 1. **Mô hình Multi-Brand trên cùng một thiết bị vật lý:** Một máy không thuộc riêng ai mà chia sẻ theo từng ngăn và từng giai đoạn thời gian, đòi hỏi cơ chế cô lập dữ liệu theo cả **Không gian (`slot_id`) lẫn Thời gian (`starts_at..ends_at`)** kèm phân tách rạch ròi chủ sở hữu doanh thu (`BRAND` vs `PLATFORM` sau thanh lý).
  > 2. **Chuỗi an toàn IoT – Tài chính khép kín:** Kết hợp Outbox Pattern, chữ ký số bất đối xứng `Ed25519` xuống tận vi điều khiển ESP32, nút bấm vật lý có đèn chờ 60s và ngắt cứng phần cứng 3,5s — đảm bảo tuyệt đối tiền khách trả và nhát xịt cơ khí khớp nhau 1-1.
  > 3. **Quy trình thương mại B2B thực chiến:** Có đầy đủ Hợp đồng khung & Phụ lục điện tử băm `SHA-256` chống chối bỏ, kiểm duyệt chứng từ chính hãng trước khi cho lắp chai, bảo hiểm đền bù chai vỡ, trích xuất bằng chứng camera băm `SHA-256`, và luồng hoàn tiền sự cố mã hóa tự hủy `AES-256-GCM`.
  > 4. **Độ tin cậy cấp độ Production ngay từ tầng CSDL:** 7 lớp ràng buộc cứng dưới PostgreSQL 16 giúp dữ liệu tài chính không thể sai lệch ngay cả khi xảy ra tranh chấp đồng thời ạ.

---

## PHẦN 5: KỊCH BẢN DEMO 10 PHÚT & BÍ QUYẾT GHI ĐIỂM TRƯỚC HỘI ĐỒNG

### 5.1. Kịch bản Demo Mượt Nhất (Kể một câu chuyện xuyên suốt trong 8–10 phút)

Thay vì bấm rời rạc từng menu ("đây là trang sản phẩm, đây là trang user..."), hãy dẫn Hội đồng đi theo **1 câu chuyện kinh doanh liền mạch 4 cảnh**:

1. **Cảnh 1 — Thương hiệu lên sàn & Thuê Slot (2,5 phút):**
   - Đăng nhập `Brand Admin` trên cổng `5173` → chỉ nhanh Dashboard & Hồ sơ pháp nhân → vào `/rentals/available` chọn thuê 1 slot trên máy `M001` (nhấn mạnh: giữ chỗ độc quyền 15 phút bằng GiST Exclusion Constraint) → tick ký **Phụ lục hợp đồng điện tử** → thanh toán QR → vào `/my-slots` gán sản phẩm mùi hương cho slot.
2. **Cảnh 2 — Chuỗi cung ứng Kho, Duyệt chính hãng & Nạp chai an toàn (2,5 phút):**
   - Brand Admin khai báo gửi hàng + ảnh đóng gói → chuyển sang tab `Inventory Staff` bấm **Receive & Audit** (chỉ cho thầy/cô thấy hệ thống tự sinh mã từng chai `<SKU>-<Batch>-001`) → chuyển sang `Super Admin` bấm **Approve Authenticity** (nhấn mạnh: chưa duyệt chính hãng là kho bị chặn không lắp được lên máy!).
   - `Inventory Staff` bấm **Open Refill Session** (chỉ sang màn hình Kiosk bên cạnh đã tự động ngưng nhận khách để bảo vệ an toàn!) → chọn chai vừa duyệt lắp vào slot → **Close Refill Session** → hợp đồng tự động chuyển từ `DRAFT` sang **`ACTIVE`** và xuất hiện ngay trên băng chuyền Kiosk!
3. **Cảnh 3 — Khách hàng trải nghiệm Kiosk & Bấm nút vật lý IoT (3 phút):**
   - Mở Kiosk `http://localhost:5174/?serial=M001` song song với mạch ESP32 thật (hoặc terminal `npm run sim`).
   - Chạm màn chờ → lướt băng chuyền `CatalogRail` → mở chi tiết xem 3 tầng hương & quy tắc 60s → bấm **Pay** hiện VietQR đếm ngược 300s.
   - Quét thanh toán (hoặc chạy `npm run pay:mock`) → chỉ cho Hội đồng thấy: **đèn LED nút vật lý trên máy sáng lên**, Kiosk đổi nền tối phát âm báo mời bấm nút trong 60s → **bấm nút vật lý** → van xịt chạy, Kiosk hiện *"Cảm ơn bạn!"*, quay sang Admin chỉ lượng ml nước hoa vừa tự trừ đúng `0.12 ml`!
4. **Cảnh 4 — Xử lý Sự cố & Hoàn tiền Bảo mật PII (2 phút):**
   - Demo nhanh 1 đơn gặp sự cố (hoặc mở sẵn 1 đơn `FAILED` / QR sự cố) → mở trang công khai `/claim?o=...&t=...` gửi yêu cầu hoàn tiền → sang tài khoản `Operations Staff` bấm `Take over` → bấm **View receiving account** (bắt nhập lại mật khẩu `X-Reauth-Token` 5 phút mới giải mã được STK!) → ghi nhận mã chuyển khoản → mở `Audit Logs` của `Super Admin` cho Hội đồng thấy vết kiểm toán bất biến và cột `account_ciphertext` dưới DB đã tự xóa về `NULL`!

---

### 5.2. Checklist Chuẩn bị Trước Giờ Vào Phòng Bảo Vệ

- [ ] Chạy sẵn Docker (`Postgres`, `Redis`, `Mosquitto`, `Adminer`) và kiểm tra `docker compose ps` xanh toàn bộ trước 30 phút.
- [ ] Chuẩn bị sẵn **4 trình duyệt / Profile riêng biệt** (hoặc 4 cửa sổ ẩn danh đặt tên rõ) đăng nhập sẵn 4 vai trò: `Super Admin`, `Brand Admin`, `Operations Staff`, `Inventory Staff` để chuyển cảnh trong 1 giây, không tốn thời gian đăng xuất/đăng nhập lại trước mặt thầy cô!
- [ ] Mở sẵn 1 tab **Adminer (`http://localhost:8080`)** vào bảng `orders`, `dispense_commands`, `refund_claims`, `audit_logs` — khi thầy cô hỏi *"Dưới DB lưu thế nào?"*, bật sang chỉ thẳng dòng dữ liệu thật (`account_ciphertext = NULL` sau khi đóng phiếu, `signature` Ed25519 trên lệnh xịt...) → **Điểm thuyết phục tăng gấp đôi!**
- [ ] Có phương án dự phòng Offline: nếu mạng WiFi hội trường chập chờn làm PayOS hoặc mạch ESP32 khó kết nối WiFi ngoài, dùng ngay điện thoại phát Hotspot cố định tên/mật khẩu đã nạp sẵn cho ESP32, và thủ sẵn lệnh `npm run sim` + `npm run pay:mock` để không bao giờ bị đứng hình khi demo.

---
*Chúc bạn bình tĩnh, tự tin làm chủ kiến trúc và bảo vệ Đồ án Tốt nghiệp đạt kết quả Xuất sắc nhất!* 🚀
