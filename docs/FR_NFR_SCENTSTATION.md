# ScentStation — Đặc tả yêu cầu

Yêu cầu nghiệp vụ (BR) · Yêu cầu chức năng (FR) · Yêu cầu phi chức năng (NFR)

Phiên bản 2.0 — mô hình cho thuê slot · Nhóm FA26SE114

---

## Tổng quan hệ thống

ScentStation là nền tảng cho phép khách hàng chọn một loại nước hoa trên màn hình kiosk, thanh toán bằng mã QR và nhận đúng một lượt xịt. Mỗi máy chứa nhiều ngăn (slot) được điều khiển độc lập, kết nối với nền tảng quản trị trung tâm để theo dõi giao dịch, lượng nước hoa còn lại, tình trạng thiết bị, hoạt động nạp và bảo trì.

Nền tảng hoạt động theo **mô hình cho thuê slot**: nền tảng sở hữu và vận hành toàn bộ máy, các thương hiệu nước hoa thuê từng slot để trưng bày sản phẩm của mình. Một máy có thể chứa slot của nhiều thương hiệu khác nhau; một thương hiệu có thể thuê nhiều slot trên cùng một máy và trên nhiều máy khác nhau. Dữ liệu kinh doanh được cô lập ở mức slot.

Thương hiệu chỉ quản lý danh mục sản phẩm, giá mỗi lượt xịt trên slot mình thuê, xem báo cáo và gửi yêu cầu bổ sung nước hoa. Toàn bộ nhân sự vận hành, kỹ thuật và kho thuộc về nền tảng.

**Ranh giới hệ thống:** hệ thống bao gồm backend và ứng dụng kiosk. Máy trải nghiệm là thiết bị ngoài, giao tiếp với hệ thống qua MQTT. Cổng thanh toán là hệ thống ngoài.

---

# PHẦN 0 — YÊU CẦU NGHIỆP VỤ (BR)

BR trả lời câu hỏi *tại sao xây dựng hệ thống này*. Mỗi BR mô tả một mục tiêu kinh doanh kèm tiêu chí đo được, độc lập với giải pháp kỹ thuật.

| Mã | Mục tiêu nghiệp vụ | Tiêu chí thành công |
|---|---|---|
| **BR-001** | Cho phép khách tự trải nghiệm nước hoa mà không cần nhân viên hỗ trợ, giúp thương hiệu mở rộng điểm trải nghiệm mà không tăng chi phí nhân sự | 100% lượt trải nghiệm hoàn tất không cần người can thiệp |
| **BR-002** | Bảo đảm mỗi giao dịch đã thanh toán được quyền nhận đúng một lượt xịt (khách bấm nút trong thời gian chờ — ADR-0007), để khách tin tưởng và thương hiệu không thất thoát | 0 trường hợp xịt trùng; ≤1% giao dịch chưa xác định kết quả, và 100% số đó được xử lý trong 24 giờ |
| **BR-003** | Cho phép nhiều thương hiệu cùng khai thác một máy vật lý với dữ liệu kinh doanh được cô lập ở mức slot, để nền tảng tối đa hóa tỷ lệ lấp đầy máy | Thương hiệu chỉ truy cập được dữ liệu của slot mình đang hoặc đã từng thuê; 0 trường hợp rò rỉ dữ liệu chéo trong kiểm thử |
| **BR-004** | Giảm chi phí vận hành bằng cách nền tảng quản lý tập trung toàn bộ máy, địa điểm và nhân sự vận hành, giúp thương hiệu tham gia mà không cần bộ máy vận hành riêng | Thương hiệu không cần bất kỳ nhân sự kỹ thuật nào để duy trì hoạt động slot của mình |
| **BR-005** | Kiểm soát lượng nước hoa trong máy để tránh thất thoát và tránh tình trạng slot hết hàng khi khách đến | Sai lệch giữa tồn ước tính và số đo thực ≤10%; tỷ lệ thời gian slot hết hàng ≤2% |
| **BR-006** | Rút ngắn thời gian máy ngừng hoạt động thông qua phát hiện sự cố sớm và quy trình bảo trì có theo dõi | Thời gian từ khi phát sinh cảnh báo nghiêm trọng đến khi tiếp nhận ≤4 giờ; uptime ≥95% |
| **BR-007** | Cung cấp cho thương hiệu dữ liệu về mức độ quan tâm của khách với từng dòng nước hoa theo địa điểm và thời gian, phục vụ quyết định marketing và phân phối | Brand Admin xuất được báo cáo xếp hạng sản phẩm theo slot, máy, địa điểm và khoảng thời gian |
| **BR-008** | Bảo đảm mọi khiếu nại của khách và tranh chấp với thương hiệu đều truy vết được đến từng giao dịch và từng lệnh xịt | 100% đơn hàng truy được chuỗi đơn → thanh toán → lệnh xịt → kết quả thiết bị |
| **BR-009** | Tạo doanh thu cho nền tảng qua bán gói thuê slot trả trước (3, 6, 12 tháng) kèm gói bảo quản hàng hóa, có hóa đơn cho từng lượt thuê và đối soát doanh thu lượt xịt chuyển trả theo từng thương hiệu | 100% slot chỉ nhận đơn sau khi hóa đơn thuê đã được thanh toán; mỗi kỳ sinh được bảng đối soát doanh thu theo từng thương hiệu và báo cáo doanh thu bán gói của nền tảng |
| **BR-010** | Bảo đảm an toàn cho người dùng và tài sản khi máy vận hành không có người giám sát | Máy không xịt trong mọi điều kiện không an toàn đã định nghĩa; 0 sự cố an toàn trong giai đoạn pilot |
| **BR-011** | Hạ rào cản tham gia cho thương hiệu bằng cách cho phép thuê từ một slot đơn lẻ, để thương hiệu thử nghiệm địa điểm mới với chi phí và rủi ro thấp | Một thương hiệu có thể bắt đầu kinh doanh với đúng một slot trên một máy |
| **BR-012** | Bảo đảm thương hiệu chia sẻ chung một máy hoàn toàn không biết đến sự tồn tại, danh tính hay số liệu kinh doanh của nhau | Không có màn hình, báo cáo hay chỉ số nào trong hệ thống cho phép thương hiệu xác định thương hiệu khác đang thuê slot trên cùng máy, hoặc suy ra doanh thu và lượt bán của họ |
| **BR-013** | Bảo đảm nền tảng thu hồi được giá trị của hàng tồn khi thương hiệu ngừng hợp tác, thông qua cơ chế ân hạn có tính phí và thanh lý hàng tồn | 100% hàng tồn tại slot hết hạn được xử lý theo quy trình ân hạn hoặc thanh lý, không có hàng tồn ở trạng thái không xác định chủ sở hữu |

**Ngoại lệ duy nhất của BR-012 (ADR-0037):** hệ thống hiện mức quan tâm của slot còn trống (FR-SLT-62) theo ba mức, không kèm số đơn, sản phẩm hay thương hiệu. Nếu slot mới có một bên từng thuê, người xem có thể đoán được bên đó bán chạy hay không; chia ba mức làm giảm chứ không loại bỏ rủi ro này. Hợp đồng v2.0 có điều khoản để thương hiệu đồng ý, và chỉ khi đó hệ thống mới hiện mức.

**Giới hạn của BR-012 cần nêu trong báo cáo:** BR-012 chỉ kiểm soát được trong phạm vi hệ thống. Bất kỳ ai cũng có thể đến trước máy và nhìn thấy sản phẩm của các thương hiệu khác trên màn hình kiosk, vì đó là thông tin công khai với khách hàng. Đây là giới hạn cố hữu của mô hình chia sẻ thiết bị vật lý, không phải khiếm khuyết thiết kế.

---

## Quyết định nghiệp vụ nền tảng

| # | Vấn đề | Quyết định |
|---|---|---|
| 1 | Ai cung cấp chai nước hoa vật lý | Thương hiệu gửi chai cho nền tảng. Nền tảng nhập kho, Inventory Staff lắp vào slot |
| 2 | Thương hiệu có biết ai chia sẻ cùng máy | Không. Hệ thống không tiết lộ danh tính, sản phẩm hay sự tồn tại của thương hiệu khác |
| 3 | Xử lý hàng tồn khi hết hạn thuê | Hai luồng (`spec/decisions/0014-*.md`): thương hiệu **chủ động báo không gia hạn** bất cứ lúc nào trước hạn thì được lấy hàng về, không phí ân hạn; thương hiệu **không làm gì** thì vào ân hạn có tính phí (mặc định `GRACE_PERIOD_DEFAULT_DAYS` ngày), hết ân hạn mà không gia hạn thì thanh lý về nền tảng |
| 4 | Giới hạn giá | Không. Thương hiệu tự do đặt giá lượt xịt |
| 5 | Mô hình doanh thu nền tảng | Bán gói thuê slot trả trước và gói bảo quản. Gói dài hơn có ưu đãi. Không ăn chia doanh thu lượt xịt — nền tảng thu hộ toàn bộ tiền lượt xịt qua cổng thanh toán và chuyển trả doanh thu thuộc thương hiệu theo kỳ tháng; phí cổng thanh toán và các khoản hoàn cho khách do nền tảng chịu (`spec/decisions/0013-*.md`) |
| 6 | Đơn vị thuê | Một hóa đơn cho một slot. Thương hiệu thuê 3 slot có 3 hóa đơn độc lập, nhưng có thể chọn cả 3 slot và thanh toán một lần trong một phiên thanh toán (`spec/decisions/0008-*.md`) |
| 7 | Cách thuê slot | Tự phục vụ, không cần duyệt: Brand Admin xem slot trống → chọn một hoặc nhiều slot → chọn gói thuê (3/6/12 tháng) và gói bảo quản cho từng slot → đồng ý phụ lục của phiên → thanh toán hết một lần qua cổng thanh toán → nhận một hóa đơn cho mỗi slot → cấu hình slot. Thời hạn tính từ lúc Inventory Staff lắp chai đầu tiên (`spec/decisions/0006-*.md`). Đã thanh toán thì không hủy, không hoàn tiền, nhưng được đổi sang slot khác cùng giá trong `SLOT_SWAP_WINDOW_HOURS` giờ nếu chưa lắp chai (`spec/decisions/0014-*.md`) |
| 8 | Bảo hiểm hàng hóa | Mỗi lượt thuê bắt buộc chọn đúng một gói bảo quản. Chai hư hỏng khi đang do nền tảng giữ được bồi thường theo tỷ lệ và hạn mức của gói, trên giá trị chai do thương hiệu tự khai và chỉ phải chứng minh khi có sự cố |
| 9 | Khách kích hoạt lượt xịt thế nào | Mỗi slot có một nút vật lý có đèn. Thanh toán xong thì đèn nút của slot đã mua sáng; khách bấm trong `DISPENSE_PRESS_WINDOW_SEC` thì máy xịt. Quá thời gian không bấm thì mất lượt, **không hoàn tiền** — điều khoản hiện trên kiosk trước khi thanh toán. Mỗi máy chỉ phục vụ một lượt chờ bấm tại một thời điểm (`spec/decisions/0007-*.md`) |
| 10 | Ai tạo tài khoản thương hiệu | Thương hiệu **tự đăng ký** (tên thương hiệu, email, mật khẩu) → xác minh email → đồng ý hợp đồng khung → thuê slot được ngay. Platform Super Admin xác minh pháp nhân (mã số thuế, giấy phép) trước lần chi trả doanh thu đầu tiên. Super Admin vẫn tạo được thương hiệu và tài khoản Brand Admin thủ công. Tài khoản nhân sự nền tảng chỉ do Super Admin tạo (`spec/decisions/0013-*.md`) |
| 11 | Căn cứ pháp lý | Hợp đồng hai lớp: **hợp đồng khung** do nền tảng soạn, có phiên bản, thương hiệu đồng ý một lần lúc đăng ký; **phụ lục** tự sinh cho từng phiên thanh toán từ ảnh chụp giá, đồng ý trước khi trả tiền. Không thương lượng riêng (`spec/decisions/0013-*.md`) |
| 12 | Dừng bán an toàn | Máy chỉ nhận một đơn chờ thanh toán tại một thời điểm; khách hủy được đơn khi rời màn QR. Máy dừng nhận đơn mới khi đang có phiếu nạp mở hoặc đang chờ vào bảo trì (`DRAINING`), nhưng phục vụ nốt khách đã trả tiền. Slot tự tắt sau `CONSECUTIVE_FAIL_ALERT` lượt lỗi liên tiếp. Đơn đã trả tiền chờ lượt quá `PAID_QUEUE_MAX_SEC` thì thất bại và được khiếu nại hoàn tiền (`spec/decisions/0015-*.md`) |

### Quy trình hết hạn hóa đơn và thanh lý

| Mốc | Diễn biến |
|---|---|
| Trước T, bất cứ lúc nào | Brand Admin có thể báo **không gia hạn** và chọn cách nhận hàng (tự đến kho, hoặc nền tảng gửi và thương hiệu chịu phí vận chuyển). Hóa đơn **không** vào ân hạn: slot bán tới khi Inventory Staff tháo chai, doanh thu vẫn thuộc thương hiệu, hàng chờ nhận tối đa `RETURN_PICKUP_MAX_DAYS` ngày rồi mới thanh lý. Rút lại được trước T |
| T−7 ngày | Hệ thống thông báo cho Brand Admin, kèm lời mời gia hạn |
| T−3 ngày | Hệ thống thông báo lần hai |
| T (ngày hết hạn) | Hóa đơn chưa gia hạn và chưa báo không gia hạn chuyển sang thời gian ân hạn, dài mặc định `GRACE_PERIOD_DEFAULT_DAYS` ngày; Platform Super Admin sửa được cho từng hóa đơn |
| Trong ân hạn | Slot vẫn bán bình thường, doanh thu vẫn thuộc thương hiệu. Mỗi 24 giờ phát sinh một khoản phí cố định theo mức đã chụp trên hóa đơn; chưa gia hạn thì trừ vào kỳ chi trả (ADR-0037) |
| Gia hạn thành công | Thương hiệu mua gói thuê mới cho chính slot đó; phí ân hạn còn nợ được cộng vào hóa đơn gia hạn và không trừ lại vào kỳ chi trả (ADR-0058) |
| Hết ân hạn, không gia hạn | Toàn bộ hàng tồn chuyển sang sở hữu nền tảng, đánh dấu là hàng thanh lý |
| Sau thanh lý | Slot tiếp tục bán; toàn bộ doanh thu thuộc nền tảng |

**Hệ quả kiến trúc:** hệ thống quản lý hai luồng doanh thu tách biệt. Mỗi đơn hàng ghi rõ doanh thu thuộc thương hiệu hay nền tảng tại thời điểm phát sinh.

---

## Quy ước mã và ưu tiên

**Mã FR:** `FR-<MODULE>-<số>` · **Mã NFR:** `NFR-<LOẠI>-<số>`

| Ưu tiên | Ý nghĩa |
|---|---|
| **M** | Must — thuộc phạm vi MVP, bắt buộc hiện thực trong 13 tuần |
| **S** | Should — hiện thực nếu còn thời gian sau tuần 9 |
| **W** | Won't — có trong phân tích, không hiện thực, ghi vào chương Future Work |
| **X** | Bãi bỏ — giữ dòng để số hiệu và truy vết không đứt, không hiện thực, không tính vào thống kê |

Mỗi FR viết ở dạng "Hệ thống phải…", nguyên tử (một câu một yêu cầu), và kiểm chứng được.

Các FR trong nhóm DSP và IOT có chủ ngữ "Thiết bị phải…" là **ràng buộc giao diện** đối với thiết bị ngoài, không phải yêu cầu nội tại của hệ thống.

| Mã | Module | Mã | Module |
|---|---|---|---|
| AUTH | Xác thực và phân quyền | RFQ | Yêu cầu bổ sung nước hoa |
| BND | Thương hiệu và cô lập dữ liệu | ORD | Đơn hàng và thanh toán |
| USR | Người dùng và vai trò | DSP | Điều khiển lượt xịt |
| PRD | Danh mục sản phẩm | IOT | Giao tiếp thiết bị |
| MCH | Máy và slot | ALR | Cảnh báo |
| SLT | Hóa đơn thuê slot | MNT | Bảo trì |
| EXP | Ân hạn và thanh lý | RPT | Dashboard và báo cáo |
| REV | Phân tách doanh thu | AUD | Nhật ký kiểm toán |
| INV | Tồn kho và nạp nước hoa | | |

---

# PHẦN A — YÊU CẦU CHỨC NĂNG

## A1. FR-AUTH — Xác thực và phân quyền

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-AUTH-01 | Hệ thống phải cho phép người dùng đăng nhập bằng email và mật khẩu | BR-003 | M |
| FR-AUTH-02 | Hệ thống phải cấp access token có thời hạn tối đa 60 phút và refresh token có thời hạn tối đa 7 ngày sau khi đăng nhập thành công | BR-003 | M |
| FR-AUTH-03 | Hệ thống phải khóa tài khoản trong 15 phút sau 5 lần đăng nhập sai liên tiếp | BR-003 | M |
| FR-AUTH-04 | Hệ thống phải cho phép người dùng đăng xuất và vô hiệu hóa refresh token của phiên đó | BR-003 | M |
| FR-AUTH-05 | Hệ thống phải liên kết tài khoản Brand Admin với đúng một thương hiệu; tài khoản Platform Super Admin, Operations Staff và Inventory Staff không liên kết với thương hiệu nào | BR-003, BR-004 | M |
| FR-AUTH-06 | Hệ thống phải gán cho mỗi tài khoản một hoặc nhiều vai trò trong tập: Platform Super Admin, Operations Staff, Inventory Staff, Brand Admin | BR-003 | M |
| FR-AUTH-07 | Hệ thống phải giới hạn phạm vi dữ liệu của người dùng thuộc thương hiệu theo tập slot mà thương hiệu đó đang hoặc đã từng có hóa đơn thuê | BR-003, BR-012 | M |
| FR-AUTH-08 | Hệ thống phải từ chối mọi yêu cầu truy cập tài nguyên ngoài phạm vi cho phép và trả về mã lỗi 403 | BR-003 | M |
| FR-AUTH-09 | Hệ thống phải yêu cầu xác thực lại mật khẩu trước khi thực hiện hoàn tiền, ghi nhận chi trả bồi thường hoặc doanh thu cho thương hiệu, điều chỉnh tồn kho, xịt chẩn đoán, thanh lý hàng tồn hoặc thay đổi cấu hình máy | BR-002, BR-005, BR-013 | M |
| FR-AUTH-10 | Hệ thống phải thu hồi toàn bộ phiên đăng nhập đang hoạt động trong vòng 60 giây khi tài khoản bị vô hiệu hóa | BR-003 | M |
| FR-AUTH-11 | Hệ thống phải cho phép Platform Super Admin thu hồi quyền truy cập của bất kỳ người dùng hoặc thiết bị nào | BR-003 | M |
| FR-AUTH-12 | Hệ thống phải cho phép giới hạn phạm vi của Operations Staff theo danh sách địa điểm hoặc máy của nền tảng được phân công | BR-004 | S |
| FR-AUTH-13 | Hệ thống phải cho phép người dùng tự đặt lại mật khẩu qua liên kết dùng một lần gửi tới email của tài khoản, không tiết lộ email nào có tài khoản | BR-003 | M |

