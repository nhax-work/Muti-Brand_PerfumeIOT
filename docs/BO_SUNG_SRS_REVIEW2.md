# Bổ sung SRS sau Review 2

File này chứa các đoạn tiếng Anh viết sẵn để dán vào `Report3_Software Requirement Specification.docx`.
Mỗi phần ghi rõ dán vào mục nào và thay hay thêm. Nội dung trong khung trích dẫn (`>`) và trong bảng là phần
dán; phần tiếng Việt chỉ là hướng dẫn.

- Số BR, MSG, hàng bảng và số hình là gợi ý theo bản SRS ngày 05/11. Nếu đã chèn thêm quy tắc trước khi dán
  thì đánh lại số và sửa các chỗ tham chiếu.
- Sơ đồ luồng báo cáo: [srs-report-flow.drawio](srs-report-flow.drawio). Mở bằng draw.io, xuất PNG
  (File → Export as → PNG, zoom 200%) rồi chèn vào mục 3.4.2.
- Nội dung đã khớp với hợp đồng hợp tác v2.0 (Điều 1, 9, 11, 13, 14, 15, 16, 18) và với hệ thống hiện tại.

---

## 1. Mục 5.1 Business Rules

### 1.1. Thay dòng BR-38

| ID | Rule Definition |
|---|---|
| BR-38 | Compensation for a brand's bottle damaged while held by the platform = min(storage package coverage rate × value of the perfume in the bottle, remaining coverage limit). The value of the perfume in the bottle = full-bottle retail price × estimated remaining volume ÷ full-bottle volume at the time the bottle is marked damaged, rounded to the nearest dong; for an unopened original bottle this equals the retail price. An installed bottle is covered by its slot's invoice. A bottle in the warehouse is covered by the brand's active invoice with the highest coverage rate. A bottle awaiting pickup is covered by the invoice that just ended. Each bottle is compensated at most once. Expired or liquidated bottles are not compensated. |

### 1.2. Thêm sau BR-40

| ID | Rule Definition |
|---|---|
| BR-41 | The warehouse may open a brand's original bottles only to decant them into platform bottles. A decanting record opens whole original bottles from one batch and pours all of their perfume into one or more platform bottles of at most five hundred ml each; no opened original bottle stays in the warehouse. Before opening, staff take at least one photo of the original bottles with the factory seal intact. The loss may be at most two percent of the volume poured in; above that, staff must record the reason and the brand is notified. Decanting records cannot be edited or deleted; a mistake is corrected with an inventory adjustment. |
| BR-42 | Each platform bottle keeps the brand, owner, batch, product and expiry date of the original bottles it was filled from, so the batch documents and expiry checks still apply. The warehouse puts a tamper-evident seal with a unique printed code on each platform bottle. The brand can view each of its decanting records (number of bottles opened, volume in, volume out, loss, photos and time) but never the seal codes. |
| BR-43 | Only platform bottles can be installed in a machine. When closing the refill session, staff type the seal code of the bottle and confirm the seal is intact. A wrong code blocks the installation. A torn seal, or one showing "VOID", means the bottle is not installed and is recorded as damaged with a reason. The same staff member may decant and install a bottle; the system records both people and marks such refills so that random checks can pick them first. |
| BR-44 | Platform bottles are platform supplies. Returned stock includes unopened original bottles and platform bottles that still hold perfume; the platform bottles go back to the brand with the stock and the brand is not charged for them. |
| BR-45 | The system confirms a spray from three signals sent by the machine — the command acknowledgement, the customer's button press and the final result — together with the pump run time. The machine has no sensor that detects the spray itself. A customer who reports that no perfume came out uses the refund claim process; staff decide the claim from the device signals and the camera footage. |
| BR-46 | When the perfume left in a bottle is less than one dose, the slot is shown as out of stock and is not sold. The remainder stays in the platform bottle when it is removed and goes back to the warehouse or to the brand with the bottle. It is never sold. |
| BR-47 | Machines and the warehouse are placed only indoors, in air-conditioned rooms, away from direct sunlight and heat sources; the recommended room temperature is fifteen to twenty-five degrees Celsius. Staff check this during the site survey and at every periodic check, at the step "machine compartment dry and door closed". The system does not measure temperature. |
| BR-48 | Every month Operations Staff choose decanting records and refill sessions at random and check the photos of the original bottles, the camera footage of the refill and the seal on the installed bottle. Records with high loss and refills where the same person decanted and installed the bottle are chosen first. The results are written in an audit report kept outside the system. |

