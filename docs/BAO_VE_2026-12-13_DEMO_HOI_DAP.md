# Bảo vệ ScentStation — Demo 45 phút, câu hỏi và cách xử lý sự cố

Đối chiếu repo ngày 12/12/2026, commit `b765e7df`. Bạn phụ trách **phiếu nạp, phiếu bảo trì, MQTT, phần cứng**.

Đọc cùng [tài liệu luồng](BAO_VE_2026-12-13_LUONG_HE_THONG.md) và [thẻ nhớ](BAO_VE_2026-12-13_THE_NHO.md). Những câu trả lời dưới đây mô tả phạm vi code đang có, không thay thế kiểm tra phiên bản cloud/bo thực tế.

## 1. Chia 45 phút để không hết giờ ở bước đăng ký

Kịch bản này dành **37 phút trình bày/demo và 8 phút phản biện**. Nếu hội đồng dành riêng 45 phút demo rồi mới hỏi, dùng 8 phút cuối cho hai nhánh lỗi và xem code; không kéo dài thao tác nhập liệu.

| Phút | Nội dung | Kết quả cần nhìn thấy | Người phù hợp |
|---|---|---|---|
| 0–3 | Bài toán, tác nhân, kiến trúc | Vì sao cần nền tảng nhiều Brand / máy nhiều slot | Người mở đầu |
| 3–6 | Đăng ký và xác minh Brand | Tài khoản, phạm vi và điều kiện đi tiếp | Thành viên AUTH/BND |
| 6–11 | Hợp đồng khung → thuê slot → phụ lục → tiền thuê | Checkout/rental đúng trạng thái | Thành viên SLT |
| 11–20 | Chuỗi hàng → phiếu nạp → test → hoàn tất | Chai lắp, session hoàn tất, kiosk đủ điều kiện bán | **Bạn** |
| 20–28 | Phiếu bảo trì → xử lý → test → checklist | PASS/FAIL, điều kiện mở bán | **Bạn** |
| 28–34 | Kiosk thanh toán → MQTT → nút → bơm/van; cửa/còi | ACK khác RESULT, phần cứng thật | **Bạn phối hợp kiosk** |
| 34–37 | Dashboard, sự kiện, tồn kho, đối soát | Số liệu trước/sau và phạm vi Brand | Thành viên RPT |
| 37–45 | Câu hỏi / một nhánh lỗi quan trọng | Nhóm hiểu giới hạn, không chỉ demo happy path | Cả nhóm |

Không chờ đến phút 28 mới biết ESP có online không. Kiểm tra từ trước và giữ trang chi tiết máy mở sẵn. Các luồng nên dùng bộ dữ liệu nối tiếp đã chuẩn bị, không bắt buộc đợi mỗi bước email/ngân hàng thật trong lúc nói.

## 2. Chuẩn bị dữ liệu và màn hình trước buổi bảo vệ

### Trên môi trường được phép demo

- Chốt một API/web/APK/firmware tương thích. Ghi tên môi trường, máy `M001` và phiên bản vào giấy.
- Một tài khoản Brand, một tài khoản Operations và một Inventory có đúng quyền. Dùng profile trình duyệt riêng để không logout qua lại.
- Brand đã xác minh email, chấp nhận hợp đồng; có sản phẩm, rental và slot dùng cho demo.
- Một chai nền tảng đúng brand/sản phẩm, còn hạn, được duyệt, seal và lượng tồn hợp lệ.
- Một công việc nạp và một phiếu bảo trì đã chuẩn bị đến trạng thái hợp lý, không đóng nhầm phiếu thật của người khác.
- Có số liệu dashboard và một đơn/kết quả lịch sử để vẫn giải thích được khi thanh toán trực tiếp không thuận lợi.
- Có ảnh/clip chạy thật được ghi trước, kèm ngày/phiên bản; công bố rõ đó là bản ghi dự phòng.

### Trên bàn phần cứng

- Tải và đường ống đã cố định, đầu phun có nơi hứng, dây không lỏng, nguồn đúng thiết kế.
- Kiểm từng slot bằng bài thử ngắn, đúng nút/đèn/bơm/van. Không thử chạy vô hạn lần đầu trước hội đồng.
- Kiểm cửa 1 và cửa 2 độc lập, một còi chung; thử cả TEST và chế độ chính.
- Driver `healthy=1`, không lỗi chốt; I2C nhận đúng địa chỉ; firmware/config version hiện đúng.
- Chỉ một nơi điều khiển lúc demo. Đóng Serial Monitor nếu script cần COM3; dừng script nếu IDE cần cổng.
- Cổng COM có thể đổi; dùng danh sách cổng, không mặc định lúc nào cũng COM3.
- Thử STOP và thoát TEST trước; giữ nút DỪNG TẢI nhìn thấy. Không thay dây nguồn/đấu lại tải trong lúc đang demo.

### Các tab nên ghim

1. Brand: rental và sản phẩm của chính Brand demo.
2. Inventory: phiếu nạp và chai dự kiến lắp.
3. Operations: phiếu bảo trì.
4. Chi tiết M001: trạng thái, cấu hình slot, telemetry/sự kiện và giám sát MQTT.
5. Kiosk Android: đúng địa chỉ API cloud và serial M001.
6. Code: `inv.service.ts`, `mnt.service.ts`, `device-test.service.ts`, `dsp.service.ts`, sketch ESP.

Đừng chạy `db:reset`, seed hoặc công cụ thanh toán giả vào cloud để chuẩn bị demo. Demo mô phỏng phải nằm trong môi trường kiểm thử và nói rõ là mô phỏng.

## 3. Lời dẫn và thao tác cho phần của bạn

### A. Mở đầu phần nạp — nói khoảng 40 giây

