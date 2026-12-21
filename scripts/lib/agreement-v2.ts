/**
 * Hợp đồng khung v2 cho dữ liệu mẫu (ADR-0037 mục 9), dùng chung cho `seed.ts` và `seed-agreement.ts`.
 *
 * Chỉ có phần điều khoản. Các điều nói về tính năng mới (4, 5, 6, 8, 9, 11, 12, 14, 16, 17, 18, 19, 21, 24)
 * viết theo quyết định đã duyệt trong ADR-0037. ADR-0038 mục 5 và 8 thêm chai gốc, chai nền tảng, chiết và
 * niêm phong (Điều 1, 9, 11), phần dư dưới một liều (Điều 13), điều kiện đặt máy theo nhiệt độ (Điều 14, 15),
 * bồi thường theo lượng còn trong chai (Điều 16) và giới hạn xác nhận lượt xịt (Điều 18). v2.1 thêm
 * lượng nước hoa hao hụt do xịt thử khi nạp và bảo trì (Điều 13, 16, ADR-0051). v2.2 thu phí lưu kho ân hạn còn nợ
 * cùng tiền gia hạn (Điều 4, 5, 8, 17, 23, ADR-0058, ADR-0059). Con số phải khớp `spec/constraints.md`;
 * `tests/contract/agreement-v2.test.ts` kiểm việc này.
 *
 * Bản đã công bố không sửa được (FR-SLT-48). Đổi lời sau khi đã nạp thì phải công bố phiên bản mới.
 */

import { createHash } from 'node:crypto';
import type pg from 'pg';

export const AGREEMENT_V2_VERSION = 'v2.3';
const AGREEMENT_V2_ID = 'cccccccc-cccc-4ccc-8ccc-000000000005';
const AGREEMENT_V2_TITLE = 'Hợp đồng khung cung cấp dịch vụ ScentStation';

