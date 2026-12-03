# ADR-0037 — Hoàn thiện hệ thống theo nhận xét Review 1

**Ngày:** 2026-11-30 · **Trạng thái:** đã duyệt (2026-11-30) · **Người quyết:** TV1

Gộp mọi thay đổi contract cần cho Review 1 vào một ADR. ADR này:

- Thay thế ADR-0027. Giữ thiết kế của ADR-0036 (nhánh `TV4-week12`) kèm các sửa đổi ở mục 1.
- Sửa ADR-0006, ADR-0013 (phí ân hạn, phụ lục), ADR-0014 (ân hạn, trả hàng), ADR-0018 (bồi thường).
- Thêm một ngoại lệ có giới hạn cho BR-012 (mục 7).

## Bối cảnh

Hội đồng Review 1 hỏi về sự cố chai, đền bù, dị ứng, phân bổ theo nhu cầu, hết hạn và phí lưu giữ. Nhóm
đã chốt cách xử lý ngày 27/11 và 30/11, đồng thời soạn hợp đồng khung v2.0. Một phần hợp đồng mô tả
những việc hệ thống chưa làm được. Các việc này **đổi lược đồ và API trong giai đoạn đóng băng code (từ
08/11)** nên cần duyệt trước khi viết code. Bản cam kết Review 2 ghi phạm vi không đổi, nên nhóm **phải
hỏi giảng viên trước** khi làm.

| Việc | Hiện trạng | Mục |
|---|---|---|
| 1, 3. Bảo trì định kỳ, phiếu quá hạn | Có ở nhánh `TV4-week12`, còn lỗi; FR-ALR-14 chưa có code | 1 |
| 2. Chặn máy về bán khi chưa qua checklist | FR-MNT-12 bị lách khi không có phiếu đang mở | 1.3 |
| 4. Ngưỡng và câu chữ viết cứng ở ALR | Sửa lỗi, không đổi contract, không cần ADR | — |
| 5. Thành phần dị ứng | Chỉ có câu cảnh báo chung | 2 |
| 6. Đình chỉ thương hiệu | Chỉ dừng bán; vẫn chi tiền và thanh lý hàng | 3 |
| 7. Phí ân hạn | 5% × giá chai × số chai mỗi ngày, cộng vào hóa đơn gia hạn | 4 |
| 8. Bù ngày thuê | Chưa có | 5 |
| 9. Gỡ máy giữa kỳ thuê | Chưa có; đổi slot chỉ trong cùng máy, trước khi lắp chai | 6 |
| 10. Hàng trả bị hỏng khi vận chuyển | Bàn giao rồi thì không ghi nhận hỏng được | 8 |
| 11. Bản đồ, mức quan tâm | Địa điểm chưa có tọa độ | 7 |
| 12. Hợp đồng v2.0 | Dữ liệu mẫu còn v1.0 | 9 |

**Không làm trong ADR này:** phân mức thiệt hại (Q5 tạm hoãn, bồi thường giữ một mức như FR-SLT-44);
kênh báo dị ứng cho khách; tạm ngừng bán riêng một sản phẩm; gắn lô hàng với slot (Q14).

## Phương án đã cân nhắc

1. **Bảo trì: bảng `maintenance_plans` với 4 loại việc (ADR-0027), hay cột trên `machines`
   (ADR-0036).** Chọn ADR-0036. Nhóm chốt một loại việc, chu kỳ 30 ngày, không tính theo lượt xịt, nên
   bảng kế hoạch là thừa.
2. **Phí ân hạn: tiếp tục cộng vào `slot_rentals.grace_fee_amount`, hay ghi sổ riêng.** Chọn sổ riêng.
   `SltQueries.addGraceFee` hiện sửa `grace_fee_amount` và `total_amount` của **hóa đơn đã thanh toán**,
   rồi sửa theo tổng của phiên. Cách này trái quy tắc ảnh chụp bất biến (`spec/contracts/README.md`,
   FR-SLT-33), và hóa đơn hiện số tiền khác số thương hiệu đã trả.
3. **Bù ngày: tự cộng, hay admin duyệt.** Nhóm chọn hệ thống tính, admin bấm đồng ý.
4. **Gỡ máy: tạo hóa đơn mới, hay chuyển `slot_id` của hóa đơn cũ.** Chọn chuyển `slot_id`, như đổi slot
   (FR-SLT-55). Cách này giữ nguyên số hóa đơn, ảnh chụp giá và hạn mức bồi thường còn lại. Đơn hàng có
   `slot_id` riêng nên lịch sử bán ở slot cũ không đổi.
5. **Mức quan tâm: theo máy và ẩn khi ít thương hiệu, hay theo slot chia ba mức.** Nhóm chọn theo slot.
   Cách này lộ nhiều hơn cách theo máy; xem rủi ro ở mục 7.

## Quyết định

### 1. Bảo trì định kỳ và checklist (việc 1, 2, 3)

**1.1. Nhánh `TV4-week12` phải sửa trước khi gộp:**

- `startTicket` gọi service MCH để yêu cầu bảo trì theo FR-MNT-05 (`NORMAL → DRAINING → MAINTENANCE`).
  Không ghi thẳng `MAINTENANCE`, để khách đã trả tiền được phục vụ nốt.
- Thêm `machines.maintenance_ticket_id uuid NULL` → `maintenance_tickets`: phiếu đã đưa máy từ `NORMAL`
  vào bảo trì. Máy đang `DRAINING` hoặc `MAINTENANCE` sẵn thì không gán. Bảo trì theo đường khác (nút
  đổi chế độ, ép bảo trì FR-MNT-17) gán về NULL, kể cả khi trước đó đang có phiếu. Về `NORMAL` cũng gán
  NULL.
- Checklist `PASS` chỉ tự đưa máy về `NORMAL` khi `maintenance_ticket_id` là chính phiếu đó và máy không
  còn phiếu nào chưa xong. Trường hợp khác, Operations Staff tự chuyển máy về `NORMAL`.
- MNT không ghi `machines`, `machine_status_histories`; gọi service MCH export (QT3). Ghi checklist
  `PASS` và tạo phiếu định kỳ phải nguyên tử, mỗi việc trong một transaction.
- Chống tạo trùng khi job chạy song song: khóa dòng máy rồi mới kiểm phiếu `PERIODIC_INSPECTION` chưa
  xong. Tính cả `WAITING_PART` và `RESOLVED` chưa `PASS`.
- Ngưỡng đọc từ `spec/constraints.md`, chuỗi đọc từ `packages/i18n` (cả `vi` và `en`).

**1.2. Mọi máy đều được kiểm mỗi 30 ngày.** Hợp đồng cam kết cho mọi máy, nhưng job của ADR-0036 bỏ
qua máy chưa gán nhân viên hoặc chưa có ngày hẹn. Sửa như sau:

- Migration và lúc tạo máy đặt `next_periodic_maintenance_at` = hiện tại + chu kỳ.
- Máy chưa gán nhân viên vẫn sinh phiếu (`assigned_to` NULL), và thông báo cho người có quyền bảo trì.
- Máy `DISABLED` bị bỏ qua.

