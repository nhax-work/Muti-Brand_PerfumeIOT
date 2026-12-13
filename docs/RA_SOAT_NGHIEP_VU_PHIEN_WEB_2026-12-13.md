# Rà soát phiên đăng nhập và thao tác web

Ngày: 13/12/2026. Đối chiếu code tại `b765e7df` cùng working tree hiện tại. Phạm vi: web quản trị/Brand, liên hệ Staff app và TEST máy.

**Đây là kết quả rà soát và bộ quy tắc đề xuất, chưa phải tính năng giới hạn phiên/tab đã được triển khai.** Các chỉnh sửa firmware/tài liệu đang có trong working tree được giữ nguyên.

## 1. Yêu cầu đã được người dùng điều chỉnh

- Giới hạn phiên đăng nhập **web**, app tiếp tục sử dụng bình thường.
- Một tài khoản chỉ thao tác trên **một tab web trong một trình duyệt**.
- Một trình duyệt vẫn được mở nhiều tab, mỗi tab dùng tài khoản khác nhau.
- Không khóa cả website/trình duyệt chỉ vì đã có một người đăng nhập.

| Tình huống | Kết quả mong muốn |
|---|---|
| Chrome tab 1 dùng A | Cho phép |
| Chrome tab 2 dùng B | Cho phép |
| Chrome tab 3 cũng dùng A | Chặn tab A thứ hai, chỉ dẫn quay về tab đang dùng |
| A trên web, A trên Staff app | Cho phép; giới hạn web không thu hồi phiên app |
| A logout, B ở tab khác vẫn làm việc | B không bị logout hoặc mất cache của tab mình |
| F5 tab A | Giữ/khôi phục phiên hợp lệ, không tự coi F5 là đăng nhập trùng |
| Tab A crash/đóng, mở lại A | Có đường khôi phục/tiếp quản; không khóa vĩnh viễn vì tab cũ không gửi được sự kiện đóng |

Để giữ ý ban đầu “một tài khoản không đăng nhập web nhiều nơi”, đề xuất áp dụng thêm **tối đa một phiên WEB hoạt động/tài khoản trên backend**, gồm cả trình duyệt khác. Không phân biệt người dùng bằng địa chỉ IP. Khi A đang làm việc, lần đăng nhập A ở nơi khác nên báo đã có phiên và cho quy trình chuyển phiên có xác nhận, thay vì âm thầm đá người đang điều khiển máy.

## 2. Code hiện tại đang làm gì?

| Hạng mục | Kết quả rà soát | Bằng chứng |
|---|---|---|
| Một tài khoản đăng nhập nhiều phiên | **Đang cho phép**, mỗi login tạo một refresh session mới | `AuthService.login` và `AuthQueries.createSession` |
| Logout ảnh hưởng phiên nào? | Chỉ phiên hiện tại; phiên khác giữ nguyên | FR-AUTH-04 AC2 và unit test tương ứng |
| Phân biệt phiên WEB với APP | **Chưa có trường phân loại** trong bảng refresh_sessions và login body hiện tại | Schema, AuthController, Staff auth controller |
| Lưu phiên từng tab | Access token trong RAM, refresh token trong sessionStorage | `shared/auth/session.ts` |
| Khóa tab theo tài khoản | **Chưa thấy cơ chế** Web Locks/BroadcastChannel/tab ownership trong auth hiện tại | AuthProvider/session/API client |
| Đăng xuất chủ động | Xóa token và `queryClient.clear()` | `AuthProvider.logout` |
| Hết phiên qua refresh lỗi | Chỉ `sessionStore.clear()` ở API client; chưa thấy cùng đường dọn QueryClient như logout chủ động | `shared/api/client.ts` |
| Refresh đồng thời trong một tab | Có promise dùng chung để giảm các lần refresh song song | Biến module `refreshing` |
| Refresh đồng thời ở server | Đọc hash rồi update theo session ID; chưa thấy compare-and-swap hash cũ trong update | `AuthService.refresh`, `AuthQueries.rotateSession` |
| Vô hiệu hóa/đổi mật khẩu | Có thu hồi phiên và kiểm permission version theo luồng | Auth service, PrincipalLoader |
| Thao tác nhạy cảm | Đã có reauth riêng, không chỉ dựa việc đang login | ReauthProvider và AccessGuard |
| TEST máy | Có một phiên sống/máy và owner, nhưng owner kiểm theo **userId** | `DeviceTestService.assertOwner` |

Đặc tả hiện tại **chủ động cho phép nhiều phiên**, nên yêu cầu mới là thay đổi chính sách, không phải đơn thuần sửa một lỗi trái với đặc tả. Khi triển khai cần cập nhật ADR/contract/test liên quan, giữ logout từng phiên/app đúng ý người dùng.

