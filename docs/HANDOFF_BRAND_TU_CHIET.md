# HANDOFF — Quy trình cấp chai rỗng và Brand tự chiết, hệ thống sinh tem (ADR-0061)

> Tài liệu giao việc cho AI/dev code. Đọc `AGENTS.md` và `spec/PROJECT.md` trước. Ngôn ngữ trao đổi và
> tài liệu: tiếng Việt. Commit theo Conventional Commits.
>
> **Đã đổi 2026-12-21 (ADR-0061 mục 3):** bỏ "tiếp nhận mù". Kho thấy mã tem đã khai trên khai báo gửi hàng; mã không
> có trong khai báo không bị từ chối mà thành `DISCREPANCY` bắt buộc ghi chú. Các mục R5, R6 và test
> `test_FR_INV_24_seal_code_not_declared` dưới đây là bản giao việc cũ, xem ADR-0061 để biết luật hiện hành.

## 1. Bối cảnh và mục tiêu

**Luồng cũ** (ADR-0025, ADR-0038 mục 5, FR-INV-22÷26, 40):
1. Brand khai báo lô **chai gốc**, gửi về kho.
2. Kho tiếp nhận, hệ thống tự tạo lô và N chai `ORIGINAL`.
3. Brand nộp giấy tờ chính hãng, Super Admin duyệt (FR-INV-33, 34).
4. **Kho chiết** chai gốc sang chai `PLATFORM`, hệ thống sinh mã tem, kho dán tem (FR-INV-40).
5. Lắp chai và kiểm tra mã tem (FR-INV-41).

**Luồng mới:**
1. **Cấp chai rỗng:** Brand gửi yêu cầu cấp chai nền tảng rỗng → Inventory Staff xác nhận xuất gửi `N` chai rỗng cho brand → Brand xác nhận đã nhận chai rỗng (theo dõi số lượng theo phiếu, không gắn mã từng chai rỗng).
2. **Chiết và in tem:** Brand tự chiết và dán nhãn sản phẩm. Khi khai báo lô gửi về, **hệ thống sinh sẵn danh sách mã tem** cho số lượng chai đã khai để **brand in và dán lên từng chai**.
3. **Tiếp nhận mù:** Inventory Staff **không nhìn thấy mã tem trên hệ thống**, chỉ đọc mã tem in trên từng chai vật lý rồi nhập vào hệ thống. Hệ thống đối chiếu với danh sách đã sinh cho khai báo, rồi tạo lô và các chai `PLATFORM` **trực tiếp**, không qua phiếu chiết.
4. **Giấy tờ chính hãng và duyệt lô:** giữ nguyên (FR-INV-33, 34, 35).
5. **Lắp chai và kiểm tra mã tem từ chai vật lý:** giữ nguyên (FR-INV-41).

**Mục đích:** nhân viên kho không còn lúc nào được mở chai và cũng không tra được mã tem trên hệ thống, nên không tráo hàng hay tự nhập bừa mã tem được; đồng thời hệ thống theo dõi được số lượng chai rỗng đã cấp cho từng brand. Rủi ro brand chiết hàng giả được xử lý bằng giấy tờ chính hãng (luồng cũ) và trách nhiệm trong hợp đồng. **Không** làm thêm cơ chế nào khác (không mẫu lưu, không cân bì, không gắn mã định danh cho từng chai rỗng).

## 2. Quy tắc nghiệp vụ đã chốt

### 2.1. Cấp chai nền tảng rỗng (`empty_bottle_issues`)