> Sau khi thương hiệu thuê slot và hàng đã qua kho, phần việc của em là đưa đúng chai vào đúng vị trí, có kiểm tra và lưu vết. Em phân biệt yêu cầu nạp của thương hiệu với phiếu nạp do nhân viên thực hiện. Mở phiếu chưa có nghĩa đã nạp xong; chỉ khi đủ điều kiện và hoàn tất giao dịch thì chai, slot, tồn và trạng thái phiếu mới được cập nhật đồng bộ.

**Thao tác và câu giải thích:**

1. Chỉ dòng việc cần nạp: “Đây là máy và slot của công việc; mở từ dòng này thì không cho đổi slot tùy ý.”
2. Mở phiếu: “Backend kiểm tình trạng máy/rental và tạo STARTED. Cả máy ngừng nhận đơn mới qua cổng phiếu nạp, không cần giả định mode đã thành MAINTENANCE.”
3. Chỉ chai/seal: “Chai phải thuộc Brand, đúng sản phẩm, được duyệt, còn hạn và chưa lắp nơi khác.”
4. Mở TEST: chọn đúng slot, thử một lượt; chỉ vào đèn/nút/bơm/van thực tế.
5. STOP rồi thoát TEST: “Dừng tải và kết thúc chế độ là hai việc khác nhau.”
6. Xác nhận đã test, checklist và hoàn tất: “Đây là xác nhận của người thực hiện, API cũng bắt buộc và lưu audit.”
7. Chỉ trạng thái mới/chai mới/tồn: “Các cập nhật được đặt trong transaction; nếu kiểm tra sau cùng không đạt, không ghi nhận nửa chừng.”

**Nếu chỉ có 3 phút:** dùng phiếu đã mở/chai sẵn; tập trung slot cố định, test trước checklist và cập nhật đồng bộ. Không nhập lại toàn bộ chuỗi khai báo/nhận hàng/chiết.

### B. Chuyển sang bảo trì — nói khoảng 35 giây

> Sau khi đưa máy vào sử dụng, bảo trì quản lý từ phát hiện sự cố đến xác nhận máy đủ điều kiện phục vụ lại. Điểm quan trọng là không mở bán ngay khi nhân viên chỉ ghi đã sửa. Hệ thống yêu cầu lưu cách xử lý, test máy, xác nhận và checklist, đồng thời kiểm các phiếu còn lại trên cùng máy.

**Thao tác:** bắt đầu phiếu → chỉ mode DRAINING/MAINTENANCE phù hợp → lưu chẩn đoán/cách xử lý → POST_TEST → mở TEST → thử một lượt và nút vật lý → STOP/thoát TEST → xác nhận → checklist → PASS.

**Câu chốt:** “Phiếu PASS được coi đã đạt hậu kiểm; máy chỉ về NORMAL khi hết các điều kiện chặn. Nếu còn phiếu chưa xong thì chưa cho bán.”

Chuẩn bị thêm một phiếu FAIL hoặc lịch sử có FAIL để giải thích quay về IN_PROGRESS. Không cố tạo lỗi thật bằng chập dây hoặc ngắt nguồn lúc đang phun.

### C. Chuyển sang MQTT và phần cứng — khoảng 60 giây giải thích

> Web và app gửi yêu cầu HTTP tới backend, không bật GPIO trực tiếp. Backend kiểm nghiệp vụ rồi phát lệnh MQTT có chữ ký, đúng serial và thời hạn. ESP xác minh, chờ nút và trả ACK. Sau khi khách bấm đúng nút, ESP mới điều khiển bơm/van và gửi kết quả. ACK chưa phải đã giao nước hoa; RESULT cũng phản ánh chu trình điều khiển, vì phần cứng hiện chưa đo lưu lượng từng lần.

**Demo:** mở monitor M001 → tạo lệnh theo luồng đúng → chỉ command token → ACK/đèn chờ → bấm đúng nút → quan sát bơm/van → RESULT → trạng thái đơn/tồn.

**Cửa/còi:** ngoài TEST, mở một cửa không được phép thì có cảnh báo/còi; khi công việc cấp phép hợp lệ hoặc trong TEST thì hành vi còi theo quy tắc. Khi TEST, vẫn chỉ trạng thái OPEN của từng cửa trên màn hình để chứng minh không giả mạo CLOSED.

## 4. Bảng đối chiếu nhanh các trạng thái

| Bạn thấy | Cách hiểu | Việc tiếp theo |
|---|---|---|
| Rental DRAFT + chưa paid | Checkout giữ chỗ/chờ tiền | Thanh toán hợp lệ hoặc hết hạn |
| Rental DRAFT + đã paid | Chờ hàng/kích hoạt theo chính sách | Chuỗi kho → nạp |
| Refill STARTED | Công việc chưa hoàn tất | Nạp thực tế → test → checklist → close |
| Maintenance POST_TEST | Đã lưu xử lý, chờ hậu kiểm | Test, xác nhận, checklist PASS/FAIL |
| Maintenance RESOLVED + PASS | Phiếu đạt hậu kiểm | Kiểm điều kiện khôi phục cả máy |
| Machine NORMAL + OFFLINE | Chế độ cho phép nhưng đang mất liên lạc | Không coi đang sẵn sàng bán |
| Machine TEST + tải OFF | Phiên thử còn mở, chưa chắc đã thoát | Chọn thoát TEST nếu kết thúc công việc |
| Order PAID | Đã nhận tiền | Chờ điều phối/xịt, không kết luận đã giao |
| Command ACKNOWLEDGED | Thiết bị đã chấp nhận | Chờ nút/kết quả |
| Command UNKNOWN | Chưa biết kết quả cuối | Đối soát, không tự xịt bù |
| FORFEITED | Không bấm nút đúng hạn theo chính sách | Khác lỗi kỹ thuật, giải thích điều khoản |