## A2. FR-BND — Thương hiệu và cô lập dữ liệu

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-BND-01 | Hệ thống phải cho phép Platform Super Admin tạo thương hiệu mới với tên, mã định danh, thông tin liên hệ và trạng thái | BR-003 | M |
| FR-BND-02 | Hệ thống phải cho phép Platform Super Admin cập nhật thông tin thương hiệu | BR-003 | M |
| FR-BND-03 | Hệ thống phải cho phép Platform Super Admin chuyển thương hiệu sang trạng thái ACTIVE hoặc SUSPENDED | BR-003 | M |
| FR-BND-04 | Hệ thống phải từ chối tạo đơn hàng mới trên slot thuộc thương hiệu đang ở trạng thái SUSPENDED | BR-003 | M |
| FR-BND-05 | Hệ thống phải tự động lọc mọi truy vấn dữ liệu của người dùng thuộc thương hiệu theo tập hóa đơn thuê slot của thương hiệu đó | BR-003, BR-012 | M |
| FR-BND-06 | Hệ thống phải cho phép Brand Admin quản lý tên hiển thị, logo, mô tả và thông tin liên hệ của thương hiệu mình | BR-003 | M |
| FR-BND-07 | Hệ thống phải cho phép Platform Super Admin xem dữ liệu tổng hợp của tất cả thương hiệu | BR-003, BR-009 | M |
| FR-BND-08 | Hệ thống phải không tiết lộ cho người dùng thuộc một thương hiệu bất kỳ thông tin nào về thương hiệu khác, bao gồm tên, sản phẩm và sự tồn tại của hóa đơn thuê trên cùng máy; trừ mức quan tâm của slot còn trống theo FR-SLT-62 | BR-012 | M |
| FR-BND-09 | Hệ thống phải cho phép Brand Admin khai báo mã số thuế, giấy phép kinh doanh và tài khoản doanh nghiệp nhận doanh thu của thương hiệu mình; tài khoản nhận doanh thu được lưu mã hóa (ADR-0013) | BR-009 | M |
| FR-BND-10 | Hệ thống phải cho phép Platform Super Admin ghi nhận đã xác minh pháp nhân của thương hiệu, kèm người và thời điểm xác minh (ADR-0013) | BR-008, BR-009 | M |
| FR-BND-11 | Hệ thống phải, khi thương hiệu không ở trạng thái ACTIVE, giữ tiền và hàng của thương hiệu đó (không chi trả, không lắp chai, không bàn giao, không thanh lý); khi về ACTIVE thì dời các hạn đúng bằng thời gian bị giữ (ADR-0037) | BR-009, BR-011, BR-013 | M |
| FR-BND-12 | Hệ thống phải cho phép Brand Admin gửi phiếu khiếu nại tới nền tảng cho thương hiệu của mình, gồm loại, tiêu đề, mã tham chiếu tùy chọn và nội dung (ADR-0039) | BR-008, BR-011 | M |
| FR-BND-13 | Hệ thống phải cho phép Brand Admin và Platform Super Admin trao đổi nhiều lượt trên phiếu khiếu nại và đóng phiếu; phiếu đã đóng không nhận thêm tin nhắn (ADR-0039) | BR-008, BR-011 | M |
| FR-BND-14 | Hệ thống phải cho phép Platform Super Admin xem và lọc phiếu khiếu nại của mọi thương hiệu, và báo cho bên kia mỗi khi có tin nhắn mới hoặc phiếu được đóng; người dùng thuộc thương hiệu chỉ thấy phiếu của thương hiệu mình (ADR-0039) | BR-008, BR-012 | M |

## A3. FR-USR — Người dùng và vai trò

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-USR-01 | Hệ thống phải cho phép Platform Super Admin tạo tài khoản Brand Admin và gán cho một thương hiệu, song song với luồng thương hiệu tự đăng ký (FR-USR-06) | BR-003 | M |
| FR-USR-02 | Hệ thống phải cho phép Platform Super Admin tạo và quản lý tài khoản Operations Staff và Inventory Staff của nền tảng | BR-004 | M |
| FR-USR-03 | Hệ thống phải cho phép Platform Super Admin vô hiệu hóa bất kỳ tài khoản nào trên nền tảng | BR-003 | M |
| FR-USR-04 | Hệ thống phải cho phép Platform Super Admin đặt lại mật khẩu cho bất kỳ tài khoản nào trên nền tảng | BR-003 | M |
| FR-USR-05 | Hệ thống phải ngăn tài khoản không có vai trò Platform Super Admin tạo, sửa hoặc vô hiệu hóa tài khoản của người khác; tự đăng ký thương hiệu (FR-USR-06) là cách duy nhất tạo tài khoản mà không cần Super Admin | BR-003, BR-012 | M |
| FR-USR-06 | Hệ thống phải cho phép thương hiệu tự đăng ký bằng tên thương hiệu, email và mật khẩu, tạo cùng lúc một thương hiệu và một tài khoản Brand Admin gắn với thương hiệu đó (ADR-0013) | BR-011 | M |
| FR-USR-07 | Hệ thống phải yêu cầu tài khoản tự đăng ký xác minh email bằng mã gửi qua email trước khi đăng nhập và trước khi tạo phiên thanh toán thuê slot (ADR-0013, ADR-0040) | BR-003, BR-011 | M |
| FR-USR-08 | Hệ thống phải bắt buộc ảnh hai mặt, số và họ tên trên căn cước công dân cùng xác nhận đồng ý khi tạo tài khoản Operations Staff hoặc Inventory Staff, lưu mã hóa và chỉ cho Platform Super Admin xem có ghi nhật ký (ADR-0066) | BR-004, BR-008 | M |

## A4. FR-PRD — Danh mục sản phẩm

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-PRD-01 | Hệ thống phải cho phép Brand Admin tạo sản phẩm nước hoa với tên, mô tả, hình ảnh, tầng hương, trạng thái kinh doanh và các chất dễ gây dị ứng (không bắt buộc, ADR-0037) | BR-007, BR-011 | M |
| FR-PRD-02 | Hệ thống phải cho phép Brand Admin cập nhật (kể cả các chất dễ gây dị ứng) và ngừng kinh doanh sản phẩm của thương hiệu mình | BR-011 | M |
| FR-PRD-03 | Hệ thống phải liên kết mỗi sản phẩm với đúng một thương hiệu sở hữu | BR-003 | M |
| FR-PRD-04 | Hệ thống phải lưu giá mỗi lượt xịt của sản phẩm và áp dụng cho slot khi gán sản phẩm (ADR-0023, gộp vào FR-SLT-08) | BR-009 | S |
| FR-PRD-05 | Hệ thống phải cho phép Brand Admin ghi nhận giá bán lẻ và dung tích của chai đầy đủ, chỉ dùng để tính bồi thường (ADR-0037) | BR-013 | M |
| FR-PRD-06 | Hệ thống phải cho phép Brand Admin tạo chiến dịch khuyến mãi hoặc giá tạm thời theo khoảng thời gian | BR-007 | W |
| FR-PRD-07 | Hệ thống phải hiển thị trên kiosk, trước khi khách thanh toán, các chất dễ gây dị ứng mà thương hiệu đã khai, hoặc "Chưa có thông tin" khi chưa khai (ADR-0037) | BR-001, BR-010 | M |

## A5. FR-MCH — Máy và slot

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-MCH-01 | Hệ thống phải cho phép Platform Super Admin đăng ký máy mới với số sê-ri và định danh thiết bị duy nhất | BR-004 | M |
| FR-MCH-02 | Hệ thống phải cấp cho mỗi máy một bộ thông tin xác thực riêng để kết nối MQTT | BR-004, BR-010 | M |
| FR-MCH-03 | Hệ thống phải cho phép Platform Super Admin tạo và quản lý địa điểm với tên, địa chỉ và tọa độ; tọa độ không bắt buộc nhưng phải có đủ vĩ độ và kinh độ | BR-004 | M |
| FR-MCH-04 | Hệ thống phải cho phép Platform Super Admin gán mỗi máy cho một địa điểm | BR-004 | M |
| FR-MCH-05 | Hệ thống phải cho phép Platform Super Admin cấu hình số lượng slot và mã slot cho từng máy | BR-004 | M |
| FR-MCH-06 | Hệ thống phải cho phép cấu hình liều lượng xịt và ngưỡng cảnh báo sắp hết cho từng slot | BR-005 | M |
| FR-MCH-07 | Hệ thống phải ngăn việc gán nhiều hơn một chai đang hoạt động vào cùng một slot | BR-005 | M |
| FR-MCH-08 | Hệ thống phải hiển thị trạng thái kết nối của máy ở một trong ba giá trị: ONLINE, UNSTABLE, OFFLINE | BR-004, BR-006 | M |
| FR-MCH-09 | Hệ thống phải hiển thị chế độ hoạt động của máy ở một trong bốn giá trị: NORMAL, DRAINING (đang dừng bán chờ bảo trì, ADR-0015), MAINTENANCE, DISABLED | BR-004, BR-006 | M |
| FR-MCH-10 | Hệ thống phải hiển thị phiên bản firmware, phiên bản cấu hình và thời điểm liên lạc gần nhất của mỗi máy | BR-004 | M |
| FR-MCH-11 | Hệ thống phải cho phép Operations Staff bật hoặc tắt toàn bộ máy từ xa; tắt máy phải kèm lý do (ADR-0065) | BR-004 | M |
| FR-MCH-12 | Hệ thống phải cho phép Operations Staff bật hoặc tắt từng slot riêng lẻ từ xa | BR-004 | M |
| FR-MCH-13 | Hệ thống phải lưu lịch sử thay đổi cấu hình máy và slot | BR-008 | M |
| FR-MCH-14 | Hệ thống phải lưu lịch sử di chuyển máy giữa các địa điểm | BR-004 | S |
| FR-MCH-15 | Hệ thống phải quản lý trạng thái khả dụng của slot theo tập: AVAILABLE, UNAVAILABLE, MAINTENANCE, DISABLED | BR-002, BR-005 | M |
| FR-MCH-16 | Hệ thống phải chuyển slot sang AVAILABLE khi đồng thời thỏa: có hóa đơn ở trạng thái ACTIVE, EXPIRING, GRACE hoặc LIQUIDATED; đã gán sản phẩm và đặt giá lượt xịt; có chai đang lắp với lượng còn lại đủ cho một lượt xịt; và slot không bị tắt thủ công | BR-002, BR-005 | M |
| FR-MCH-17 | Hệ thống phải chuyển slot sang UNAVAILABLE ngay khi bất kỳ điều kiện tại FR-MCH-16 không còn thỏa | BR-002, BR-005 | M |
| FR-MCH-18 | Hệ thống phải tự chuyển slot sang MAINTENANCE khi `CONSECUTIVE_FAIL_ALERT` lệnh xịt khách hàng liên tiếp trên slot kết thúc bằng FAILED, UNKNOWN hoặc REJECTED với mã khác `PRESS_TIMEOUT` và `CMD_DUPLICATE`; slot chỉ bán lại khi Operations Staff bật lại (FR-MCH-12) (ADR-0015) | BR-002, BR-006 | M |
| FR-MCH-20 | Hệ thống phải cho Platform Super Admin ghi nhãn camera an ninh gắn với mỗi máy | BR-004 | S |
| FR-MCH-21 | Hệ thống phải dừng bán riêng slot đang có chai khi thiết bị báo bình bị rút mà slot không có phiếu nạp đang mở, và chỉ mở bán lại khi đóng phiếu nạp của slot hoặc khi Platform Super Admin/Operations Staff nhập lại đúng mã tem của chai đang lắp lúc thiết bị không báo slot trống (ADR-0062) | BR-005, BR-010 | M |
| FR-MCH-22 | Hệ thống phải cho Platform Super Admin đặt cho mỗi máy một Operations Staff và một Inventory Staff phụ trách đã có CCCD, tự giao việc phát sinh trên máy (phiếu bảo trì, cảnh báo, khiếu nại hoàn tiền, yêu cầu trích camera) cho người phụ trách đúng vai trò, và chỉ cho nhân sự tự nhận việc chưa có người (ADR-0066) | BR-004, BR-006, BR-008 | M |
| FR-MCH-23 | Hệ thống phải ghi lại, chỉ thêm không sửa, mỗi lần chai bị rút, cắm lại, mở khóa bằng mã tem kèm ảnh tem, hoặc lắp qua phiếu nạp ở một slot, kèm người chịu trách nhiệm và phiếu liên quan; tự yêu cầu trích camera khi rút không rõ người hoặc người mở khóa tự xác nhận; báo và cho Brand Admin xem nhật ký của slot mình thuê (ADR-0066) | BR-005, BR-008, BR-012 | M |

## A6. FR-SLT — Hóa đơn thuê slot