---

## 2. Mục 3.4.2 Reports

### 2.1. Chèn sơ đồ ngay dưới tiêu đề 3.4.2, trước Figure 22

Hình: xuất từ `srs-report-flow.drawio`. Chú thích hình:

> Figure 22. Report data flow: data sources, reports and who sees them

Đoạn dẫn dưới hình:

> Every report only reads data that the system already records: orders and the device results that confirm
> them, kiosk interactions, the machine status history, alerts, maintenance tickets, inventory, slot rentals
> and invoices, and payout periods. Platform Super Admins see every report across all brands. Operations
> Staff see the platform dashboard and sales over time for all machines. Inventory Staff see stock in every
> machine. Brand Admins see only the slots their brand rents or has rented, within the rental periods.

Đổi số "Figure 22. Reports screen – Product ranking tab" thành Figure 23 và đánh lại các hình sau, hoặc đặt
sơ đồ là "Figure 22a" nếu không muốn đánh lại.

### 2.2. Thêm hình màn hình tab mới

Chụp tab Machine uptime (đăng nhập Super Admin, Reports → Machine uptime). Chú thích:

> Figure 22b. Reports screen – Machine uptime tab

### 2.3. Thay các gạch đầu dòng Function Description

> - Actors/Roles: Platform Super Admin (all tabs) and Brand Admin (Product ranking only).
> - Purpose: Rank products by kiosk interest, report rental package sales and show how long each machine was
>   able to sell.
> - Interface: Three tabs, each with an Export CSV button. Product ranking: date range, machine and location
>   filters; table with rank, Product, Selections, Impressions, Selection rate and Orders. Package sales:
>   revenue grouped by rental package, storage plan, machine or location with Invoices, Rent, Storage, Grace
>   fee and Total revenue. Machine uptime: date range (last 30 days by default) and location filter; one row
>   per machine with Serial number, Location, Availability, Sellable, Offline, Maintenance and Disabled time,
>   Alerts by severity and Maintenance tickets.
> - Data Processing: The system aggregates kiosk interaction events, paid orders and paid rental invoices for
>   the selected period and scope. For machine uptime it rebuilds each machine's connection and operating
>   mode over the period from the machine status history, and counts the alerts and maintenance tickets
>   created in the period.

### 2.4. Thay bảng Function Detail

| Aspect | Details |
|---|---|
| Input Fields | dateFrom, dateTo; machineId (optional); locationId (optional); groupBy (Package sales tab) |
| Validation Rules | - The end date must be after the start date.<br>- An end date in the future is cut to the current time. |
| Business Rules | - Selection rate = selections ÷ impressions in the period.<br>- Package sales count invoices by payment time; unpaid and cancelled invoices are excluded.<br>- Diagnostic sprays never contribute to sales figures.<br>- Sellable time is time when the machine is online and in normal mode. A disabled machine counts as disabled, a draining or maintenance machine counts as maintenance, and otherwise a machine that is not online counts as offline.<br>- Availability = sellable time ÷ time the machine existed in the period, to one decimal place. A machine added during the period is counted from when it was added; a removed machine is counted until it was removed.<br>- Export CSV downloads exactly the rows on screen with the current filters, with column headings in the current language, and opens correctly in Excel with Vietnamese text. Cells that start with =, +, - or @ are prefixed so a spreadsheet cannot run them as formulas.<br>- Brand Admins see and export only their own products (BR-39). |
| Normal Flow | 1. User opens Reports.<br>2. The user selects a tab and filters.<br>3. System returns the aggregated table for the period.<br>4. The user may click Export CSV to download the table. |
| Abnormal Cases | - No data in the period: "No kiosk interactions in this period" / "No paid invoices in this period" / "No machines in this period".<br>- A Brand Admin opens the Package sales or Machine uptime tab directly: access is refused (MSG06). |
| Entities Involved | Kiosk Interaction, Order, Fragrance Product, Slot Rental, Rental Package, Storage Plan, Machine, Location, Machine Status History, Alert, Maintenance Ticket |
| Post-conditions | No data is changed. |