**1.3. Chặn về `NORMAL` (FR-MNT-12).** Giữ điều kiện "không còn phiếu chưa xong". Thêm điều kiện: nếu
sau lần về `NORMAL` gần nhất máy đã vào `MAINTENANCE`, thì phải có phiếu của máy đó đạt `PASS` **sau lần
vào `MAINTENANCE` gần nhất**. Điều kiện này vẫn áp khi máy đi vòng qua `DISABLED`. Máy mới chỉ
`DRAINING` thì không cần. Không đạt thì trả `MACHINE_IN_MAINTENANCE`, như hiện tại.

**1.4. Checklist.** Giữ 4 bước đang có trên app nhân viên; web dùng đúng 4 bước đó và bắt tích đủ. Phiếu
định kỳ và phiếu sửa sự cố dùng chung. API giữ `checklistCompleted: true`, **không lưu kết quả từng
bước**. Minh chứng là ảnh và lịch sử xử lý của phiếu.

1. Nguồn điện và kết nối mạng ổn định.
2. Khoang máy khô ráo, cửa đóng kín.
3. Kiểm tra áp suất và xịt thử đạt chuẩn.
4. Vệ sinh đầu vòi xịt và khu vực xung quanh.

**1.5. Quá hạn (FR-ALR-14).**

- Phiếu bảo trì quá `due_at` mà chưa xong: gọi `raiseAlert` loại `MAINTENANCE_OVERDUE`, khóa chống trùng
  theo phiếu. Nhắc lại người phụ trách mỗi `MAINTENANCE_OVERDUE_REMIND_HOURS`. Phiếu đạt `PASS` hoặc
  đóng thì cảnh báo tự kết thúc.
- Thêm `alerts.escalated_at timestamptz NULL`. Cảnh báo ở `OPEN`, `ACKNOWLEDGED` hoặc `IN_PROGRESS` quá
  `ALERT_ESCALATE_AFTER_HOURS` tính từ `first_occurred_at` thì tăng một bậc mức độ và báo Platform Super
  Admin, **một lần** cho mỗi cảnh báo. Cảnh báo đã ở `CRITICAL` chỉ gửi thông báo.

### 2. Thành phần dị ứng (việc 5)

- `fragrance_products` thêm `allergen_codes text[] NOT NULL DEFAULT '{}'` và
  `other_allergens varchar(500) NULL`. Cả hai không bắt buộc. Cả hai rỗng nghĩa là **chưa khai**.
- `AllergenCode` là enum OpenAPI gồm 26 chất hương liệu phải ghi nhãn theo danh sách EU ban đầu. Không
  tạo bảng danh mục. API từ chối mã lạ hoặc mã trùng; chuỗi chỉ có khoảng trắng lưu thành NULL.

  ```text
  LINALOOL, LIMONENE, CITRONELLOL, GERANIOL, CITRAL, COUMARIN, EUGENOL, CINNAMAL, CINNAMYL_ALCOHOL,
  AMYL_CINNAMAL, AMYLCINNAMYL_ALCOHOL, HEXYL_CINNAMAL, ISOEUGENOL, HYDROXYCITRONELLAL, FARNESOL,
  ALPHA_ISOMETHYL_IONONE, BENZYL_ALCOHOL, BENZYL_BENZOATE, BENZYL_CINNAMATE, BENZYL_SALICYLATE,
  ANISE_ALCOHOL, EVERNIA_PRUNASTRI, EVERNIA_FURFURACEA, METHYL_2_OCTYNOATE,
  BUTYLPHENYL_METHYLPROPIONAL, HYDROXYISOHEXYL_3_CYCLOHEXENE_CARBOXALDEHYDE
  ```

  Nhóm giữ `BUTYLPHENYL_METHYLPROPIONAL` (Lilial) và
  `HYDROXYISOHEXYL_3_CYCLOHEXENE_CARBOXALDEHYDE` (Lyral) dù EU đã cấm: mục đích là để thương hiệu khai
  đúng nếu sản phẩm có chất này. Có tên trong danh sách không có nghĩa là chất đó được phép dùng.
- API sản phẩm đọc và ghi `allergenCodes`, `otherAllergens`; API danh mục kiosk trả hai trường này. Kiosk
  web và app kiosk Android hiện chúng dưới cảnh báo chung. Chưa khai thì hiện "Chưa có thông tin" /
  "No information available", không được hiểu là "không có chất dị ứng". Tên chất giữ tên quốc tế ở cả
  hai ngôn ngữ, lấy từ i18n.

### 3. Đình chỉ thương hiệu (việc 6)

"Đang bị giữ" nghĩa là `brands.status` khác `ACTIVE`. Thêm `brands.suspended_at timestamptz NULL`, ghi
lúc rời `ACTIVE`, xóa lúc về `ACTIVE`; đổi giữa `SUSPENDED` và `DISABLED` không làm mới mốc này. Thương
hiệu đã ở trạng thái khác `ACTIVE` lúc migration thì lấy thời điểm migration. Dừng bán giữ nguyên theo
FR-BND-04.

| Thao tác khi đang bị giữ | Xử lý |
|---|---|
| Chi trả doanh thu, bồi thường, hoàn tiền thuê (mục 6) | Từ chối `BRAND_SUSPENDED`. Kỳ chi trả vẫn chốt theo tháng |
| Lắp chai; bàn giao hàng trả | Từ chối `BRAND_SUSPENDED`. Vẫn tháo chai và ghi nhận hỏng được |
| Thanh lý hết ân hạn (FR-EXP-14); chuyển sở hữu hàng trả quá hạn (FR-EXP-28) | Job bỏ qua |
| Phí ân hạn (mục 4); hạn chọn khi gỡ máy (mục 6) | Không thu phí; hạn chọn tạm dừng |
| Nhận hàng vào kho; thời hạn thuê | Không đổi |

Khi về `ACTIVE`, **trong cùng transaction** với việc đổi trạng thái, các hạn sau được dời đúng bằng thời
gian bị giữ chồng lên từng hạn: `grace_ends_at` (tính từ mốc muộn hơn giữa `suspended_at` và lúc vào ân
hạn), `pickup_deadline` của phiếu trả hàng còn mở (so với `ready_at`), và `respond_by` ở mục 6 (so với
lúc báo gỡ). Nhờ đó hàng không bị thanh lý ngay khi gỡ đình chỉ. `SltService` và `ExpService` export hàm
dời hạn; nếu BND gọi trực tiếp tạo vòng phụ thuộc thì đăng ký handler như `checkout-payment.handler.ts`.
Các job và thao tác ở bảng trên khóa dòng `brands` rồi đọc lại trạng thái trong transaction, để không
lọt ca đình chỉ đúng lúc đang chi tiền hoặc thanh lý.

### 4. Phí ân hạn cố định mỗi ngày (việc 7)

**4.1. Mức phí.**

- `machine_slots.grace_fee_per_day numeric(19,4) NOT NULL DEFAULT 0`, không âm. Platform Super Admin đặt
  tự do, không có sàn hay trần, cùng chỗ với giá thuê: `PUT /slots/{id}/rent-price` nhận thêm
  `graceFeePerDay` (tùy chọn; bỏ trống thì giữ nguyên).