| # | Quy tắc |
|---|---|
| E1 | Brand Admin tạo yêu cầu cấp chai rỗng (`requestedQuantity > 0`, kèm `notes` tùy chọn) ở trạng thái `REQUESTED`. Hệ thống thông báo cho Inventory Staff. |
| E2 | Brand Admin được hủy yêu cầu (`CANCELLED`) khi phiếu còn ở trạng thái `REQUESTED`. |
| E3 | Inventory Staff xác nhận xuất gửi chai rỗng cho brand (`REQUESTED` → `ISSUED`), nhập `issuedQuantity > 0` (mặc định bằng `requestedQuantity`). Inventory Staff cũng có thể tạo thẳng phiếu ở trạng thái `ISSUED` nếu kho chủ động gửi không cần brand yêu cầu trước. Hệ thống thông báo cho Brand Admin. |
| E4 | Brand Admin xác nhận đã nhận chai rỗng (`ISSUED` → `RECEIVED` hoặc `DISCREPANCY`), nhập `receivedQuantity >= 0`. Nếu `receivedQuantity !== issuedQuantity`, trạng thái chuyển `DISCREPANCY` và bắt buộc nhập `discrepancyNotes`. Hệ thống thông báo cho Inventory Staff. |
| E5 | Phiếu cấp chai rỗng quản lý theo **số lượng** (không quản lý mã từng chai rỗng, không chặn khai báo gửi hàng nếu chưa có phiếu cấp chai để không phá luồng cũ/test). |

### 2.2. Khai báo gửi lô đã chiết, sinh tem và tiếp nhận mù

| # | Quy tắc |
|---|---|
| R1 | **Hệ thống sinh mã tem cho brand in:** khi Brand Admin tạo khai báo gửi hàng (`POST /shipment-declarations`), hệ thống tự sinh đúng `declaredQuantity` mã tem bằng `generateSealCode()` (`apps/api/src/modules/inv/seal-code.ts`, 10 ký tự Crockford base32, lưu không dấu gạch, hiển thị `XXXXX-XXXXX`). Không nhận danh sách mã tem từ client gửi lên. |
| R2 | Mã tem sinh ra không được trùng nhau trong cùng khai báo và không được trùng `bottles.seal_code` đã có (kiểm tra trước khi lưu; nếu vẫn đụng unique constraint `uq_bottle_seal_code` thì sinh lại hoặc báo lỗi). |
| R3 | **Brand in tem:** Brand Admin xem và in được danh sách mã tem của khai báo thuộc brand mình (trên chi tiết khai báo và/hoặc màn hình/nút In tem tương tự `seal-labels`). Super Admin xem được tất cả. |
| R4 | Dung tích khai báo `declaredBottleVolumeMl` giờ **bắt buộc**, `> 0` và `<= PLATFORM_BOTTLE_MAX_ML` (500). **Bỏ** quy tắc phải bằng `fragrance_products.full_bottle_volume_ml` (FR-INV-22 AC4 cũ, key `inv.declaredVolumeMismatch` và `inv.productVolumeMissing` không dùng ở đây nữa). Vẫn giữ `SHIPMENT_MIN_TOTAL_VOLUME_ML` và các quy tắc về hạn sử dụng. |
| R5 | **Inventory Staff không thấy mã tem trên hệ thống (chỉ thấy ở chai vật lý):** mọi API trả về cho Inventory Staff — gồm danh sách/chi tiết khai báo (`GET /shipment-declarations*`), danh sách/chi tiết chai (`GET /bottles*`), và phiếu chiết (`GET /decant-sessions*`) — phải ẩn `sealCodes` / `sealCode` (trả `null`). Inventory Staff phải đọc mã trên chai vật lý khi tiếp nhận và khi lắp chai. |
| R6 | Tiếp nhận: body có thêm `receivedSealCodes: string[]`, bắt buộc `length === receivedQuantity`. Chuẩn hóa từng mã bằng `normalizeSealCode()`, không được trùng nhau (`inv.sealCodeDuplicate`), và mỗi mã phải nằm trong danh sách mã hệ thống đã sinh cho khai báo đó (nếu không thì `inv.sealCodeNotDeclared`). |
| R7 | Chai có tem rách hoặc mất thì kho **không nhập** mã của chai đó. Khi đó `receivedQuantity < declaredQuantity`, khai báo chuyển `DISCREPANCY` và bắt buộc ghi chú + bằng chứng như hiện tại (FR-INV-25, ADR-0055). Lệch dung tích: giữ luật hiện tại. |
| R8 | Chai được tạo khi tiếp nhận: `kind = 'PLATFORM'`, `seal_code` = mã đã chuẩn hóa, `decant_session_id = NULL`, `initial_volume_ml` = dung tích thực nhận, mã định danh `{sku}-{batchNumber}-{nnn}` như cũ. Thứ tự gán: theo thứ tự trong `receivedSealCodes`. |
| R9 | Mã tem **không** được ghi vào AuditLog hay nội dung thông báo (giữ nguyên ADR-0038 mục 5.3). |
| R10 | **Giữ quy trình cũ, chặn Inventory tạo phiếu chiết:** giữ bảng `decant_sessions`, các phiếu chiết lịch sử, màn xem lịch sử, và khai báo cũ có `seal_codes = []`. **Không cho Inventory Staff tạo phiếu chiết mới** (`POST /decant-sessions` từ chối đối với Inventory Staff; trên UI ẩn/bỏ nút "Tạo phiếu chiết" cho Inventory). |