> Viết lại ngày 2026-09-25 theo `spec/decisions/0006-mua-goi-thue-slot-tu-phuc-vu-va-hoa-don.md`
> (**đã duyệt 2026-09-29**): thuê slot theo gói trả trước tự phục vụ, không ký hợp đồng, không
> duyệt tay. "Hóa đơn thuê slot" là thuật ngữ tiếng Việt của thực thể `SlotRental`.

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-SLT-01 | ~~Hệ thống phải cho phép Platform Super Admin tạo hợp đồng thuê slot gồm slot, thương hiệu, ngày bắt đầu, ngày kết thúc, phí cố định theo kỳ và tỷ lệ ăn chia doanh thu~~ — bãi bỏ theo ADR-0006; hóa đơn chỉ sinh ra từ việc thương hiệu mua gói (FR-SLT-35) | BR-009, BR-011 | X |
| FR-SLT-02 | Hệ thống phải bảo đảm mỗi slot chỉ có tối đa một hóa đơn ở trạng thái ACTIVE, EXPIRING, GRACE hoặc LIQUIDATED tại một thời điểm | BR-009 | M |
| FR-SLT-03 | Hệ thống phải cho phép một thương hiệu thuê đồng thời nhiều slot trên cùng một máy | BR-011 | M |
| FR-SLT-04 | Hệ thống phải cho phép mỗi slot của cùng một thương hiệu trên cùng một máy có sản phẩm, giá và kỳ hạn riêng biệt | BR-009, BR-011 | M |
| FR-SLT-05 | Hệ thống phải từ chối tạo hóa đơn có kỳ hạn chồng lấn với hóa đơn đang tồn tại trên cùng slot | BR-009 | M |
| FR-SLT-06 | Hệ thống phải quản lý trạng thái hóa đơn theo tập: DRAFT, ACTIVE, EXPIRING, GRACE, RENEWED, LIQUIDATED, CLOSED, TERMINATED, CANCELLED | BR-009, BR-013 | M |
| FR-SLT-07 | Hệ thống phải chỉ cho phép gán vào slot sản phẩm thuộc thương hiệu đang có hóa đơn thuê slot đó | BR-003, BR-012 | M |
| FR-SLT-08 | Hệ thống phải cho phép Brand Admin tự do đặt giá mỗi lượt xịt cho từng sản phẩm của thương hiệu mình, không bị giới hạn bởi giá sàn hay giá trần; mọi slot bán sản phẩm đó áp dụng cùng một giá (ADR-0023) | BR-009, BR-011 | M |
| FR-SLT-09 | Hệ thống phải áp dụng giá mới cho các đơn hàng tạo sau thời điểm thay đổi, không ảnh hưởng đơn hàng đang chờ thanh toán | BR-002, BR-009 | M |
| FR-SLT-10 | Hệ thống phải từ chối tạo đơn hàng mới trên slot không có hóa đơn ở trạng thái ACTIVE, EXPIRING, GRACE hoặc LIQUIDATED | BR-002, BR-009 | M |
| FR-SLT-11 | Hệ thống phải chuyển slot sang trạng thái UNAVAILABLE khi hóa đơn chuyển sang TERMINATED hoặc CLOSED | BR-009 | M |
| FR-SLT-12 | Hệ thống phải cho phép Brand Admin gia hạn bằng cách mua gói thuê mới cho chính slot mình đang thuê khi hóa đơn hiện tại ở EXPIRING hoặc GRACE, tạo hóa đơn gia hạn liên kết với hóa đơn cũ | BR-009, BR-011 | M |
| FR-SLT-13 | Hệ thống phải cho phép Platform Super Admin chấm dứt hóa đơn trước hạn kèm lý do bắt buộc, không tự động hoàn tiền | BR-009 | S |
| FR-SLT-14 | Hệ thống phải cho phép Platform Super Admin đóng hóa đơn ở trạng thái LIQUIDATED sau khi hàng thanh lý đã bán hết hoặc được tháo khỏi slot, để giải phóng slot cho hóa đơn mới | BR-009, BR-013 | M |
| FR-SLT-15 | Hệ thống phải lưu lịch sử toàn bộ hóa đơn đã từng tồn tại trên mỗi slot | BR-008, BR-009 | M |
| FR-SLT-16 | Hệ thống phải hiển thị cho Platform Super Admin tỷ lệ lấp đầy slot theo máy và theo địa điểm | BR-009 | S |
| FR-SLT-17 | Hệ thống phải tạo bảng đối soát doanh thu theo kỳ tháng dương lịch (giờ Việt Nam) cho mỗi thương hiệu, gộp toàn bộ hóa đơn của thương hiệu trong kỳ, có dòng chi tiết theo từng slot | BR-009 | M |
| FR-SLT-18 | Hệ thống phải tính trong bảng đối soát: số đơn hàng, doanh thu lượt xịt thuộc thương hiệu và số tiền nền tảng phải chuyển trả, chỉ gồm đơn có chủ sở hữu doanh thu BRAND ở trạng thái DISPENSED hoặc FORFEITED; không trừ phí cổng thanh toán hay khoản đã hoàn cho khách (ADR-0013) | BR-009 | M |
| FR-SLT-19 | Hệ thống phải cho phép Brand Admin xem danh sách slot đang trống đã có giá thuê niêm yết, theo máy và địa điểm, kèm giá niêm yết theo tháng, không kèm thông tin thương hiệu đã từng thuê trước đó, trừ mức quan tâm của slot còn trống theo FR-SLT-62 | BR-011, BR-012 | M |
| FR-SLT-20 | ~~Hệ thống phải cho phép Brand Admin gửi yêu cầu thuê một hoặc nhiều slot trống, kèm kỳ hạn mong muốn~~ — bãi bỏ theo ADR-0006; thay bằng FR-SLT-35 | BR-011 | X |
| FR-SLT-21 | ~~Hệ thống phải quản lý trạng thái yêu cầu thuê theo tập: REQUESTED, APPROVED, REJECTED, CONVERTED, CANCELLED~~ — bãi bỏ theo ADR-0006 | BR-011 | X |
| FR-SLT-22 | ~~Hệ thống phải cho phép Platform Super Admin duyệt hoặc từ chối yêu cầu thuê, kèm lý do bắt buộc khi từ chối~~ — bãi bỏ theo ADR-0006; không còn bước duyệt tay | BR-009, BR-011 | X |
| FR-SLT-23 | ~~Hệ thống phải tự động tạo hợp đồng ở trạng thái DRAFT khi yêu cầu thuê được duyệt~~ — bãi bỏ theo ADR-0006; thay bằng FR-SLT-35 | BR-009 | X |
| FR-SLT-24 | Hệ thống phải chuyển hóa đơn đã thanh toán từ DRAFT sang ACTIVE khi Inventory Staff lắp chai đầu tiên vào slot, đặt ngày bắt đầu là thời điểm lắp và ngày kết thúc bằng ngày bắt đầu cộng thời hạn gói thuê | BR-009 | M |
| FR-SLT-25 | ~~Hệ thống phải cho phép Brand Admin xem trạng thái và lịch sử các yêu cầu thuê của thương hiệu mình~~ — bãi bỏ theo ADR-0006; thay bằng FR-SLT-41 | BR-011 | X |
| FR-SLT-26 | ~~Hệ thống phải ngăn Brand Admin gửi yêu cầu thuê mới trên cùng slot khi đã tồn tại yêu cầu chưa xử lý xong~~ — bãi bỏ theo ADR-0006; thay bằng giữ chỗ ở FR-SLT-35 | BR-011 | X |
| FR-SLT-27 | Hệ thống phải cho phép Brand Admin gán đúng một sản phẩm đang kinh doanh của thương hiệu mình vào slot có hóa đơn đã thanh toán và chưa kết thúc | BR-011 | M |
| FR-SLT-28 | Hệ thống phải cho phép Brand Admin đổi sản phẩm gán cho slot khi slot chưa lắp chai và kho chưa có hàng lắp được của sản phẩm đang gán, ghi nhận thời điểm đổi và báo Inventory Staff (ADR-0035) | BR-011 | M |
| FR-SLT-29 | Hệ thống phải từ chối tạo đơn hàng tại slot chưa được gán sản phẩm hoặc chưa đặt giá lượt xịt | BR-002, BR-011 | M |
| FR-SLT-30 | Hệ thống phải cho phép Platform Super Admin quản lý danh mục gói thuê gồm tên, thời hạn theo tháng, tỷ lệ ưu đãi và trạng thái mở bán | BR-009, BR-011 | M |
| FR-SLT-31 | Hệ thống phải cho phép Platform Super Admin quản lý danh mục gói bảo quản gồm tên, mô tả quyền lợi, giá mỗi tháng, tỷ lệ bồi thường theo giá bán lẻ chai, hạn mức bồi thường và trạng thái mở bán | BR-005, BR-009 | M |
| FR-SLT-32 | Hệ thống phải cho phép Platform Super Admin đặt giá thuê niêm yết theo tháng và phí ân hạn mỗi ngày cho từng slot (ADR-0037) | BR-009 | M |
| FR-SLT-33 | Hệ thống phải chụp giá niêm yết, tỷ lệ ưu đãi, điều khoản gói bảo quản và phí ân hạn mỗi ngày vào hóa đơn lúc tạo, không thay đổi khi bảng giá thay đổi sau đó | BR-008, BR-009 | M |
| FR-SLT-34 | Hệ thống phải hiển thị cho Brand Admin các gói thuê và gói bảo quản đang mở bán cho slot đã chọn, kèm số tiền của từng lựa chọn sau ưu đãi | BR-011 | M |
| FR-SLT-35 | Hệ thống phải cho phép Brand Admin chọn một hoặc nhiều slot trống, mỗi slot một gói thuê và đúng một gói bảo quản, để tạo trong một phiên thanh toán một hóa đơn DRAFT cho mỗi slot, giữ chỗ mọi slot trong `RENTAL_CHECKOUT_HOLD_MIN` phút | BR-011 | M |
| FR-SLT-36 | Hệ thống phải tính tổng tiền hóa đơn bằng phí thuê (giá niêm yết × số tháng × (1 − tỷ lệ ưu đãi)) cộng phí bảo quản (giá gói bảo quản mỗi tháng × số tháng), kể cả hóa đơn gia hạn, và tổng tiền phiên thanh toán bằng tổng tiền các hóa đơn trong phiên (ADR-0037) | BR-009, BR-013 | M |
| FR-SLT-37 | Hệ thống phải cho phép Brand Admin thanh toán một lần toàn bộ các hóa đơn trong một phiên thanh toán qua cổng thanh toán, và bảo đảm mỗi phiên có tối đa một thanh toán đang chờ | BR-009, BR-011 | M |
| FR-SLT-38 | Hệ thống phải xác nhận thanh toán phiên thanh toán thuê slot qua webhook của cổng thanh toán theo đúng quy tắc của FR-ORD-13 đến FR-ORD-15, và khi thành công thì ghi nhận thời điểm thanh toán cho phiên và mọi hóa đơn trong phiên, và cấp cho mỗi hóa đơn một số hóa đơn duy nhất | BR-008, BR-009 | M |
| FR-SLT-39 | Hệ thống phải tự động hủy phiên thanh toán chưa thanh toán khi hết thời gian giữ chỗ, chuyển mọi hóa đơn DRAFT của phiên sang CANCELLED, và giải phóng mọi slot của phiên | BR-011 | M |
| FR-SLT-40 | Hệ thống phải cho phép Brand Admin xem và tải hóa đơn đã thanh toán, gồm số hóa đơn, slot, máy, địa điểm, gói thuê, gói bảo quản, đơn giá, ưu đãi, từng khoản tiền, tổng tiền, thời điểm thanh toán và thời hạn hiệu lực | BR-008, BR-011 | M |
| FR-SLT-41 | Hệ thống phải cho phép Brand Admin xem danh sách hóa đơn của thương hiệu mình kèm trạng thái: chờ thanh toán, chờ nạp hàng, đang hiệu lực, sắp hết hạn, ân hạn, đã thanh lý, đã kết thúc hoặc đã hủy | BR-011 | M |
| FR-SLT-42 | Hệ thống phải tự động kích hoạt hóa đơn đã thanh toán khi quá `RENTAL_MAX_STOCKING_DAYS` ngày kể từ lúc thanh toán mà chưa lắp chai, với ngày bắt đầu là thời điểm kích hoạt | BR-009 | M |
| FR-SLT-43 | Hệ thống phải thông báo cho Brand Admin khi hóa đơn được thanh toán thành công và khi hóa đơn bắt đầu hiệu lực, kèm ngày kết thúc | BR-011 | M |
| FR-SLT-44 | Hệ thống phải tính số tiền bồi thường khi chai của thương hiệu chuyển sang DAMAGED trong lúc nền tảng đang giữ, kể cả lúc chờ thương hiệu nhận hàng trả về, bằng tỷ lệ bồi thường của gói bảo quản áp dụng nhân giá trị chai đã được chứng minh, không vượt hạn mức còn lại; phạm vi tính tới lúc hàng trả được vận chuyển tới thương hiệu (ADR-0037) | BR-005, BR-008 | M |
| FR-SLT-45 | Hệ thống phải cho phép Platform Super Admin ghi nhận đã chi trả bồi thường kèm mã giao dịch, sau khi xác thực lại mật khẩu | BR-008 | M |
| FR-SLT-46 | Hệ thống phải cho phép Brand Admin xem các khoản bồi thường của thương hiệu mình và trạng thái chi trả | BR-005, BR-012 | M |
| FR-SLT-47 | Hệ thống phải cho phép Platform Super Admin xem doanh thu bán gói thuê và gói bảo quản theo khoảng thời gian, gói, máy và địa điểm | BR-009 | M |
| FR-SLT-48 | Hệ thống phải cho phép Platform Super Admin quản lý các phiên bản hợp đồng khung, mỗi thời điểm có đúng một phiên bản hiện hành (ADR-0013) | BR-008, BR-013 | M |
| FR-SLT-49 | Hệ thống phải từ chối tạo phiên thanh toán thuê slot khi thương hiệu chưa đồng ý phiên bản hợp đồng khung hiện hành, và lưu phiên bản, người đồng ý, thời điểm, địa chỉ IP và mã băm nội dung cho mỗi lần đồng ý (ADR-0013) | BR-008, BR-013 | M |
| FR-SLT-50 | Hệ thống phải sinh phụ lục cho mỗi phiên thanh toán từ ảnh chụp giá của các hóa đơn (slot, gói thuê, gói bảo quản, mức bảo vệ tối đa, phí ân hạn mỗi ngày) và yêu cầu Brand Admin đồng ý phụ lục trước khi thanh toán, lưu vết như FR-SLT-49 (ADR-0013, ADR-0037) | BR-008, BR-013 | M |
| FR-SLT-51 | Hệ thống phải xác nhận việc đồng ý hợp đồng khung và phụ lục bằng mã OTP gửi qua email (ADR-0013) | BR-008 | S |
| FR-SLT-52 | Hệ thống phải quản lý kỳ chi trả doanh thu hằng tháng cho mỗi thương hiệu theo các trạng thái DRAFT (đang cộng dồn), CONFIRMED (khóa số liệu sau khi hết tháng), PAID (đã chuyển khoản) (ADR-0013) | BR-009 | M |
| FR-SLT-53 | Hệ thống phải cho phép Platform Super Admin chuyển kỳ chi trả sang PAID kèm mã giao dịch chuyển khoản, sau khi xác thực lại, và chỉ khi thương hiệu đã được xác minh pháp nhân và có tài khoản nhận doanh thu; kỳ có số thực nhận bằng 0 chỉ cần xác nhận (ADR-0013, ADR-0037) | BR-008, BR-009 | M |
| FR-SLT-54 | Hệ thống phải cho phép Brand Admin gửi khiếu nại số liệu trên kỳ chi trả CONFIRMED, và từ chối chuyển kỳ sang PAID khi khiếu nại chưa được Platform Super Admin trả lời (ADR-0013) | BR-008, BR-009 | M |
| FR-SLT-55 | Hệ thống phải cho phép Brand Admin đổi hóa đơn đã thanh toán sang một slot trống khác có cùng giá thuê niêm yết, trong `SLOT_SWAP_WINDOW_HOURS` giờ kể từ lúc thanh toán và khi chưa lắp chai đầu tiên, tối đa một lần mỗi hóa đơn, không hoàn tiền và giữ nguyên số hóa đơn, gói thuê, gói bảo quản (ADR-0014) | BR-011 | M |
| FR-SLT-56 | Hệ thống phải từ chối tạo phiên thanh toán khi tổng số slot chưa thanh toán mà thương hiệu đang giữ chỗ, cộng dồn trên mọi phiên đang mở, vượt `BRAND_MAX_HELD_SLOTS` (ADR-0014) | BR-011 | M |
| FR-SLT-57 | Hệ thống phải tự ghi mỗi lần máy ngừng bán liên tục dài hơn `OUTAGE_COMPENSATION_MIN_HOURS` giờ, gộp các nguyên nhân nối tiếp hoặc chồng nhau và không tính lúc làm phiếu kiểm tra định kỳ (ADR-0037) | BR-009 | M |
| FR-SLT-58 | Hệ thống phải cho phép Platform Super Admin đồng ý hoặc từ chối bù ngày thuê cho mỗi lần ngừng bán, một lần duy nhất; đồng ý thì cộng số ngày làm tròn lên vào từng hóa đơn bị ảnh hưởng và miễn phí ân hạn của phần được bù (ADR-0037) | BR-008, BR-009 | M |
| FR-SLT-59 | Hệ thống phải cho phép Platform Super Admin báo gỡ máy giữa kỳ thuê, ngừng bán máy vĩnh viễn, chụp số ngày và số tiền còn lại của từng hóa đơn bị ảnh hưởng và báo thương hiệu; trong lúc chờ chọn, hóa đơn không đổi trạng thái theo thời gian và không phát sinh phí (ADR-0037) | BR-008, BR-009, BR-011 | M |
| FR-SLT-60 | Hệ thống phải cho phép Brand Admin chọn chuyển sang slot trống cùng giá thuê ở máy khác, hoặc nhận hoàn tiền, trong `RELOCATION_RESPONSE_DAYS` ngày; quá hạn thì tự chọn hoàn tiền và trả hàng tại kho; kỳ thuê đã bắt đầu chạy tiếp khi lắp chai đầu tiên ở slot mới hoặc sau `RENTAL_MAX_STOCKING_DAYS` ngày (ADR-0037) | BR-009, BR-011, BR-012 | M |
| FR-SLT-61 | Hệ thống phải cho phép Platform Super Admin ghi nhận đã hoàn tiền thuê kèm mã giao dịch, sau khi xác thực lại và cùng điều kiện với chi trả doanh thu, mỗi hóa đơn một lần (ADR-0037) | BR-008, BR-009 | M |
| FR-SLT-62 | Hệ thống phải hiển thị cho Brand Admin các địa điểm còn slot trống trên bản đồ và mức quan tâm của từng slot trống theo ba mức LOW, MEDIUM, HIGH, tính từ số đơn từ trước tới nay của slot so với các slot khác, không hiện số đơn, hạng, sản phẩm hay thương hiệu; chưa đủ dữ liệu hoặc hợp đồng khung hiện hành chưa phải v2.0 thì không hiện mức (ADR-0037) | BR-011, BR-012 | M |
| FR-SLT-63 | Hệ thống phải ghi lại từng giai đoạn mỗi hóa đơn bán một sản phẩm trên một slot, gồm sản phẩm, slot, thời điểm bắt đầu và kết thúc, khép giai đoạn khi đổi sản phẩm, đổi slot hoặc hóa đơn kết thúc, và hiển thị từng giai đoạn kèm số lượt xịt và doanh thu của đúng sản phẩm đó (ADR-0062) | BR-008, BR-009 | M |

## A7. FR-EXP — Ân hạn, gia hạn và thanh lý hàng tồn

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-EXP-01 | Hệ thống phải thông báo cho Brand Admin khi hóa đơn còn 7 ngày là hết hạn, kèm lời mời gia hạn | BR-009, BR-013 | M |
| FR-EXP-02 | Hệ thống phải thông báo lần hai cho Brand Admin khi hóa đơn còn 3 ngày là hết hạn | BR-009, BR-013 | M |
| FR-EXP-03 | Hệ thống phải gộp các hóa đơn của cùng một thương hiệu hết hạn trong cùng ngày thành một thông báo duy nhất liệt kê đầy đủ các slot | BR-013 | M |
| FR-EXP-04 | Hệ thống phải ghi nhật ký kiểm toán cho mỗi lần gửi thông báo hết hạn, kèm thời điểm và người nhận | BR-008, BR-013 | M |
| FR-EXP-05 | Hệ thống phải chuyển hóa đơn sang trạng thái EXPIRING khi còn 7 ngày là hết hạn | BR-009 | M |
| FR-EXP-06 | Hệ thống phải chuyển hóa đơn sang trạng thái GRACE khi đến ngày hết hạn mà chưa có hóa đơn gia hạn và thương hiệu chưa báo không gia hạn (FR-EXP-23) | BR-013 | M |
| FR-EXP-07 | Hệ thống phải đặt ngày kết thúc ân hạn mặc định bằng ngày hết hạn cộng `GRACE_PERIOD_DEFAULT_DAYS` ngày khi hóa đơn vào GRACE, và cho phép Platform Super Admin sửa ngày đó cho từng hóa đơn (ADR-0014) | BR-013 | M |
| FR-EXP-08 | Hệ thống phải cho phép slot tiếp tục tiếp nhận đơn hàng trong thời gian ân hạn | BR-013 | M |
| FR-EXP-09 | Hệ thống phải ghi nhận doanh thu phát sinh trong thời gian ân hạn thuộc về thương hiệu | BR-013 | M |
| FR-EXP-10 | Hệ thống phải ghi một khoản phí lưu kho cố định cho mỗi 24 giờ ân hạn của hóa đơn, theo mức đã chụp trên hóa đơn và không phụ thuộc số chai (ADR-0037) | BR-013 | S |
| FR-EXP-11 | Hệ thống phải hiển thị cho Brand Admin số phí ân hạn đã phát sinh, đã trừ, còn phải trừ và ngày kết thúc ân hạn | BR-013 | S |
| FR-EXP-12 | Hệ thống phải cộng phí ân hạn còn nợ vào hóa đơn gia hạn và không trừ lại khoản đã thu vào kỳ chi trả doanh thu (ADR-0058) | BR-009, BR-013 | S |
| FR-EXP-13 | Hệ thống phải chuyển hóa đơn sang trạng thái RENEWED và dừng tính phí ân hạn khi thương hiệu gia hạn thành công, tức là khi hóa đơn gia hạn đã thanh toán bắt đầu hiệu lực | BR-013 | M |
| FR-EXP-14 | Hệ thống phải chuyển hóa đơn sang trạng thái LIQUIDATED khi hết thời gian ân hạn mà chưa gia hạn | BR-013 | M |
| FR-EXP-15 | Hệ thống phải chuyển quyền sở hữu toàn bộ chai còn tồn của thương hiệu tại slot đó sang nền tảng khi hóa đơn chuyển sang LIQUIDATED | BR-013 | M |
| FR-EXP-16 | Hệ thống phải ghi nhận thời điểm thanh lý và hóa đơn nguồn cho mỗi chai bị thanh lý | BR-008, BR-013 | M |
| FR-EXP-17 | Hệ thống phải cho phép slot tiếp tục tiếp nhận đơn hàng sau khi thanh lý, bán hàng tồn thuộc sở hữu nền tảng | BR-013 | M |
| FR-EXP-18 | Hệ thống phải cho phép Platform Super Admin đặt giá lượt xịt cho slot đang bán hàng thanh lý | BR-013 | M |
| FR-EXP-19 | Hệ thống phải thông báo cho Brand Admin khi hàng tồn của họ bị thanh lý, kèm danh sách chai và lượng còn lại ước tính (ADR-0019) | BR-013 | M |
| FR-EXP-20 | Hệ thống phải chấm dứt quyền truy cập của thương hiệu tới dữ liệu giao dịch phát sinh sau thời điểm thanh lý trên slot đó | BR-012, BR-013 | M |
| FR-EXP-21 | Hệ thống phải ghi nhật ký kiểm toán cho mọi sự kiện chuyển sang ân hạn, gia hạn, thanh lý và đóng hóa đơn | BR-008 | M |
| FR-EXP-22 | Hệ thống phải áp dụng quy trình ân hạn và thanh lý độc lập cho từng hóa đơn, kể cả khi cùng thương hiệu có nhiều slot trên cùng máy | BR-013 | M |
| FR-EXP-23 | Hệ thống phải cho phép Brand Admin báo không gia hạn hóa đơn bất cứ lúc nào trước ngày hết hạn, kèm cách nhận hàng trả về: tự đến kho lấy, hoặc nền tảng gửi về địa chỉ thương hiệu và thương hiệu chịu phí vận chuyển (ADR-0014) | BR-013 | M |
| FR-EXP-24 | Hệ thống phải cho phép Brand Admin rút lại việc báo không gia hạn trước ngày hết hạn (ADR-0014) | BR-013 | M |
| FR-EXP-25 | Hệ thống phải giữ hóa đơn đã báo không gia hạn ở ACTIVE hoặc EXPIRING tới ngày hết hạn, không chuyển sang GRACE và không tính phí ân hạn; slot tiếp tục bán tới khi Inventory Staff tháo chai, doanh thu tới lúc đó thuộc thương hiệu (ADR-0014) | BR-009, BR-013 | M |
| FR-EXP-26 | Hệ thống phải lập phiếu trả hàng khi Inventory Staff tháo chai của hóa đơn đã báo không gia hạn, ghi lượng còn lại ước tính của từng chai, chuyển chai sang RETURNED_TO_BRAND, chuyển hóa đơn sang CLOSED và thông báo cho Brand Admin kèm danh sách chai (ADR-0014, ADR-0019) | BR-005, BR-013 | M |
| FR-EXP-27 | Hệ thống phải cho phép Inventory Staff ghi nhận bàn giao hàng trả về gồm người nhận, thời điểm và mã vận đơn nếu gửi (ADR-0014) | BR-008, BR-013 | M |
| FR-EXP-28 | Hệ thống phải chuyển quyền sở hữu hàng trả về sang nền tảng như thanh lý (FR-EXP-15, 16) khi quá `RETURN_PICKUP_MAX_DAYS` ngày kể từ lúc hàng sẵn sàng mà thương hiệu chưa nhận, và thông báo cho Brand Admin 3 ngày trước hạn đó (ADR-0014) | BR-013 | M |
| FR-EXP-29 | Hệ thống phải yêu cầu ít nhất một ảnh đóng gói trước khi bàn giao phiếu trả hàng gửi qua vận chuyển, và không cho sửa ảnh sau khi bàn giao (ADR-0037) | BR-008, BR-013 | M |
| FR-EXP-30 | Hệ thống phải cho phép Brand Admin xác nhận đã nhận hàng gửi trả, và tự ghi đã nhận đúng `RETURN_AUTO_RECEIVE_DAYS` ngày sau khi bàn giao nếu chưa xác nhận (ADR-0037) | BR-008, BR-013 | M |
| FR-EXP-31 | Hệ thống phải cho phép Brand Admin báo chai hỏng khi vận chuyển trong `RETURN_DAMAGE_REPORT_HOURS` giờ kể từ lúc nhận hàng, mỗi chai một lần; Platform Super Admin không phải người bàn giao duyệt hoặc từ chối, và duyệt thì tính bồi thường theo gói của hóa đơn trên phiếu (ADR-0037) | BR-008, BR-013 | M |

## A8. FR-REV — Phân tách doanh thu

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-REV-01 | Hệ thống phải gán cho mỗi đơn hàng một giá trị chủ sở hữu doanh thu là BRAND hoặc PLATFORM tại thời điểm tạo đơn | BR-009, BR-013 | M |
| FR-REV-02 | Hệ thống phải xác định chủ sở hữu doanh thu là PLATFORM khi slot đang bán hàng đã thanh lý, và là BRAND trong các trường hợp còn lại | BR-013 | M |
| FR-REV-03 | Hệ thống phải giữ nguyên chủ sở hữu doanh thu của đơn hàng đã tạo, kể cả khi quyền sở hữu hàng tồn thay đổi sau đó | BR-008, BR-013 | M |
| FR-REV-04 | Hệ thống phải cho phép Platform Super Admin xem doanh thu tách theo hai nguồn: doanh thu thuộc thương hiệu và doanh thu thuộc nền tảng | BR-009, BR-013 | M |
| FR-REV-05 | Hệ thống phải chỉ tính vào bảng quyết toán của thương hiệu các đơn hàng có chủ sở hữu doanh thu là BRAND | BR-009 | M |
| FR-REV-06 | Hệ thống phải không hiển thị cho Brand Admin các đơn hàng có chủ sở hữu doanh thu là PLATFORM | BR-012, BR-013 | M |
| FR-REV-07 | Hệ thống phải cho phép Platform Super Admin xem báo cáo doanh thu hàng thanh lý theo slot, máy và khoảng thời gian | BR-013 | S |
| FR-REV-08 | Hệ thống phải, khi chốt kỳ chi trả, trừ phí ân hạn từ khoản cũ nhất tới khi hết doanh thu của kỳ, chuyển phần chưa trừ sang kỳ sau, và miễn phần còn dư của hóa đơn đã thanh lý sau khi chốt tháng hết ân hạn (ADR-0037) | BR-009, BR-013 | M |