- `slot_rentals.grace_fee_per_day numeric(19,4) NULL` là ảnh chụp lúc tạo hóa đơn, kể cả hóa đơn gia
  hạn, và không sửa sau đó. Phụ lục ghi số tiền này thay cho tỷ lệ phần trăm. Đổi slot (FR-SLT-55 và
  mục 6) giữ mức đã chụp.

**4.2. Sổ phí.** SLT sở hữu bảng mới:

```sql
CREATE TABLE rental_grace_fees (
    id             uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    slot_rental_id uuid          NOT NULL,
    brand_id       uuid          NOT NULL,
    period_start   timestamptz   NOT NULL,
    amount         numeric(19,4) NOT NULL CHECK (amount >= 0),
    waived_at      timestamptz,
    waived_reason  varchar(30)   CHECK (waived_reason IN ('SUSPENDED', 'COMPENSATED', 'LIQUIDATED')),
    created_at     timestamptz   NOT NULL DEFAULT now(),
    CHECK ((waived_at IS NULL) = (waived_reason IS NULL)),
    UNIQUE (slot_rental_id, period_start),
    UNIQUE (id, brand_id),
    FOREIGN KEY (slot_rental_id, brand_id) REFERENCES slot_rentals (id, brand_id)
);
```

- Mỗi khoảng 24 giờ bắt đầu từ `ends_at` là một dòng: `period_start = ends_at + n × 24 giờ`. Ghi dòng khi
  khoảng đó bắt đầu, và chỉ khi `period_start < grace_ends_at`. Ân hạn 7 ngày có đúng 7 dòng.
- Job ghi bù các khoảng bị lỡ, trước khi chuyển hóa đơn sang `RENEWED` hoặc `LIQUIDATED`. Ghi bằng
  `ON CONFLICT DO NOTHING`. Ràng buộc UNIQUE thay cách chống trùng bằng `audit_logs`.
- Khoảng bắt đầu trong lúc thương hiệu bị giữ được ghi và miễn ngay với lý do `SUSPENDED`. Khi gỡ đình
  chỉ, làm theo đúng thứ tự trong một transaction: dời `grace_ends_at`, ghi và miễn mọi khoảng còn thiếu
  trong thời gian bị giữ, rồi mới xóa `suspended_at`. Làm sai thứ tự thì job ghi bù sẽ thu phí các
  khoảng này.
- Phí tính theo slot, không phụ thuộc số chai. Hóa đơn đã báo không gia hạn không vào `GRACE` nên không
  có phí.
- Gia hạn thành công thì ngừng phát sinh phí mới; phí đã phát sinh vẫn được trừ ở kỳ chi trả.

**4.3. Không thu ở hóa đơn gia hạn.** Bỏ `addGraceFee` và phần cộng phí trong `renew`.
`grace_fee_amount` của hóa đơn mới luôn bằng 0; cột và `chk_rental_total_amount` giữ lại cho dữ liệu cũ.

**4.4. Trừ vào kỳ chi trả.** REV sở hữu bảng phân bổ và là nơi duy nhất ghi bảng này:

```sql
CREATE TABLE brand_payout_grace_fees (
    payout_id           uuid          NOT NULL,
    rental_grace_fee_id uuid          NOT NULL,
    brand_id            uuid          NOT NULL,
    amount              numeric(19,4) NOT NULL CHECK (amount > 0),
    PRIMARY KEY (payout_id, rental_grace_fee_id),
    FOREIGN KEY (payout_id, brand_id) REFERENCES brand_payouts (id, brand_id),
    FOREIGN KEY (rental_grace_fee_id, brand_id) REFERENCES rental_grace_fees (id, brand_id)
);
```

- Thêm `UNIQUE (id, brand_id)` cho `brand_payouts` để làm FK ghép. `brand_payouts` thêm
  `grace_fee_amount numeric(19,4) NOT NULL DEFAULT 0`, với `0 ≤ grace_fee_amount ≤ amount`. Cột `amount`
  giữ nghĩa doanh thu trước khi trừ. **Số thực nhận = `amount − grace_fee_amount`.**
- Kỳ `DRAFT` chỉ tính số dự kiến, không phân bổ. Khi chốt tháng, trong cùng transaction: khóa các khoản
  phí của thương hiệu, lấy khoản có `period_start` trước cuối tháng đó (giờ Việt Nam), chưa miễn và chưa
  trừ hết, xếp cũ trước, rồi trừ tới khi hết doanh thu. Chốt lần lượt từ tháng cũ. Một khoản được chia
  cho nhiều kỳ.
- Phần thiếu tự chuyển sang kỳ sau vì khoản phí vẫn còn dư, kể cả khi tháng đó thương hiệu không có đơn
  và không có kỳ chi trả.
- Sau khi chốt tháng, kể cả với thương hiệu không có kỳ chi trả, phần còn dư trong phạm vi tháng đó của
  hóa đơn `LIQUIDATED` được miễn với lý do `LIQUIDATED`. REV gọi service SLT để ghi `waived_at`.
- Dư nợ của một khoản = `amount` − tổng đã phân bổ; khoản đã miễn có dư nợ bằng 0. Một khoản đã trừ một
  phần rồi mới miễn thì phần đã trừ vẫn là số đã thu.
- Kỳ có số thực nhận bằng 0 vẫn do Super Admin xác nhận `PAID`. Hệ thống tự điền
  `transfer_reference = 'NET_ZERO'`, không đòi tài khoản nhận tiền. Kỳ lớn hơn 0 giữ nguyên điều kiện cũ.
- Bảng kê tháng và màn kỳ chi trả hiện doanh thu, phí đã trừ, số thực nhận và phần còn thiếu. Bảng đối
  soát theo khoảng ngày: `graceFee` là phí phát sinh chưa miễn trong khoảng đó; `amountDue` giữ nghĩa
  trước khi trừ phí. Báo cáo doanh thu nền tảng chỉ cộng phí **đã trừ** (từ bảng phân bổ), không cộng phí
  mới phát sinh.

**4.5. Hóa đơn cũ.** Hợp đồng v1.0 vẫn áp dụng cho hóa đơn đã thanh toán theo v1.0 (hợp đồng v2.0,
Điều 23). Hệ thống chỉ có dữ liệu demo nên **nạp lại dữ liệu mẫu, không chạy song song hai cách tính**.
Hóa đơn có `grace_fee_per_day` NULL không phát sinh phí mới. Nếu có dữ liệu thật thì phải dừng triển khai
để lập kế hoạch chuyển đổi.

### 5. Bù ngày thuê (việc 8)

**5.1. Lần ngừng bán.** SLT sở hữu `machine_outages` và chỉ đọc lịch sử của MCH.

| Cột | Ghi chú |
|---|---|
| `id`, `machine_id`, `started_at`, `ended_at` | `ended_at` NULL khi máy còn ngừng; `UNIQUE (machine_id, started_at)`; `ended_at > started_at` |
| `status` | `PENDING`, `APPROVED`, `REJECTED` |
| `decided_by`, `decided_at`, `decision_note` | Bắt buộc có người và thời điểm khi đã quyết; từ chối phải có lý do |
| `created_at`, `updated_at` | |

