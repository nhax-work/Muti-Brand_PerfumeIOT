/**
 * Xác thực và phân quyền (FR-AUTH-01..12).
 *
 * `invalidCredentials` cố ý dùng chung cho cả "email không tồn tại" lẫn "sai mật khẩu"
 * (FR-AUTH-01 AC2) — đừng tách thành hai khóa, tách là lộ email nào có trong hệ thống.
 */
export const auth = {
  missingAccessToken: 'Thiếu access token',
  invalidAccessToken: 'Access token không hợp lệ',
  accessTokenExpired: 'Access token đã hết hạn',
  sessionExpired: 'Phiên đăng nhập không còn hiệu lực',
  mustChangePassword: 'Phải đổi mật khẩu tạm trước khi dùng hệ thống',
  missingPermission: 'Tài khoản không có quyền thực hiện thao tác này',
  machineOutOfScope: 'Bạn không phụ trách máy này',
  reauthRequired: 'Thao tác này cần xác thực lại mật khẩu',
  invalidCredentials: 'Sai email hoặc mật khẩu',
  accountLocked: 'Tài khoản đang bị khóa tạm thời',
  invalidRefreshToken: 'Refresh token không hợp lệ hoặc đã hết hạn',
  wrongPassword: 'Mật khẩu không đúng',
  wrongCurrentPassword: 'Mật khẩu hiện tại không đúng',
  newPasswordMustDiffer: 'Mật khẩu mới phải khác mật khẩu hiện tại',
  newPasswordSameAsCurrent: 'Trùng mật khẩu hiện tại',
  registerRateLimited: 'Quá nhiều yêu cầu đăng ký, vui lòng thử lại sau ít phút',
  verifyCodeRateLimited: 'Bạn thử xác minh quá nhiều lần. Vui lòng thử lại sau một phút.',
  invalidVerificationToken: 'Mã xác minh email không hợp lệ hoặc không tồn tại',
  verificationTokenExpired: 'Mã xác minh email đã hết hạn',
  invalidVerificationCode: 'Mã xác minh không hợp lệ hoặc không đúng',
  verificationCodeExpired: 'Mã xác minh đã hết hạn hoặc bị hủy. Vui lòng yêu cầu gửi lại mã mới.',
  verificationCodeLocked:
    'Bạn đã nhập sai mã quá số lần cho phép. Vui lòng yêu cầu gửi lại mã mới.',
  emailNotVerified: 'Email chưa được xác minh. Vui lòng nhập mã xác minh đã gửi tới email của bạn.',
  brandCodeTaken: 'Mã thương hiệu đã tồn tại',
  verificationEmailSubject: 'Xác minh tài khoản thương hiệu ScentStation',
  verificationEmailEyebrow: 'Xác minh tài khoản',
  verificationEmailHeading: 'Chào mừng Quý thương hiệu đến với ScentStation',
  verificationEmailIntro:
    'Cảm ơn Quý đối tác đã đăng ký tài khoản thương hiệu trên ScentStation. Vui lòng nhập mã xác minh 6 chữ số bên dưới tại trang đăng ký để hoàn tất xác minh email.',
  verificationEmailCodeLabel: 'Mã xác minh',
  verificationEmailCodeExpiry:
    'Mã xác minh có hiệu lực trong {minutes} phút kể từ khi email được gửi.',
  verificationEmailAction: 'Xác minh email',
  verificationEmailExpiry:
    'Liên kết xác minh có hiệu lực trong {hours} giờ kể từ khi email được gửi.',
  verificationEmailIgnore:
    'Nếu Quý vị không thực hiện đăng ký này, vui lòng bỏ qua email — tài khoản sẽ không được kích hoạt.',
  // Quên mật khẩu (FR-AUTH-13, ADR-0030)
  passwordResetEmailSubject: 'Đặt lại mật khẩu ScentStation',
  passwordResetEmailEyebrow: 'Bảo mật tài khoản',
  passwordResetEmailHeading: 'Yêu cầu đặt lại mật khẩu',
  passwordResetEmailIntro:
    'ScentStation đã nhận được yêu cầu đặt lại mật khẩu cho tài khoản gắn với địa chỉ email này. Vui lòng bấm nút bên dưới để thiết lập mật khẩu mới.',
  passwordResetEmailAction: 'Đặt mật khẩu mới',
  passwordResetEmailExpiry: 'Liên kết chỉ dùng được một lần và hết hạn sau {minutes} phút.',
  passwordResetEmailIgnore:
    'Nếu Quý vị không gửi yêu cầu này, vui lòng bỏ qua email — mật khẩu hiện tại vẫn được giữ nguyên.',
  invalidResetToken:
    'Liên kết đặt lại mật khẩu không hợp lệ, đã hết hạn hoặc đã được dùng. Vui lòng yêu cầu liên kết mới.',
  passwordResetRateLimited: 'Bạn yêu cầu quá nhiều lần. Vui lòng thử lại sau một phút.',
} as const;