## 3. CSDL — migration mới

File: `migrations/1797321600000_adr-0061-brand-tu-chiet.sql` (timestamp phải lớn hơn file mới nhất `1797235260000_*`).

```sql
-- Up Migration

-- 1. Quy trình cấp chai nền tảng rỗng cho brand (ADR-0061).
CREATE TYPE empty_bottle_issue_status AS ENUM (
    'REQUESTED', 'ISSUED', 'RECEIVED', 'DISCREPANCY', 'CANCELLED'
);

CREATE TABLE empty_bottle_issues (
    id                 uuid                      PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id           uuid                      NOT NULL REFERENCES brands (id),
    requested_quantity int                       NOT NULL,
    issued_quantity    int,
    received_quantity  int,
    status             empty_bottle_issue_status NOT NULL DEFAULT 'REQUESTED',
    notes              text,
    discrepancy_notes  text,
    requested_by       uuid                      NOT NULL REFERENCES users (id),
    issued_by          uuid                      REFERENCES users (id),
    issued_at          timestamptz,
    received_by        uuid                      REFERENCES users (id),
    received_at        timestamptz,
    created_at         timestamptz               NOT NULL DEFAULT now(),
    updated_at         timestamptz               NOT NULL DEFAULT now(),

    CONSTRAINT chk_empty_issue_requested_positive CHECK (requested_quantity > 0),
    CONSTRAINT chk_empty_issue_issued_positive
        CHECK (issued_quantity IS NULL OR issued_quantity > 0),
    CONSTRAINT chk_empty_issue_received_nonnegative
        CHECK (received_quantity IS NULL OR received_quantity >= 0),
    CONSTRAINT chk_empty_issue_issued_fields CHECK (
        status IN ('REQUESTED', 'CANCELLED')
        OR (issued_quantity IS NOT NULL AND issued_by IS NOT NULL AND issued_at IS NOT NULL)),
    CONSTRAINT chk_empty_issue_received_fields CHECK (
        status NOT IN ('RECEIVED', 'DISCREPANCY')
        OR (received_quantity IS NOT NULL AND received_by IS NOT NULL AND received_at IS NOT NULL)),
    CONSTRAINT chk_empty_issue_discrepancy_notes CHECK (
        status <> 'DISCREPANCY' OR (discrepancy_notes IS NOT NULL AND length(trim(discrepancy_notes)) > 0))
);

CREATE INDEX idx_empty_bottle_issues_brand_status ON empty_bottle_issues (brand_id, status);

-- 2. ADR-0061: chai nền tảng có thể do brand chiết (không có phiếu chiết của kho).
ALTER TABLE bottles DROP CONSTRAINT chk_bottle_platform_sealed;
ALTER TABLE bottles ADD CONSTRAINT chk_bottle_platform_sealed
    CHECK (kind = 'ORIGINAL'
           OR (seal_code IS NOT NULL AND status::text <> 'DECANTED'));

ALTER TABLE brand_shipment_declarations
    ADD COLUMN seal_codes jsonb NOT NULL DEFAULT '[]',
    ADD CONSTRAINT chk_shipment_seal_codes_array
        CHECK (jsonb_typeof(seal_codes) = 'array');

COMMENT ON COLUMN brand_shipment_declarations.seal_codes IS
    'ADR-0061: mảng mã tem hệ thống sinh cho brand in và dán lên từng chai nền tảng. Không trả cho '
    'Inventory Staff (chỉ thấy trên chai vật lý). Khai báo trước ADR-0061 là mảng rỗng.';
COMMENT ON COLUMN bottles.seal_code IS
    'Mã tem niêm phong trên chai nền tảng: 10 ký tự Crockford base32, lưu không dấu gạch. Hệ thống sinh '
    'khi kho chiết (ADR-0038) hoặc khi brand khai báo gửi hàng (ADR-0061). Không trả cho Inventory Staff, '
    'không ghi vào AuditLog hay thông báo.';
COMMENT ON COLUMN bottles.decant_session_id IS
    'Chai gốc: phiếu chiết đã mở nó. Chai nền tảng: phiếu chiết đã tạo ra nó; NULL nếu brand chiết (ADR-0061).';

-- Down Migration
-- Lưu ý: sẽ lỗi nếu đã có chai PLATFORM không có decant_session_id.
ALTER TABLE brand_shipment_declarations
    DROP CONSTRAINT chk_shipment_seal_codes_array,
    DROP COLUMN seal_codes;
ALTER TABLE bottles DROP CONSTRAINT chk_bottle_platform_sealed;
ALTER TABLE bottles ADD CONSTRAINT chk_bottle_platform_sealed
    CHECK (kind = 'ORIGINAL'
           OR (decant_session_id IS NOT NULL AND seal_code IS NOT NULL
               AND status::text <> 'DECANTED'));
DROP TABLE empty_bottle_issues;
DROP TYPE empty_bottle_issue_status;
```