- Máy ngừng bán khi kết nối khác `ONLINE` hoặc chế độ khác `NORMAL`, giống `salesStopReason`. Phiếu nạp
  đang mở và thương hiệu bị đình chỉ không tính. Hai nguyên nhân nối tiếp hoặc chồng nhau là **một** lần.
- Tách khỏi lần ngừng: đoạn máy ở `MAINTENANCE` trong lúc xử lý phiếu `PERIODIC_INSPECTION` (từ
  `started_at` tới `post_tested_at`). Máy mất kết nối đúng lúc đó vẫn bị tách. Không tính từ lúc báo gỡ
  máy (mục 6).
- Job tạo bản ghi khi lần ngừng dài **hơn** `OUTAGE_COMPENSATION_MIN_HOURS`, và cập nhật `ended_at` khi
  máy bán lại. Chỉ quyết định được khi đã có `ended_at`. Chỉ tính các lần bắt đầu sau khi triển khai.

**5.2. Duyệt.** Platform Super Admin xem máy, thời gian, nguyên nhân, từng hóa đơn và số ngày bù, rồi
bấm **Đồng ý** hoặc **Từ chối** kèm lý do (ví dụ lỗi do thương hiệu). Đồng ý cần xác thực lại. Mỗi quyết
định áp cho cả lần ngừng và chỉ thực hiện một lần. Bấm lần hai trả `OUTAGE_ALREADY_DECIDED`. Có AuditLog
và thông báo cho từng thương hiệu được bù.

- Hóa đơn được xét: giao của lần ngừng và kỳ `[starts_at, ends_at)` dài hơn
  `OUTAGE_COMPENSATION_MIN_HOURS`, và hóa đơn đang ở `ACTIVE`, `EXPIRING` hoặc `GRACE`. Hóa đơn đã
  `RENEWED` thì cộng vào hóa đơn kế tiếp còn hiệu lực trong chuỗi gia hạn. Hóa đơn `DRAFT`, đã kết thúc
  hoặc đã thanh lý không được bù.
- `số ngày = làm tròn lên(thời gian giao / 24 giờ)`.
- Job thanh lý (FR-EXP-14) bỏ qua hóa đơn có lần ngừng đang `PENDING` có thể bù cho nó. Phí vẫn ghi theo
  mục 4 tới `grace_ends_at` và được miễn sau nếu thuộc phần được bù. Khi bị từ chối, job xử lý tiếp như
  thường.
- Mỗi kết quả ghi vào `rental_extensions` (SLT sở hữu): `outage_id`, `slot_rental_id`, `brand_id`,
  `days`, `previous_ends_at`, `new_ends_at`, `created_at`. Có FK ghép theo thương hiệu,
  `UNIQUE (outage_id, slot_rental_id)`, `days > 0` và `new_ends_at > previous_ends_at`.

**5.3. Dời ngày hết hạn.** Khóa máy, rồi hóa đơn theo thứ tự UUID, làm trong một transaction:

1. Nếu chuỗi đã có hóa đơn gia hạn `DRAFT` và kỳ tạm của nó chồng với ngày hết hạn mới thì **dời hóa đơn
   gia hạn trước**, giữ nguyên độ dài, để không vi phạm `excl_slot_rental_overlap`.
2. `ends_at` mới = `ends_at` + số ngày × 24 giờ. `grace_ends_at` của hóa đơn `GRACE` cũng dời bằng số đó.
3. Tính lại trạng thái. Ngày hết hạn mới đã qua thì giữ `GRACE`. Chưa qua thì chuyển sang `EXPIRING` nếu
   còn trong `RENTAL_EXPIRING_DAYS`, ngược lại là `ACTIVE`, và xóa `grace_ends_at`.
4. Miễn các khoản phí có `period_start` trước ngày hết hạn mới, lý do `COMPENSATED`. Phần đã phân bổ vào
   kỳ đã chốt không sửa lùi; lịch sử bù ghi rõ phần đã thu này, và Super Admin hoàn ngoài hệ thống.

Nhắc hạn 7 và 3 ngày đang chống trùng theo ngày hết hạn, nên tự gửi lại theo ngày mới. Vì số ngày cộng
là bội số của 24 giờ, các `period_start` mới không trùng khoản đã miễn.

### 6. Gỡ máy giữa kỳ thuê (việc 9)

**6.1. Báo gỡ.** `POST /machines/{id}/decommission`, chỉ Platform Super Admin, có xác thực lại. Body:
`reason` (`MACHINE_REMOVED` hoặc `LOCATION_CLOSED`) và `note`. Đóng địa điểm nghĩa là gỡ từng máy ở đó.

- Body có thêm `approveOngoingOutage` (boolean), bắt buộc khi máy có lần ngừng ở mục 5 chưa kết thúc, và
  chỉ dùng trong trường hợp đó. Máy hỏng hẳn sẽ không bán lại, nên lần ngừng này không tự kết thúc. Trong
  cùng transaction, trước khi chụp số ngày còn lại: chốt `ended_at` bằng lúc báo gỡ, duyệt (`true`) hoặc
  từ chối (`false`, dùng `note` làm lý do), rồi cộng ngày bù theo mục 5 nếu duyệt. Màn báo gỡ hiện trước
  số ngày bù.
- `machines` thêm `decommissioned_at` và `decommission_reason`, cùng NULL hoặc cùng có giá trị. Máy đi
  qua `DRAINING` như FR-MNT-05 và không bao giờ về `NORMAL` nữa. Slot không còn cho thuê, gia hạn hay lắp
  chai; trả `MACHINE_DECOMMISSIONED`. Phiên bản này không cho hủy quyết định gỡ.
- Từ chối `MACHINE_BUSY` khi slot của máy còn phiên thuê chưa thanh toán (tối đa
  `RENTAL_CHECKOUT_HOLD_MIN`), còn phiếu nạp mở, hoặc có lần ngừng đã kết thúc nhưng chưa được duyệt
  hay từ chối. Các luồng tạo phiên thanh toán và mở phiếu nạp phải khóa dòng máy và kiểm
  `decommissioned_at`, để không lọt ca chạy đồng thời.
- Tạo một bản ghi `rental_relocations` cho mỗi hóa đơn `DRAFT` đã thanh toán, `ACTIVE`, `EXPIRING` hoặc
  `GRACE`. Hóa đơn gia hạn `DRAFT` đi cùng hóa đơn trước nó, không có bản ghi riêng. Hóa đơn `LIQUIDATED`
  theo luồng đóng hiện có. Hóa đơn đã báo không gia hạn vẫn được chọn.

**6.2. `rental_relocations`** (SLT sở hữu):