## 5. Hỏi–đáp trọng tâm: phiếu nạp

### 1. Tại sao phải có cả yêu cầu nạp và phiếu nạp?

Yêu cầu là Brand đề nghị bổ sung hàng; phiếu là nhân viên thực hiện tại máy. Chấp nhận yêu cầu chưa chứng minh đã thay chai. Tách hai đối tượng giúp phân công/lên lịch và lưu lần thực hiện có kết quả.

### 2. Mở phiếu xong thì máy ở MAINTENANCE đúng không?

Không nhất thiết. Code mở session STARTED tạo một cổng chặn đơn mới cho toàn máy. Chế độ vận hành và tình trạng có phiên nạp đang mở là hai điều kiện độc lập; bảo trì có cơ chế chuyển mode riêng.

### 3. Vì sao nạp một slot mà dừng cả máy?

Nhân viên đang thao tác bên trong máy dùng chung, nên hệ thống tạm chặn đơn mới trên toàn máy để tránh phục vụ khách trong lúc mở máy/thay chai. Đó là lựa chọn vận hành của đồ án, có đánh đổi thời gian sẵn sàng để đơn giản hóa an toàn và điều phối.

### 4. Vì sao không cho chọn slot khác trong phiếu?

Phiếu là quyền thực hiện một công việc xác định. Đổi slot có thể nạp hoặc test nhầm hàng của Brand khác. UI khóa lựa chọn và backend kiểm context/slot, không chỉ tin dữ liệu gửi lên.

### 5. Nhân viên chọn sai Brand hoặc chai thì sao?

API kiểm quyền sở hữu, Brand, sản phẩm, trạng thái chai, hạn dùng, lô và seal tại lúc đóng phiếu. Không đủ điều kiện thì từ chối, không chỉ dựa vào danh sách lọc trước đó trên giao diện.

### 6. Tại sao không lắp luôn chai gốc Brand gửi?

Luồng dùng chai nền tảng để chuẩn hóa lắp đặt, dung tích/niêm phong và truy vết. Chai gốc là nguồn chiết; API đóng phiếu yêu cầu đúng loại chai nền tảng.

### 7. Đang lưu phiếu mà lỗi mạng thì có nạp hai lần không?

Đóng phiếu kiểm trạng thái và khóa dữ liệu trong transaction. Nếu server đã hoàn tất mà client mất phản hồi, phải tải lại trạng thái thay vì suy đoán thất bại rồi làm lại thao tác vật lý. Trạng thái hoàn tất ngăn xử lý như một phiếu STARTED mới.

### 8. Database rollback có trả chai vật lý về vị trí cũ không?

Không. Transaction chỉ bảo đảm dữ liệu nhất quán. Thay chai là thao tác con người nên cần xác nhận, chứng cứ và đối soát khi có lỗi. Đây là ranh giới giữa hệ thống số với thao tác ngoài đời.

### 9. Nhấn đã test có chứng minh phần cứng tốt không?

Đó là xác nhận chịu trách nhiệm của người thực hiện, được API bắt buộc và lưu audit. Nó không phải phép đo tự động. TEST cho quan sát hoạt động; để chứng minh lượng thực cần phép đo/cảm biến hoặc hiệu chuẩn.

### 10. Nếu hủy phiếu thì chai mới có được coi đã lắp không?

Không. Hủy có lý do và xử lý liên kết công việc; không được ghi nhận hoàn tất lắp chai. Nếu đã thay vật lý trước khi hủy thì nhân viên phải đối soát/khôi phục thực tế theo quy trình, không suy ra chỉ từ trạng thái DB.

### 11. Hai người nạp cùng một slot?

Có khóa dữ liệu và kiểm phiên STARTED trên slot để từ chối công việc trùng. Các slot khác có thể có công việc riêng; máy vẫn bị chặn đến khi hết các cổng chặn liên quan.

### 12. Chai cũ đi đâu, có bị xóa không?

Giữ lịch sử và gỡ liên kết khỏi vị trí cũ. Trạng thái tiếp theo tùy lượng còn lại và trạng thái đặc biệt như hết hạn/thanh lý; không xóa để làm mất truy vết.

### 13. Tồn kho có chính xác tuyệt đối không?

Không. Hiện là ước lượng theo lượng chai và liều hiệu chuẩn cho mỗi lượt thành công. Độ chính xác phụ thuộc bơm, dung dịch, thời gian và hiệu chuẩn. Cần kiểm kê/đo thực; chưa có cảm biến lưu lượng từng lượt.

### 14. Chạy PRIME có trừ tồn như khách mua không?

Không đi qua cùng luồng trừ liều của đơn khách/diagnostic nghiệp vụ. PRIME có thể tiêu hao dung dịch thật nên cần đối soát vận hành. Không nên dùng bộ đếm TEST thay cho phép đo tồn.

Nguồn cho nhóm câu 1–14: [InvService](../apps/api/src/modules/inv/inv.service.ts), [InvQueries](../apps/api/src/modules/inv/inv.queries.ts), [dose handler](../apps/api/src/modules/inv/dose-consumption.handler.ts), [ADR-0051](../spec/decisions/0051-test-truoc-checklist.md).

## 6. Hỏi–đáp trọng tâm: bảo trì

### 15. Vì sao cần DRAINING thay vì vào bảo trì ngay?

Để chặn đơn mới nhưng không tùy tiện bỏ giao dịch khách đã được hệ thống chấp nhận. Sau khi xử lý phần việc còn lại, máy mới sang bảo trì. Có nhánh khẩn cấp nhưng cần lý do/xác thực và xử lý sự cố đơn đang dở.

### 16. Tạo phiếu OPEN là máy ngừng bán ngay?

Không luôn luôn. Tạo hồ sơ công việc khác bắt đầu xử lý/chuyển chế độ. Phải chỉ rõ thao tác nào làm máy DRAINING/MAINTENANCE trong demo.