## A9. FR-INV — Tồn kho và nạp nước hoa

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-INV-01 | Hệ thống phải cho phép Inventory Staff tạo lô nước hoa với thương hiệu sở hữu, sản phẩm, số lô, số lượng và ngày nhập; hạn sử dụng do Brand Admin khai | BR-005 | M |
| FR-INV-02 | Hệ thống phải cho phép đăng ký từng chai nước hoa với một mã định danh duy nhất | BR-005 | M |
| FR-INV-03 | Hệ thống phải ghi nhận cho mỗi chai chủ sở hữu là một thương hiệu cụ thể hoặc là nền tảng | BR-005, BR-013 | M |
| FR-INV-04 | Hệ thống phải quản lý trạng thái chai theo tập: IN_STOCK, INSTALLED, LOW, EMPTY, DAMAGED, EXPIRED, LIQUIDATED, RETURNED_TO_BRAND | BR-005, BR-013 | M |
| FR-INV-05 | Hệ thống phải ghi nhận dung tích ban đầu của chai khi đăng ký chai (ADR-0019) | BR-005 | M |
| FR-INV-06 | Hệ thống phải từ chối gán vào slot chai thuộc thương hiệu không có hóa đơn thuê slot đó | BR-003, BR-012 | M |
| FR-INV-07 | Hệ thống phải cảnh báo khi Inventory Staff gán chai có sản phẩm không khớp với sản phẩm cấu hình cho slot | BR-005 | M |
| FR-INV-08 | Hệ thống phải từ chối gán chai đã quá hạn sử dụng vào slot | BR-005 | M |
| FR-INV-09 | Hệ thống phải ước tính lượng còn lại của mỗi slot dựa trên số lượt xịt thành công và lượng tiêu thụ trung bình đã hiệu chuẩn | BR-005 | M |
| FR-INV-10 | Hệ thống phải cập nhật lượng còn lại sau mỗi lượt xịt khách hàng hoặc lượt xịt chẩn đoán thành công | BR-005 | M |
| FR-INV-11 | Hệ thống phải sinh cảnh báo sắp hết khi lượng còn lại xuống dưới ngưỡng đã cấu hình cho slot | BR-005 | M |
| FR-INV-12 | Hệ thống phải chuyển slot sang trạng thái UNAVAILABLE khi lượng còn lại không đủ cho một lượt xịt | BR-005 | M |
| FR-INV-13 | Hệ thống phải lưu cho mỗi phiên nạp: người thực hiện, thời điểm, máy, slot, chai cũ và chai mới, liên kết với phiếu nạp tương ứng (FR-INV-29); lượng còn lại của chai cũ lấy theo ước tính (ADR-0019) | BR-005, BR-008 | M |
| FR-INV-14 | Hệ thống phải cung cấp checklist nạp nước hoa mà Inventory Staff phải hoàn thành trước khi đóng phiếu nạp | BR-005 | M |
| FR-INV-15 | Hệ thống phải cung cấp quy trình tháo chai khỏi slot và trả về kho, ghi nhận lượng còn lại ước tính tại thời điểm tháo (ADR-0019) | BR-005, BR-013 | M |
| FR-INV-16 | Hệ thống phải cho phép ghi nhận điều chỉnh tồn kho kèm lý do bắt buộc | BR-005 | M |
| FR-INV-17 | Hệ thống phải lưu lịch sử lắp, nạp, tháo, điều chỉnh, thanh lý và hủy bỏ của từng chai | BR-005, BR-008 | M |
| FR-INV-18 | ~~Hệ thống phải so sánh lượng tiêu thụ tính theo số lượt xịt với số đo từ load cell của cùng slot~~ — bãi bỏ theo ADR-0019; máy không có load cell | BR-005 | X |
| FR-INV-19 | ~~Hệ thống phải sinh cảnh báo nghi ngờ rò rỉ khi khối lượng đo được giảm quá 20% so với lượng tiêu thụ tính theo số lượt xịt trong cùng khoảng thời gian~~ — bãi bỏ theo ADR-0019; không có số đo khối lượng | BR-005 | X |
| FR-INV-20 | Hệ thống phải gửi thông báo cho Inventory Staff và Brand Admin của lô khi lô nước hoa còn dưới 30 ngày là hết hạn, mỗi lô một lần (ADR-0038) | BR-005 | S |
| FR-INV-21 | Hệ thống phải cho phép tạo báo cáo tồn kho theo thương hiệu, sản phẩm, lô, máy, slot và khoảng thời gian | BR-005, BR-007 | M |
| FR-INV-22 | Hệ thống phải cho phép Brand Admin khai báo lô hàng gửi đến kho nền tảng, gồm sản phẩm, số lượng chai, dung tích mỗi chai, hạn sử dụng và ngày dự kiến gửi | BR-005 | M |
| FR-INV-23 | Hệ thống phải quản lý trạng thái khai báo gửi hàng theo tập: DECLARED, RECEIVED, DISCREPANCY, CANCELLED | BR-005 | M |
| FR-INV-24 | Hệ thống phải cho phép Inventory Staff đối chiếu số lượng thực nhận với khai báo của Brand Admin khi tiếp nhận lô hàng | BR-005 | M |
| FR-INV-25 | Hệ thống phải chuyển khai báo sang trạng thái DISCREPANCY và yêu cầu ghi chú bắt buộc khi số lượng thực nhận hoặc dung tích chai thực nhận khác khai báo (ADR-0038) | BR-005 | M |
| FR-INV-26 | Hệ thống phải tự động tạo lô nước hoa theo FR-INV-01, liên kết với khai báo gửi hàng, khi Inventory Staff xác nhận đã tiếp nhận | BR-005, BR-008 | M |
| FR-INV-27 | Hệ thống phải cho phép Brand Admin xem trạng thái và lịch sử các lần gửi hàng của thương hiệu mình | BR-005 | M |
| FR-INV-28 | Hệ thống phải thông báo cho Inventory Staff khi có khai báo gửi hàng mới | BR-005 | S |
| FR-INV-29 | Hệ thống phải cho phép Inventory Staff mở phiếu nạp cho một slot trước khi thao tác, ghi nhận máy, slot, người thực hiện và thời điểm mở phiếu | BR-005 | M |
| FR-INV-30 | Hệ thống phải, khi máy có phiếu nạp còn mở: tạm ngưng cảnh báo cửa mở quá hạn theo FR-ALR-03, từ chối tạo đơn mới trên cả máy và không tạo lệnh xịt cho đơn đang chờ lượt (ADR-0015) | BR-005, BR-006, BR-010 | M |
| FR-INV-31 | Hệ thống phải yêu cầu Inventory Staff đóng phiếu nạp khi hoàn tất; tại thời điểm đóng phiếu, hệ thống khôi phục giám sát cảnh báo cửa mở và cho máy nhận đơn trở lại | BR-005, BR-006 | M |
| FR-INV-32 | Hệ thống phải từ chối mở phiếu nạp trên máy còn lệnh xịt khách hàng đang hiệu lực hoặc đơn đang chờ thanh toán (ADR-0015) | BR-002, BR-010 | M |
| FR-INV-33 | Hệ thống phải cho phép Brand Admin nộp giấy tờ chứng minh hàng chính hãng cho lô hàng gửi đến kho trong `RENTAL_MAX_STOCKING_DAYS` ngày kể từ lúc thanh toán hóa đơn (ADR-0013) | BR-005, BR-008 | M |
| FR-INV-34 | Hệ thống phải cho phép Platform Super Admin duyệt hoặc từ chối giấy tờ chính hãng của lô hàng, kèm lý do bắt buộc khi từ chối (ADR-0013) | BR-005, BR-008 | M |
| FR-INV-35 | Hệ thống phải từ chối lắp vào slot chai thuộc lô hàng chưa có giấy tờ chính hãng được duyệt (ADR-0013) | BR-005, BR-008 | M |
| FR-INV-38 | Hệ thống phải cho Operations Staff hoặc Platform Super Admin, không phải người đã nạp, gắn đoạn video hoặc ảnh từ camera an ninh vào phiếu nạp; Brand Admin xem được bằng chứng phiếu nạp của thương hiệu mình | BR-005, BR-012 | M |
| FR-INV-39 | Hệ thống phải cho Brand Admin yêu cầu trích hình một phiếu nạp của thương hiệu mình trong `CAMERA_FOOTAGE_REQUEST_MAX_DAYS` ngày, và thông báo kết quả: đã đính hình hoặc không có hình kèm lý do | BR-005, BR-012 | M |
| FR-INV-40 | Hệ thống phải cho Inventory Staff mở nguyên chai gốc của một lô, rót hết sang chai nền tảng (mỗi chai tối đa `PLATFORM_BOTTLE_MAX_ML` ml), ghi phiếu chiết kèm ảnh chai gốc còn niêm phong, và in tem niêm phong cho từng chai nền tảng (ADR-0038) | BR-005, BR-008 | M |
| FR-INV-41 | Hệ thống phải chỉ cho lắp vào slot chai nền tảng, và yêu cầu nhân viên nhập đúng mã tem niêm phong trên nắp chai và xác nhận tem còn nguyên vẹn khi đóng phiếu nạp (ADR-0038) | BR-005, BR-008 | M |
| FR-INV-43 | Hệ thống phải từ chối đóng phiếu nạp khi công tắc bình của slot báo không có bình, và lưu trên phiếu trạng thái công tắc lúc đóng cùng việc có thấy bình được rút ra rồi cắm lại trong lúc phiếu mở; công tắc chưa xác định thì vẫn cho đóng và ghi rõ máy không xác nhận được bình (ADR-0062) | BR-005, BR-008 | M |

## A10. FR-RFQ — Yêu cầu bổ sung nước hoa

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-RFQ-01 | Hệ thống phải cho phép Brand Admin tạo yêu cầu bổ sung nước hoa cho slot mình đang thuê | BR-005 | M |
| FR-RFQ-02 | Hệ thống phải yêu cầu chọn lý do khi tạo yêu cầu, trong tập: LOW_STOCK, EXPIRING, PRODUCT_CHANGE | BR-005 | M |
| FR-RFQ-03 | Hệ thống phải gợi ý tạo yêu cầu bổ sung cho Brand Admin khi slot của họ đạt ngưỡng sắp hết | BR-005 | M |
| FR-RFQ-04 | Hệ thống phải quản lý trạng thái yêu cầu theo tập: SUBMITTED, ACCEPTED, REJECTED, SCHEDULED, COMPLETED, CANCELLED | BR-005 | M |
| FR-RFQ-05 | Hệ thống phải thông báo yêu cầu mới cho Platform Super Admin và Inventory Staff | BR-005 | M |
| FR-RFQ-06 | Hệ thống phải cho phép Platform Super Admin chấp nhận hoặc từ chối yêu cầu, kèm lý do bắt buộc khi từ chối | BR-005 | M |
| FR-RFQ-07 | Hệ thống phải cho phép Inventory Staff lên lịch xử lý yêu cầu đã được chấp nhận | BR-005 | S |
| FR-RFQ-08 | Hệ thống phải liên kết yêu cầu với phiên nạp thực tế khi Inventory Staff hoàn tất việc nạp | BR-005, BR-008 | M |
| FR-RFQ-09 | Hệ thống phải chuyển yêu cầu sang COMPLETED khi phiên nạp liên kết kết thúc thành công | BR-005 | M |
| FR-RFQ-10 | Hệ thống phải cho phép Brand Admin xem trạng thái và lịch sử các yêu cầu của thương hiệu mình | BR-005 | M |
| FR-RFQ-11 | Hệ thống phải không cho phép Brand Admin trực tiếp thực hiện hoặc chỉnh sửa phiên nạp | BR-005 | M |
| FR-RFQ-12 | Hệ thống phải ngăn tạo yêu cầu mới trên cùng slot khi đã tồn tại yêu cầu chưa hoàn tất | BR-005 | M |

## A11. FR-ORD — Đơn hàng và thanh toán

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-ORD-01 | Hệ thống phải hiển thị trên kiosk sản phẩm của tất cả slot đang khả dụng trên máy, kèm tên thương hiệu tương ứng | BR-001, BR-011 | M |
| FR-ORD-02 | Hệ thống phải hiển thị tên, mô tả, hình ảnh, tầng hương và giá của sản phẩm khi khách chọn một slot | BR-001 | M |
| FR-ORD-03 | Hệ thống phải cho phép khách lọc danh mục trên kiosk theo thương hiệu | BR-001 | S |
| FR-ORD-04 | Hệ thống phải chỉ cho phép tạo đơn khi máy ở trạng thái ONLINE và slot được chọn ở trạng thái AVAILABLE | BR-001, BR-002 | M |
| FR-ORD-05 | Hệ thống phải lưu định danh máy, slot, hóa đơn thuê, thương hiệu, sản phẩm, giá, loại tiền và chủ sở hữu doanh thu vào đơn hàng tại thời điểm tạo đơn | BR-002, BR-008, BR-013 | M |
| FR-ORD-06 | Hệ thống phải giữ nguyên giá đã lưu trong đơn hàng kể cả khi giá slot thay đổi sau đó | BR-002 | M |
| FR-ORD-07 | Hệ thống phải sinh cho mỗi đơn hàng một mã tham chiếu duy nhất trên toàn hệ thống | BR-002, BR-008 | M |
| FR-ORD-08 | Hệ thống phải sinh mã QR thanh toán tương ứng với mã tham chiếu của đơn hàng | BR-001 | M |
| FR-ORD-09 | Hệ thống phải gán cho mỗi đơn hàng một thời hạn thanh toán mặc định 5 phút, có thể cấu hình | BR-002 | M |
| FR-ORD-10 | Hệ thống phải quản lý trạng thái đơn hàng theo tập: CREATED, PENDING_PAYMENT, PAID, DISPENSE_REQUESTED, DISPENSED, FAILED, EXPIRED, REFUND_PENDING, REFUNDED, FORFEITED | BR-002, BR-008 | M |
| FR-ORD-11 | Hệ thống phải hiển thị trạng thái thanh toán trên kiosk và cập nhật trong vòng 3 giây kể từ khi trạng thái thay đổi | BR-001 | M |
| FR-ORD-12 | Hệ thống phải tiếp nhận thông báo kết quả thanh toán từ nhà cung cấp qua webhook | BR-002 | M |
| FR-ORD-13 | Hệ thống phải xác minh chữ ký của mỗi webhook trước khi xử lý và từ chối webhook có chữ ký không hợp lệ | BR-002 | M |
| FR-ORD-14 | Hệ thống phải xác minh mã tham chiếu, số tiền và loại tiền trong webhook khớp với đơn hàng tương ứng | BR-002 | M |
| FR-ORD-15 | Hệ thống phải bảo đảm mỗi webhook chỉ được xử lý đúng một lần, kể cả khi nhà cung cấp gửi lại nhiều lần | BR-002 | M |
| FR-ORD-16 | Hệ thống phải chuyển đơn hàng sang trạng thái EXPIRED khi quá thời hạn thanh toán mà chưa nhận được xác nhận | BR-002 | M |
| FR-ORD-17 | Hệ thống phải từ chối tạo lệnh xịt từ đơn hàng ở trạng thái FAILED, EXPIRED, REFUNDED hoặc FORFEITED | BR-002 | M |
| FR-ORD-18 | Hệ thống phải lưu toàn bộ lịch sử chuyển trạng thái của đơn hàng kèm thời điểm và nguyên nhân | BR-008 | M |
| FR-ORD-19 | Hệ thống phải đánh dấu đơn hàng cần kiểm tra thủ công khi thanh toán thành công nhưng lượt xịt thất bại, không xác định, bị thiết bị từ chối (kể cả trước khi đèn sáng) hoặc chờ lượt quá hạn (FR-ORD-34); trừ trường hợp khách không bấm nút trong thời gian chờ và trường hợp thiết bị từ chối một bản sao lệnh (`CMD_DUPLICATE`) (ADR-0011, ADR-0015) | BR-002, BR-006 | M |
| FR-ORD-20 | Hệ thống phải cho phép Operations Staff được phân công cho phiếu khiếu nại ghi nhận đã hoàn tiền thủ công kèm mã giao dịch chuyển khoản, hoặc từ chối phiếu kèm lý do (ADR-0012) | BR-002, BR-008 | M |
| FR-ORD-21 | Hệ thống phải hiển thị hướng dẫn xử lý cho khách trên kiosk khi đã thanh toán nhưng lượt xịt thất bại, kèm mã tham chiếu sự cố và mã QR sự cố (FR-ORD-28) | BR-002 | M |
| FR-ORD-22 | Hệ thống phải cho phép tìm kiếm giao dịch theo khoảng thời gian, máy, slot, địa điểm, sản phẩm, mã tham chiếu và trạng thái | BR-008 | M |
| FR-ORD-23 | Hệ thống phải cho phép đối soát giao dịch nội bộ với dữ liệu từ nhà cung cấp thanh toán và liệt kê các mục lệch | BR-008, BR-009 | S |
| FR-ORD-24 | Hệ thống phải từ chối tạo đơn hàng mới trên máy đang có lệnh xịt khách hàng chờ bấm nút | BR-002 | M |
| FR-ORD-25 | Hệ thống phải hiển thị trên kiosk, trước khi khách thanh toán, điều khoản: khách phải bấm nút sáng đèn trong `DISPENSE_PRESS_WINDOW_SEC`, quá thời gian thì mất lượt và không hoàn tiền | BR-001, BR-002 | M |
| FR-ORD-26 | Hệ thống phải hiển thị trên kiosk, khi đèn nút đã sáng, lời nhắc bấm nút kèm số slot và đồng hồ đếm ngược thời gian chờ | BR-001 | M |
| FR-ORD-27 | Hệ thống phải chuyển đơn hàng sang FORFEITED khi thiết bị báo khách không bấm nút trong thời gian chờ, không hoàn tiền và vẫn ghi nhận doanh thu theo chủ sở hữu doanh thu của đơn | BR-002, BR-009 | M |
| FR-ORD-28 | Hệ thống phải hiển thị trên kiosk một mã QR sự cố cho đơn khách đã trả tiền mà không nhận được lượt xịt hoặc đã chuyển khoản thừa, dẫn tới trang khiếu nại công khai kèm mã khiếu nại dùng một lần | BR-002 | M |
| FR-ORD-29 | Hệ thống phải cho phép khách gửi phiếu khiếu nại hoàn tiền qua trang công khai bằng mã khiếu nại, kèm email, tài khoản nhận hoàn tiền và đồng ý xử lý dữ liệu cá nhân; mỗi đơn có tối đa một phiếu; sau khi gửi hiển thị mã khiếu nại cho khách | BR-002, BR-008 | M |
| FR-ORD-30 | Hệ thống phải chỉ cho Operations Staff đang được phân công xem tài khoản nhận hoàn tiền của phiếu, sau khi xác thực lại, và ghi nhật ký mỗi lần xem không kèm dữ liệu tài khoản | BR-002, BR-008 | M |
| FR-ORD-31 | Hệ thống phải xóa tài khoản nhận hoàn tiền ngay khi phiếu đóng, và xóa thông tin liên hệ sau `REFUND_CLAIM_CONTACT_RETENTION_DAYS` ngày kể từ khi phiếu đóng | BR-002 | M |
| FR-ORD-32 | Hệ thống phải tự chuyển phiếu còn mở quá `REFUND_CLAIM_MAX_OPEN_DAYS` ngày sang EXPIRED, và sinh cảnh báo cho phiếu quá `REFUND_CLAIM_SLA_HOURS` giờ chưa xử lý | BR-002, BR-006 | M |
| FR-ORD-33 | Hệ thống phải cho kiosk hủy đơn đang chờ thanh toán khi khách xác nhận rời màn mã QR: hủy link thanh toán ở cổng và chuyển đơn sang EXPIRED với lý do `CUSTOMER_CANCELLED`; nếu cổng đã hoặc đang nhận tiền thì không hủy | BR-001, BR-002 | M |
| FR-ORD-34 | Hệ thống phải chuyển đơn đã thanh toán sang FAILED với mã `QUEUE_TIMEOUT` và đánh dấu kiểm tra thủ công khi quá `PAID_QUEUE_MAX_SEC` giây kể từ lúc thanh toán mà chưa tạo được lệnh xịt (ADR-0015) | BR-002 | M |
| FR-ORD-35 | Hệ thống phải bảo đảm mỗi máy có tối đa một đơn ở trạng thái CREATED hoặc PENDING_PAYMENT, và từ chối tạo đơn mới với `MACHINE_BUSY` khi đã có (ADR-0015) | BR-002 | M |
| FR-ORD-36 | Hệ thống phải cho khách tra cứu tiến độ và kết quả phiếu khiếu nại trên trang công khai bằng mã khiếu nại, không hiển thị tài khoản ngân hàng hay thông tin liên hệ | BR-002 | M |
| FR-ORD-37 | Hệ thống phải gửi email cho khách khi phiếu khiếu nại được tạo và khi phiếu đóng, kèm mã khiếu nại và liên kết tra cứu, không kèm tài khoản ngân hàng | BR-002 | M |
| FR-ORD-38 | Hệ thống phải cho Operations Staff được phân công gắn đoạn video hoặc ảnh từ camera an ninh độc lập vào phiếu khiếu nại, với khoảng thời gian ghi khớp thời gian giao dịch của đơn, và bắt buộc có ít nhất một bằng chứng trước khi từ chối phiếu khách khai không nhận được lượt xịt | BR-002 | M |
| FR-ORD-39 | Hệ thống phải cho khách xem bằng chứng hình ảnh của phiếu bị từ chối qua liên kết trong email, bằng đường dẫn có hạn, và ghi nhật ký mỗi lần xem | BR-002, BR-008 | M |
| FR-ORD-40 | Hệ thống phải hiển thị trên kiosk, ở trang chi tiết sản phẩm và trước khi hiện mã QR thanh toán, một cảnh báo dị ứng chung: nước hoa có thể gây kích ứng với người dị ứng, tránh xịt vào mắt và mặt | BR-001, BR-002 | M |
| FR-ORD-41 | Hệ thống phải cho phép khách gửi khiếu nại hoàn tiền qua trang công khai mà không cần mã QR sự cố, bằng cách khai mã máy, sự cố, thời điểm trả tiền, số tiền, nội dung chuyển khoản, email, tài khoản nhận hoàn tiền và đồng ý xử lý dữ liệu cá nhân | BR-002, BR-008 | M |
| FR-ORD-42 | Hệ thống phải gợi ý các đơn có khả năng khớp với thông tin khách khai, cho người được phân công nối phiếu với đúng một đơn được hoàn tiền, và không cho ghi nhận hoàn tiền khi phiếu chưa nối đơn | BR-002 | M |
| FR-ORD-43 | Hệ thống phải, sau khi đơn hàng đã thanh toán, hiển thị trên kiosk hướng dẫn đứng và đưa tay vào chỗ xịt cùng nút xác nhận đã sẵn sàng, chỉ tạo lệnh xịt khi khách xác nhận hoặc khi quá `READY_CONFIRM_MAX_SEC` giây kể từ lúc thanh toán | BR-001, BR-002 | M |