Nguồn: [AUTH FR-AUTH-04](../spec/modules/AUTH.md), [AuthService](../apps/api/src/modules/auth/auth.service.ts), [AuthQueries](../apps/api/src/modules/auth/auth.queries.ts), [AuthController](../apps/api/src/modules/auth/auth.http.ts), [schema](../spec/contracts/schema.sql), [session web](../apps/admin-web/src/shared/auth/session.ts), [AuthProvider](../apps/admin-web/src/shared/auth/AuthProvider.tsx), [API client](../apps/admin-web/src/shared/api/client.ts), [Staff auth](../apps/staff-app/lib/core/auth/auth_controller.dart).

## 3. Quy tắc phiên/tab nên triển khai

### 3.1 Hai tầng có nhiệm vụ khác nhau

**Backend: một phiên WEB hoạt động cho mỗi tài khoản.**

- Phân loại phiên WEB/APP trong dữ liệu được server phát hành/kiểm; app không bị thu hồi chỉ vì đăng nhập web.
- Không chỉ đoán theo User-Agent/IP và không coi `clientType` do client tự gửi là bằng chứng không thể giả mạo. Phân loại kênh là chính sách của ứng dụng; nếu cần ranh giới bảo mật mạnh giữa app và web, phải thiết kế audience/scope và đường xác thực tương ứng.
- Tạo/thay phiên trong transaction, khóa cùng tài khoản để hai login đồng thời không cùng thành công trái quy tắc.
- Access token phiên cũ cũng phải bị từ chối theo session ID; chỉ xóa refresh token không đủ.
- Đường đổi/thu hồi phiên web không dùng mù quáng `revokeAllAccess`, vì phương thức này hiện thu hồi cả app.
- Giới hạn cache của PrincipalLoader hiện tối đa 60 giây phải được tính vào cam kết thu hồi. Nếu cần chặn ngay thao tác ghi/điều khiển thì kiểm lại phiên ở server cho các thao tác đó; không hứa “tức thì” chỉ nhờ toast hoặc polling.

**Frontend: một tab thao tác cho mỗi user ID, theo origin/profile trình duyệt.**

- Khóa gắn user ID; không dùng một khóa toàn website khiến tài khoản B bị chặn bởi A.
- Các tab B/C giữ token, cache và logout độc lập. Không chuyển sang một token localStorage chung làm mọi tab đổi tài khoản theo nhau.
- Tab trùng A hiển thị màn chặn, không chạy refresh định kỳ, gửi form hoặc renew TEST như tab chính.
- Khóa phải xử lý F5, đóng tab, crash, tab bị treo, mở bằng window/tab mới và khôi phục trình duyệt.
- Web Locks phù hợp điều phối cùng origin khi được hỗ trợ; cần phát hiện hỗ trợ và hành vi dự phòng rõ ràng. BroadcastChannel dùng thông báo theo tài khoản, không phát token thô.
- Không dựa duy nhất vào beforeunload để thu hồi backend: crash/tắt máy/mạng mất có thể không gửi sự kiện. Cần lease/hết hạn và đường tiếp quản có xác thực, không khóa tài khoản vĩnh viễn.

**Giới hạn cần hiểu:** khóa tab là cơ chế điều phối trải nghiệm của các trang hợp tác trong cùng origin; không thay thế bảo mật API. Không thể coi nó là chứng minh vật lý chắc chắn một JWT chỉ được dùng trong một tab nếu ai đó đã sao chép token. Khóa backend, quyền, chống trùng và kiểm trạng thái nghiệp vụ vẫn bắt buộc.