### 17. Vì sao sửa xong vẫn phải test rồi checklist?

Ghi cách sửa là mô tả hành động; test quan sát kết quả; checklist xác nhận các điều kiện bàn giao. Ba việc này khác nhau. Thứ tự mới tránh tick PASS trước khi xử lý và thử máy.

### 18. Checklist do frontend quản lý, gọi API bỏ qua được không?

API yêu cầu xác nhận test và checklist hoàn tất; kiểm kết quả xử lý đã có và trạng thái máy/phiếu. Frontend chỉ hỗ trợ thứ tự thao tác, không phải lớp kiểm duy nhất.

### 19. Vì sao PASS một phiếu mà máy còn bảo trì?

Có thể còn phiếu chưa xong. Backend chỉ khôi phục khi đạt điều kiện toàn máy và PASS thuộc kỳ bảo trì hiện tại. Một phiếu cũ không được dùng mở bán cho sự cố mới.

### 20. FAIL thì sao?

Phiếu quay về IN_PROGRESS để tiếp tục xử lý; không được coi là đã đạt hậu kiểm. Lịch sử kết quả vẫn cần giữ để biết đã thử và không đạt ở đâu.

### 21. Chuyển mode bảo trì thủ công có bị thiếu phiếu không?

Có cơ chế tự tạo/tái dùng phiếu OPERATOR_MAINTENANCE phù hợp khi chuyển bảo trì. Nó tránh bỏ máy trong bảo trì mà không có công việc và tránh nhân đôi phiếu chỉ do bấm lại thao tác.

### 22. Hệ thống có tự biết linh kiện nào hỏng không?

Không hoàn toàn. Telemetry/lỗi driver giúp khoanh vùng và tạo cảnh báo; chẩn đoán IC, dây, nguồn hoặc cơ cấu cần kiểm tra thực tế. Không lấy một READ_MISMATCH để kết luận chắc chắn PCF cháy.

### 23. Mất điện có tự tạo phiếu ngay không?

Backend trước hết biết mất liên lạc qua heartbeat. OFFLINE và ngưỡng tạo phiếu mất kết nối lâu là hai bước khác nhau. Không có phép đo nguồn đủ tin cậy thì chưa kết luận được mất điện hay mất mạng.

### 24. Vì sao không đóng phiếu lúc đang TEST?

Phiên TEST vẫn có quyền điều khiển tải và chặn luồng khách. Bắt buộc dừng/thoát giúp kết thúc quyền điều khiển trước bàn giao; tránh phiếu đã xong nhưng phiên thử còn hoạt động.

Nguồn: [MntService](../apps/api/src/modules/mnt/mnt.service.ts), [MachineModeService](../apps/api/src/modules/mch/machine-mode.service.ts), [auto ticket](../apps/api/src/modules/mnt/auto-ticket.service.ts), [ADR-0042](../spec/decisions/0042-phieu-cuoi-cung-pass-mo-ban-lai.md).

## 7. Hỏi–đáp trọng tâm: MQTT và giao dịch khách

### 25. Tại sao chọn MQTT?

Thiết bị và server trao đổi hai chiều qua publish/subscribe; ESP không cần mở API công khai để web gọi trực tiếp. MQTT phù hợp bản tin trạng thái/lệnh nhỏ. Tuy nhiên vẫn phải tự thiết kế chữ ký, thời hạn, chống trùng và đối soát nghiệp vụ.

### 26. Vì sao web không gửi thẳng MQTT?

Backend cần kiểm quyền, trạng thái máy/phiếu, thời gian và ghi audit trước điều khiển. Giữ quyền broker/ký lệnh ở backend tránh đưa bí mật điều khiển xuống mọi trình duyệt.

### 27. QoS 1 có xịt hai lần không?

QoS 1 có thể giao bản tin nhiều lần. Hệ thống dùng token và trạng thái để không biến mỗi lần nhận thành một lần bật tải; ESP nhớ token, backend xử lý kết quả có khóa/chống áp dụng lặp. Không dựa vào QoS để bảo đảm hiệu ứng một lần.

### 28. Tại sao lệnh không retain mà config có retain?

Lệnh là hành động có thời hạn, không được tự chạy lại sau reconnect. Config là trạng thái mong muốn mới nhất nên thiết bị cần nhận khi kết nối lại. Lệnh còn được kiểm chữ ký, serial, TTL và token.

### 29. ACK khác RESULT gì?

ACK xác nhận nhận/chấp nhận lệnh và chờ phục vụ. RESULT là kết quả chu trình. Thấy ACK mà chưa bấm nút thì chưa xịt; thấy RESULT cũng không tự chứng minh đủ ml nếu không có cảm biến đo.

### 30. Đã thanh toán thì tại sao phải bấm nút nữa?

Khách có thời gian đưa tay/chuẩn bị vị trí trước khi phun, tránh phun ngay lúc trả tiền. ESP chỉ cho đúng slot được cấp quyền; nhận lệnh chưa bật bơm lập tức.

### 31. Khách giữ nút từ trước khi thanh toán?

Luồng yêu cầu nhả rồi nhấn mới, tránh coi một nút giữ sẵn là yêu cầu phục vụ mới. Demo nên bắt đầu bằng thả nút, chờ đèn, rồi bấm đúng nút.

### 32. Nhấn nhầm slot hoặc nhấn nhiều lần?

Thiết bị kiểm slot đang được cấp quyền và trạng thái chu trình. Nhấn sai không được đổi mục tiêu; nhấn nhiều lần không tự cấp thêm giao dịch. Muốn thêm lượt phải có quyền/lệnh hợp lệ mới.

### 33. Trả tiền nhưng khách không bấm thì sao?