## A12. FR-DSP — Điều khiển lượt xịt an toàn

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-DSP-01 | Hệ thống phải chỉ tạo lệnh xịt sau khi đơn hàng đã chuyển sang trạng thái PAID và khách đã xác nhận sẵn sàng hoặc đã quá `READY_CONFIRM_MAX_SEC` giây kể từ lúc thanh toán (FR-ORD-43) | BR-002 | M |
| FR-DSP-02 | Hệ thống phải gán cho mỗi lệnh xịt một mã lệnh duy nhất trên toàn hệ thống | BR-002 | M |
| FR-DSP-03 | Hệ thống phải gán cho mỗi lệnh xịt định danh máy đích, định danh slot đích, thời điểm tạo và thời hạn hiệu lực | BR-002 | M |
| FR-DSP-04 | Hệ thống phải ký số mỗi lệnh xịt trước khi gửi tới thiết bị | BR-002 | M |
| FR-DSP-05 | Hệ thống phải bảo đảm mỗi đơn hàng không có quá một lệnh xịt ở trạng thái đang hiệu lực tại bất kỳ thời điểm nào | BR-002 | M |
| FR-DSP-06 | Hệ thống phải đặt thời hạn để lệnh xịt tới thiết bị và được sáng đèn chờ bấm tối đa `DISPENSE_CMD_TTL_SEC` kể từ thời điểm tạo | BR-002 | M |
| FR-DSP-07 | Thiết bị phải xác minh chữ ký của lệnh xịt và từ chối lệnh có chữ ký không hợp lệ | BR-002, BR-010 | M |
| FR-DSP-08 | Thiết bị phải từ chối lệnh xịt đã quá thời hạn hiệu lực tại thời điểm nhận lệnh | BR-002, BR-010 | M |
| FR-DSP-09 | Thiết bị phải từ chối lệnh xịt có định danh máy đích không khớp với định danh của chính nó | BR-002, BR-010 | M |
| FR-DSP-10 | Thiết bị phải lưu danh sách mã lệnh đã thực hiện và từ chối lệnh có mã trùng | BR-002, BR-010 | M |
| FR-DSP-11 | Thiết bị phải gửi xác nhận đã tiếp nhận lệnh về hệ thống ngay khi đã sáng đèn nút của slot đích, trước khi khách bấm | BR-002 | M |
| FR-DSP-12 | Thiết bị phải từ chối thực hiện lệnh xịt khi cảm biến báo cửa đang mở, cả lúc nhận lệnh lẫn lúc khách bấm nút | BR-010 | M |
| FR-DSP-13 | Thiết bị phải từ chối thực hiện lệnh xịt khi máy đang ở chế độ MAINTENANCE, cả lúc nhận lệnh lẫn lúc khách bấm nút | BR-010 | M |
| FR-DSP-14 | Thiết bị phải từ chối thực hiện lệnh xịt khi slot đích được đánh dấu là rỗng, cả lúc nhận lệnh lẫn lúc khách bấm nút | BR-005, BR-010 | M |
| FR-DSP-15 | Thiết bị phải chỉ kích hoạt cơ cấu của đúng slot đích trong một chu kỳ xịt đã hiệu chuẩn, sau khi khách bấm đúng nút của slot đích | BR-002, BR-010 | M |
| FR-DSP-16 | Thiết bị phải gửi về hệ thống kết quả thực hiện gồm mã lệnh, trạng thái thành công hoặc thất bại, thời điểm thực hiện và mã lỗi nếu có | BR-002, BR-008 | M |
| FR-DSP-17 | Hệ thống phải chỉ chuyển đơn hàng sang trạng thái DISPENSED sau khi nhận được kết quả thành công từ thiết bị | BR-002 | M |
| FR-DSP-18 | Hệ thống phải chuyển lệnh xịt sang trạng thái UNKNOWN khi không nhận được xác nhận hoặc từ chối trong `DISPENSE_RESULT_TIMEOUT_SEC` kể từ lúc gửi, hoặc không nhận được kết quả hoặc từ chối trong `DISPENSE_PRESS_WINDOW_SEC` cộng `DISPENSE_RESULT_TIMEOUT_SEC` kể từ lúc xác nhận | BR-002 | M |
| FR-DSP-19 | Hệ thống phải không tự động tạo lệnh xịt mới cho đơn hàng có lệnh ở trạng thái UNKNOWN | BR-002 | M |
| FR-DSP-20 | Hệ thống phải ghi nhận riêng các lượt xịt chẩn đoán, không tính vào doanh thu và không tính vào thống kê lượt xịt khách hàng | BR-005, BR-008 | M |
| FR-DSP-21 | Thiết bị phải sáng đèn nút của đúng slot đích, thay vì kích hoạt cơ cấu ngay, khi nhận một lệnh xịt khách hàng hợp lệ | BR-001, BR-002 | M |
| FR-DSP-22 | Thiết bị phải chỉ kích hoạt cơ cấu khi khách bấm nút của slot đích trong `DISPENSE_PRESS_WINDOW_SEC` kể từ lúc sáng đèn, và bỏ qua mọi lần bấm nút của slot khác | BR-002, BR-010 | M |
| FR-DSP-23 | Thiết bị phải kiểm tra lại các điều kiện tại FR-DSP-12 đến FR-DSP-14 đúng lúc khách bấm nút và từ chối kích hoạt nếu không còn thỏa | BR-010 | M |
| FR-DSP-24 | Thiết bị phải tắt đèn và gửi từ chối với mã `PRESS_TIMEOUT` khi hết `DISPENSE_PRESS_WINDOW_SEC` mà khách chưa bấm nút | BR-002 | M |
| FR-DSP-25 | Thiết bị phải không khôi phục trạng thái chờ bấm của bất kỳ lệnh nào sau khi khởi động lại | BR-002, BR-010 | M |
| FR-DSP-26 | Hệ thống phải bảo đảm mỗi máy có tối đa một lệnh xịt khách hàng đang hiệu lực, và chỉ tạo lệnh cho đơn đã thanh toán khi máy không còn lệnh khách hàng nào đang hiệu lực | BR-002 | M |
| FR-DSP-27 | Thiết bị phải thực hiện lệnh xịt chẩn đoán ngay khi nhận, không sáng đèn chờ bấm | BR-006 | M |

## A13. FR-IOT — Giao tiếp và giám sát thiết bị

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-IOT-01 | Thiết bị phải gửi bản tin heartbeat tới hệ thống theo chu kỳ `HEARTBEAT_INTERVAL_SEC` (5 giây, ADR-0064) | BR-004, BR-006 | M |
| FR-IOT-02 | Hệ thống phải đánh dấu máy là UNSTABLE khi thiếu từ 2 đến 3 bản tin heartbeat liên tiếp | BR-006 | M |
| FR-IOT-03 | Hệ thống phải đánh dấu máy là OFFLINE khi không nhận được heartbeat trong `MACHINE_OFFLINE_SEC` (20 giây, ADR-0064), hoặc ngay khi broker báo kết nối đang dùng của máy bị đứt (tin di chúc MQTT, ADR-0062) | BR-006 | M |
| FR-IOT-04 | Thiết bị phải gửi dữ liệu telemetry gồm trạng thái cửa, trạng thái cơ cấu xịt của từng slot và trạng thái nguồn điện; máy không có load cell nên không gửi khối lượng (ADR-0019) | BR-005, BR-006 | M |
| FR-IOT-05 | Thiết bị phải gửi sự kiện khởi động, tắt máy, kết nối lại, chuyển chế độ bảo trì, lỗi cảm biến và lỗi xịt | BR-006 | M |
| FR-IOT-06 | Hệ thống phải gửi lệnh xịt, lệnh chẩn đoán, yêu cầu báo cáo trạng thái và cập nhật cấu hình tới thiết bị qua MQTT | BR-004 | M |
| FR-IOT-07 | Hệ thống phải liên kết mỗi lệnh gửi đi với xác nhận tiếp nhận và kết quả thực hiện tương ứng | BR-002, BR-008 | M |
| FR-IOT-08 | Hệ thống phải từ chối kết nối MQTT từ thiết bị chưa đăng ký hoặc có thông tin xác thực không hợp lệ | BR-010 | M |
| FR-IOT-09 | Hệ thống phải giới hạn mỗi thiết bị chỉ được publish và subscribe trên các topic thuộc định danh máy của chính nó | BR-003, BR-010 | M |
| FR-IOT-10 | Thiết bị phải lưu tạm các sự kiện chưa gửi được vào bộ nhớ cục bộ khi mất kết nối | BR-006, BR-008 | M |
| FR-IOT-11 | Thiết bị phải gửi lại các sự kiện đã lưu tạm sau khi kết nối lại, kèm mã sự kiện để hệ thống loại bỏ bản trùng | BR-008 | M |
| FR-IOT-12 | Hệ thống phải từ chối tạo đơn hàng mới trên máy đang ở trạng thái OFFLINE | BR-002 | M |
| FR-IOT-13 | Thiết bị phải hiển thị trạng thái tạm ngưng trên kiosk khi không liên lạc được với hệ thống | BR-001, BR-010 | M |
| FR-IOT-14 | Hệ thống phải lưu lịch sử dữ liệu telemetry để phục vụ báo cáo và phân tích | BR-007 | S |
| FR-IOT-15 | Hệ thống phải hỗ trợ cập nhật firmware từ xa có xác minh chữ ký | BR-004 | W |
| FR-IOT-16 | Hệ thống phải cho tài khoản nền tảng đối chiếu theo từng slot chai hệ thống ghi với trạng thái bình máy báo, kèm số lượt và số ml đã xịt của chai đang lắp, tách lượt khách và lượt thử (ADR-0062) | BR-005, BR-008 | M |

## A14. FR-ALR — Cảnh báo

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-ALR-01 | Hệ thống phải sinh cảnh báo khi máy chuyển sang trạng thái OFFLINE | BR-006 | M |
| FR-ALR-02 | Hệ thống phải sinh cảnh báo khi slot đạt ngưỡng sắp hết hoặc chuyển sang rỗng | BR-005, BR-006 | M |
| FR-ALR-03 | Hệ thống phải sinh cảnh báo khi thiết bị báo cửa mở quá 5 phút ngoài phiên bảo trì và ngoài phiên nạp đang mở (FR-INV-29, FR-INV-30) | BR-006, BR-010 | M |
| FR-ALR-04 | Hệ thống phải sinh cảnh báo khi có `CONSECUTIVE_FAIL_ALERT` lệnh xịt khách hàng liên tiếp trên cùng một slot kết thúc bằng FAILED, UNKNOWN hoặc REJECTED với mã khác `PRESS_TIMEOUT` và `CMD_DUPLICATE`; slot đồng thời tự tắt theo FR-MCH-18 (ADR-0015) | BR-006 | M |
| FR-ALR-05 | Hệ thống phải sinh cảnh báo khi thiết bị báo lỗi cảm biến hoặc lỗi cơ cấu, kể cả khi telemetry báo cơ cấu xịt ở trạng thái `FAULT` (ADR-0038) | BR-006 | M |
| FR-ALR-06 | Hệ thống phải phân loại mỗi cảnh báo theo loại, mức độ nghiêm trọng, máy, slot, địa điểm và thời điểm phát sinh | BR-006 | M |
| FR-ALR-07 | Hệ thống phải không sinh cảnh báo mới cùng loại trên cùng đối tượng khi đã tồn tại một cảnh báo chưa xử lý | BR-006 | M |
| FR-ALR-08 | Hệ thống phải quản lý trạng thái cảnh báo theo tập: OPEN, ACKNOWLEDGED, RESOLVED, CLOSED | BR-006 | M |
| FR-ALR-09 | Hệ thống phải xác định danh sách thương hiệu bị ảnh hưởng bởi mỗi cảnh báo mức máy, dựa trên các slot đang có hóa đơn hiệu lực | BR-006, BR-012 | M |
| FR-ALR-10 | Hệ thống phải thông báo cho Brand Admin các cảnh báo ảnh hưởng đến slot của thương hiệu mình, không tiết lộ thông tin slot của thương hiệu khác | BR-006, BR-012 | M |
| FR-ALR-11 | Hệ thống phải cho phép Operations Staff tiếp nhận, phân công và đóng cảnh báo | BR-006 | M |
| FR-ALR-12 | Hệ thống phải lưu người xử lý, thời điểm tiếp nhận, nội dung xử lý và thời điểm hoàn thành của mỗi cảnh báo | BR-006, BR-008 | M |
| FR-ALR-13 | Hệ thống phải tự động tạo phiếu bảo trì cho các loại cảnh báo được cấu hình là nghiêm trọng, mỗi cảnh báo tối đa một phiếu; máy mất kết nối chỉ có phiếu sau `OFFLINE_TICKET_AFTER_MIN` phút (ADR-0038) | BR-006 | S |
| FR-ALR-14 | Hệ thống phải nâng mức cảnh báo và báo Platform Super Admin khi cảnh báo quá `ALERT_ESCALATE_AFTER_HOURS` giờ chưa xử lý; phiếu bảo trì quá hạn phải sinh cảnh báo và được nhắc lại (ADR-0037) | BR-006 | S |
| FR-ALR-15 | Hệ thống phải gửi cảnh báo vận hành qua kênh ngoài như email hoặc Zalo cho người chịu trách nhiệm (phần thông báo về tiền và hàng tách sang FR-ALR-16) | BR-006 | W |
| FR-ALR-16 | Hệ thống phải gửi email cho Brand Admin, và lưu trạng thái gửi làm bằng chứng, các thông báo: thanh toán thuê slot thành công, hóa đơn bắt đầu hiệu lực, sắp hết hạn, vào ân hạn, sắp thanh lý, đã thanh lý, hàng trả về sẵn sàng và kỳ chi trả doanh thu (ADR-0013) | BR-009, BR-013 | M |
| FR-ALR-18 | Hệ thống phải sinh cảnh báo ngay khi thiết bị báo cửa mở mà máy không ở chế độ MAINTENANCE, không có phiếu nạp đang mở và không có phiếu bảo trì đang xử lý (ADR-0038) | BR-006, BR-010 | M |
| FR-ALR-19 | Hệ thống phải sinh cảnh báo mức HIGH, báo nền tảng và thương hiệu của đúng slot, mỗi lần thiết bị báo bình bị rút khỏi slot đang có chai mà không có phiếu nạp mở, trừ khi máy ở chế độ MAINTENANCE hoặc có phiếu bảo trì đang xử lý (ADR-0062) | BR-006, BR-010 | M |

## A15. FR-MNT — Bảo trì

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-MNT-01 | Hệ thống phải cho phép Operations Staff tạo phiếu bảo trì thủ công cho một máy | BR-006 | M |
| FR-MNT-02 | Hệ thống phải cho phép phân công phiếu bảo trì cho một tài khoản Operations Staff cụ thể của nền tảng | BR-004, BR-006 | M |
| FR-MNT-03 | Hệ thống phải phân loại phiếu bảo trì theo nhóm sự cố, mức độ nghiêm trọng, độ ưu tiên và hạn xử lý | BR-006 | M |
| FR-MNT-04 | Hệ thống phải quản lý trạng thái phiếu theo tập: OPEN, ASSIGNED, IN_PROGRESS, RESOLVED, CLOSED | BR-006 | M |
| FR-MNT-05 | Hệ thống phải cho phép Operations Staff yêu cầu đưa máy vào bảo trì: máy chuyển sang DRAINING, phục vụ nốt đơn đã thanh toán và lệnh đang chạy, rồi tự chuyển sang MAINTENANCE khi không còn lệnh xịt khách hàng hiệu lực, đơn chờ thanh toán hay đơn chờ lượt (ADR-0015) | BR-006, BR-010 | M |
| FR-MNT-06 | Hệ thống phải từ chối tạo đơn hàng mới trên máy đang ở chế độ DRAINING hoặc MAINTENANCE | BR-002, BR-010 | M |
| FR-MNT-07 | Hệ thống phải thông báo cho tất cả Brand Admin có slot trên máy khi máy chuyển sang chế độ MAINTENANCE | BR-006, BR-012 | M |
| FR-MNT-08 | Hệ thống phải cho phép Operations Staff xem dữ liệu cảm biến, mã lỗi và sự kiện thiết bị gần đây của máy được phân công | BR-006 | M |
| FR-MNT-09 | Hệ thống phải cho phép Operations Staff thực hiện lượt xịt chẩn đoán trên slot được chọn sau khi xác thực lại | BR-006 | M |
| FR-MNT-10 | Hệ thống phải cho phép Operations Staff ghi kết quả chẩn đoán, nguyên nhân, biện pháp xử lý và linh kiện đã thay | BR-006, BR-008 | M |
| FR-MNT-11 | Hệ thống phải cung cấp checklist kiểm tra sau bảo trì mà Operations Staff phải hoàn thành | BR-006, BR-010 | M |
| FR-MNT-12 | Hệ thống phải từ chối đưa máy trở lại chế độ NORMAL khi máy còn phiếu bảo trì chưa xong, hoặc khi máy đã vào MAINTENANCE mà chưa có phiếu nào đạt checklist sau lần vào gần nhất (ADR-0037) | BR-006, BR-010 | M |
| FR-MNT-13 | Hệ thống phải từ chối đóng phiếu bảo trì khi chưa ghi nhận kết quả xử lý | BR-006 | M |
| FR-MNT-14 | Hệ thống phải lưu lịch sử bảo trì của từng máy | BR-006, BR-008 | M |
| FR-MNT-15 | Hệ thống phải cho phép đính kèm ghi chú và hình ảnh vào phiếu bảo trì | BR-006 | S |
| FR-MNT-16 | Hệ thống phải tính thời gian từ khi phát sinh sự cố đến khi tiếp nhận và đến khi xử lý xong | BR-006 | S |
| FR-MNT-17 | Hệ thống phải cho phép Operations Staff ép máy chuyển thẳng sang MAINTENANCE kèm lý do bắt buộc trong trường hợp khẩn cấp; đơn bị ảnh hưởng đi theo FR-ORD-19 (ADR-0015) | BR-006, BR-010 | M |
| FR-MNT-18 | Hệ thống phải duy trì lịch kiểm tra định kỳ cho mọi máy, kể cả máy chưa gán nhân viên phụ trách, với chu kỳ mặc định `PERIODIC_MAINTENANCE_DEFAULT_DAYS` ngày (ADR-0036, ADR-0037) | BR-006, BR-010 | M |
| FR-MNT-19 | Hệ thống phải tự tạo phiếu kiểm tra định kỳ và nhắc người phụ trách trước hạn `PERIODIC_MAINTENANCE_REMIND_DAYS` ngày, mỗi mốc một lần và không tạo phiếu trùng (ADR-0036, ADR-0037) | BR-006, BR-010 | M |
| FR-MNT-20 | Hệ thống phải cho phép tạo phiếu bảo hành ghi nhà cung cấp nhận bảo hành và mã phiếu bảo hành, và theo dõi phiếu ở trạng thái chờ trong lúc nhà cung cấp sửa (ADR-0038) | BR-006 | M |
| FR-MNT-21 | Hệ thống phải từ chối ghi nhận kiểm tra sau bảo trì đạt khi công tắc bình báo một slot đang có chai không thấy bình (ADR-0065) | BR-006, BR-010 | M |