Sau khi viết migration:
- Cập nhật `spec/contracts/schema.sql` cho khớp: thêm enum + bảng `empty_bottle_issues`, sửa ràng buộc trong `bottles`, thêm cột vào `brand_shipment_declarations`.
- Chạy `npm run db:migrate`, `npm run db:types` (tái sinh `apps/api/src/shared/db/types.generated.ts`), rồi `scripts/gen-data-dictionary.ts` để cập nhật `spec/contracts/data-dictionary.md`.
- **Không** xóa `decant_sessions`, `bottle_kind`, `DECANTED`.

## 4. Backend (`apps/api/src/modules/inv/`)

| File | Việc |
|---|---|
| `inv.http.ts` + `empty-bottle.service.ts` / `inv.service.ts` | Thêm controller/endpoints cho `empty-bottle-issues`: `GET /empty-bottle-issues` (Brand thấy của mình, Inventory/Super Admin thấy tất cả), `POST /empty-bottle-issues` (Brand yêu cầu `REQUESTED`, hoặc Inventory tạo thẳng `ISSUED` kèm `brandId`), `POST /empty-bottle-issues/:id/issue` (Inventory xác nhận xuất), `POST /empty-bottle-issues/:id/confirm-receipt` (Brand xác nhận nhận), `POST /empty-bottle-issues/:id/cancel` (Brand hủy khi còn `REQUESTED`). Ghi AuditLog và gửi Notification tương ứng theo E1–E4. |
| `inv.http.ts` (`ShipmentCreateBody` & receive) | `ShipmentCreateBody`: `declaredBottleVolumeMl` thành bắt buộc (max `PLATFORM_BOTTLE_MAX_ML`); **không** nhận `sealCodes` từ client. Body receive (quanh dòng 89): thêm `receivedSealCodes: z.array(z.string().trim().min(1).max(32))` mặc định `[]`. |
| `inv.service.ts` → `declareShipment` (khoảng dòng 174) | Bỏ ràng buộc dung tích theo sản phẩm, áp R4. Sinh `declaredQuantity` mã tem bằng `generateSealCode()`, kiểm tra không trùng trong khai báo và chưa tồn tại trong `bottles.seal_code` (sinh lại nếu đụng). Truyền `sealCodes` vào `insertShipment`. Audit `after`: **không** chứa mã tem. |
| `inv.service.ts` → `receiveShipment` (khoảng dòng 261) | Áp R6, R7. Khi tạo chai: dùng hàm insert mới (bên dưới) với `kind = 'PLATFORM'` và `seal_code` theo R8. Map lỗi unique `uq_bottle_seal_code` về `invalidField('receivedSealCodes', 'inv.sealCodeTaken')`. Khai báo cũ có `seal_codes = []` (tạo trước ADR-0061) thì giữ **luồng cũ** (tạo chai `ORIGINAL`, không đòi mã tem). |
| `inv.service.ts` → `toShipmentDto` & `toBottleDto` (khoảng dòng 1612) | `toShipmentDto`: thêm `sealCodes: string[] \| null`, format bằng `formatSealCode`; chỉ trả cho Brand của lô đó và Super Admin, trả `null` cho Inventory Staff (R5). `toBottleDto`: `sealCode` chỉ trả cho Super Admin, trả `null` cho Inventory Staff và Brand (R5). |
| `inv.queries.ts` | Thêm queries CRUD cho `empty_bottle_issues`. `insertShipment` ghi `seal_codes`. Thêm `insertPlatformBottlesForBatch({ batchId, identifierPrefix, width, initialVolumeMl, sealCodes })`, chèn bằng `unnest(sealCodes) WITH ORDINALITY`, `kind = 'PLATFORM'`. `findShipment` đọc `seal_codes`. Chuỗi ml của lô (khoảng dòng 664, FR-INV-26 AC6): "ml nhập kho" đổi điều kiện từ `bt.kind = 'ORIGINAL'` thành `(bt.kind = 'ORIGINAL' OR bt.decant_session_id IS NULL)`. |
| `decant.service.ts` | Áp R10: chặn Inventory Staff tạo phiếu chiết mới (`POST /decant-sessions` trả `FORBIDDEN_SCOPE`). Ẩn `sealCode` đối với Inventory Staff trong các API xem phiếu chiết / `seal-labels`. |
| `refill-worklist.ts`, kiểm tra lúc lắp (khoảng dòng 1034) | Không phải đổi. Xác minh chai brand chiết được gợi ý và lắp bình thường khi Inventory nhập mã tem từ chai vật lý. |