Cửa sổ bấm hiện theo chính sách là 60 giây. Hết thời gian không bấm thì FORFEITED, khác lỗi máy và không tự hoàn theo quy tắc hiện tại. Đây là chính sách cần thông báo rõ cho khách; không trình bày như tính chất bắt buộc của kỹ thuật.

### 34. Mất mạng sau khi xịt nhưng trước RESULT?

Server không thể chỉ từ im lặng biết máy chưa xịt. Lệnh có thể sang UNKNOWN, được đối soát hoặc xử lý kết quả muộn. Không tự phát thêm một lượt vì có nguy cơ giao hai lần.

### 35. Backend restart sau khi nhận tiền thì sao?

Thanh toán, đơn và command được lưu DB; scheduler có thể tiếp tục dựa vào trạng thái bền vững. Điều đó không có nghĩa mọi thao tác vật lý được rollback hoặc tự chạy lại; phải giữ TTL/chống trùng và nhánh UNKNOWN.

### 36. Webhook thanh toán gửi lại thì có cộng tiền hai lần?

Webhook được xác thực và xử lý có định danh/ràng buộc/transaction. Gửi lại cùng sự kiện không được ghi nhận như khoản mới. Các giao dịch khác nhau nhưng tham chiếu bất thường cần đối soát; không đơn giản bỏ qua tất cả vì cùng mã đơn.

### 37. Redirect thành công trên kiosk có đủ xác nhận trả tiền?

Không. Backend dựa vào thông báo thanh toán được xác thực và đối chiếu dữ liệu. Frontend không có quyền tự đánh dấu PAID chỉ bằng URL trả về.

### 38. Nếu có người publish giả vào topic M001?

Broker cần TLS, tài khoản và ACL; thiết bị vẫn kiểm chữ ký Ed25519, đúng serial, hạn và token. Có quyền kết nối broker không đồng nghĩa có private key để ký mọi lệnh điều khiển.

### 39. HMAC, hash và chữ ký khác nhau thế nào trong dự án?

HMAC dùng xác thực webhook với bí mật chia sẻ; Ed25519 cho lệnh backend ký/ESP kiểm bằng public key; hash nội dung hợp đồng giúp nhận biết phiên bản nội dung. Không gọi hash là mã hóa và không dùng nhầm vai trò các khóa.

### 40. ESP nhận cấu hình thời gian mới mà không nạp lại thế nào?

Backend lưu cấu hình, tăng version theo nội dung, publish config retained. ESP kiểm và áp dụng, báo configuration_version qua heartbeat. Firmware phải hỗ trợ trường đó từ trước; lưu trên web không đủ, phải kiểm version/giá trị thiết bị đã nhận.

### 41. Nếu cấu hình web NULL thì bơm chạy mấy giây?

Firmware hiện hỗ trợ kế thừa mặc định 100 ms, tức 0,1 giây. Nếu slot đang có số riêng thì dùng số đó; thay mặc định trong code không tự xóa override cũ trong DB/NVS.

### 42. Có thể đổi serial M001 thành M002 chỉ trên web không?

Không theo luồng provisioning hiện tại. Serial gắn cấu hình thiết bị và ACL/topic. Đổi địa điểm M001 vẫn giữ M001; đổi danh tính thiết bị cần quy trình đồng bộ firmware/cấu hình/broker/backend tương ứng.

Nguồn: [MQTT contract](../spec/contracts/mqtt.md), [DspService](../apps/api/src/modules/dsp/dsp.service.ts), [firmware](../arduino/ScentStationValveDevice/ScentStationValveDevice.ino), [ADR-0045](../spec/decisions/0045-thoi-gian-bom-tung-slot.md).

## 8. Hỏi–đáp trọng tâm: TEST, cửa, phần cứng

### 43. TEST có bỏ hết khóa an toàn không?

Không. TEST cho phép mở cửa và tạm tắt còi để làm việc, nhưng driver khỏe, timer/watchdog, quyền/ngữ cảnh và lease điều khiển tương ứng vẫn được giữ. Không bỏ WRITE_ERROR/READ_MISMATCH để ép tải chạy.

### 44. STOP và TEST OFF khác nhau?

STOP dừng tải, vẫn giữ TEST. TEST OFF hoặc “Dừng và thoát TEST” kết thúc chế độ. Vì vậy mất keepalive có thể dừng bơm nhưng máy vẫn chưa mở bán.

### 45. Chạy vô hạn mà đóng tab thì có tiếp tục mãi không?

Web/app cần giữ quyền điều khiển. Khi đường keepalive mất, lease trên ESP hết thì tải tắt; TEST vẫn mở. Không tự chạy lại khi mạng trở lại. “Vô hạn” là không đặt tổng thời gian trong khi phiên điều khiển còn hợp lệ.

### 46. PRIME với REPEAT khác nhau?

PRIME giữ ON liên tục theo thời gian, van mở suốt, tối đa 60 giây mỗi lệnh web. REPEAT có các nhịp xịt ngắn và nghỉ 500 ms, đếm từng chu trình. CONTINUOUS giữ ON đến STOP khi phiên còn hợp lệ.

### 47. Tại sao thử mở cửa mà còi không kêu?

Có thể đang TEST hoặc đang được cấp phép phục vụ công việc. Xem door state, authorized, test và buzzer command. Buzzer=1 chỉ là lệnh phần mềm, không tự chứng minh dây/còi có điện đúng.

### 48. Một cảm biến hở thì xử lý cả hai cửa thế nào?

Hai input độc lập, cloud biết cửa 1/cửa 2. Một cửa mở không được phép có thể kích còi chung; quyền mở dịch vụ hiện áp dụng cả hai. Nếu input chưa lắp thì phải cấu hình DISABLED thay vì để một đầu vào thả nổi rồi coi là cửa thật.

### 49. Vì sao dùng PCF8575?