export const AGREEMENT_V2_CONTENT = `HỢP ĐỒNG KHUNG CUNG CẤP DỊCH VỤ THUÊ SLOT MÁY TRẢI NGHIỆM NƯỚC HOA SCENTSTATION

Phiên bản: v2.3
Áp dụng cho: Mọi thương hiệu thuê slot trên ScentStation.

CHƯƠNG I. QUY ĐỊNH CHUNG

Điều 1. Giải thích từ ngữ
1. **Nền tảng:** ScentStation, bên sở hữu và vận hành Máy, địa điểm đặt máy và nhân sự vận hành, kỹ thuật, kho.
2. **Thương hiệu:** tổ chức có tài khoản thương hiệu trên Nền tảng, thuê slot để trưng bày và bán lượt xịt sản phẩm của mình.
3. **Máy:** thiết bị kiosk trải nghiệm nước hoa do Nền tảng đặt tại một địa điểm. Một máy có nhiều slot, có thể thuộc nhiều thương hiệu khác nhau.
4. **Slot:** một ngăn chứa một chai kèm một nút bấm trên Máy, điều khiển độc lập.
5. **Hóa đơn thuê slot:** hóa đơn cho đúng một slot trong một thời hạn thuê.
6. **Phiên thanh toán:** một lần thanh toán gộp một hoặc nhiều hóa đơn thuê slot.
7. **Phụ lục:** văn bản hệ thống tự sinh cho mỗi phiên thanh toán, ghi giá và các mức áp dụng cho từng slot.
8. **Gói bảo quản:** dịch vụ bắt buộc kèm mỗi hóa đơn, quy định tỷ lệ và hạn mức bồi thường hàng hóa.
9. **Hàng:** nước hoa Thương hiệu gửi tới kho của Nền tảng, gồm chai gốc và phần nước hoa đã chiết sang chai nền tảng.
10. **Lượt xịt:** một liều nước hoa Máy xịt ra sau khi Khách thanh toán và bấm nút của slot.
11. **Khách:** người mua lượt xịt tại Máy.
12. **Chai gốc:** chai nguyên của nhà sản xuất, do Thương hiệu gửi tới kho.
13. **Chai nền tảng:** chai của Nền tảng, dung tích tối đa 500 ml, chứa nước hoa kho chiết từ chai gốc để lắp vào Máy. Nắp chai có tem niêm phong do kho dán, bóc ra thì để lại dấu.

Điều 2. Đối tượng và phạm vi
1. Nền tảng cho Thương hiệu thuê slot trên Máy để trưng bày sản phẩm và bán lượt xịt cho Khách.
2. Nền tảng thu hộ tiền lượt xịt và chi trả lại cho Thương hiệu theo Chương VI. Nền tảng không chia doanh thu lượt xịt; doanh thu của Nền tảng là tiền gói thuê, gói bảo quản và phí lưu kho trong ân hạn.
3. Hợp đồng này không chuyển quyền sở hữu Máy, slot hay địa điểm cho Thương hiệu.

CHƯƠNG II. ĐĂNG KÝ VÀ HIỆU LỰC

Điều 3. Đăng ký và xác minh
1. Thương hiệu tự đăng ký tài khoản, xác minh email và đồng ý Hợp đồng này trước khi thuê slot.
2. Thương hiệu khai mã số thuế, giấy phép kinh doanh và tài khoản doanh nghiệp nhận doanh thu. Nền tảng xác minh pháp nhân trước lần chi trả đầu tiên. Chưa xác minh thì doanh thu được giữ lại, không mất.
3. Thương hiệu chịu trách nhiệm về tính đúng đắn của thông tin đã khai.

Điều 4. Hiệu lực, hợp đồng khung và phụ lục
1. Hợp đồng có hiệu lực từ lúc Thương hiệu bấm đồng ý trên hệ thống. Hệ thống lưu phiên bản, người đồng ý và thời điểm đồng ý.
2. Mỗi phiên thanh toán có một Phụ lục tự sinh. Thương hiệu đồng ý Phụ lục trước khi trả tiền.
3. Phụ lục ghi cho từng slot: máy, số slot, thời hạn, giá thuê, chiết khấu, gói bảo quản, tỷ lệ và hạn mức bồi thường, số tiền phí lưu kho ân hạn mỗi ngày, phí lưu kho ân hạn thu cùng gia hạn (nếu có) và tổng tiền.
4. Nếu Phụ lục và Hợp đồng khác nhau về một con số, con số trong Phụ lục được áp dụng cho slot đó. Các điều khác theo Hợp đồng.
5. Nền tảng không thương lượng điều khoản riêng với từng Thương hiệu.

CHƯƠNG III. THUÊ SLOT

Điều 5. Thuê slot và thanh toán
1. Thương hiệu chọn slot trống, chọn gói thuê 3, 6 hoặc 12 tháng (gói dài có ưu đãi) và một gói bảo quản bắt buộc cho mỗi slot.
2. Phiên thanh toán giữ chỗ các slot đã chọn trong 15 phút. Hết thời gian mà chưa trả tiền thì phiên bị hủy và các slot được trả lại.
3. Mỗi Thương hiệu giữ chỗ tối đa 5 slot chưa thanh toán cùng lúc.
4. Thương hiệu thanh toán một lần toàn bộ tiền thuê và tiền bảo quản của phiên. Phiên gia hạn cho hóa đơn đang trong ân hạn gồm thêm phí lưu kho ân hạn còn nợ theo Điều 8 khoản 5. Mỗi slot có hóa đơn và số hóa đơn riêng.
5. Đã thanh toán thì không hủy và không hoàn tiền, trừ trường hợp ở khoản 6.
6. Nếu Nền tảng gỡ Máy hoặc đóng địa điểm giữa kỳ thuê, Nền tảng báo cho Thương hiệu. Trong 7 ngày kể từ lúc được báo, Thương hiệu chọn một trong hai cách:
- Chuyển sang slot trống ở Máy khác có cùng giá thuê và dùng tiếp số ngày thuê còn lại. Hóa đơn đang trong ân hạn không được chọn cách này. Trong lúc chờ lắp chai ở slot mới thì chưa tính thời hạn thuê, nhưng không quá 30 ngày.
- Nhận lại tiền thuê và tiền bảo quản tính theo số ngày thuê còn lại, đồng thời nhận lại Hàng. Nếu gửi Hàng qua vận chuyển thì Nền tảng chịu phí.
7. Trường hợp ở khoản 6 mà không còn slot phù hợp, hoặc hết 7 ngày mà Thương hiệu chưa chọn, thì áp dụng cách hoàn tiền. Nếu do hết 7 ngày thì Thương hiệu nhận Hàng tại kho.

Điều 6. Thời hạn thuê
1. Thời hạn thuê tính từ lúc chai đầu tiên được lắp vào slot.
2. Nếu sau 30 ngày kể từ lúc thanh toán slot vẫn chưa được lắp chai, thời hạn tự bắt đầu tính. Thương hiệu nên gửi hàng và giấy tờ chính hãng sớm để không mất thời gian thuê.
3. Thời gian Máy tạm dừng bán (Điều 13) vẫn tính vào thời hạn thuê, trừ phần được bù ở khoản 4.
4. Khi Máy ngừng bán liên tục hơn 24 giờ trong kỳ thuê, Nền tảng xem xét bù ngày thuê. Không tính thời gian bảo trì định kỳ. Nền tảng có quyền từ chối và phải nêu lý do, ví dụ khi lỗi thuộc về Thương hiệu. Nếu đồng ý, số ngày bù là toàn bộ thời gian ngừng bán nằm trong kỳ thuê, làm tròn lên thành ngày. Ngày hết hạn được lùi thêm số ngày đó và Nền tảng báo cho Thương hiệu. Phí lưu kho ân hạn của những ngày được bù thì không tính.

Điều 7. Đổi slot
Thương hiệu được đổi sang một slot trống cùng giá, một lần cho mỗi hóa đơn, trong 48 giờ sau khi thanh toán và khi slot chưa được lắp chai. Chuyển slot theo Điều 5 khoản 6 không tính vào lượt này.

Điều 8. Hết hạn, gia hạn và ân hạn
1. Nền tảng báo Thương hiệu trước ngày hết hạn 7 ngày và 3 ngày.
2. **Gia hạn:** Thương hiệu mua gói mới cho cùng slot; slot bán liên tục, không gián đoạn. Gia hạn trong ân hạn thì trả thêm phí lưu kho còn nợ theo khoản 5.
3. **Báo không gia hạn trước ngày hết hạn:** không ân hạn, không phí. Nền tảng tháo chai và trả hàng theo Điều 9.
4. **Không gia hạn và không báo:** hóa đơn vào ân hạn 7 ngày; Nền tảng có thể điều chỉnh số ngày cho từng hóa đơn. Trong ân hạn, slot vẫn bán và doanh thu vẫn thuộc Thương hiệu.
5. **Phí lưu kho trong ân hạn:** mỗi slot trả một số tiền cố định cho mỗi ngày ân hạn, không phụ thuộc số chai. Nền tảng đặt mức phí. Mức áp dụng là mức ghi trong Phụ lục; Nền tảng đổi mức sau đó không ảnh hưởng hóa đơn đã lập. Phí được thu theo các nguyên tắc sau:
- **Khi gia hạn:** phí còn nợ, tức phần đã phát sinh nhưng chưa thu và chưa được miễn, được cộng vào tiền gia hạn tại lúc tạo phiên thanh toán. Phụ lục và hóa đơn gia hạn ghi riêng số tiền này.
- **Khi chưa gia hạn:** phí được trừ vào kỳ chi trả doanh thu (Điều 17). Phần chưa trừ hết chuyển sang kỳ sau.
- Mỗi khoản phí chỉ thu một lần: khoản đã trừ vào kỳ chi trả không cộng vào tiền gia hạn, khoản đã thu cùng gia hạn không trừ vào kỳ chi trả.
- Phiên gia hạn bị hủy hoặc hết thời gian giữ chỗ mà chưa thanh toán thì phần phí trong phiên đó vẫn là phí còn nợ.
- Phí phát sinh sau lúc tạo phiên gia hạn không làm thay đổi số tiền của phiên đó và được trừ vào kỳ chi trả.
- Cách thu này áp dụng cả với phí của hóa đơn đã thanh toán theo phiên bản Hợp đồng trước, khi Thương hiệu gia hạn sau khi đồng ý phiên bản này.
- Khi Hàng đã thanh lý và kỳ chi trả của tháng đó đã chốt, Nền tảng không thu phần còn thiếu.
6. **Hết ân hạn mà chưa gia hạn:** hàng còn tồn tại slot chuyển thành sở hữu của Nền tảng (thanh lý). Từ thời điểm đó doanh thu lượt xịt thuộc Nền tảng, Nền tảng tự đặt giá, Thương hiệu không còn quyền với số hàng này. Đơn đã tạo trước lúc thanh lý vẫn thuộc Thương hiệu.

Điều 9. Trả hàng
1. Khi hàng trả sẵn sàng, Nền tảng báo Thương hiệu. Thương hiệu nhận hàng trong 14 ngày; Nền tảng nhắc trước hạn 3 ngày.
2. Khi bàn giao, Nền tảng ghi lượng còn lại ước tính của từng chai, người nhận và cách nhận (tự đến lấy hoặc gửi vận chuyển).
3. Quá 14 ngày mà Thương hiệu không nhận, hàng chuyển thành sở hữu của Nền tảng.
4. Nếu gửi Hàng qua vận chuyển, Nền tảng chụp ảnh đóng gói trước khi bàn giao. Khi nhận được Hàng, Thương hiệu xác nhận trên hệ thống. Sau 7 ngày kể từ lúc bàn giao mà chưa xác nhận, hệ thống tự ghi là đã nhận. Nếu Hàng chưa tới, Thương hiệu phải báo Nền tảng trước hạn này; hai bên xử lý riêng trường hợp thất lạc.
5. Nếu Hàng bị hỏng khi vận chuyển, Thương hiệu báo trên hệ thống trong 48 giờ sau khi Hàng được ghi nhận đã nhận. Mỗi chai báo một lần, kèm mô tả và liên kết https tới ảnh hoặc video. Liên kết phải xem được cho tới khi xử lý xong. Nền tảng đối chiếu với ảnh đóng gói rồi duyệt, hoặc từ chối kèm lý do. Nếu duyệt thì bồi thường theo Điều 16.
6. Nếu tự đến lấy, Thương hiệu kiểm hàng ngay lúc bàn giao.
7. Hàng trả gồm chai gốc chưa chiết và chai nền tảng còn nước hoa. Chai nền tảng là vật tư của Nền tảng, được giao kèm nước hoa bên trong và không tính tiền vỏ.

CHƯƠNG IV. SẢN PHẨM VÀ HÀNG HÓA

Điều 10. Sản phẩm và giá
1. Thương hiệu tạo sản phẩm trên hệ thống (tên, mô tả, hình ảnh, tầng hương, dung tích chai và giá bán lẻ chai đầy), rồi chọn sản phẩm cho từng slot mình thuê.
2. Thương hiệu tự đặt giá mỗi lượt xịt cho từng sản phẩm, không có giá sàn hay giá trần. Giá mới chỉ áp dụng cho đơn tạo sau thời điểm đổi.
3. Thương hiệu không được đổi sản phẩm của một slot khi slot đã lắp chai, khi kho đã có hàng lắp được cho slot đó, hoặc khi đang có phiếu nạp mở.
4. Liều mỗi lượt xịt và ngưỡng báo sắp hết là thông số của Máy, do Nền tảng cài đặt và hiệu chuẩn.
5. Giá bán lẻ chai đầy do Thương hiệu khai là căn cứ tính bồi thường (Điều 16). Khai sai thì Thương hiệu chịu hệ quả.

Điều 11. Gửi hàng và tiếp nhận
1. Trước khi gửi, Thương hiệu khai báo trên hệ thống: sản phẩm, số chai, dung tích mỗi chai. Tổng dung tích mỗi lô tối thiểu 500 ml.
2. Kho kiểm đếm khi nhận và ghi dung tích trên nhãn chai thực nhận. Số chai hoặc dung tích thực nhận khác khai báo thì kho ghi sai lệch kèm ghi chú và báo Thương hiệu.
3. Chai đã nứt, vỡ, rò rỉ hoặc đóng gói sai lúc tới kho không được nhận vào kho và không được bồi thường.
4. Mỗi lô phải có giấy tờ chứng minh chính hãng. Nền tảng duyệt giấy tờ trước khi lắp; lô bị từ chối thì không được lắp vào Máy.
5. Chai đã hết hạn dùng không được lắp.
6. Hàng thuộc sở hữu của Thương hiệu cho tới khi thanh lý theo Điều 8 hoặc Điều 9; Nền tảng giữ hộ.
7. Lô hàng không gắn với một slot cố định. Chai trong kho có thể lắp vào bất kỳ slot nào của Thương hiệu đang bán đúng sản phẩm đó.
8. Thương hiệu đồng ý cho kho mở chai gốc để chiết sang chai nền tảng. Mỗi lần chiết, kho chụp ảnh chai gốc còn niêm phong của nhà sản xuất trước khi mở, mở nguyên chai và rót hết, rồi dán tem niêm phong lên từng chai nền tảng. Hao hụt khi chiết không quá 2% lượng nước hoa đã mở; vượt mức này thì kho phải ghi lý do và Nền tảng báo Thương hiệu.
9. Thương hiệu xem được từng lần chiết hàng của mình trên hệ thống: số chai gốc đã mở, lượng vào, lượng ra, hao hụt, ảnh chai gốc và thời điểm.
10. Chỉ chai nền tảng có tem niêm phong còn nguyên mới được lắp vào Máy. Nhân viên đối chiếu mã trên tem trước khi lắp. Tem rách hoặc có dấu đã bóc thì chai không được lắp và được xử lý như chai hỏng theo Điều 16.

Điều 12. An toàn sản phẩm và dị ứng
1. Thương hiệu bảo đảm sản phẩm đúng nguồn gốc, đủ điều kiện lưu hành hợp pháp tại Việt Nam và an toàn khi xịt lên da theo cách dùng thông thường.
2. Thương hiệu khai thành phần dễ gây dị ứng của từng sản phẩm: chọn từ danh mục chất dễ gây dị ứng do Nền tảng công bố trên hệ thống, và nhập thêm chất ngoài danh mục nếu có. Thương hiệu chịu trách nhiệm về tính đầy đủ và chính xác của thông tin này.
3. Nền tảng hiển thị trên kiosk, trước khi Khách thanh toán: cảnh báo dị ứng chung và các thành phần Thương hiệu đã khai. Nếu Thương hiệu chưa khai thì kiosk ghi "Chưa có thông tin"; dòng này không có nghĩa là sản phẩm không có chất dễ gây dị ứng.
4. Phân chia trách nhiệm khi Khách gặp phản ứng không mong muốn:
- **Thương hiệu chịu** với phản ứng do thành phần hoặc chất lượng sản phẩm, kể cả thành phần không khai hoặc khai sai.
- **Nền tảng chịu** với phản ứng do lỗi vận hành: không hiển thị cảnh báo hay thành phần đã khai, không vệ sinh Máy đúng lịch gây lẫn mùi, hoặc thiết bị xịt sai liều.
- Khi Nền tảng đã hiển thị đúng cảnh báo và thành phần, và vận hành Máy đúng quy trình, **Nền tảng không chịu trách nhiệm** về phản ứng của Khách.
5. Kiosk đã hiển thị cảnh báo trước khi Khách trả tiền thì phản ứng dị ứng không phải là lý do hoàn tiền lượt xịt.
6. Không hoàn tiền cho Khách vì lý do không hợp mùi hoặc không thích sản phẩm.

CHƯƠNG V. VẬN HÀNH, BẢO QUẢN VÀ BỒI THƯỜNG

Điều 13. Vận hành Máy
1. Nền tảng sở hữu, lắp đặt, kết nối, vận hành và bảo trì Máy.
2. Máy tự tạm dừng bán khi mất kết nối, khi đang bảo trì, hoặc khi đang có phiếu nạp mở. Trước khi vào bảo trì, Máy phục vụ nốt Khách đã trả tiền, trừ trường hợp khẩn cấp.
3. Một slot xịt lỗi 3 lượt liên tiếp thì tự ngừng bán cho tới khi kỹ thuật kiểm tra.
4. Nền tảng báo Thương hiệu khi Máy có slot của Thương hiệu chuyển sang bảo trì.
5. Khi lượng còn lại trong chai nhỏ hơn một liều, slot hết hàng; Máy không bán lượt không đủ liều. Phần dư theo chai nền tảng khi tháo, về kho hoặc trả Thương hiệu theo Điều 9, và không được bán.
6. **Hao hụt do xịt thử:** mỗi lần nạp hoặc thay chai, kiểm tra định kỳ hoặc sửa chữa, nhân viên phải mồi ống dẫn và xịt thử để xác nhận slot hoạt động đúng trước khi bán lại. Việc này dùng một lượng nước hoa trong chai đang lắp của Thương hiệu. Thương hiệu đồng ý với phần hao hụt này theo các nguyên tắc sau:
- Nhân viên chỉ xịt thử ở mức cần thiết để xác nhận slot hoạt động đúng.
- Lượt xịt thử không phải lượt bán: không tính vào doanh thu, và Nền tảng không thu phí của Thương hiệu cho lượt này.
- Lượng nước hoa đã dùng để xịt thử không được hoàn lại và không được bồi thường theo Điều 16.
- Lượng còn lại trên hệ thống là số ước tính, nên lượng thực tế trong chai có thể thấp hơn do xịt thử. Khi Nền tảng điều chỉnh lượng tồn cho khớp thực tế thì ghi nhật ký theo Điều 14 khoản 3.

Điều 14. Bảo trì định kỳ và vệ sinh
1. Nền tảng kiểm tra toàn bộ Máy mỗi 30 ngày theo checklist dưới đây. Phiếu sửa sự cố cũng dùng checklist này:
- Nguồn điện và kết nối mạng ổn định.
- Khoang máy khô ráo, cửa đóng kín, nơi đặt Máy vẫn đúng điều kiện ở Điều 15 khoản 1.
- Kiểm tra áp suất và xịt thử đạt chuẩn.
- Vệ sinh đầu vòi xịt và khu vực xung quanh.
2. Khi phát hiện chai vỡ hoặc rò rỉ, Nền tảng dừng bán cả Máy, vệ sinh khoang và vòi, kiểm các chai lân cận rồi mới bán lại.
3. Mọi lần lắp chai, tháo chai và điều chỉnh lượng tồn đều được ghi nhật ký: người thực hiện, thời điểm, lý do.

Điều 15. Bảo quản hàng
1. Nền tảng chỉ đặt Máy và kho trong nhà có điều hòa, tránh nắng chiếu trực tiếp và nguồn nhiệt; nhiệt độ phòng khuyến nghị từ 15 °C đến 25 °C. Nhân viên kiểm tra điều kiện này khi khảo sát địa điểm và mỗi lần kiểm tra định kỳ theo Điều 14 khoản 1. Máy không đo nhiệt độ.
2. Nền tảng không chịu trách nhiệm về biến đổi tự nhiên của sản phẩm khi đã bảo quản đúng điều kiện trên.

Điều 16. Hư hỏng, mất mát và bồi thường
1. Hàng bị hư hỏng hoặc mất trong thời gian Nền tảng giữ hộ được bồi thường theo gói bảo quản của hóa đơn chứa chai đó. Phạm vi này gồm cả lúc gửi trả Hàng qua vận chuyển theo Điều 9 khoản 5.
2. Số tiền bồi thường = tỷ lệ của gói bảo quản × giá trị hàng trong chai lúc hỏng, không vượt phần hạn mức còn lại của gói. Giá trị hàng trong chai = giá bán lẻ chai đầy × lượng còn trong chai ÷ dung tích chai đầy, làm tròn tới đồng. Với chai gốc chưa mở, giá trị này bằng giá bán lẻ chai đầy.
3. Chỉ có một mức bồi thường, áp dụng cả khi chai bị ám mùi hoặc mất cắp. Mỗi chai được bồi thường tối đa một lần.
4. Chai bị ám mùi từ chai của Thương hiệu khác được bồi thường theo gói bảo quản của Thương hiệu sở hữu chai bị ám.
5. Không bồi thường trong các trường hợp:
- Hư hỏng có từ trước khi kho nhận hàng (Điều 11 khoản 3).
- Hư hỏng do lỗi đóng gói hoặc chất lượng sản phẩm của Thương hiệu.
- Chai đã hết hạn dùng. Với Hàng hỏng khi vận chuyển, hạn dùng xét ở lúc Thương hiệu báo.
- Phần còn lại dưới một liều ở cuối chai, vì Máy không bán lượt không đủ liều.
- Lượng nước hoa hao hụt do mồi ống dẫn và xịt thử theo Điều 13 khoản 6.
- Hàng đã chuyển thành sở hữu của Nền tảng.
6. Khoản bồi thường hiển thị cho Thương hiệu trên hệ thống và được Nền tảng chuyển khoản riêng, kèm mã giao dịch.

CHƯƠNG VI. DOANH THU VÀ KHÁCH HÀNG

Điều 17. Thu hộ và chi trả doanh thu
1. Khách thanh toán lượt xịt qua cổng thanh toán của Nền tảng. Nền tảng thu hộ cho Thương hiệu.
2. Doanh thu của Thương hiệu trong mỗi tháng gồm: đơn đã xịt thành công, và đơn Khách đã trả tiền nhưng không bấm nút trong thời gian chờ. Đơn tạo sau khi hàng đã thanh lý thuộc Nền tảng.
3. Chi trả theo kỳ tháng: Nền tảng lập bảng kê, xác nhận, rồi chuyển khoản vào tài khoản doanh nghiệp đã xác minh của Thương hiệu. Thương hiệu xem được bảng kê và mã giao dịch trên hệ thống.
4. Số thực nhận mỗi kỳ bằng doanh thu trừ phí lưu kho ân hạn chưa thu cùng gia hạn (Điều 8 khoản 5), và không bao giờ âm. Màn hình chi trả ghi rõ doanh thu, phí đã trừ và số thực nhận.
5. Phí cổng thanh toán và tiền hoàn cho Khách do Nền tảng chịu, không trừ vào doanh thu của Thương hiệu.
6. Mỗi bên tự chịu nghĩa vụ thuế của mình theo quy định pháp luật.

Điều 18. Khách hàng và khiếu nại
1. Nền tảng tiếp nhận và xử lý khiếu nại của Khách qua mã QR sự cố trên kiosk, trong vòng 24 giờ. Thương hiệu không phải tham gia xử lý.
2. Khách được hoàn tiền khi: đã trả tiền mà Máy báo xịt lỗi hoặc không rõ kết quả; tiền về sau khi đơn hết hạn; hoặc chuyển khoản thừa cho cùng một mã QR.
3. Khách không được hoàn tiền khi: đã xịt thành công; không bấm nút trong 15 giây sau khi đèn sáng (điều này hiển thị cạnh mã QR trước khi Khách trả tiền); hoặc vì lý do nêu ở Điều 12 khoản 5 và khoản 6.
4. Muốn từ chối một khiếu nại "không nhận được lượt xịt", Nền tảng phải có hình camera làm bằng chứng.
5. Đơn được hoàn tiền không tính vào doanh thu của Thương hiệu.
6. Máy xác nhận một lượt xịt qua tín hiệu nhận lệnh, nút bấm của Khách, kết quả thiết bị báo về và thời gian chạy bơm. Máy không có cảm biến đo tia xịt, nên khiếu nại "không ra nước hoa" được xử lý theo khoản 1 và khoản 4.

CHƯƠNG VII. DỮ LIỆU, CHẤM DỨT VÀ ĐIỀU KHOẢN KHÁC

Điều 19. Dữ liệu và bảo mật
1. Dữ liệu doanh thu, lượt xịt, sản phẩm và cấu hình slot của mỗi Thương hiệu được cô lập. Thương hiệu chỉ thấy slot thuộc hóa đơn của mình. Slot của bên khác hiển thị là không khả dụng, không kèm tên, sản phẩm hay số liệu.
2. Nền tảng không cung cấp cho Thương hiệu số liệu tổng hợp nào cho phép suy ra số liệu của Thương hiệu khác, trừ mức quan tâm ở khoản 3.
3. Với slot còn trống, Nền tảng hiện một trong ba mức quan tâm: Thấp, Trung bình hoặc Cao. Mức này tính từ số đơn của slot từ trước tới nay so với các slot khác. Nền tảng không hiện số đơn, thứ hạng, sản phẩm hay tên bên từng thuê. Nếu slot chỉ có một bên từng thuê, người xem vẫn có thể đoán được phần nào kết quả bán của bên đó. Thương hiệu đồng ý cho Nền tảng dùng số đơn của mình theo cách này.
4. Mọi thao tác quan trọng (đổi giá, điều chỉnh tồn kho, chi trả, hoàn tiền, thanh lý) được ghi nhật ký không sửa được.

Điều 20. Camera an ninh
1. Mỗi Máy có camera an ninh do Nền tảng lắp, ghi độc lập với Máy, quay mặt trước Máy và khoang chai khi mở cửa.
2. Hình camera được dùng làm bằng chứng cho khiếu nại của Khách và cho các lần nạp chai.
3. Thương hiệu xem được bằng chứng của các lần nạp slot mình, và được yêu cầu trích hình trong 14 ngày kể từ lần nạp. Nền tảng trả lời bằng hình, hoặc nêu lý do không có hình.
4. Bằng chứng của lần nạp được lưu 90 ngày. Nền tảng không cam kết luôn có hình trong mọi trường hợp (camera hỏng, đầu ghi đã ghi đè).

Điều 21. Tạm ngừng và đình chỉ
1. Nền tảng được đình chỉ tài khoản Thương hiệu khi Thương hiệu gửi hàng không chính hãng, khai sai thành phần hoặc thông tin pháp nhân, hoặc sản phẩm không đủ điều kiện lưu hành.
2. Khi bị đình chỉ, các slot của Thương hiệu ngừng bán. Thời hạn thuê vẫn tính.
3. Trong thời gian đình chỉ, Nền tảng giữ lại tiền chưa chi trả, gồm doanh thu, bồi thường và tiền hoàn thuê. Nền tảng không lắp thêm chai, không bàn giao hàng trả, không thanh lý Hàng và không thu phí lưu kho ân hạn.
4. Khi hết đình chỉ, hạn ân hạn, hạn nhận hàng trả và hạn chọn ở Điều 5 khoản 6 được lùi thêm đúng phần thời gian bị đình chỉ. Tranh chấp giải quyết theo Điều 25.

Điều 22. Chấm dứt
1. Hợp đồng chấm dứt khi Thương hiệu không còn hóa đơn nào đang hiệu lực và yêu cầu đóng tài khoản, hoặc khi Nền tảng đình chỉ vĩnh viễn theo Điều 21.
2. Sau khi chấm dứt, các nghĩa vụ còn lại vẫn phải thực hiện: trả hàng, chi trả doanh thu đã phát sinh, bồi thường đã ghi nhận.

Điều 23. Sửa đổi hợp đồng
1. Nền tảng sửa đổi bằng cách phát hành phiên bản mới trên hệ thống. Mỗi thời điểm chỉ có một phiên bản hiện hành.
2. Thương hiệu phải đồng ý phiên bản hiện hành trước phiên thanh toán kế tiếp. Hóa đơn đã thanh toán theo phiên bản trước vẫn áp dụng phiên bản đó tới khi kết thúc, trừ cách thu phí lưu kho ân hạn khi gia hạn theo Điều 8 khoản 5.

Điều 24. Bất khả kháng
Không bên nào chịu trách nhiệm về việc chậm hoặc không thực hiện nghĩa vụ do sự kiện nằm ngoài khả năng kiểm soát: thiên tai, hỏa hoạn, mất điện hoặc mất mạng diện rộng, quyết định của cơ quan nhà nước, địa điểm đóng cửa. Trong các trường hợp này, việc xem xét bù ngày thuê (Điều 6 khoản 4) và cách xử lý khi gỡ Máy hoặc đóng địa điểm (Điều 5 khoản 6 và 7) vẫn áp dụng.

Điều 25. Giải quyết tranh chấp
Hợp đồng áp dụng pháp luật Việt Nam. Tranh chấp được giải quyết trước hết bằng thương lượng. Không thương lượng được thì đưa ra tòa án có thẩm quyền nơi Nền tảng đặt trụ sở.`;