**Không thêm mã lỗi mới.** Dùng `VALIDATION_ERROR` kèm các key i18n mới: `inv.sealCodeDuplicate`, `inv.sealCodeTaken`, `inv.sealCodeNotDeclared`, `inv.sealCodeCountMismatch`, `inv.emptyIssueDiscrepancyNotesRequired`. Thêm các key này vào `packages/i18n/src/vi/inv.ts` và `packages/i18n/src/en/index.ts`.

## 5. Contract

- `spec/contracts/openapi.yaml`:
  - Thêm các endpoint `/empty-bottle-issues*` và schema `EmptyBottleIssue`, `EmptyBottleIssueStatus`.
  - `POST /shipment-declarations`: `declaredBottleVolumeMl` thành required, max 500.
  - `POST /shipment-declarations/{id}/receive`: thêm `receivedSealCodes`.
  - Schema khai báo: thêm `sealCodes` (nullable, chỉ đọc).
- Sau đó chạy `npm run contracts:generate` và `npm run check:openapi`.

## 6. Frontend

**admin-web** (`apps/admin-web/src/routes/shipments/`):
- Thêm tab hoặc mục **Cấp chai rỗng** (`EmptyBottleIssuesTab.tsx`):
  - Brand: tạo yêu cầu cấp chai rỗng, hủy khi `REQUESTED`, xác nhận đã nhận chai khi `ISSUED` (nhập số lượng thực nhận + ghi chú nếu lệch).
  - Inventory / Super Admin: xem danh sách yêu cầu, xác nhận xuất chai (`ISSUED`) hoặc chủ động tạo phiếu xuất cho brand.