Mở rộng I/O qua I2C để bố trí van/cửa/tín hiệu trên thiết kế. Nó không phải tầng cấp dòng động cơ; đầu ra cần đi qua logic/tầng lái phù hợp. Lợi ích là thêm chân, đổi lại có phụ thuộc bus/nguồn/đặc tính I/O cần kiểm tra.

### 50. Đo thấy đầu ra HC245 lên mức cao là chứng minh dùng được rồi?

Chưa đủ. Một phép đo tĩnh không xác nhận ngưỡng vào, tải, timing và mọi điều kiện hoạt động. Cần so datasheet/đúng sơ đồ/package và đo cả lúc có tải. Không khẳng định HC/HCT/AHCT thay thế ngang nhau chỉ vì cùng số 245.

### 51. MOSFET làm gì, sao không nối bơm vào ESP?

MOSFET đóng cắt dòng tải theo tín hiệu điều khiển. Bơm/van cần điện áp và dòng theo thiết kế, khác khả năng chân logic ESP. Tầng nguồn, mass tham chiếu và bảo vệ tải cảm phải đúng sơ đồ.

### 52. I2C scan FOUND mà driver vẫn fault?

Scan chỉ tìm ACK địa chỉ. Driver còn kiểm giao dịch ghi/đọc và các điều kiện điều khiển. Lỗi đã latch cũng có thể còn sau khi bus phục hồi, cần xử lý nguyên nhân và reset theo quy trình.

### 53. lastWritten khác lastRead có luôn lỗi không?

Không. PCF có các bit đầu vào cửa: đọc LOW khi tiếp điểm đóng là hợp lệ dù giá trị ghi để nhả input là HIGH. Driver so theo mask đầu ra/đầu vào thích hợp; cần xem firstFault, không kết luận từ hai số khác nhau.

### 54. Làm sao xác nhận thật sự giao đủ liều?

Hiện đo/hiệu chuẩn ngoài để tính ml/lượt, rồi ước lượng. Firmware báo không có delivery sensor. Muốn xác nhận từng giao dịch cần bổ sung phép đo phù hợp và cơ chế đối soát khi đo không khớp; đây là hướng phát triển, không nói đã có.

### 55. Bơm kẹt nhưng phần mềm báo thành công thì sao?

Nếu lỗi đó không được tín hiệu hiện tại phát hiện, RESULT có thể không phản ánh thiếu lưu lượng. Vì vậy cần kiểm định kỳ, test thực và luồng phản ánh/hoàn tiền. Phần mở rộng là cảm biến dòng/lưu lượng phù hợp, không chỉ thêm một điều kiện frontend.

### 56. Reset khi đang chạy có tự chạy tiếp không?

Safe startup đưa tải về OFF, phiên RAM không tự phục hồi thành bật tải. Lệnh giao dịch phải qua cơ chế trạng thái/token; phần đang dở cần kết quả/đối soát, không tự bơm bù.

Nguồn: [ValveDriver](../arduino/ScentStationValveDevice/ValveDriver.h), [config.example.h](../arduino/ScentStationValveDevice/config.example.h), [test policy](../apps/api/src/shared/device/service-test-policy.ts), [ADR-0047](../spec/decisions/0047-test-tu-web-cho-nhan-su.md).

## 9. Hỏi–đáp toàn hệ thống và câu phản biện khó

### 57. Hai Brand cùng thuê một slot thì ai thắng?

Backend kiểm điều kiện trong transaction và khóa dữ liệu, có ràng buộc DB hỗ trợ. Người xử lý sau phải thấy slot đã bị giữ/thuê và bị từ chối phù hợp. Không lấy việc frontend ẩn slot làm cơ chế chống tranh chấp.

### 58. Admin tắt slot sao Brand không được thuê nữa?

Cờ quản trị được kiểm trong các đường cho thuê, quote/checkout và đổi slot. Nó khác trạng thái hàng trong slot; đồng bộ tồn không được vô tình bật lại cờ. Đây là nhánh lỗi vừa được bổ sung kiểm thử.

### 59. Một máy nhiều Brand thì dữ liệu có lộ chéo không?

API áp permission và brand scope trong truy vấn. Lịch sử đơn có snapshot Brand/chủ sở hữu doanh thu, không suy từ Brand đang thuê hiện tại. RLS PostgreSQL chưa được dùng làm lớp bảo vệ chính; không tuyên bố có nếu code chưa bật.

### 60. Hợp đồng có giá trị như chữ ký số không?

Hệ thống lưu phiên bản, người/thời điểm chấp nhận, hash và dấu vết phù hợp. Đó là cơ chế chấp nhận điện tử đang triển khai; không tự nhận đã tích hợp chữ ký số chứng thực. Giá trị pháp lý cụ thể cần đánh giá riêng, không suy từ có hash.

### 61. Vì sao rental đã thanh toán vẫn DRAFT?

DRAFT còn thể hiện giai đoạn chờ nạp. Phải đọc paid_at. Kỳ thuê kích hoạt khi nạp đầu tiên hoặc theo hạn chờ nạp tối đa, không phải mọi DRAFT đều chưa trả tiền.

### 62. Dashboard doanh thu là tiền nhóm được hưởng hết?

Không. Phải phân biệt tiền thuê/dịch vụ, doanh thu trải nghiệm thuộc Brand, doanh thu nền tảng khi thanh lý và số đã đối soát/chuyển. Bộ lọc thời gian và trạng thái quyết định cách tính từng báo cáo.

### 63. Hoàn tiền/chi trả có tự chuyển ngân hàng không?

Hệ thống quản lý kiểm tra và ghi nhận giao dịch/chứng cứ theo luồng; không có nghĩa bấm xác nhận là code tự chuyển tiền ngân hàng. Cần trình bày rõ bước thủ công và người có quyền.