### 2.5. Các bảng khác của phần báo cáo

- Mục 3.1.2 (danh sách màn hình), hàng 8 "Reports", thay cột mô tả:

  > Provides reports in three tabs: Product Ranking (Brand Admins and Super Admins), Rental Sales (Super
  > Admins only) and Machine Uptime (Super Admins only). Each table can be exported to CSV.

- Mục 3.1.3 (Screen Authorization), dưới hàng "8. Reports", thêm hàng con:

  | Screen | Customer / Visitor (no login) | Platform Super Admin | Operations Staff | Inventory Staff | Brand Admin |
  |---|---|---|---|---|---|
  | View Machine Uptime Tab |   | X |   |   |   |
  | Export Report Tables to CSV |   | X |   |   | X |

- Mục 3.11 (Brand Payouts, Platform Revenue Split): thêm vào Business Rules của từng màn hình:

  > - Export CSV downloads the rows on screen with the current filters.

---

## 3. Mục 3.9.1 Inventory & Shipments

### 3.1. Thêm hình

Chụp tab Decanting (đăng nhập Inventory Staff, Stock & Refill → Shipments & Inventory → Decanting) và hộp
thoại in tem. Chú thích:

> Figure 35b. Inventory & Shipments screen – Decanting tab

### 3.2. Thay các dòng trong Function Description

> - Timing: When a brand sends bottles to the warehouse, when the warehouse receives and decants them, and
>   whenever a machine is refilled.
> - Purpose: Manage warehouse stock from shipment declaration through decanting to installation in a
>   machine.
> - Interface: Six tabs: Shipment Declarations (Product, Declared Qty, Received Qty, Bottle Volume, Expected
>   Ship Date, Status, Discrepancy Notes, Receive & Audit); Inventory Batches (Batch Number, Product,
>   Received Qty, Volume decanted, Authenticity Status, Documents, Approve/Reject); Bottles (bottle type,
>   status, seal code for platform staff); Decanting (Time, Batch, Originals opened, Volume in → out, Loss,
>   Platform bottles, Photos, Print seals); Refill Sessions (Machine, Opened at, Status, Open/Close Refill
>   Session with seal code); Inventory Report (per slot remaining volume, estimated sprays, stock status).
> - Data Processing: The system records declarations and received quantities, creates batches and bottles,
>   stores authenticity decisions, records each decanting with its photos and new sealed platform bottles
>   and, in a refill session, checks the seal code, installs platform bottles in slots and updates
>   quantities.

### 3.3. Thay các hàng trong bảng Function Detail