Nguồn tham khảo: [MDN Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API), [OWASP về phiên đồng thời và thu hồi](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

### 3.2 Duplicate tab có một trường hợp cần xử lý sớm

sessionStorage không tự đồng bộ giữa tab. Với một số cách mở có opener, tab mới có thể nhận bản sao ban đầu của sessionStorage; hai tab sau đó thay đổi độc lập. Vì thế không được coi sessionStorage là một bảo đảm “mỗi token chỉ có một tab”. Nên giành quyền tab/điều phối restore trước khi hai tab cùng xoay một refresh token. [MDN sessionStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage).

Không chỉ đặt một tab ID trong sessionStorage rồi cho rằng tab duplicate sẽ luôn sinh ID mới: dữ liệu đó có thể được sao chép. Cần nhận diện một document instance mới và cơ chế claim/lease phù hợp.

## 4. Các điểm nên ưu tiên sửa và gợi ý thêm

### P1 — Dọn phiên nhất quán, tránh dữ liệu tài khoản cũ

Logout chủ động đã clear QueryClient nhưng đường refresh không hợp lệ chỉ clear session store. Các query như `['brands', 'me']`, `['brand-products']` không luôn có user ID trong key. Nếu sau đó tài khoản khác login trong cùng tab, cache cũ có nguy cơ hiện lại trong lúc tải dữ liệu mới.

Ngoài ra, một refresh đang bay có thể trả về sau logout/login tài khoản khác và gọi `sessionStore.set()` bằng cặp token cũ. Cần một đường kết thúc phiên thống nhất: hủy/chặn response cũ theo generation/session, dọn cache và dữ liệu nhạy cảm, đóng form/reauth thuộc người cũ. Refresh trả 401/403 hợp lệ khác refresh gặp lỗi server/429/mạng tạm thời; không nên coi mọi response không 2xx là chắc chắn token bị thu hồi.

Đây là rủi ro xác định từ đường code hiện có, **chưa phải bằng chứng đã tái hiện lộ dữ liệu trên cloud**. Cần test riêng A hết phiên → B login, và refresh A về muộn sau login B.

### P1 — Refresh token phải đổi nguyên tử

Đọc hash và update theo ID ở hai bước có cửa sổ cạnh tranh: hai request có thể cùng đọc hash cũ trước khi một bên cập nhật. Test hiện có xác nhận dùng lại **tuần tự** bị từ chối; chưa chứng minh DB xử lý đồng thời như mong muốn.

Đề xuất: transaction/row lock hoặc update có điều kiện hash cũ + chưa revoke + chưa hết hạn; chỉ một request thắng và nhận token mới. Kiểm tra cả refresh cạnh tranh logout/thu hồi. Không cấp token mới nếu update không còn khớp trạng thái phiên.

### P1 — Một phiên điều khiển TEST cho một máy

Quy tắc web một tab/user không giải quyết tình huống cùng A dùng web và app cùng lúc. Owner TEST hiện là user ID, nên về nguyên tắc cả hai client hợp lệ của A đều có thể được xem là owner.

Đề xuất quyền điều khiển gắn phiên/ngữ cảnh cụ thể, hiển thị ai/kênh nào đang điều khiển, có chuyển giao rõ ràng. Người có quyền vẫn dùng được STOP khẩn cấp theo quy tắc. Khi phiên web bị thu hồi/mất quyền, ngừng cấp lệnh/keepalive từ phiên đó; giữ chính sách dừng tải/TEST, không tự đưa máy về bán trong lúc công việc chưa xong.

### P2 — Trang “Phiên đang hoạt động” và lịch sử đăng nhập

Hiển thị kênh web/app, trình duyệt hoặc nhãn thiết bị, thời điểm login, dùng gần nhất và thông tin IP ở mức phù hợp. Cho thu hồi phiên web cũ/chuyển sang máy mới có xác nhận, ghi audit và thông báo lý do phiên kết thúc.

Không xác định “hai nơi” chỉ từ IP: nhiều người chung mạng có cùng IP, một người đổi Wi-Fi/4G có thể đổi IP. Lịch sử là dấu hiệu để kiểm tra, không phải kết luận vị trí vật lý chính xác.

### P2 — Khóa màn hình khi không thao tác và xác thực lại

Đề xuất khóa UI sau khoảng 15 phút không thao tác của người dùng, cảnh báo trước và giữ bản nháp không nhạy cảm. Mốc này là **đề xuất mới**, không phải timeout đang có. API vẫn phải có hạn phiên và reauth; timer client không phải biện pháp bảo mật độc lập. Polling telemetry không nên được hiểu như người dùng đang thao tác để tự giữ màn hình mở mãi.

Đang chạy TEST mà khóa màn hình thì dừng điều khiển theo quy trình, không âm thầm để bơm tiếp tục hoặc coi phiếu đã xong.

### P2 — Chặn ghi đè và thao tác gửi trùng

Vẫn cho nhiều tài khoản xem một phiếu/máy. Với thay đổi cấu hình, kết quả xử lý và đóng phiếu, nên phát hiện dữ liệu đã bị người khác đổi bằng version/updatedAt và trả thông báo tải lại thay vì âm thầm đè dữ liệu.

Nút submit có trạng thái đang gửi; API kiểm trạng thái/transaction/idempotency phù hợp. Nhiều tab khác tài khoản vẫn có thể cùng sửa một đối tượng, nên khóa tab không thay được khóa nghiệp vụ. Một số luồng hiện đã có khóa/kiểm trạng thái; cần rà từng mutation trước khi kết luận toàn bộ đều thiếu.

### P2 — Cảnh báo mất kết nối và kết quả chưa rõ

Hiển thị dữ liệu đang cũ, thời điểm đồng bộ cuối và lý do nút bị vô hiệu hóa. Với điều khiển máy hoặc chuyển tiền, request mất phản hồi phải tải trạng thái/đối soát trước, không tự gửi lại như một yêu cầu mới. Có “đã gửi/chờ ESP/đã nhận kết quả” rõ ràng thay vì chỉ một toast thành công.

### P3 — Tăng bảo vệ tài khoản quản trị

Cân nhắc MFA cho Super Admin và thao tác tài chính, cảnh báo đăng nhập mới và quy trình khôi phục tài khoản. Đây là chức năng mở rộng, không được tuyên bố đã có.

Refresh token web hiện đọc được bằng JavaScript nên XSS là rủi ro đã được mã nguồn ghi chú. Nếu sau này đổi sang cookie HttpOnly/BFF, phải thiết kế tương thích yêu cầu A/B đăng nhập khác nhau trong các tab: một cookie đăng nhập chung duy nhất theo origin sẽ không tự đáp ứng yêu cầu này. Không đổi cơ chế lưu token đơn giản chỉ để có nhãn “HttpOnly”.

## 5. Những điều không nên áp dụng

- Khóa toàn bộ domain theo trình duyệt: trái yêu cầu A và B cùng làm việc ở các tab riêng.
- Cấm người dùng mở website khác: không phải khả năng của web thông thường và không giải quyết bài toán phiên.
- Dựa vào localStorage/sessionStorage làm lớp kiểm quyền duy nhất.
- Giới hạn bằng IP/fingerprint và gọi đó là nhận diện chắc chắn một thiết bị/người dùng.
- Login web mới gọi thu hồi mọi session của tài khoản: sẽ đá app trái yêu cầu.
- Chỉ vô hiệu hóa nút trên UI nhưng API vẫn cho ghi dữ liệu/điều khiển.
- Tự động logout sau vài phút ngay giữa công việc mà không giữ bản nháp, báo lý do hoặc xử lý TEST.

## 6. Tiêu chí kiểm thử khi triển khai

1. A tab 1 login, B tab 2 login: cả hai hoạt động, đúng dữ liệu và quyền.
2. A mở tab thứ hai theo URL, duplicate tab, window.open, khôi phục trình duyệt: chỉ một tab A thao tác, không refresh tranh nhau.
3. F5 tab A giữ phiên hợp lệ; không làm B logout.
4. A logout/phiên bị thu hồi: B không đổi tài khoản hoặc mất dữ liệu.
5. A hết phiên rồi B login ở cùng tab: không hiện cache A, response cũ A không ghi đè B.
6. Hai login WEB A đồng thời: DB chỉ cho một phiên theo chính sách đã chốt; phân biệt với A dùng app.
7. Thu hồi WEB A không thu hồi APP A; thay mật khẩu/disable vẫn tuân theo quy tắc thu hồi toàn tài khoản hiện có.
8. Crash tab/đóng trình duyệt/mất mạng: khóa hết hạn hoặc chuyển giao được có xác thực; không khóa vĩnh viễn.
9. Hai refresh cùng token: chỉ một lần đổi thành công; kiểm bằng DB thật và barrier tạo cạnh tranh.
10. Logout/thu hồi đồng thời refresh: token trả muộn không phục hồi quyền đã bị thu hồi.
11. Web/app cùng user mở TEST: chỉ phiên điều khiển được cấp quyền gửi lệnh; STOP vẫn theo quyền phù hợp.
12. Tab phụ/không hỗ trợ Web Locks: thông báo và fallback đúng; API tiếp tục kiểm phiên/quyền.
13. Nhiều người cùng sửa phiếu/cấu hình: phát hiện stale write hoặc bảo vệ trạng thái tương ứng.

## 7. Kiểm chứng đã thực hiện trong lần rà soát

- Chạy `npx --no-install vitest run tests/unit/auth.test.ts tests/unit/rate-limiter.test.ts`: kết quả runner **6 tệp / 146 test qua**.
- Test FR-AUTH-04 hiện xác nhận hai phiên cùng người dùng tồn tại và logout một phiên không làm chết phiên kia. Đây là bằng chứng chính sách hiện tại, không phải đã có giới hạn một WEB.
- Chưa thay AuthService, contract, migration hoặc frontend auth trong lần rà soát này. Những tình huống rủi ro nêu trên cần test tái hiện riêng khi sửa; không lấy kết quả 146 test cũ để chứng minh yêu cầu mới đã hoàn tất.

Nguồn bổ sung: [Auth unit tests](../tests/unit/auth.test.ts), [PrincipalLoader](../apps/api/src/modules/auth/principal.loader.ts), [query keys Brand](../apps/admin-web/src/routes/brand-profile/api.ts), [DeviceTestService](../apps/api/src/modules/iot/device-test.service.ts), [reauth](../apps/admin-web/src/shared/auth/ReauthProvider.tsx).