| Cột | Ghi chú |
|---|---|
| `id`, `slot_rental_id`, `brand_id`, `machine_id`, `from_slot_id` | FK ghép theo thương hiệu; tối đa một bản ghi đang xử lý cho mỗi hóa đơn (`PENDING`, hoặc `RELOCATED` chưa có `resumed_at`) |
| `status` | `PENDING`, `RELOCATED`, `REFUND_PENDING`, `REFUNDED` |
| `notified_at`, `respond_by` | `respond_by` = `notified_at` + `RELOCATION_RESPONSE_DAYS` |
| `remaining_days`, `remaining_value` | Chụp lúc báo gỡ, không sửa |
| `to_slot_id`, `return_method`, `shipping_address` | Theo lựa chọn |
| `decided_at`, `decided_by` | `decided_by` NULL khi hệ thống tự chuyển do quá hạn |
| `resumed_at` | Lúc kỳ thuê chạy tiếp ở slot mới |
| `refund_reference`, `refunded_by`, `refunded_at` | Cùng có giá trị khi và chỉ khi `REFUNDED` |

- `remaining_days` là số ngày từ lúc báo gỡ tới `ends_at`, làm tròn lên, không âm. Hóa đơn chưa bắt đầu
  tính cả gói; hóa đơn `GRACE` là 0. Nếu `RELOCATED` trước đó chưa có `resumed_at` thì dùng lại
  `remaining_days` của lần chuyển đó.
- `tổng ngày` = số ngày lịch của gói + tổng số ngày đã bù. Gói chưa bắt đầu tính từ ngày báo gỡ.
- `remaining_value` = `(rent_amount + storage_amount) × min(remaining_days, tổng ngày) / tổng ngày`, làm
  tròn nửa lên tới đồng, không vượt số đã trả. Hóa đơn gia hạn `DRAFT` đã trả được cộng toàn bộ
  `rent_amount + storage_amount`. Không hoàn phí ân hạn; phí còn dư vẫn trừ theo mục 4. Không tự bù trừ
  phí vào khoản hoàn này.
- Trong lúc `PENDING`, hóa đơn không đổi trạng thái theo thời gian, không nhắc hạn và không phát sinh
  phí từ lúc báo gỡ.

**6.3. Thương hiệu chọn** qua `POST /rental-relocations/{id}/choose` trước `respond_by`:

- **Chuyển slot** (`RELOCATE`): slot trống ở **máy khác** đang hoạt động, giá thuê niêm yết bằng
  `monthly_rent_price` đã chụp. Khóa hai máy rồi hai slot theo thứ tự UUID, kiểm lại như đổi slot; slot
  vừa bị người khác lấy trả `SLOT_OCCUPIED`. Chuyển `slot_id` của hóa đơn và hóa đơn gia hạn (nếu có).
  Không tính là lượt đổi slot của FR-SLT-55. Hóa đơn `GRACE` không được chọn cách này.
  - Hóa đơn chưa bắt đầu: giữ `DRAFT`. Hạn chờ lắp chai tính lại từ lúc chọn, thay cho `paid_at`; kỳ tạm
    cũng được tính lại.
  - Hóa đơn đã bắt đầu: kỳ thuê chạy tiếp lúc lắp chai đầu tiên ở slot mới, hoặc sau
    `RENTAL_MAX_STOCKING_DAYS` nếu chưa lắp. Kỳ tạm đặt `ends_at` = lúc chọn + thời gian chờ tối đa +
    `remaining_days`. Khi chạy tiếp, ghi `resumed_at` và đặt `ends_at = resumed_at + remaining_days`; trong
    lúc chờ chưa tính thời hạn và chưa nhắc hạn. Kỳ tạm của hóa đơn gia hạn được dời theo ở cả hai bước.
  - Kho tháo chai cũ theo quy trình hiện có. Chai còn dùng được quay về kho và lắp lại được (Q14).
  - Màn chi tiết và phụ lục của phiên gốc vẫn hiện slot lúc ký. Khi có lần chuyển, lấy `from_slot_id` của
    lần đầu, trừ khi trước đó đã đổi slot theo FR-SLT-55 thì lấy `swapped_from_slot_id`.
- **Hoàn tiền** (`REFUND`): thương hiệu chọn cách nhận lại hàng. Hóa đơn và hóa đơn gia hạn chuyển sang
  `TERMINATED` kèm lý do, bản ghi sang `REFUND_PENDING`. Giá trị 0 thì chuyển thẳng sang `REFUNDED` với
  mã `NET_ZERO`, người thực hiện là Super Admin đã báo gỡ.
- Không còn slot phù hợp thì chỉ hiện lựa chọn hoàn tiền. Quá `respond_by` thì job tự chọn `REFUND`, nhận
  tại kho. Trả lời sau khi đã quyết trả `RELOCATION_ALREADY_DECIDED`. Job và thao tác chọn cùng khóa bản
  ghi, nên chỉ một bên thắng.

**6.4. Hoàn tiền và trả hàng.** Super Admin chuyển khoản ngoài hệ thống rồi ghi mã giao dịch
(`POST /rental-relocations/{id}/refund`, có xác thực lại). Áp dụng cùng điều kiện xác minh pháp nhân và
tài khoản như FR-SLT-53, trừ khi giá trị bằng 0. Phiếu trả hàng (FR-EXP-26) nhận thêm hóa đơn
`TERMINATED` có bản ghi `REFUND_PENDING` hoặc `REFUNDED`; hóa đơn giữ `TERMINATED`, không chuyển `CLOSED`.
Nếu gửi hàng thì **nền tảng chịu phí**, khác FR-EXP-23, vì nền tảng là bên gỡ máy.

### 7. Bản đồ và mức quan tâm (việc 11)

- `locations` thêm `latitude numeric(9,6)` và `longitude numeric(9,6)`: cùng NULL hoặc cùng có giá trị, vĩ
  độ trong [−90, 90], kinh độ trong [−180, 180]. Super Admin nhập ở form địa điểm.
- `GET /slots/available` trả thêm tọa độ và `interestLevel`: `LOW`, `MEDIUM`, `HIGH` hoặc NULL. Không thêm
  endpoint mới. Không trả số đơn, hạng, mốc chia, sản phẩm hay thương hiệu. Không cho lọc hoặc sắp xếp
  theo số đơn hay mức.
- **Số đơn của slot** = mọi đơn từ trước tới nay theo `orders.slot_id` và cùng tập với doanh thu:
  `DISPENSED`, `FORFEITED`, có `paid_at`. Tính cả đơn của hàng đã thanh lý.
- **Chia mức:** xếp tăng dần mọi slot đang có giá niêm yết, khác `DISABLED`, không thuộc máy đã gỡ và có ít
  nhất một đơn, gồm cả slot đang thuê. Với `N` slot, mốc 1 là giá trị ở vị trí `⌈N/3⌉` và mốc 2 ở
  `⌈2N/3⌉` (đếm từ 1). Số đơn ≤ mốc 1 là `LOW`; ≤ mốc 2 là `MEDIUM`; còn lại là `HIGH`. Các slot bằng số
  đơn luôn cùng mức. Slot chưa có đơn, hoặc `N < INTEREST_MIN_RANKED_SLOTS`, trả NULL và hiện "Chưa có dữ
  liệu".