- Form khai báo của Brand: thêm ô nhập dung tích mỗi chai (gợi ý ≤ 500 ml). **Không** có ô nhập mã tem — sau khi tạo xong, hiển thị danh sách mã tem hệ thống vừa sinh kèm nút **In tem** (`window.print()` hoặc layout in tem tương tự `DecantTab.tsx`).
- Chi tiết khai báo: Brand và Super Admin xem/in được danh sách mã tem; Inventory Staff **không** thấy cột/mục mã tem.
- Form tiếp nhận của Inventory: thêm ô nhập mã tem từng chai thực nhận (đọc từ chai vật lý). Số lượng nhận lấy theo số mã đã nhập, hoặc kiểm tra số mã bằng số lượng.
- `BottlesTab.tsx`: không hiển thị `sealCode` cho Inventory Staff (API đã trả `null`).
- `DecantTab.tsx`: ẩn nút "Tạo phiếu chiết" đối với Inventory Staff (R10), vẫn giữ tab để xem lịch sử phiếu chiết cũ.
- Cập nhật `api.ts` và các test `*.test.tsx` liên quan.

**staff-app** (Flutter, `apps/staff-app/lib/features/inventory/`):
- Thêm màn hình/tab **Cấp chai rỗng** cho Inventory Staff: xem yêu cầu từ brand và xác nhận xuất chai rỗng (`ISSUED`).
- `receive_shipment_screen.dart`: thêm danh sách nhập mã tem từ chai vật lý (gõ tay; nếu có sẵn tiện ích quét thì cho quét).
- `bottles_tab.dart`, `shipment_detail_screen.dart`: không hiển thị mã tem (API trả `null`).
- Màn chiết (`decant_*`): áp R10 (ẩn nút tạo phiếu chiết mới, chỉ giữ xem lịch sử nếu có).
- Cập nhật `test/receive_shipment_evidence_test.dart`.

## 7. Spec và tài liệu

- Tạo ADR mới `spec/decisions/0061-brand-tu-chiet-va-dan-tem.md`: bối cảnh (tóm tắt mục 1), quyết định (mục 2, 3). Ghi rõ ADR này thay thế **một phần** ADR-0038 mục 5 và ADR-0025 cho các khai báo mới.
- `spec/modules/INV.md`:
  - Thêm FR mới (FR-INV-42 hoặc tương đương) cho quy trình cấp chai rỗng (E1–E5).
  - FR-INV-22: sửa AC4 theo R4, thêm AC6 (hệ thống sinh mã tem cho brand in, R1, R2).
  - FR-INV-24: thêm AC5 (Inventory không thấy mã trên hệ thống, chỉ nhập từ chai vật lý để đối chiếu, R5, R6).
  - FR-INV-25: thêm AC cho trường hợp tem rách (R7).
  - FR-INV-26: sửa AC4 theo R8, sửa AC6 (chuỗi ml).
  - FR-INV-40: thêm ghi chú "quy trình cũ giữ lịch sử, khóa Inventory tạo phiếu chiết mới theo ADR-0061".
- `spec/constraints.md`: cột "Dùng ở" của `PLATFORM_BOTTLE_MAX_ML` thêm FR-INV-22.
- `spec/glossary.md`: cập nhật định nghĩa "tem niêm phong", "chai nền tảng", và bổ sung "phiếu cấp chai rỗng".
- `spec/traceability.csv`: thêm tên các test mới, chạy `npm run check:traceability`.

## 8. Test cần có

Đặt trong `tests/integration/test_inv_shipments.test.ts` (hoặc file mới `test_inv_brand_decant.test.ts`), đặt tên theo quy ước `test_FR_INV_xx_*`:

| Test | Nội dung |
|---|---|
| `test_FR_INV_42_empty_bottle_issue_flow` | Brand tạo yêu cầu `REQUESTED` → Inventory xác nhận xuất `ISSUED` → Brand xác nhận nhận đủ `RECEIVED`; và trường hợp nhận thiếu chuyển `DISCREPANCY` bắt buộc ghi chú |
| `test_FR_INV_22_auto_generates_seal_codes` | Tạo khai báo với `declaredQuantity = N` thì hệ thống tự sinh đúng `N` mã tem duy nhất, không trùng `bottles.seal_code`, trả về cho Brand Admin |
| `test_FR_INV_22_platform_volume_limit` | Dung tích > 500 bị từ chối. Dung tích khác dung tích sản phẩm vẫn khai được |
| `test_FR_INV_24_inventory_cannot_see_seals` | Inventory Staff không thấy `sealCodes` ở khai báo và không thấy `sealCode` ở `GET /bottles`; Brand Admin thấy ở khai báo của mình |
| `test_FR_INV_24_seal_code_not_declared` | Nhập mã lạ khi tiếp nhận thì bị từ chối, khai báo không đổi |
| `test_FR_INV_25_broken_seal_discrepancy` | Nhập thiếu 1 mã thì chuyển `DISCREPANCY`, chỉ tạo N−1 chai |
| `test_FR_INV_26_creates_platform_bottles` | Chai tạo ra là `PLATFORM`, đúng `seal_code`, `decant_session_id` NULL. Đi tiếp luồng duyệt giấy tờ và lắp chai (FR-INV-41) thành công |
| `test_FR_INV_26_legacy_declaration` | Khai báo có `seal_codes = []` vẫn tạo chai `ORIGINAL` như cũ |
| `test_FR_INV_40_inventory_cannot_create_decant` | Inventory Staff gọi `POST /decant-sessions` bị từ chối (`FORBIDDEN_SCOPE`), lịch sử phiếu chiết cũ vẫn xem được |
| Hồi quy | `test_inv_decant` (cập nhật theo R10 nếu cần), `test_inv_refill_sessions`, `test_inv_lifecycle` vẫn xanh |

Cập nhật helper `tests/integration/helpers/platform-bottle.ts` nếu cần: tạo chai nền tảng qua luồng mới cho đơn giản.

## 9. Seed

- `scripts/seed.ts`, `scripts/seed-defense.ts`:
  - Thêm một vài phiếu `empty_bottle_issues` mẫu (`REQUESTED`, `ISSUED`, `RECEIVED`).
  - Các khai báo và lô demo chuyển sang luồng mới (có `seal_codes` hệ thống sinh, chai `PLATFORM` không có phiếu chiết). Giữ dữ liệu phiếu chiết lịch sử nếu cần demo xem lại.
  - In ra console bảng mã tem của các chai demo để dùng khi demo tiếp nhận và lắp chai.

## 10. Definition of Done

- [ ] Migration chạy được cả up lẫn down trên database trống; `schema.sql` khớp.
- [ ] `npm run lint` sạch (eslint + tsc + typecheck các workspace).
- [ ] `npm test` xanh, gồm các test mới ở mục 8.
- [ ] `npm run check:traceability` và `npm run check:openapi` đạt.
- [ ] Đã có ADR-0061, INV.md đã cập nhật.
- [ ] Đã chạy `npm run db:seed:defense` và đi trọn luồng demo: Brand yêu cầu cấp chai rỗng → kho xuất chai rỗng → Brand xác nhận nhận → Brand khai báo lô chiết (hệ thống sinh tem để in) → kho tiếp nhận, nhập mã từ chai vật lý → Brand nộp giấy tờ → Super Admin duyệt → kho lắp chai, nhập mã tem từ chai vật lý.
- [ ] Inventory Staff không thấy mã tem ở bất kỳ API/màn hình nào; mã tem không xuất hiện trong `audit_logs` và `notifications`.

## 11. Ngoài phạm vi (không làm)

Gắn mã định danh riêng cho từng chai rỗng, cân bì, mẫu lưu, kiểm tra ngẫu nhiên, trạng thái chai mới. Không sửa firmware, kiosk, thanh toán.