### 64. Mất điện được lưu chi tiết tới mức nào?

Lưu mất liên lạc, nhịp cuối, thời gian phát hiện, kết nối lại, uptime/boot nếu có. Chưa có đo nguồn độc lập thì nguyên nhân có thể UNKNOWN; không biết chắc mọi lần ngắt là mất điện.

### 65. MQTT monitor có lưu toàn bộ lịch sử mãi mãi?

Không. Monitor là bộ đệm có giới hạn trong RAM; sự kiện nghiệp vụ được lưu DB riêng. Muốn truy vết mọi packet lâu dài cần hạ tầng lưu log/retention bổ sung.

### 66. Nếu triển khai một nghìn máy hoặc nhiều backend replica?

Thiết kế đã có DB trạng thái/khóa nhưng cần kiểm thử tải, connection pool, broker capacity, job leader/điều phối và chuyển trạng thái đang nằm RAM sang cơ chế chia sẻ phù hợp. Chưa có benchmark thì không cam kết một nghìn máy chạy ổn chỉ từ unit test.

### 67. Vì sao không dùng microservices/blockchain/AI?

Quy mô đồ án cần nghiệp vụ nhất quán và triển khai có thể quản lý. Modular monolith đủ tách trách nhiệm trong code, transaction DB hữu ích. Chỉ thêm công nghệ khi có yêu cầu cụ thể, không vì tên công nghệ.

### 68. CI xanh chứng minh hệ thống hoàn chỉnh chưa?

CI chứng minh các kiểm tra được cấu hình đã qua ở commit đó. Nó không chứng minh 100% yêu cầu có test hoặc bo thực đã chạy đúng. Repo còn baseline cảnh báo traceability và có kiểm tra tùy chọn/bị skip; phải tách test phần mềm với nghiệm thu phần cứng.

### 69. Đồ án có điểm yếu gì?

Ba điểm nên chủ động nêu: chưa đo lưu lượng từng giao dịch; các bước kho/kiểm hàng/test còn dựa xác nhận con người; môi trường nhiều replica/tải lớn cần hoàn thiện điều phối và kiểm thử. Sau đó nêu hướng mở rộng tương ứng, đừng nói “không có lỗi”.

### 70. Đóng góp của em cụ thể là gì?

> Em phụ trách kết nối công việc nạp/bảo trì với thiết bị: quản lý đúng máy/slot và thứ tự xử lý → test → checklist; phân biệt chế độ bán hàng với TEST; điều khiển và theo dõi lệnh qua MQTT; xử lý trạng thái cửa/còi và chẩn đoán driver. Em có thể chỉ đường đi từ thao tác web qua API, lệnh MQTT, ESP tới phản hồi, đồng thời giải thích giới hạn giữa trạng thái phần mềm và lượng xịt thực tế.

Chỉ nhận phần đúng mức đóng góp thực tế của bạn/nhóm; không dùng câu mẫu để nhận công việc người khác đã làm.

## 10. Sự cố demo: quan sát gì trước, làm gì tiếp?

| Dấu hiệu | Đọc bằng chứng | Cách xử lý tại buổi demo |
|---|---|---|
| Máy offline | Heartbeat cuối, Wi-Fi, MQTT, serial | Kiểm mạng đã chuẩn bị; chuyển lịch sử/clip nếu không phục hồi nhanh |
| `NO_SSID_AVAIL` | SSID configured không được tìm thấy | Không đổ lỗi thanh toán; sửa mạng đúng quy trình, không lộ mật khẩu trên màn chiếu |
| TEST ON nhưng không chạy | Owner/context, firmware capability, driver, lease | Đọc phản hồi lệnh; không bấm liên tục mọi chế độ |
| `healthy=0` | firstFault/expected/actual/detail | Dừng test, khoanh vùng; không bỏ guard để lấy demo |
| `WRITE_ERROR detail=4` | Bus/nguồn/dây/chân và log I2C | Đây là lỗi giao dịch bus được báo, chưa đủ kết luận cháy IC |
| ACK, đèn sáng, không xịt | Đang chờ đúng nút? thời hạn? raw button? | Thả rồi nhấn đúng slot; phân biệt với mất RESULT |
| Bơm chạy nhưng không phun | Quan sát van/ống/nguồn/liều; không chỉ log | Dừng và kiểm thực tế, không tuyên bố phần mềm đo được đủ ml |
| Còi kêu trong công việc | TEST thực sự chưa? authorized/cửa/config? | Xem các cờ và ngữ cảnh, đừng chỉ dựa modal đang mở |
| STOP xong máy chưa bán | Mode TEST còn mở/phiếu còn STARTED | Thoát TEST rồi hoàn tất quy trình; kiểm cổng chặn còn lại |
| PASS rồi vẫn MAINTENANCE | Phiếu khác, mốc PASS, cửa, driver | Giải thích bảo vệ toàn máy, không sửa DB để ép NORMAL |
| Serial access denied | IDE/script khác giữ COM | Đóng chương trình đang dùng cổng rồi mở lại đúng cổng |
| Số thời gian web khác bo | Override, config version, firmware | Chỉ đúng slot, NULL hay số cụ thể; chờ version phản hồi |
| Kiosk trả tiền nhưng chưa xịt | PAID/queue/token/ACK/result | Chỉ trạng thái đang ở đâu; UNKNOWN không bấm xịt bù tùy ý |

**Quy tắc 60–90 giây:** nếu lỗi hạ tầng không xử lý được trong khoảng đó, chuyển sang chứng cứ dự phòng và giải thích đường đi dữ liệu. Không dành 10 phút của hội đồng để cài driver USB.

## 11. Những log bạn cần đọc được ngay

```text
DRIVER healthy=1 ... test=0 ... doorOpen=0
PCF ... firstFault=NONE ...
BUTTON raw (1=released, 0=pressed): ...
```