export interface DemoAcceptance {
  readonly brandId: string;
  readonly userId: string;
}

/** Hai thương hiệu mẫu và Brand Admin của họ. */
export const DEMO_ACCEPTANCES: readonly DemoAcceptance[] = [
  {
    brandId: '11111111-1111-4111-8111-000000000001',
    userId: '33333333-3333-4333-8333-000000000004',
  },
  {
    brandId: '11111111-1111-4111-8111-000000000002',
    userId: '33333333-3333-4333-8333-000000000005',
  },
];

/**
 * Nạp bản v2 ở trên làm bản hiện hành và ghi nhận hai thương hiệu mẫu đã đồng ý. Chạy lại được nhiều lần. Phải gọi
 * trong một transaction.
 *
 * Nếu phiên bản này đã có thì không đổi bản hiện hành, để không ghi đè bản mới hơn mà Super Admin đã công bố. Nếu
 * nội dung đã nạp khác file này thì báo lỗi, vì bản đã công bố không sửa được.
 */
export async function seedAgreementV2(client: pg.Client, createdBy: string): Promise<void> {
  const hash = createHash('sha256').update(AGREEMENT_V2_CONTENT, 'utf8').digest('hex');
  const existing = await client.query<{ id: string; content_hash: string }>(
    `SELECT id, content_hash FROM agreement_versions WHERE version = $1`,
    [AGREEMENT_V2_VERSION],
  );
  let id = existing.rows[0]?.id;

  if (existing.rows[0] && existing.rows[0].content_hash !== hash) {
    throw new Error(
      `Hợp đồng ${AGREEMENT_V2_VERSION} trong CSDL khác nội dung mẫu. Bản đã công bố không sửa được ` +
        '(FR-SLT-48): hãy công bố phiên bản mới trên trang Hợp đồng khung, hoặc tạo lại CSDL dev.',
    );
  }
  if (!id) {
    id = AGREEMENT_V2_ID;
    await client.query(`UPDATE agreement_versions SET is_current = false WHERE is_current`);
    await client.query(
      `INSERT INTO agreement_versions
              (id, version, title, content, content_hash, is_current, published_at, created_by)
       VALUES ($1, $2, $3, $4, $5, true, now(), $6)`,
      [id, AGREEMENT_V2_VERSION, AGREEMENT_V2_TITLE, AGREEMENT_V2_CONTENT, hash, createdBy],
    );
  }

  for (const { brandId, userId } of DEMO_ACCEPTANCES) {
    await client.query(
      `INSERT INTO agreement_acceptances
              (brand_id, accepted_by, kind, agreement_version_id, content_hash, ip_address, user_agent)
       VALUES ($1, $2, 'FRAMEWORK', $3, $4, '127.0.0.1', 'seed')
       ON CONFLICT (brand_id, agreement_version_id) WHERE kind = 'FRAMEWORK' DO NOTHING`,
      [brandId, userId, id, hash],
    );
  }
}