| Aspect | Details |
|---|---|
| Input Fields | Declare: product, declaredQuantity, bottleVolumeMl, expectedShipDate, batch expiry<br>Receive: receivedQuantity, discrepancyNotes<br>Authenticity: documentUrl, documentType, rejection reason<br>Decanting: batch, number of original bottles opened, volume poured into each platform bottle, photos of the sealed originals, notes<br>Refill session: machine, slot, new platform bottle, seal code, seal intact confirmation, checklist confirmation |
| Validation Rules | - A discrepancy note is required when the received quantity differs from the declaration.<br>- A rejection reason is required.<br>- Decanting needs at least one photo, enough original bottles in stock, each platform bottle above zero and at most five hundred ml, and a total poured that does not exceed what the originals hold.<br>- A note is required when the decanting loss exceeds two percent.<br>- The seal code must match the selected bottle and the seal must be confirmed intact.<br>- The checklist must be completed before closing a refill session. |
| Business Rules | - BR-27: a bottle can be installed only if it belongs to the renting brand, is not expired, its batch documents are approved and the slot has no other active bottle; documents are due within 30 days of payment.<br>- BR-41 to BR-43: decanting, seals and installing only sealed platform bottles.<br>- BR-15: while a refill session is open the whole machine stops taking orders.<br>- Installing the first bottle starts the rental term (BR-24).<br>- Tolerance for stock reconciliation is 10%. |
| Normal Flow | 1. Brand Admin declares a shipment.<br>2. Inventory Staff receive and audit it, creating a batch.<br>3. Brand submits authenticity documents; staff approve them.<br>4. Inventory Staff photograph the sealed originals, decant them into platform bottles, print the seals and stick one on each bottle.<br>5. Staff open a refill session, install a platform bottle, type its seal code, complete the checklist and close the session. |
| Abnormal Cases | - Machine busy when opening a session: MSG50.<br>- Batch rejected: the bottles cannot be installed until new documents are approved.<br>- An original bottle is selected for installation: MSG51.<br>- Wrong seal code: MSG52; a torn seal means the bottle is recorded as damaged.<br>- Decanting loss above two percent without a note: MSG53.<br>- Inventory adjustment requires the password again (BR-40). |
| Entities Involved | Shipment Declaration, Inventory Batch, Bottle, Decanting Record, Refill Session, Machine Slot, Slot Rental, Audit Log Entry |
| Post-conditions | Stock and bottle assignments are up to date; decanted original bottles hold no stock; the slot becomes sellable when BR-12 holds. |

### 3.4. Mục 3.1.3 (Screen Authorization), dưới "21. Inventory & Shipments", thêm hàng con

| Screen | Customer / Visitor (no login) | Platform Super Admin | Operations Staff | Inventory Staff | Brand Admin |
|---|---|---|---|---|---|
| Decant Original Bottles & Print Seals |   | X |   | X |   |
| View Own Decanting Records (without seal codes) |   |   |   |   | X |

---

## 4. Mục 3.1.4 Non-Screen Functions — thêm sau hàng 38

| # | Feature | System Function | Description |
|---|---|---|---|
| 39 | Inventory | Record decanting | When staff decant a batch, the system shall lock enough original bottles in stock, compute the volume in, volume out and loss, mark the originals as fully decanted, create sealed platform bottles that keep the batch, owner and expiry date, and notify the brand when the loss exceeds the allowed limit. The seal codes shall never appear in audit logs, notifications or brand views. |
| 40 | Inventory | Verify the seal at installation | When a refill session closes, the system shall accept only a platform bottle whose seal code matches the code typed by the staff member, and shall record who decanted and who installed the bottle. |
| 41 | Reporting | Rebuild machine uptime | On a machine uptime request, the system shall rebuild each machine's connection and operating mode over the period from its status history, starting from the last change before the period, and split the time into sellable, offline, maintenance and disabled. |

---

## 5. Mục 5.3 Application Messages — thêm sau MSG50

| # | ID | Type | Context | Content |
|---|---|---|---|---|
| 51 | MSG51 | Toast message | An original brand bottle is selected for installation | This is an original brand bottle — decant it into a sealed platform bottle before installing |
| 52 | MSG52 | Toast message | The typed seal code does not match the selected bottle | The seal code does not match the selected bottle — do not install it |
| 53 | MSG53 | Toast message | Decanting loss exceeds the limit and no note is given | Loss above 2% — a note explaining it is required |

---

## 6. Những chỗ khác nên rà khi dán

- Mục 3.9.4 (Storage Compensations), Business Rules: câu "BR-38: compensation = min(coverage rate × proven
  bottle value, ...)" đổi "proven bottle value" thành "value of the perfume in the bottle".
- Mục 3.9.3 (Bottle Returns): thêm "Returned stock includes platform bottles that
  still hold perfume; they are handed over at no charge (BR-44)."
- Mục kiosk (Kiosk Product Details): số lượt còn lại về 0 khi phần còn lại dưới một liều (BR-46).
- Mục 3.8.2 (Maintenance Tickets, checklist sau bảo trì): bước "machine compartment dry and door closed"
  gồm cả việc xem điều kiện đặt máy theo BR-47.