Nói: driver đang báo khỏe, không TEST, không cửa mở theo trạng thái hiện có. `raw=1` là thả, `raw=0` là nhấn. Chưa đủ kết luận máy bán được vì còn rental/stock/mode/order và kết nối ở backend.

```text
DOORS inputsValid=1 door1=OPEN door2=CLOSED authorized=0 buzzer=1
```

Nói: đọc cảm biến hợp lệ, cửa 1 mở/cửa 2 đóng, chưa được cấp phép, phần mềm yêu cầu còi. Còi có phát âm thật hay không phải quan sát phần cứng.

```text
PCF lastWritten=0xFFDF lastRead=0xFEDF firstFault=NONE
```

Nói: khác tại bit 8/P10, là bit đầu vào cửa trong mapping hiện tại. `firstFault=NONE` cho biết không bị kết luận sai đầu ra chỉ vì cửa kéo LOW. Không tự đổi mask đầu ra để che lỗi thực.

```text
I2C ACK at 0x20
Driver fault remains latched; fix wiring/address, then reset
```

Nói: địa chỉ đã phản hồi nhưng lỗi driver trước đó vẫn đang chốt; cần xử lý nguyên nhân và reset đúng quy trình. Scan FOUND không tự xóa lỗi.

## 12. Lệnh USB dự phòng — chỉ dùng khi bạn chủ động thử tại chỗ

Mở PowerShell ở thư mục repo:

```powershell
npm run device:test -- -List
npm run device:test -- -Port COM3
```

COM3 chỉ là ví dụ, thay bằng cổng đang có. Sau khi kết nối, gửi lệnh firmware trong phiên serial, **không gõ TEST ON trực tiếp như cmdlet PowerShell**. Hoặc dùng Arduino Serial Monitor 115200 baud, kết thúc dòng phù hợp; không mở đồng thời hai chương trình chiếm cổng.

| Lệnh serial | Tác dụng |
|---|---|
| `SHOW` | Snapshot driver/nút/cửa/test |
| `TEST ON` | Bật thử tại chỗ khi máy đủ điều kiện |
| `CYCLE 1 100` | Slot 1, đợi nút rồi chạy lượt 100 ms |
| `LIGHT 1 1000` | Thử đèn slot 1 trong 1000 ms |
| `REPEAT 1 100` | Lặp slot 1, mỗi nhịp 100 ms, nghỉ giữa nhịp; STOP để dừng |
| `PRIME 1 1000` | PRIME tại chỗ theo cú pháp ms; thời gian dài có cơ chế chia nhịp, khác PRIME liên tục trên web |
| `STOP` | Dừng tải |
| `TEST OFF` | Thoát TEST |

Không trình bày `FLOW ... FOREVER` cũ là bơm ON liên tục: log firmware hiện mô tả FLOW kiểu burst có khoảng nghỉ. PRIME/CONTINUOUS trên web mới là hành vi ON liên tục đã phân biệt. Ưu tiên giao diện web cho bài demo được cấp quyền; USB là phương án chẩn đoán tại chỗ.

Các lệnh trên chỉ là hướng dẫn; trong lần soạn tài liệu này mình không gửi chúng xuống bo.

## 13. Điểm cần giữ đúng mức khẳng định khi hội đồng hỏi sâu

- **Race mở phiếu nạp:** truy vấn `machineIsBusy` hiện kiểm orders `CREATED/PENDING_PAYMENT` và command CUSTOMER `CREATED/SENT/ACKNOWLEDGED`. Không nên tuyên bố truy vấn này tự bao phủ mọi trạng thái PAID chưa sinh command. Cần bài kiểm thử cạnh tranh cho khoảng điều phối này trước khi cam kết tuyệt đối; đây là điểm cần rà soát thêm, chưa phải bằng chứng đã tái hiện lỗi trên cloud.
- **Traceability:** CI xanh không đồng nghĩa toàn bộ FR ưu tiên đều có test được truy vết. Repo còn baseline cảnh báo; nên biết giới hạn này nếu được hỏi về độ phủ yêu cầu.
- **Tài liệu cũ:** có sơ đồ không gồm POST_TEST/TEST và mô tả hạ tầng không phản ánh hết code mới. Khi có mâu thuẫn, chỉ method/ADR và commit đang demo, không đọc thuộc tài liệu cũ như chân lý.
- **Bo và firmware:** cấu hình mẫu không chứng minh linh kiện thực đúng phiên bản; phải đối chiếu bo đang mang đi. Các gói bàn giao cũ trong `output/` không mặc nhiên là sketch mới nhất ở `arduino/`.
- **Chế độ TEST không phải giao dịch khách:** thành công của TEST chưa chứng minh webhook/queue/đơn khách chạy hoàn chỉnh. Cần ít nhất một lượt end-to-end hoặc bằng chứng đã ghi rõ môi trường.

## 14. Cách ôn tối nay

1. Đọc thẻ nhớ, tự nói lại sáu luồng trong 3 phút không nhìn tài liệu.
2. Tập riêng phần nạp và bảo trì với màn hình: nói rõ trước/sau, điều kiện chặn, test và transaction.
3. Vẽ lại chuỗi PAID → command → ACK → nút → bơm/van → RESULT từ trí nhớ.
4. Nhờ bạn trong nhóm hỏi ngẫu nhiên câu 1–56. Mỗi câu trả lời đầu 20–40 giây, chỉ mở chi tiết nếu hội đồng hỏi tiếp.
5. Chạy một buổi tổng duyệt có bấm giờ, ghi lại 3 lỗi dễ gặp và chuẩn bị bằng chứng dự phòng.
6. Chốt phiên bản; tránh đổi cấu hình/flash/merge hàng loạt sát giờ khi chưa tổng duyệt lại.