## A16. FR-RPT — Dashboard và báo cáo

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-RPT-01 | Hệ thống phải hiển thị cho Platform Super Admin số lượng máy theo từng trạng thái kết nối và chế độ hoạt động | BR-006 | M |
| FR-RPT-02 | Hệ thống phải hiển thị số giao dịch và doanh thu theo ngày, tuần, tháng và khoảng thời gian tùy chọn | BR-007, BR-009 | M |
| FR-RPT-03 | Hệ thống phải hiển thị số giao dịch theo từng trạng thái đơn hàng | BR-007 | M |
| FR-RPT-04 | Hệ thống phải hiển thị tỷ lệ lượt xịt thành công, thất bại và khách bỏ lượt (FORFEITED), tổng và theo từng máy, trong đó khách bỏ lượt không tính là thất bại (ADR-0015) | BR-002, BR-007 | M |
| FR-RPT-05 | Hệ thống phải liệt kê các đơn hàng đã thanh toán nhưng chưa xác nhận được lượt xịt | BR-002, BR-006 | M |
| FR-RPT-06 | Hệ thống phải hiển thị xếp hạng sản phẩm theo số lượt được chọn, lọc theo slot, máy, địa điểm và khoảng thời gian | BR-007 | M |
| FR-RPT-07 | Hệ thống phải hiển thị tồn kho ước tính và danh sách slot sắp hết | BR-005 | M |
| FR-RPT-08 | Hệ thống phải cho phép Brand Admin xem báo cáo doanh thu và lượt xịt theo từng slot mình thuê | BR-007, BR-009 | M |
| FR-RPT-09 | Hệ thống phải cho phép Platform Super Admin xem báo cáo doanh thu theo máy, địa điểm, slot và thương hiệu | BR-009 | M |
| FR-RPT-10 | Hệ thống phải giới hạn phạm vi dữ liệu trong mọi báo cáo của người dùng thuộc thương hiệu theo tập hóa đơn thuê slot của thương hiệu đó | BR-003, BR-012 | M |
| FR-RPT-11 | Hệ thống phải không hiển thị cho Brand Admin bất kỳ chỉ số tổng hợp mức máy nào cho phép suy ra số liệu của thương hiệu khác, trừ mức quan tâm của slot còn trống theo FR-SLT-62 | BR-012 | M |
| FR-RPT-12 | Hệ thống phải chỉ hiển thị cho Brand Admin các slot thuộc hóa đơn của thương hiệu mình khi xem sơ đồ máy; các slot còn lại hiển thị là không khả dụng mà không kèm thông tin | BR-012 | M |
| FR-RPT-13 | Hệ thống phải báo cáo thời gian hoạt động, thời gian ngừng và tần suất cảnh báo theo máy (ADR-0038) | BR-006 | S |
| FR-RPT-14 | Hệ thống phải cho phép người có quyền xuất báo cáo ở định dạng CSV (ADR-0038) | BR-007 | S |
| FR-RPT-15 | Hệ thống phải chỉ cho phép Platform Super Admin xem báo cáo tổng hợp toàn nền tảng | BR-003, BR-012 | M |
| FR-RPT-16 | Hệ thống phải hiển thị tổng quan theo từng thương hiệu gồm slot đang thuê, máy, hóa đơn hết hạn gần nhất, hóa đơn quá hạn, phí lưu kho còn nợ, slot sắp hết hàng, số đơn và doanh thu trong kỳ, và cho xem chi tiết từng slot của một thương hiệu (ADR-0062) | BR-003, BR-009 | M |

## A17. FR-AUD — Nhật ký kiểm toán

| Mã | Yêu cầu | BR | Ưu tiên |
|---|---|---|---|
| FR-AUD-01 | Hệ thống phải ghi nhật ký cho mọi sự kiện đăng nhập, đăng xuất và đăng nhập thất bại | BR-008 | M |
| FR-AUD-02 | Hệ thống phải ghi nhật ký cho mọi thay đổi tài khoản, vai trò và quyền hạn | BR-008 | M |
| FR-AUD-03 | Hệ thống phải ghi nhật ký cho mọi thao tác tạo, gia hạn, chấm dứt, thanh lý và đóng hóa đơn thuê slot | BR-008, BR-009, BR-013 | M |
| FR-AUD-04 | Hệ thống phải ghi nhật ký cho mọi thay đổi giá lượt xịt và gán sản phẩm vào slot | BR-008 | M |
| FR-AUD-05 | Hệ thống phải ghi nhật ký cho mọi lệnh gửi tới thiết bị và kết quả tương ứng | BR-002, BR-008 | M |
| FR-AUD-06 | Hệ thống phải ghi nhật ký cho mọi sự kiện thanh toán và hoàn tiền | BR-008 | M |
| FR-AUD-07 | Hệ thống phải ghi nhật ký cho mọi thao tác nạp nước hoa, tháo chai, điều chỉnh tồn kho, chuyển quyền sở hữu chai và xịt chẩn đoán | BR-005, BR-008, BR-013 | M |
| FR-AUD-08 | Hệ thống phải lưu cho mỗi bản ghi nhật ký: chủ thể thực hiện, thương hiệu liên quan, hành động, đối tượng tác động, thời điểm, nguồn và dữ liệu trước và sau khi thay đổi | BR-008 | M |
| FR-AUD-09 | Hệ thống phải không cung cấp bất kỳ chức năng nào cho phép sửa hoặc xóa bản ghi nhật ký kiểm toán | BR-008 | M |
| FR-AUD-10 | Hệ thống phải cho phép Platform Super Admin tìm kiếm nhật ký theo thời gian, người dùng, máy, slot, hành động và đối tượng | BR-008 | M |
| FR-AUD-11 | Hệ thống phải cho phép truy vết từ một đơn hàng đến thanh toán, lệnh xịt, kết quả thiết bị, thay đổi tồn kho, hóa đơn thuê và hoàn tiền liên quan | BR-008 | M |

---

# PHẦN B — YÊU CẦU PHI CHỨC NĂNG

## B1. NFR-PER — Hiệu năng

| Mã | Yêu cầu | Cách kiểm chứng |
|---|---|---|
| NFR-PER-01 | Kiosk phải phản hồi thao tác chọn sản phẩm trong tối đa 500ms ở điều kiện mạng bình thường | Đo trên thiết bị thật, 50 lần lặp |
| NFR-PER-02 | Hệ thống phải hiển thị mã QR thanh toán trong tối đa 3 giây kể từ khi khách xác nhận đơn | Đo trên thiết bị thật |
| NFR-PER-03 | Thời gian từ khi hệ thống nhận webhook đến khi đèn nút của slot đích sáng tối đa `WEBHOOK_TO_ARMED_MAX_SEC` (5 giây) | Đo bằng log có dấu thời gian hai đầu |
| NFR-PER-04 | API trả kết quả trong tối đa 300ms ở phân vị 95 với 100 yêu cầu đồng thời | Kiểm thử tải |
| NFR-PER-05 | Báo cáo trên khoảng thời gian 30 ngày phải trả kết quả trong tối đa 3 giây | Đo với dữ liệu mô phỏng 30 ngày |
| NFR-PER-06 | Bảng quyết toán kỳ cho một thương hiệu có 20 hóa đơn slot phải sinh trong tối đa 10 giây | Đo với dữ liệu mô phỏng |
| NFR-PER-07 | Thời gian từ khi khách bấm nút đến khi thiết bị bắt đầu kích hoạt cơ cấu xịt tối đa `PRESS_TO_ACTUATION_MAX_MS` (300 ms) | Đo bằng log firmware có dấu thời gian ngắt nút và lệnh mở van |

## B2. NFR-REL — Độ tin cậy và khả dụng

| Mã | Yêu cầu | Cách kiểm chứng |
|---|---|---|
| NFR-REL-01 | Hệ thống phải đạt tỷ lệ khả dụng tối thiểu 95% trong giai đoạn chạy thử thực tế | Nhật ký giám sát trong 7 ngày pilot |
| NFR-REL-02 | Tỷ lệ giao dịch đã thanh toán nhưng không xác định được kết quả xịt không vượt quá 1% | Thống kê pilot |
| NFR-REL-03 | Hệ thống không được mất dữ liệu giao dịch khi backend khởi động lại giữa lúc xử lý đơn hàng | Kiểm thử chủ động ngắt dịch vụ |
| NFR-REL-04 | Thiết bị phải tự kết nối lại MQTT trong tối đa 60 giây sau khi mạng phục hồi | Kiểm thử ngắt mạng |
| NFR-REL-05 | Thiết bị phải lưu tạm tối thiểu 500 sự kiện khi mất kết nối | Kiểm thử ngắt mạng kéo dài |
| NFR-REL-06 | Cơ cấu xịt của mỗi slot phải hoạt động ổn định qua tối thiểu 1.000 chu kỳ với sai số khối lượng dưới 15% | Kiểm thử độ bền, cân điện tử 0,01g |
| NFR-REL-07 | Việc chuyển trạng thái hóa đơn theo lịch phải thực hiện đúng ngày kể cả khi hệ thống có thời gian ngừng, thông qua cơ chế bù khi khởi động lại | Kiểm thử ngắt dịch vụ qua mốc chuyển trạng thái |

## B3. NFR-SEC — Bảo mật

| Mã | Yêu cầu | Cách kiểm chứng |
|---|---|---|
| NFR-SEC-01 | Toàn bộ giao tiếp giữa kiosk, backend và web quản trị phải qua HTTPS/TLS 1.2 trở lên | Kiểm tra cấu hình |
| NFR-SEC-02 | Toàn bộ giao tiếp MQTT giữa thiết bị và broker phải qua TLS | Kiểm tra cấu hình |
| NFR-SEC-03 | Mật khẩu phải được lưu dưới dạng băm với thuật toán bcrypt hoặc argon2 | Kiểm tra cơ sở dữ liệu |
| NFR-SEC-04 | Hệ thống phải vượt qua kiểm thử truy cập chéo thương hiệu ở mức slot trên 100% endpoint có dữ liệu thuộc thương hiệu, bao gồm trường hợp hai thương hiệu cùng một máy | Bộ test tự động |
| NFR-SEC-05 | Khóa bí mật và thông tin xác thực không được lưu trong mã nguồn hoặc kho mã | Rà soát mã nguồn |
| NFR-SEC-06 | Hệ thống phải giới hạn tối đa 10 yêu cầu tạo đơn mỗi phút cho mỗi máy | Kiểm thử tải |
| NFR-SEC-07 | Mỗi thiết bị phải có thông tin xác thực riêng, không dùng chung giữa các máy | Kiểm tra cấu hình broker |
| NFR-SEC-08 | Nhật ký kiểm toán phải chỉ cho phép thêm mới, không cho sửa hoặc xóa ở mức cơ sở dữ liệu | Kiểm tra quyền và trigger |
| NFR-SEC-09 | Ảnh và số căn cước công dân của nhân sự phải được mã hóa khi lưu, không có đường dẫn công khai, chỉ Platform Super Admin xem qua đường dẫn ký hạn ngắn, mỗi lượt xem được ghi nhật ký, và bị xóa sau `STAFF_IDENTITY_RETENTION_DAYS` ngày kể từ khi tài khoản bị vô hiệu hóa (ADR-0066) | Kiểm thử tích hợp, kiểm tra CSDL không có số CCCD dạng rõ |

## B4. NFR-SAF — An toàn thiết bị

| Mã | Yêu cầu | Cách kiểm chứng |
|---|---|---|
| NFR-SAF-01 | Firmware phải giới hạn thời gian kích hoạt cơ cấu xịt ở tối đa 800ms cho mỗi chu kỳ, độc lập với logic nghiệp vụ | Kiểm thử với lệnh sai định dạng |
| NFR-SAF-02 | Máy phải có nút dừng khẩn cấp cắt nguồn cơ cấu chấp hành bằng phần cứng, không qua phần mềm | Kiểm thử với firmware bị treo |
| NFR-SAF-03 | Thiết bị phải đưa toàn bộ cơ cấu về vị trí nghỉ khi khởi động lại | Kiểm thử mất điện giữa chu kỳ |
| NFR-SAF-04 | Khoang chứa mạch điện phải tách biệt với khoang xịt bằng vách ngăn vật lý | Kiểm tra thiết kế cơ khí |
| NFR-SAF-05 | Máy phải có quạt thông gió hoạt động trong và sau mỗi lượt xịt để giảm tích tụ hơi cồn | Kiểm tra vận hành |
| NFR-SAF-06 | Nguồn cấp cho cơ cấu chấp hành phải tách khỏi nguồn cấp cho vi điều khiển | Kiểm tra sơ đồ mạch |

## B5. NFR-SCA — Khả năng mở rộng

| Mã | Yêu cầu | Cách kiểm chứng |
|---|---|---|
| NFR-SCA-01 | Nền tảng phải xử lý được heartbeat và telemetry đồng thời từ tối thiểu 50 máy | Kiểm thử bằng Device Simulator |
| NFR-SCA-02 | Thêm thương hiệu mới chỉ cần thao tác cấu hình, không cần triển khai mã nguồn hay cơ sở dữ liệu riêng | Kiểm thử quy trình |
| NFR-SCA-03 | Kiến trúc phải cho phép thêm nhà cung cấp thanh toán mới bằng cách hiện thực một adapter, không sửa logic đơn hàng | Rà soát thiết kế |
| NFR-SCA-04 | Số slot trên mỗi máy phải cấu hình được, không cố định trong mã nguồn | Kiểm thử cấu hình |
| NFR-SCA-05 | Hệ thống phải hỗ trợ một máy có slot thuộc ít nhất 4 thương hiệu khác nhau cùng lúc | Kiểm thử với dữ liệu mẫu |

## B6. NFR-USA — Khả dụng và trải nghiệm

| Mã | Yêu cầu | Cách kiểm chứng |
|---|---|---|
| NFR-USA-01 | Người dùng lần đầu phải hoàn tất một lượt trải nghiệm mà không cần hướng dẫn từ người khác | Kiểm thử với tối thiểu 10 người ngoài nhóm |
| NFR-USA-02 | Kiosk phải tự quay về màn hình chính sau 60 giây không có thao tác | Kiểm thử thời gian chờ |
| NFR-USA-03 | Mọi thông báo lỗi trên kiosk phải viết bằng ngôn ngữ thông thường, kèm hướng dẫn hành động tiếp theo | Rà soát nội dung |
| NFR-USA-04 | Giao diện kiosk phải đọc được ở khoảng cách 60cm với cỡ chữ tối thiểu 18px | Kiểm tra thiết kế |
| NFR-USA-05 | Kiosk phải hiển thị rõ thương hiệu của mỗi sản phẩm để khách phân biệt được sản phẩm của các thương hiệu khác nhau trên cùng máy | Kiểm thử với người dùng |
| NFR-USA-06 | Web quản trị phải hoạt động đúng trên Chrome, Edge và Firefox phiên bản mới nhất | Kiểm thử tương thích |
| NFR-USA-07 | Kiosk và web quản trị phải hiển thị được nhãn giao diện và thông báo hệ thống bằng cả tiếng Việt lẫn tiếng Anh, đổi ngôn ngữ ngay không cần tải lại. Nội dung do thương hiệu nhập (tên, mô tả, tầng hương sản phẩm) giữ nguyên ngôn ngữ gốc | `tests/contract/i18n-parity.test.ts` và rà soát giao diện |

## B7. NFR-MTN — Khả năng bảo trì và vận hành

| Mã | Yêu cầu | Cách kiểm chứng |
|---|---|---|
| NFR-MTN-01 | Mã nguồn phải đạt độ phủ kiểm thử tối thiểu 60% cho các module ORD, DSP, INV, SLT và REV | Báo cáo coverage |
| NFR-MTN-02 | Hệ thống phải ghi log có cấu trúc kèm mã tương quan cho mỗi đơn hàng, xuyên suốt từ tạo đơn đến kết quả xịt | Kiểm tra log |
| NFR-MTN-03 | Hệ thống phải triển khai được bằng một lệnh docker compose trên môi trường sạch | Kiểm thử triển khai |
| NFR-MTN-04 | Toàn bộ API phải có tài liệu OpenAPI sinh tự động và luôn đồng bộ với mã nguồn | Kiểm tra tài liệu |
| NFR-MTN-05 | Giao thức MQTT phải được đặc tả bằng văn bản gồm danh sách topic, cấu trúc bản tin và ví dụ | Kiểm tra tài liệu |

## B8. NFR-DAT — Dữ liệu

| Mã | Yêu cầu | Cách kiểm chứng |
|---|---|---|
| NFR-DAT-01 | Hệ thống phải lưu toàn bộ thời điểm ở múi giờ UTC và hiển thị theo múi giờ địa phương | Kiểm tra cơ sở dữ liệu |
| NFR-DAT-02 | Hệ thống phải lưu số tiền bằng kiểu số thập phân chính xác (`numeric`), không dùng kiểu dấu phẩy động | Kiểm tra lược đồ |
| NFR-DAT-03 | Hệ thống phải giữ dữ liệu giao dịch, hóa đơn thuê và nhật ký kiểm toán tối thiểu 12 tháng | Kiểm tra chính sách lưu trữ |
| NFR-DAT-04 | Hệ thống phải không lưu thông tin thẻ của khách hàng, và không lưu thông tin tài khoản ngân hàng của khách hàng ở bất kỳ đâu ngoài phiếu khiếu nại hoàn tiền. Trong phiếu khiếu nại, tài khoản nhận hoàn tiền phải được mã hóa, chỉ nhân viên được phân công xử lý phiếu xem được, và phải bị xóa khi phiếu đóng (ADR-0012) | Rà soát lược đồ dữ liệu · ràng buộc CSDL xóa khi đóng phiếu · test nhóm "Tài khoản hoàn tiền" |
| NFR-DAT-05 | Hệ thống phải có cơ chế sao lưu cơ sở dữ liệu hằng ngày trong giai đoạn chạy thử | Kiểm tra quy trình |
| NFR-DAT-06 | Trường thương hiệu và chủ sở hữu doanh thu trên đơn hàng phải là NOT NULL và bất biến sau khi tạo | Kiểm tra ràng buộc cơ sở dữ liệu |
| NFR-DAT-07 | Hệ thống phải có chỉ số duy nhất từng phần trên slot, áp dụng cho hóa đơn ở trạng thái ACTIVE, EXPIRING, GRACE và LIQUIDATED | Kiểm tra lược đồ |