- Web dùng Leaflet và OpenStreetMap, có ghi nguồn bản đồ. Danh sách slot hiện có vẫn dùng được khi bản đồ
  không tải được hoặc địa điểm chưa có tọa độ.

**Ngoại lệ của BR-012, FR-BND-08, FR-SLT-19 và FR-RPT-11.** Chỉ cho phép hiện mức của **slot còn trống**,
theo ba mức, như trên. Mọi màn hình, API và báo cáo khác giữ nguyên luật cũ. Slot của bên khác không có
mức.

**Rủi ro còn lại mà người duyệt phải chấp nhận:** nếu slot mới có một bên từng thuê, người xem có thể
đoán được bên đó bán chạy hay không. Người từng thấy thương hiệu đó ở máy, hoặc chính người thuê cũ,
càng dễ đoán. Chia ba mức làm giảm chứ không loại bỏ rủi ro. Nếu TV1 không chấp nhận, cách thay thế là
chỉ hiện mức khi slot có đơn từ ít nhất hai thương hiệu.

Chỉ bật tính năng sau khi phát hành hợp đồng v2.0, vì Điều 19 khoản 3 mới có sự đồng ý của thương hiệu.
Dữ liệu demo được nạp lại với mọi thương hiệu đã đồng ý v2.0. Nếu chạy với dữ liệu thật, chỉ tính đơn
phát sinh sau khi thương hiệu đồng ý v2.0 hoặc phiên bản mới hơn vẫn giữ điều khoản này.

### 8. Hàng trả bị hỏng khi vận chuyển (việc 10)

Chỉ áp dụng cho phiếu `SHIP_TO_BRAND`. Hàng nhận tại kho được kiểm ngay lúc bàn giao.

- `bottle_returns` thêm `packing_photos jsonb NOT NULL DEFAULT '[]'`, là mảng khóa ảnh trong
  `MEDIA_STORAGE`. Ảnh dùng chung cách kiểm, nén và giới hạn với ảnh gửi hàng (`SHIPMENT_PHOTO_*`). Phải có
  ít nhất một ảnh trước khi bàn giao, nếu không trả `RETURN_PACKING_PHOTO_REQUIRED`; sau bàn giao thì không
  sửa ảnh. Thương hiệu chỉ xem được ảnh của phiếu mình.
- Thêm `received_at` và `received_by`. Brand Admin xác nhận đã nhận. Quá `RETURN_AUTO_RECEIVE_DAYS` kể từ
  `handed_over_at` mà chưa xác nhận thì job ghi `received_at` bằng đúng mốc đó, `received_by` NULL. Nếu
  hàng chưa tới, thương hiệu báo Platform Super Admin trước hạn; thất lạc khi vận chuyển xử lý ngoài luồng
  này. Phiếu đã bàn giao trước khi triển khai không áp dụng luồng này.
- EXP sở hữu `bottle_return_damage_reports`: `id`, `bottle_return_id`, `bottle_id` (UNIQUE), `brand_id`,
  `description`, `evidence_url`, `status` (`PENDING`, `APPROVED`, `REJECTED`), `decided_by`, `decided_at`,
  `decision_note`, `created_by`, `created_at`. Có FK ghép để chai, phiếu và báo cáo cùng thương hiệu, và
  ràng buộc để có người quyết khi đã quyết. Mỗi chai chỉ báo một lần.
- Chỉ nhận báo cáo sau `received_at` và tối đa `RETURN_DAMAGE_REPORT_HOURS` giờ sau đó. Quá hạn trả
  `RETURN_DAMAGE_WINDOW_CLOSED`. Chai không thuộc phiếu của thương hiệu bị từ chối theo FR-AUTH-08.
- `evidence_url` phải là `https`, dài tối đa 2048 ký tự và không chứa thông tin đăng nhập. Máy chủ
  **không tải link** (tránh SSRF). Web mở link bằng `rel="noopener noreferrer"`. Thương hiệu phải giữ link
  xem được tới khi xử lý xong; đó cũng là lý do bắt buộc có ảnh đóng gói của kho.
- Platform Super Admin duyệt hoặc từ chối kèm lý do, có xác thực lại; người bàn giao không được tự duyệt.
  Quyết định lần hai trả `RETURN_DAMAGE_ALREADY_DECIDED`.
- Duyệt thì trong cùng transaction, EXP gọi service INV để ghi chai hỏng, cho phép chai đã bàn giao **chỉ
  trong luồng này**. Sau đó INV gọi luồng bồi thường hiện có (gói của hóa đơn trên phiếu, hạn mức còn
  lại, mỗi chai một lần). Nếu không có khoản đền vì hết hạn mức hoặc chai đã hết hạn, báo cáo vẫn
  `APPROVED` và hiện lý do.
- FR-SLT-44 mở rộng phạm vi bồi thường tới lúc vận chuyển trả hàng. Duyệt báo cáo được phép khi thương
  hiệu đang bị giữ, nhưng chưa được chi khoản bồi thường (mục 3).

### 9. Hợp đồng khung v2.0 (việc 12)

Không đổi lược đồ. Dữ liệu mẫu chuyển từ v1.0 sang v2.0, chỉ lấy phần điều khoản, không lấy ghi chú của
nhóm hay đoạn chờ duyệt. Phát hành **sau khi mục 1–8 đã xong**. Luồng bắt đồng ý phiên bản hiện hành
(FR-SLT-49) giữ nguyên. Điều 15.1 tạm ghi "điều kiện thông thường"; phần nhiệt độ xét ở Review 2.

## Thay đổi contract

**Ngưỡng (`spec/constraints.md`).** Bỏ `GRACE_FEE_RATE_DEFAULT`. Thêm:

| Hằng | Giá trị | Nguồn |
|---|---|---|
| `PERIODIC_MAINTENANCE_DEFAULT_DAYS` | 30 | Nhóm chốt |
| `PERIODIC_MAINTENANCE_REMIND_DAYS` | 3 | ADR-0036 |
| `MAINTENANCE_OVERDUE_REMIND_HOURS` | 24 | Đề xuất |
| `ALERT_ESCALATE_AFTER_HOURS` | 24 | Đề xuất |
| `OUTAGE_COMPENSATION_MIN_HOURS` | 24 | Nhóm chốt |
| `RELOCATION_RESPONSE_DAYS` | 7 | Nhóm chốt |
| `RETURN_DAMAGE_REPORT_HOURS` | 48 | Đề xuất, đã ghi trong bản nháp hợp đồng |
| `RETURN_AUTO_RECEIVE_DAYS` | 7 | Đề xuất |
| `INTEREST_MIN_RANKED_SLOTS` | 3 | Đề xuất |

**Mã lỗi (`spec/errors.md`), đều là 409:** `BRAND_SUSPENDED`, `OUTAGE_ALREADY_DECIDED`,
`MACHINE_DECOMMISSIONED`, `RELOCATION_ALREADY_DECIDED`, `RETURN_PACKING_PHOTO_REQUIRED`,
`RETURN_DAMAGE_WINDOW_CLOSED`, `RETURN_DAMAGE_ALREADY_DECIDED`.

**Lược đồ (`schema.sql`, `erd.md`; `data-dictionary.md` sinh lại):**