---

# PHẦN C — MA TRẬN TRUY VẾT BR → FR

| BR | Module FR liên quan |
|---|---|
| BR-001 Tự trải nghiệm không cần nhân viên | ORD, IOT |
| BR-002 Một giao dịch một lượt xịt | ORD, DSP, IOT, AUD, MCH, INV |
| BR-003 Cô lập dữ liệu ở mức slot | AUTH, BND, USR, PRD, INV, RPT |
| BR-004 Nền tảng quản lý tập trung | MCH, USR, MNT, IOT |
| BR-005 Kiểm soát tồn kho | INV, RFQ, MCH, ALR, DSP |
| BR-006 Rút ngắn thời gian ngừng hoạt động | ALR, MNT, IOT, RPT |
| BR-007 Dữ liệu marketing cho thương hiệu | RPT, PRD, INV |
| BR-008 Truy vết đầu cuối | AUD, ORD, SLT, EXP, INV, MCH, BND |
| BR-009 Doanh thu từ cho thuê slot | SLT, EXP, REV, RPT, ORD, BND, ALR |
| BR-010 An toàn khi vận hành không giám sát | DSP, IOT, MNT, MCH, NFR-SAF |
| BR-011 Hạ rào cản tham gia | SLT, PRD, ORD, USR, BND |
| BR-012 Không lộ thông tin giữa các thương hiệu | BND, AUTH, RPT, ALR, EXP, REV, INV, MNT |
| BR-013 Thu hồi giá trị hàng tồn | EXP, REV, SLT, INV, PRD, AUTH, ALR |

Mỗi BR có tối thiểu một FR phục vụ; mỗi FR truy được về tối thiểu một BR. Không có FR mồ côi.

---

# PHẦN D — GHI CHÚ CHO NGƯỜI VIẾT TÀI LIỆU

**Về ngưỡng số.** Mọi con số trong tài liệu (30 giây heartbeat, 90 giây offline, 60 giây hiệu lực lệnh, 800ms kích hoạt, 5 phút thanh toán, 7 và 3 ngày thông báo hết hạn) đều là giá trị mặc định cấu hình được, không phải hằng số cứng. Nêu rõ trong đặc tả để không bị hỏi tại sao chọn con số đó.

**Về chủ ngữ "Thiết bị phải".** Theo ranh giới đã chốt, máy nằm ngoài hệ thống, nên các FR trong nhóm DSP và IOT có chủ ngữ này là ràng buộc giao diện mà thiết bị phải tuân thủ, không phải yêu cầu nội tại. Nêu ở đầu tài liệu để tránh bị hỏi về tính nhất quán.

**Về hóa đơn theo từng slot.** Một hóa đơn ứng với một slot. Thương hiệu thuê 3 slot có 3 hóa đơn độc lập, mỗi hóa đơn có kỳ hạn, sản phẩm và giá riêng, và có thể ở trạng thái khác nhau. Việc gộp nhóm xử lý ở tầng thanh toán (một phiên thanh toán cho nhiều hóa đơn, FR-SLT-35, 37 — ADR-0008), tầng thông báo (FR-EXP-03, FR-SLT-43) và tầng quyết toán (FR-SLT-17).

**Về ma trận truy vết đầy đủ.** Phần C là bảng tổng hợp. Bản nộp cần bảng chi tiết bốn cột BR → FR → Use Case → Test Case, dựng bằng bảng tính sau khi hoàn tất use case specification.

**Về việc bỏ vai trò Report Viewer.** Phiên bản trước có 6 vai trò, trong đó Report Viewer là tài khoản chỉ đọc thuộc thương hiệu. Vai trò này đã được gộp vào Brand Admin. Hệ quả: mọi người dùng của một thương hiệu đều dùng chung vai trò Brand Admin và đều đặt được giá lượt xịt. Phân quyền chi tiết trong nội bộ thương hiệu, cụ thể là tách quyền xem báo cáo khỏi quyền đặt giá, nằm ngoài phạm vi MVP và được xác định là Future Work.

Việc bỏ vai trò này từng làm mọi tài khoản trên nền tảng đều do Platform Super Admin tạo. **Từ ADR-0013 (2026-10-13), điều này không còn đúng:** thương hiệu tự đăng ký và nhận ngay một tài khoản Brand Admin (FR-USR-06); Super Admin vẫn tạo được tài khoản Brand Admin thủ công (FR-USR-01) và là người duy nhất tạo tài khoản nhân sự nền tảng (FR-USR-02, 05).

**Về khách không có tài khoản ngân hàng Việt Nam.** Cổng PayOS chỉ nhận chuyển khoản VietQR, nên khách nước ngoài không có tài khoản ngân hàng Việt Nam không thanh toán được. Đây là **giới hạn của giai đoạn pilot**, ghi trong báo cáo; hệ thống không đổi gì (ADR-0015 mục 8).

**Về việc gộp Operations Manager và Technician thành Operations Staff.** Phiên bản trước tách hai vai trò: Operations Manager (bật/tắt máy từ xa, tiếp nhận và phân công cảnh báo, tạo phiếu bảo trì, khởi tạo hoàn tiền) và Technician (chuyển máy sang MAINTENANCE, chẩn đoán, hoàn thành checklist an toàn, đóng phiếu). Hai vai trò này đều là nhân sự nội bộ nền tảng (BR-004) và không có FR nào trong BR yêu cầu tách bạch trách nhiệm giữa người điều phối và người xử lý hiện trường, nên được gộp thành một vai trò duy nhất **Operations Staff**, quản lý toàn bộ vòng đời vận hành và sự cố của máy — từ bật/tắt máy, tiếp nhận cảnh báo, tạo và tự phân công phiếu bảo trì, đến chẩn đoán và đóng phiếu. FR-MNT-02 (phân công phiếu cho một tài khoản Operations Staff cụ thể) vẫn giữ vì nền tảng có thể có nhiều tài khoản Operations Staff khác nhau phụ trách các máy/địa điểm khác nhau (xem FR-AUTH-12).

Hệ quả: tổng số vai trò trên nền tảng giảm còn 4 (Platform Super Admin, Operations Staff, Inventory Staff, Brand Admin). Ma trận kiểm thử cô lập dữ liệu ở NFR-SEC-04 (vốn xét theo thương hiệu, không theo vai trò nội bộ nền tảng) không đổi, nhưng ma trận phân quyền RBAC cần kiểm thử giảm từ 5 xuống 4 loại tài khoản.

**Về phiếu nạp của Inventory Staff và cảnh báo cửa mở.** FR-ALR-03 (bản gốc) chỉ loại trừ cảnh báo cửa mở quá 5 phút khi máy đang ở chế độ MAINTENANCE, nhưng Inventory Staff nạp/tháo chai không chuyển máy sang MAINTENANCE — dẫn đến nguy cơ báo động giả mỗi khi nạp hàng quá 5 phút. Đã bổ sung khái niệm phiếu nạp (FR-INV-29 đến FR-INV-31) làm tiền điều kiện của phiên nạp: Inventory Staff phải mở phiếu trước khi thao tác, hệ thống tạm ngưng cảnh báo cửa mở cho slot/máy có phiếu đang mở, và phục hồi giám sát khi đóng phiếu. FR-ALR-03 đã được cập nhật để tham chiếu ngoại lệ này.

**Về thứ tự cắt khi tiến độ căng.** Cắt theo thứ tự: nhóm W trước, rồi nhóm S trong RPT và MNT, rồi FR-EXP-10 đến FR-EXP-12 (phần tính phí ân hạn), rồi nhóm S trong INV. **Tuyệt đối không cắt bất kỳ FR nào trong nhóm DSP, và không cắt FR-REV-01 đến FR-REV-03** — hai nhóm này là giá trị học thuật của đồ án.

---

# PHẦN E — THỐNG KÊ PHẠM VI

| Ưu tiên | Số FR |
|---|---|
| **M — Must** (phạm vi MVP 13 tuần) | 325 |
| **S — Should** (làm nếu còn thời gian sau tuần 9) | 22 |
| **W — Won't** (chuyển sang Future Work) | 3 |
| **Tổng FR** (không tính mức X) | **350** |
| **X — Bãi bỏ** (giữ số hiệu, không tính) | 9 |
| **Tổng NFR** | **53** |

**Danh sách W:** FR-PRD-06 chiến dịch khuyến mãi · FR-IOT-15 cập nhật firmware từ xa · FR-ALR-15 cảnh báo vận hành qua kênh ngoài (phần email về tiền và hàng đã tách thành FR-ALR-16 mức M).

**Phân bố FR theo module** (không tính mức X):

| Module | Số FR | Module | Số FR |
|---|---|---|---|
| AUTH | 12 | RFQ | 12 |
| BND | 14 | ORD | 43 |
| USR | 8 | DSP | 27 |
| PRD | 6 | IOT | 16 |
| MCH | 21 | ALR | 18 |
| SLT | 50 | MNT | 21 |
| EXP | 28 | RPT | 16 |
| REV | 7 | AUD | 11 |
| INV | 34 | | |

**Ghi chú bổ sung (2026-09-15).** FR-MCH-15÷17, FR-SLT-19÷29 và FR-INV-22÷28 được thêm để lấp các khoảng trống nghiệp vụ: (1) luồng Brand Admin tự yêu cầu thuê slot và trigger kích hoạt hóa đơn DRAFT→ACTIVE (FR-SLT-19÷26), (2) hành động gán/đổi sản phẩm cho slot như một chức năng tường minh thay vì ràng buộc ngầm định (FR-SLT-27÷29), (3) định nghĩa tường minh điều kiện AVAILABLE/UNAVAILABLE của slot, hợp nhất các ràng buộc rải rác ở FR-SLT-11 và FR-INV-12 (FR-MCH-15÷17), và (4) luồng Brand Admin khai báo và Inventory Staff đối soát lô hàng gửi đến kho nền tảng theo quyết định nghiệp vụ #1 (FR-INV-22÷28).

**Ghi chú bổ sung (2026-09-16).** Sửa NFR-DAT-02 theo `spec/decisions/0002-chuan-dat-ten-va-kieu-du-lieu-csdl.md`:
yêu cầu cũ "lưu số tiền dưới dạng số nguyên theo đơn vị nhỏ nhất của loại tiền" được thay bằng "lưu
bằng kiểu số thập phân chính xác (`numeric`), không dùng kiểu dấu phẩy động". Lý do: VND không có đơn
vị nhỏ hơn đồng nên hai cách biểu diễn tương đương về tập giá trị, nhưng phép nhân doanh thu với tỷ lệ
ăn chia (`revenue_share_percent`, FR-SLT-18) cho kết quả thập phân — `numeric` giữ được phần thập phân
đến lúc chốt sổ, còn `bigint` buộc phải chọn quy tắc làm tròn ở tầng ứng dụng cho mọi phép quyết toán.
Tinh thần gốc của NFR-DAT-02 (cấm `float`/`double` vì sai số nhị phân) được giữ nguyên.

**Ghi chú bổ sung (2 — cùng ngày).** Gộp vai trò Operations Manager và Technician thành **Operations Staff** trên toàn bộ tài liệu (chi tiết lý do ở PHẦN D); tổng số vai trò giảm còn 4. Thêm FR-INV-29÷31 (phiếu nạp) và sửa FR-ALR-03 để đóng lỗ hổng báo động giả "cửa mở quá hạn" khi Inventory Staff đang nạp hàng hợp lệ ngoài phiên bảo trì.

**Ghi chú bổ sung (2026-09-25).** Đổi mô hình thuê slot theo `spec/decisions/0006-mua-goi-thue-slot-tu-phuc-vu-va-hoa-don.md` (**TV1 đã duyệt 2026-09-29**; thay thế ADR-0005 chưa từng được duyệt). Mô hình cũ là đàm phán hợp đồng: Brand Admin gửi yêu cầu, Super Admin duyệt kèm phí cố định theo kỳ và tỷ lệ ăn chia, thương hiệu khai thác slot trước rồi mới quyết toán — không có bước thu tiền trước và công nợ âm không có bảo đảm. Mô hình mới là **mua gói tự phục vụ**: Brand Admin chọn slot, chọn gói thuê 3/6/12 tháng (gói dài có ưu đãi) và bắt buộc một gói bảo quản (bảo hiểm hàng hóa), trả hết một lần qua cổng thanh toán và nhận hóa đơn; thời hạn tính từ lúc lắp chai đầu tiên. Bỏ ăn chia doanh thu. "Hợp đồng thuê slot" đổi tên thành "hóa đơn thuê slot" (định danh kỹ thuật `SlotRental` giữ nguyên). Thêm mức ưu tiên **X** (bãi bỏ) cho FR-SLT-01, 20, 21, 22, 23, 25, 26; viết lại BR-009, quyết định nghiệp vụ #5 ÷ #8, FR-SLT-06, 12, 13, 17, 18, 19, 24, 27, 29, FR-EXP-12, 13, FR-MCH-16; thêm FR-SLT-30 ÷ 47 (18 FR mức M). Hai hằng ngưỡng mới `RENTAL_CHECKOUT_HOLD_MIN`, `RENTAL_MAX_STOCKING_DAYS` đã thêm vào `spec/constraints.md` sau khi ADR được duyệt.

**Ghi chú bổ sung (2026-09-29).** Khách bấm nút vật lý để nhận lượt xịt theo `spec/decisions/0007-nut-bam-vat-ly-kich-hoat-luot-xit.md` (**TV1 đã duyệt 2026-09-29**). Mỗi slot có một nút có đèn; thanh toán xong đèn sáng, khách bấm trong `DISPENSE_PRESS_WINDOW_SEC` thì máy xịt, quá thời gian thì đơn chuyển trạng thái mới `FORFEITED` và không hoàn tiền (điều khoản hiện trước khi thanh toán). Mỗi máy tối đa một lệnh xịt khách hàng đang hiệu lực. Làm rõ BR-002; thêm quyết định nghiệp vụ #9; sửa FR-DSP-06, 08, 11÷15, 18, FR-ORD-10, 17, 19, FR-RPT-04, NFR-PER-03; thêm FR-DSP-21÷27, FR-ORD-24÷27 (11 FR mức M) và NFR-PER-07. Đếm lại bảng NFR: trước thay đổi này đã có 51 dòng dù thống kê ghi 50; nay 52.

**Ghi chú bổ sung (2026-10-13).** Hoàn tiền thủ công qua phiếu khiếu nại theo
`spec/decisions/0012-luu-tai-khoan-hoan-tien-trong-phieu-khieu-nai.md` (đã duyệt 2026-10-13). Nhóm chọn
PayOS và không dùng API hoàn tiền tự động: khách quét QR sự cố trên kiosk, gửi phiếu khiếu nại kèm tài
khoản nhận hoàn tiền, Operations Staff chuyển khoản tay rồi ghi nhận. Viết lại NFR-DAT-04 (chỉ lưu tài
khoản ngân hàng của khách trong phiếu khiếu nại, mã hóa, xóa khi phiếu đóng); FR-ORD-20 nâng từ S lên M
và viết lại; FR-ORD-21 bổ sung QR sự cố; thêm FR-ORD-28 ÷ 32 (5 FR mức M). Thống kê: M 259 → 265, S 24 →
23, tổng FR 286 → 291, ORD 27 → 32. Bốn hằng ngưỡng `REFUND_CLAIM_*` và ba mã lỗi `ORDER_NOT_CLAIMABLE`,
`CLAIM_ALREADY_OPEN`, `CLAIM_NOT_ASSIGNED` đã thêm vào `spec/constraints.md` và `spec/errors.md`.

**Ghi chú bổ sung (2026-10-14).** Áp ba ADR đã duyệt ngày 2026-10-13 vào đặc tả:

- `spec/decisions/0013-brand-tu-dang-ky-hop-dong-hai-lop-va-chi-tra-doanh-thu.md` — thương hiệu tự đăng
  ký, hợp đồng khung cộng phụ lục, chi trả doanh thu hằng tháng, email cho thông báo về tiền và hàng. Viết
  lại FR-USR-01, 05, FR-SLT-17, 18, 44, FR-AUTH-09, FR-ALR-15; thêm FR-USR-06, 07, FR-BND-09, 10,
  FR-SLT-48 ÷ 54, FR-INV-33 ÷ 35, FR-ALR-16. Sửa quyết định nghiệp vụ #5, #7, #8; thêm #10, #11; sửa ghi
  chú Phần D về việc mọi tài khoản do Super Admin tạo.
- `spec/decisions/0014-an-han-chu-dong-khong-gia-han-va-doi-slot.md` — ân hạn mặc định, chủ động không gia
  hạn và lấy hàng về, đổi slot khi mua nhầm, giới hạn giữ chỗ. Viết lại FR-EXP-06, 07, FR-INV-04; thêm
  FR-EXP-23 ÷ 28, FR-SLT-55, 56. Sửa quyết định nghiệp vụ #3, #7 và bảng quy trình hết hạn.
- `spec/decisions/0015-dung-ban-an-toan-va-bao-ve-khach-tai-may.md` — dừng bán an toàn. Viết lại
  FR-ORD-19, FR-ALR-04, FR-INV-30, 31, FR-MNT-05, 06, FR-MCH-09, FR-RPT-04; thêm FR-ORD-34, 35,
  FR-MCH-18, FR-INV-32, FR-MNT-17. FR-ORD-33 (hủy đơn từ kiosk) đã thêm trước đó. Thêm quyết định nghiệp
  vụ #12 và ghi chú giới hạn pilot cho khách không có tài khoản ngân hàng Việt Nam.

Thống kê: M 266 → 293 (bảng cũ ghi 265 vì chưa cộng FR-ORD-33), S 23 → 24, tổng FR 291 → 320. Hằng
ngưỡng mới `GRACE_PERIOD_DEFAULT_DAYS`, `RETURN_PICKUP_MAX_DAYS`, `SLOT_SWAP_WINDOW_HOURS`,
`BRAND_MAX_HELD_SLOTS`, `PAID_QUEUE_MAX_SEC` đã thêm vào `spec/constraints.md`; mã lỗi
`HOLD_LIMIT_REACHED`, `SLOT_SWAP_NOT_ALLOWED`, `EMAIL_NOT_VERIFIED`, `AGREEMENT_NOT_ACCEPTED`,
`BRAND_NOT_VERIFIED`, `QUEUE_TIMEOUT` đã thêm vào `spec/errors.md` (đã chạy `npm run spec:generate`). Thay
đổi contract (`schema.sql`, `openapi.yaml`, `mqtt.md`) **chưa** áp — làm cùng PR hiện thực của từng ADR.
Acceptance criteria cho các FR mới chưa viết trong `spec/modules/`.

**Ghi chú bổ sung (2026-10-28).** Áp `spec/decisions/0019-dem-luot-xit-thay-load-cell.md` (**TV1 đã
duyệt 2026-10-28**): máy không lắp load cell, lượng còn lại của chai theo dõi bằng số lượt xịt thành công
× liều hiệu chuẩn. Sửa FR-INV-05 (dung tích ban đầu thay khối lượng ban đầu), FR-INV-13, FR-INV-15,
FR-EXP-19, FR-EXP-26, FR-IOT-04; bãi bỏ FR-INV-18, FR-INV-19 (mức S → X) cùng hằng
`LEAK_DETECT_THRESHOLD_PCT`. NFR-REL-06 giữ nguyên — cân 0,01g ở đó là dụng cụ kiểm thử trong phòng lab.
Thống kê: S 24 → 22, tổng FR 320 → 318, mức X 7 → 9; INV 35 → 33. Contract (`schema.sql`, `openapi.yaml`,
`mqtt.md`, `data-dictionary.md`) đã áp cùng migration `1791400000000_adr-0019-bo-load-cell.sql`.

**Ghi chú bổ sung (2026-11-13).** Thêm FR-AUTH-13 (tự lấy lại mật khẩu qua email) theo
`spec/decisions/0030-quen-mat-khau-qua-email.md` (**đề xuất**, chờ TV1 duyệt). ADR-0004 chọn mật khẩu
tạm vì chưa có hạ tầng email; nay đã có (ADR-0013, ADR-0017). FR-USR-04 giữ nguyên. Thống kê: M +1,
AUTH 12 → 13. Hằng `PASSWORD_RESET_TOKEN_TTL_MIN`, `PASSWORD_RESET_RATE_LIMIT_PER_MIN` đã thêm vào
`spec/constraints.md`; không có mã lỗi mới. Contract áp cùng migration
`1791700060000_adr-0030-quen-mat-khau.sql`.