| Bảng | Thay đổi | Module |
|---|---|---|
| `machines` | Các cột của ADR-0036; `maintenance_ticket_id`, `decommissioned_at`, `decommission_reason` | MCH |
| `machine_slots`, `locations` | `grace_fee_per_day`; `latitude`, `longitude` | MCH |
| `alerts`, `brands`, `fragrance_products` | `escalated_at`; `suspended_at`; `allergen_codes`, `other_allergens` | ALR, BND, PRD |
| `slot_rentals` | `grace_fee_per_day` | SLT |
| `rental_grace_fees`, `machine_outages`, `rental_extensions`, `rental_relocations` | Bảng mới | SLT |
| `brand_payouts`, `brand_payout_grace_fees` | `grace_fee_amount` và `UNIQUE (id, brand_id)`; bảng mới | REV |
| `bottle_returns`, `bottle_return_damage_reports` | `packing_photos`, `received_at`, `received_by`; bảng mới | EXP |

FK ghép dùng `UNIQUE (id, brand_id)` đã có ở `slot_rentals`, `bottles` và `bottle_returns`; chỉ
`brand_payouts` phải thêm. Các trạng thái mới dùng enum PostgreSQL mới, theo quy ước hiện có. Đặt index cho job quét và
danh sách chờ duyệt. `spec/contracts/README.md` thêm `slot_rentals.grace_fee_per_day` vào danh sách ảnh
chụp bất biến. `spec/PROJECT.md` thêm chủ sở hữu các bảng mới.

**API (`openapi.yaml`):**

| API | Thay đổi | Ai dùng |
|---|---|---|
| API bảo trì của ADR-0036 | Sửa hành vi theo mục 1 | Theo quyền hiện có |
| Sản phẩm, danh mục kiosk, địa điểm, slot trống, hóa đơn, kỳ chi trả, đối soát, phiếu trả hàng | Thêm trường theo các mục trên | Theo quyền hiện có |
| `PUT /slots/{id}/rent-price` | Thêm `graceFeePerDay` | Platform Super Admin |
| `GET /machine-outages`, `GET /machine-outages/{id}` | Danh sách; chi tiết kèm bản xem trước | Platform Super Admin |
| `POST /machine-outages/{id}/approve`, `/reject` | Đồng ý; từ chối | Platform Super Admin |
| `POST /machines/{id}/decommission` | Báo gỡ máy | Platform Super Admin |
| `GET /rental-relocations`, `GET /rental-relocations/{id}` | Danh sách; chi tiết kèm slot chọn được | Super Admin; Brand Admin chỉ thấy của mình |
| `POST /rental-relocations/{id}/choose` | Chọn chuyển slot hoặc hoàn tiền | Brand Admin của hóa đơn |
| `POST /rental-relocations/{id}/refund` | Ghi mã hoàn tiền | Platform Super Admin |
| `POST /bottle-returns/{id}/packing-photos` | Tải ảnh đóng gói | Inventory Staff |
| `POST /bottle-returns/{id}/receive` | Xác nhận đã nhận | Brand Admin |
| `GET`, `POST /bottle-returns/{id}/damage-reports` | Xem; báo hỏng | Super Admin và Brand Admin xem; Brand Admin tạo |
| `POST /bottle-return-damage-reports/{id}/approve`, `/reject` | Duyệt; từ chối | Platform Super Admin |

Mọi API theo hóa đơn, phiếu trả hàng hoặc khoản tiền lọc theo thương hiệu ở máy chủ. MQTT và firmware
**không đổi**. Sau khi sửa contract, chạy `npm run contracts:generate` và `make test-contract`.

## Đặc tả

| FR | Thay đổi |
|---|---|
| FR-MNT-05, 11, 12; FR-ALR-14; FR-MCH-03 | Bổ sung tiêu chí theo mục 1 và 7 |
| FR-PRD-01, 02, 05 | Khai dị ứng; giá bán lẻ chỉ dùng tính bồi thường |
| FR-BND-03, 08; FR-RPT-11; FR-SLT-19; BR-012 | Giữ tiền và hàng (mục 3); ngoại lệ có giới hạn (mục 7) |
| FR-EXP-10, 11, 12; FR-SLT-32, 33, 36, 50; FR-SLT-52, 53 | Phí cố định, không cộng vào gia hạn, trừ vào kỳ chi trả |
| FR-EXP-14, 26, 27, 28; FR-SLT-12, 24, 42, 44 | Tạm giữ, bù ngày, gỡ máy và hàng hỏng khi vận chuyển |
| **FR-MNT-18, FR-MNT-19** (mới) | Lịch kiểm tra định kỳ cho mọi máy; phiếu và nhắc hạn |
| **FR-PRD-07** (mới) | Kiosk hiện thành phần dị ứng hoặc "Chưa có thông tin" |
| **FR-BND-11** (mới) | Giữ tiền, giữ hàng; dời hạn khi gỡ đình chỉ |
| **FR-REV-08** (mới) | Phân bổ phí ân hạn vào kỳ chi trả và chuyển phần thiếu |
| **FR-SLT-57, FR-SLT-58** (mới) | Phát hiện lần ngừng bán; duyệt và cộng ngày bù |
| **FR-SLT-59 ÷ 61** (mới) | Báo gỡ máy; thương hiệu chọn; hoàn tiền |
| **FR-SLT-62** (mới) | Bản đồ và mức quan tâm của slot trống |
| **FR-EXP-29 ÷ 31** (mới) | Ảnh đóng gói; xác nhận nhận hàng; báo hỏng và duyệt |

Số FR-MNT-18, 19 dùng lại số mà ADR-0027 từng đề xuất nhưng chưa thêm vào đặc tả. Cập nhật
`docs/FR_NFR_SCENTSTATION.md`, `spec/modules/*.md`, `spec/glossary.md` và SRS. SRS ghi thêm các quy trình
không cần code: ép bảo trì khi chai vỡ (Q1), bồi thường một mức, kể cả ám mùi và mất cắp (Q4, Q5), chai
hỏng lúc tới kho (Q6), so lượng khi tháo chai (Q8), không hoàn tiền vì mùi hoặc dị ứng (Q10, Q13) và dùng
hàng trong kho cho mọi slot cùng sản phẩm (Q14).

## Hệ quả

**Thứ tự làm.** Mỗi bước là một PR riêng có migration, API, màn hình và test. Contract của ADR này có thể
sửa cùng PR dùng đến nó, không cần ADR mới.

1. Mục 1. Nhánh `TV4-week12` chỉ được gộp sau khi sửa xong mục 1.1.
2. Mục 2 và mục 3, làm song song được. Trong mục 3, phần phí, gỡ máy và duyệt hàng hỏng bật cùng các bước
   3, 4.
3. Mục 4, rồi mục 5. Giao một người làm lần lượt, cùng người làm mục 6.
4. Mục 6, rồi mục 8.
5. Mục 7, khi đã bật thì cần hợp đồng v2.0.
6. Mục 9, rồi bật bản đồ.