**Ghi chú bổ sung (2026-11-17).** Khách theo dõi phiếu khiếu nại theo
`spec/decisions/0031-theo-doi-phieu-khieu-nai-qua-email.md` (**đề xuất**, chờ TV1 duyệt): mã khiếu nại
ngắn `KN-XXXXX-XXXXX`, email bắt buộc, trang tra cứu công khai, email khi tạo và khi đóng phiếu. Viết lại
FR-ORD-29; thêm FR-ORD-36, 37. Thống kê: M +2, ORD +2. Hằng `REFUND_CLAIM_LOOKUP_RATE_LIMIT_PER_MIN` đã
thêm vào `spec/constraints.md`; không có mã lỗi mới. Contract áp cùng migration
`1791800000000_adr-0031-theo-doi-phieu-khieu-nai.sql`.

**Ghi chú bổ sung (2026-11-17).** Bằng chứng hình ảnh từ camera an ninh độc lập với máy theo
`spec/decisions/0032-bang-chung-camera-an-ninh-doc-lap.md` (**đề xuất**, chờ TV1 duyệt): hội đồng chỉ ra
dữ liệu do chính máy gửi về không đủ để bác khiếu nại "chưa nhận lượt xịt" hay nghi vấn tráo chai khi
nạp. Thêm FR-ORD-38, 39, FR-INV-38, 39 (mức M) và FR-MCH-20 (mức S). Thống kê: M +4, S +1; ORD +2, INV +2,
MCH +1. Bảy hằng `CAMERA_*` đã thêm vào `spec/constraints.md`; sáu mã lỗi mới ở `spec/errors.md`. Module
mới EVD (`spec/PROJECT.md`). Contract áp cùng migration `1791800060000_adr-0032-bang-chung-camera.sql`.

**Ghi chú bổ sung (2026-11-30).** Áp mục 1 của
`spec/decisions/0037-hoan-thien-theo-nhan-xet-review-1.md` (đã duyệt 2026-11-30; thay ADR-0027, sửa
ADR-0036): mở phiếu đưa máy qua DRAINING, siết điều kiện về NORMAL, kiểm tra định kỳ cho mọi máy, phiếu
quá hạn và nâng mức cảnh báo. Viết lại FR-MNT-12, FR-ALR-14; bổ sung tiêu chí cho FR-MNT-05, 11, 13; thêm
FR-MNT-18, 19. Thống kê: M +2, MNT 17 → 19. Bốn hằng mới ở `spec/constraints.md`; không có mã lỗi mới.
Contract áp cùng migration `1791800180000_adr-0037-bao-tri.sql`. Các mục khác của ADR-0037 cập nhật cùng PR
của từng mục.

**Ghi chú bổ sung (2026-12-01).** Áp mục 2 của ADR-0037: thương hiệu khai chất dễ gây dị ứng, kiosk hiển thị
trước khi thanh toán. Bổ sung FR-PRD-01, 02; thêm FR-PRD-07. Thống kê: M +1, PRD 6 → 7. Không có hằng hay mã
lỗi mới. Contract áp cùng migration `1791800300000_adr-0037-di-ung.sql`.

**Ghi chú bổ sung (2026-12-01, 2).** Áp mục 3 của ADR-0037: giữ tiền và hàng khi thương hiệu bị đình chỉ hoặc
vô hiệu hóa, dời hạn khi gỡ. Thêm FR-BND-11. Thống kê: M +1, BND +1. Thêm mã lỗi `BRAND_SUSPENDED`. Contract
áp cùng migration `1791800360000_adr-0037-dinh-chi.sql`. Phần phí ân hạn, gỡ máy và duyệt hàng hỏng cập nhật
cùng các mục 4, 6, 8.

**Ghi chú bổ sung (2026-12-01, 3).** Áp mục 4 của ADR-0037: phí ân hạn là số tiền cố định mỗi ngày theo từng
slot, ghi vào sổ riêng và trừ vào kỳ chi trả thay vì cộng vào hóa đơn gia hạn. Sửa FR-PRD-05, FR-SLT-32, 33, 36,
50, 53 và FR-EXP-10 ÷ 12; thêm FR-REV-08. Bỏ ngưỡng `GRACE_FEE_RATE_DEFAULT`. Thanh lý tay cũng bị chặn khi
thương hiệu bị giữ (FR-BND-11). Thống kê: M +1, REV +1. Contract áp cùng migration
`1791800420000_adr-0037-phi-an-han.sql`. Dữ liệu mẫu phải nạp lại, không chạy song song hai cách tính.

**Ghi chú bổ sung (2026-12-01, 4).** Áp mục 5 của ADR-0037: bù ngày thuê khi máy ngừng bán quá 24 giờ. Thêm
FR-SLT-57, 58; bổ sung FR-EXP-14 (chờ duyệt thì chưa thanh lý). Thống kê: M +2, SLT +2. Thêm ngưỡng
`OUTAGE_COMPENSATION_MIN_HOURS` và mã lỗi `OUTAGE_ALREADY_DECIDED`. Contract áp cùng migration
`1791800480000_adr-0037-bu-ngay.sql`.

**Ghi chú bổ sung (2026-12-01, 5).** Áp mục 6 của ADR-0037: gỡ máy giữa kỳ thuê. Thêm FR-SLT-59 ÷ 61; bổ sung
FR-EXP-26 (phiếu trả hàng cho hóa đơn `TERMINATED` đã chọn hoàn tiền) và FR-BND-11 (dời hạn chọn, chặn hoàn
tiền). Thống kê: M +3, SLT +3. Thêm ngưỡng `RELOCATION_RESPONSE_DAYS`, mã lỗi `MACHINE_DECOMMISSIONED` và
`RELOCATION_ALREADY_DECIDED`. Contract áp cùng migration `1791800540000_adr-0037-go-may.sql`.

**Ghi chú bổ sung (2026-12-01, 6).** Áp mục 8 của ADR-0037: hàng trả hỏng khi vận chuyển. Thêm FR-EXP-29 ÷ 31; bổ
sung FR-EXP-27 (cần ảnh đóng gói) và FR-SLT-44 (bồi thường tới lúc vận chuyển trả hàng). Thống kê: M +3,
EXP +3. Thêm ngưỡng `RETURN_AUTO_RECEIVE_DAYS`, `RETURN_DAMAGE_REPORT_HOURS` và ba mã lỗi `RETURN_*`.
Contract áp cùng migration `1791800600000_adr-0037-hang-tra-hong.sql`.

**Ghi chú bổ sung (2026-12-01, 7).** Áp mục 7 của ADR-0037: bản đồ và mức quan tâm. Thêm FR-SLT-62; bổ sung
FR-MCH-03 (tọa độ địa điểm) và ngoại lệ có giới hạn ở BR-012, FR-BND-08, FR-SLT-19, FR-RPT-11. Thống kê: M +1,
SLT +1. Thêm ngưỡng `INTEREST_MIN_RANKED_SLOTS`. Contract áp cùng migration `1791800660000_adr-0037-ban-do.sql`.

**Ghi chú bổ sung (2026-12-05).** Áp mục 1 và 3 của ADR-0038 (nhận xét Review 2): phiếu bảo trì tự tạo từ cảnh
báo nghiêm trọng và cảnh báo ngay khi cửa mở ngoài phiếu. Sửa FR-ALR-05 (lỗi cơ cấu qua telemetry), FR-ALR-13;
thêm FR-ALR-18. Thống kê: M +1, ALR +1. Thêm ngưỡng `AUTO_TICKET_DUE_HOURS`, `OFFLINE_TICKET_AFTER_MIN`.
Contract áp cùng migration `1791800720000_adr-0038-phieu-tu-dong.sql`.

**Ghi chú bổ sung (2026-12-05, 2).** Áp mục 2 của ADR-0038: phiếu bảo hành. Thêm FR-MNT-20. Thống kê: M +1;
dòng MNT trong bảng phân bố sửa thành 20 (bảng chưa cộng FR-MNT-18, 19 ở ghi chú 2026-12-01). Không có ngưỡng
hay mã lỗi mới. Contract áp cùng migration `1791800780000_adr-0038-phieu-bao-hanh.sql`.

**Ghi chú bổ sung (2026-12-06).** Áp mục 7 của ADR-0038: FR-INV-20 gửi thông báo thay cho cảnh báo, mỗi lô một
lần. Thống kê không đổi. Dùng ngưỡng có sẵn `BATCH_EXPIRY_WARN_DAYS`; không đổi lược đồ.

**Ghi chú bổ sung (2026-12-06, 2).** Áp mục 4 của ADR-0038: dung tích chai khai báo lấy theo sản phẩm, kho ghi
dung tích thực nhận, lệch dung tích cũng là DISCREPANCY, lô hiện chuỗi ml. Sửa AC của FR-INV-22, 24, 25, 26.
Thống kê không đổi. Contract áp cùng migration `1791800840000_adr-0038-dung-tich-nhan.sql`.

**Ghi chú bổ sung (2026-12-07).** Áp mục 5 của ADR-0038: kho chiết chai gốc sang chai nền tảng có tem niêm
phong, chỉ chai nền tảng được lắp. Thêm FR-INV-40, 41; sửa AC của FR-INV-21, 26, 31, 36, FR-SLT-44 (bồi thường
theo ml còn trong chai), FR-EXP-15, 26 (bỏ qua chai đã chiết). Thống kê: M +2, INV +2. Thêm hằng
`PLATFORM_BOTTLE_MAX_ML`, `DECANT_LOSS_MAX_PERCENT`, mã lỗi `BOTTLE_NOT_DECANTED`, `SEAL_CODE_INVALID`. Contract
áp cùng migration `1791800900000_adr-0038-chai-nen-tang-enum.sql` và `1791800960000_adr-0038-phieu-chiet.sql`.

**Ghi chú bổ sung (2026-12-07, 2).** Áp mục 6 của ADR-0038: báo cáo thời gian chạy/ngừng và cảnh báo theo máy
(FR-RPT-13, `GET /reports/machine-uptime`) và xuất CSV ở web (FR-RPT-14). Viết AC cho hai FR này. Thống kê
không đổi. Không đổi lược đồ, không thêm hằng hay mã lỗi.

**Ghi chú bổ sung (2026-12-08).** Áp ADR-0039: kênh khiếu nại của thương hiệu gửi nền tảng. Thêm FR-BND-12, 13,
14 và viết AC. Thống kê: M +3; dòng BND trong bảng phân bố sửa thành 14 (bảng chưa cộng FR-BND-11 ở ghi chú
của ADR-0037). Thêm mã lỗi `COMPLAINT_CLOSED`; không có ngưỡng mới. Contract áp cùng migration
`1791801020000_adr-0039-khieu-nai-thuong-hieu.sql`.

**Ghi chú bổ sung (2026-12-08, 2).** Áp ADR-0040: xác minh email chỉ dùng mã 6 số ngay trong bước đăng ký và
chặn đăng nhập (`403 EMAIL_NOT_VERIFIED`) khi tài khoản tự đăng ký chưa xác minh. Sửa nội dung FR-USR-07 và
AC của FR-USR-06, 07 (số FR không đổi). Thêm ngưỡng `EMAIL_VERIFICATION_CODE_TTL_MIN`,
`EMAIL_VERIFICATION_CODE_MAX_ATTEMPTS`, `EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC`; bổ sung trường hợp cho
`EMAIL_NOT_VERIFIED` (không thêm mã lỗi mới). Contract áp cùng migration
`1791801080000_adr-0040-ma-xac-minh-email.sql`.

**Ghi chú bổ sung (2026-12-08, 2).** Áp ADR-0041: hủy phiếu chiết nhập sai khi chai nền tảng chưa dùng. Thêm AC8
cho FR-INV-40; câu FR giữ nguyên. Thống kê không đổi. Thêm mã lỗi `DECANT_NOT_CANCELLABLE`; không có ngưỡng mới.
Contract áp cùng migration `1791801140000_adr-0041-huy-phieu-chiet.sql`.

**Ghi chú bổ sung (2026-12-11).** Áp ADR-0042: khi phiếu đã đưa máy vào bảo trì đã `PASS`, phiếu chưa xong cuối
cùng đạt `PASS` cũng tự đưa máy về NORMAL. Viết lại AC4 của FR-MNT-12; câu FR giữ nguyên. Thống kê không đổi.
Không đổi contract, mã lỗi hay ngưỡng.

**Ghi chú bổ sung (2026-12-12).** Áp ADR-0052: khách gửi khiếu nại hoàn tiền khi không có mã QR sự cố (máy mất
điện), nhân viên đối chiếu rồi nối đơn. Thêm FR-ORD-41, 42 và viết AC. Thống kê: M +2; dòng ORD trong bảng phân bố
sửa thành 42 (bảng chưa cộng FR-ORD-36 ÷ 40 ở các ghi chú trước). Thêm ngưỡng `REFUND_CLAIM_MANUAL_MAX_AGE_DAYS`,
`REFUND_CLAIM_MANUAL_MAX_OPEN_PER_EMAIL`, `REFUND_CLAIM_MATCH_WINDOW_HOURS`; không thêm mã lỗi. Contract áp cùng
migration `1797066010000_adr-0052-khieu-nai-khong-can-ma.sql`.

**Ghi chú bổ sung (2026-12-13).** Áp ADR-0058 và ADR-0059: phí ân hạn còn nợ cộng vào hóa đơn gia hạn, không trừ lại
vào kỳ chi trả; hợp đồng khung v2.2 ghi cách thu này. Sửa FR-EXP-12. Thống kê không đổi. Không thêm ngưỡng hay mã lỗi.
Contract áp cùng migration `1797235260000_renewal-grace-fees.sql`.

**Ghi chú bổ sung (2026-12-18).** Áp ADR-0062 mục 4: trả tiền xong kiosk hỏi "Tôi đã sẵn sàng" rồi nút mới
sáng; khách không chạm trong `READY_CONFIRM_MAX_SEC` thì máy chủ tự đi tiếp. Thêm FR-ORD-43 và viết AC, sửa câu
FR-DSP-01. Thống kê: M +1; dòng ORD trong bảng phân bố sửa thành 43. Thêm ngưỡng `READY_CONFIRM_MAX_SEC`; không
thêm mã lỗi. Contract áp cùng migration `1797580800000_adr-0062-xac-nhan-san-sang.sql`.

Cùng ngày áp ADR-0062 mục 8: máy mất điện hoặc mất Wi-Fi thì broker phát tin di chúc, hệ thống đánh dấu OFFLINE
sau khoảng 22 giây thay vì 90 giây. Sửa câu FR-IOT-03 và viết AC. Thống kê không đổi. Không thêm ngưỡng hay mã
lỗi. Contract đổi ở `mqtt.md` (topic `status`), không có migration.

**Ghi chú bổ sung (2026-12-19).** Áp ADR-0062 mục 5: lịch sử sản phẩm theo slot. Bảng `slot_product_periods` do
trigger trên `slot_rentals` ghi, nạp lại dữ liệu cũ từ nhật ký gán sản phẩm. Thêm FR-SLT-63 và viết AC. Thống kê: M +1;
dòng SLT trong bảng phân bố sửa thành 50. Không thêm ngưỡng hay mã lỗi. Contract áp cùng migration
`1797667200000_adr-0062-lich-su-san-pham-slot.sql`.

Cùng ngày áp ADR-0062 mục 6: tổng quan theo thương hiệu cho nền tảng và Brand Admin, bấm vào một thương hiệu
xem từng slot. Thêm FR-RPT-16 và viết AC. Thống kê: M +1; dòng RPT trong bảng phân bố sửa thành 16. Không thêm
ngưỡng hay mã lỗi. Contract thêm `GET /reports/brand-overview` và `GET /reports/brand-overview/{brandId}/slots`,
không có migration.

Cùng ngày áp ADR-0062 mục 7: danh sách hóa đơn và thẻ slot hiện máy, số slot, ngày bắt đầu, ngày kết thúc và
số ngày còn lại. Chỉ đổi giao diện; không thêm FR, ngưỡng, mã lỗi hay contract.

Cùng ngày áp ADR-0062 mục 3: đối chiếu theo slot chai hệ thống ghi với công tắc bình máy báo. Thêm FR-IOT-16
và viết AC. Thống kê: M +1; dòng IOT trong bảng phân bố sửa thành 16. Không thêm ngưỡng hay mã lỗi (dùng lại
`MACHINE_OFFLINE_SEC`). Contract thêm `GET /machines/{id}/slot-reconciliation`, không có migration.

Ngày 2026-12-20 áp ADR-0062 mục 1, 2: công tắc bình khóa slot khi bình bị rút và làm bằng chứng lúc đóng phiếu
nạp. Thêm FR-MCH-21, FR-ALR-19, FR-INV-43 và viết AC. Thống kê: M +3; MCH, ALR, INV mỗi dòng +1. Thêm mã lỗi
`BOTTLE_NOT_DETECTED`; không thêm ngưỡng (dùng lại `MACHINE_OFFLINE_SEC`). Contract: migration
`1797753600000_adr-0062-khoa-slot-khi-rut-binh.sql` (`machine_slots.bottle_check_required_at`,
`refill_sessions.bottle_presence_at_close`, `bottle_swap_observed`), endpoint `POST /slots/{id}/bottle-check`.

Cùng ngày áp ADR-0065: vô hiệu hóa máy phải có lý do (sửa câu FR-MCH-11, viết AC); đạt kiểm tra sau bảo trì
phải thấy đủ bình (thêm FR-MNT-21); kho không xuất chai rỗng ít hơn yêu cầu và bước gửi hàng chờ chai rỗng (AC3,
AC4 của FR-INV-42); dung tích từng chai (AC7 của FR-INV-22, AC8 của FR-INV-26); doanh thu theo slot (AC5 của
FR-REV-04); trang báo cáo của Brand Admin và chi tiết thương hiệu (AC7 của FR-RPT-16). Thống kê: M +1; dòng MNT
trong bảng phân bố sửa thành 21. Không thêm ngưỡng hay mã lỗi (thêm trường hợp cho `REASON_REQUIRED`,
`BOTTLE_NOT_DETECTED`). Contract: migration `1797840000000_adr-0065-dung-tich-tung-chai.sql`
(`brand_shipment_declarations.declared_bottle_volumes_ml`), trường mới `declaredBottleVolumesMl`,
`receivedBottleVolumesMl`, `RevenueSplit.bySlot`. Mục 9: kiosk làm mờ slot đang thuê bị tạm ngừng thay vì ẩn
thông tin (AC3 của FR-ORD-01); chỉ đổi mô tả `KioskCatalogItem`.

Cùng ngày áp ADR-0066: mỗi máy có một nhân viên vận hành và một nhân viên kho phụ trách, việc của máy tự giao
cho họ, bỏ giao việc thủ công (thêm FR-MCH-22; sửa AC của FR-MNT-02, FR-ALR-11, FR-ORD-20, FR-INV-39); nhật ký chai
của slot, mở khóa kèm ảnh tem, camera tự động, báo thương hiệu (thêm FR-MCH-23; sửa AC5 của FR-MCH-21, AC3 của
FR-ALR-19, thêm AC6 của FR-INV-38); CCCD của nhân viên vận hành và nhân viên kho (thêm FR-USR-08, NFR-SEC-09, AC4
của FR-USR-02); nhật ký hệ thống hiện tên người làm (AC1 của FR-AUD-10). Thống kê: M +3, NFR +1; MCH thành 21, USR
thành 8. Thêm mã lỗi `ALREADY_ASSIGNED`, `IDENTITY_DOCUMENT_REQUIRED`; ngưỡng `BOTTLE_EVENT_PHOTO_MAX_BYTES`,
`STAFF_IDENTITY_IMAGE_MAX_BYTES`, `STAFF_IDENTITY_RETENTION_DAYS`. Contract: migration
`1797926400000_adr-0066-truy-vet-chai-phan-cong.sql` (đổi `machines.periodic_maintenance_staff_id` thành
`operations_staff_id`, thêm `inventory_staff_id`, `machine_slots.last_bottle_presence`, bảng `slot_bottle_events`,
`staff_identity_documents`, đích sự kiện chai ở `camera_evidence` và `footage_requests`).