Migration phải chạy được trên cả CSDL trống và CSDL đang dùng. Tạo bảng mới trước FK trỏ tới bảng đó; giá
trị enum mới theo `docs/MIGRATIONS.md`. Nếu nhánh `TV4-week12` đã chạy migration ở đâu đó thì thêm
migration mới, không sửa file cũ.

**Test bắt buộc** (tên theo `test_FR_*`; test tích hợp chạy với CSDL thật):

- **Bảo trì:** bắt đầu phiếu khi có khách chờ xịt; ép bảo trì rồi phiếu cũ `PASS` không tự mở bán; không
  có phiếu, phiếu `PASS` từ lần trước, và đi vòng qua `DISABLED` đều bị chặn; máy chưa gán nhân viên vẫn
  có phiếu; hai job chạy song song chỉ tạo một phiếu; cảnh báo chỉ nâng mức một lần.
- **Dị ứng:** mã lạ, mã trùng, chỉ có chất khác, chưa khai; kiosk web và app hiện giống nhau.
- **Đình chỉ:** từng dòng ở bảng mục 3; đình chỉ khi đã vào ân hạn và trước khi vào ân hạn; đình chỉ
  đồng thời với chi trả hoặc thanh lý; gỡ đình chỉ không làm hàng bị thanh lý ngay.
- **Phí:** đủ 7 khoản cho 7 ngày, kể cả khi job bị lỡ; chạy lại không thu trùng; hóa đơn gia hạn không
  cộng phí; không sửa hóa đơn đã thanh toán; trừ một phần qua nhiều kỳ, tháng không có đơn, thanh lý, kỳ
  bằng 0; tổng đã trừ không vượt khoản phí hoặc doanh thu.
- **Bù ngày:** đúng 24 giờ thì không bù; hơn 24 giờ thì làm tròn lên; nhiều nguyên nhân gộp một lần; tách
  đoạn bảo trì định kỳ; hóa đơn chỉ giao một phần; có hóa đơn gia hạn `DRAFT` hoặc đã `RENEWED`; đang ân
  hạn; chờ duyệt thì chưa thanh lý; hai người duyệt cùng lúc.
- **Gỡ máy:** máy hỏng hẳn đang có lần ngừng chưa kết thúc (duyệt và từ chối); mọi trạng thái hóa đơn; có hóa đơn gia hạn; chuyển hai lần; hết slot; quá hạn; hai thương
  hiệu chọn cùng slot; thương hiệu chọn đúng lúc job chạy; không hoàn quá số đã trả; lịch sử đơn ở slot cũ
  giữ nguyên.
- **Hàng trả:** thiếu ảnh; tự xác nhận nhận hàng; trước và sau mốc 48 giờ; link không hợp lệ; người bàn
  giao tự duyệt; hết hạn mức; duyệt hai lần chỉ có một khoản đền.
- **Bản đồ:** phản hồi không có số đơn hay tên thương hiệu; slot của bên khác không có mức; các slot bằng
  số đơn cùng mức; chưa đủ dữ liệu; thiếu tọa độ; bản đồ không tải được.
- **Cô lập:** thương hiệu A không đọc hoặc thao tác được hóa đơn, phiếu trả, ảnh, khoản phí hay lựa chọn
  gỡ máy của thương hiệu B.

## Các điểm được duyệt cùng ADR

Nhóm chưa chốt riêng các điểm sau; TV1 duyệt cùng ADR ngày 2026-11-30. Duyệt ADR không thay cho việc hỏi
giảng viên về phạm vi (xem Bối cảnh).

1. **Ngoại lệ BR-012 (mục 7)** và rủi ro còn lại. Đây là điểm ảnh hưởng lớn nhất.
2. Phí ân hạn đặt theo từng slot và vẫn thu khi slot không còn chai (mục 4).
3. Dùng chung quy tắc giữ tiền và hàng cho cả `SUSPENDED` và `DISABLED`; bồi thường cũng tạm chưa chi
   (mục 3).
4. Kỳ thuê chỉ chạy tiếp khi lắp chai ở slot mới, chờ tối đa 30 ngày; hóa đơn đang ân hạn không được
   chuyển slot; nền tảng chịu phí gửi hàng khi gỡ máy (mục 6).
5. Thương hiệu không xác nhận thì sau 7 ngày hệ thống tự ghi đã nhận hàng; Super Admin duyệt báo cáo hỏng,
   người bàn giao không được tự duyệt (mục 8).
6. Các hằng có nguồn "Đề xuất".

**Ghi chú khi triển khai (2026-12-01), không đổi quyết định:**

- Mục 5.1 chỉ tính lần ngừng bắt đầu sau khi triển khai, nên cần lưu mốc đó: thêm
  `machines.outage_tracked_since` (lúc migration, hoặc lúc tạo máy).
- Mục 5.2: khi lần ngừng vắt qua lúc gia hạn, phần giao của các hóa đơn `RENEWED` được cộng vào hóa đơn
  còn hiệu lực rồi mới so ngưỡng và làm tròn, để không bù trùng.
- Mục 6.2: thêm `notified_by` (cần cho trường hợp hoàn 0 đồng) và `superseded_at`. Máy mới bị gỡ trước khi
  kỳ thuê chạy tiếp thì lần chuyển cũ không còn "đang xử lý" nhưng cũng chưa từng có `resumed_at`.
- Mục 6: lần ngừng bán của máy mới chỉ tính từ `resumed_at`. Dữ liệu máy của slot mới chỉ mở cho thương
  hiệu từ lúc chuyển, để không lộ dữ liệu của bên dùng trước (BR-012).
- Mục 8: hạn dùng của chai xét ở lúc thương hiệu báo, không phải lúc duyệt, để việc duyệt chậm không làm mất
  bồi thường. Thời điểm bàn giao ở tương lai được ghi là hiện tại, vì hạn tự xác nhận tính từ mốc này.
- Mục 3 và 4: thanh lý tay cũng bị chặn khi thương hiệu bị giữ, cùng lý do với job.
- Mục 7: mức quan tâm chỉ bật khi hợp đồng khung hiện hành có số phiên bản chính từ 2 trở lên. Bản hiện tại
  tính mọi đơn nên chỉ dùng với dữ liệu demo. Dùng `PUT /locations/{id}` để sửa tọa độ: endpoint này đã
  có trong code nhưng trước đây chưa có trong `openapi.yaml`.
- Mục 9: nội dung v2.0 nằm ở `scripts/lib/agreement-v2.ts`. Điều nào còn đoạn chờ duyệt trong bản nháp thì
  viết theo mục 1–8 và các quyết định Q4, Q5, Q10, Q13, Q14 trong ADR này, không chép đoạn chờ duyệt. Điều
  16 ghi thêm chai hết hạn không được bồi thường, cho khớp FR-SLT-44. Seed ghi nhận hai thương hiệu mẫu đã
  đồng ý v2.0. `tests/contract/agreement-v2.test.ts` so các con số với `spec/constraints.md`.

Đã ghi trạng thái hoặc ghi chú tương ứng ở ADR-0006, 0013, 0014, 0018, 0027 và 0036. Mỗi contract được
sửa trong PR cần dùng tới nó.
