/**
 * Mặt tiền của module auth. Module khác CHỈ import từ file này (QT3, ADR-0003).
 */
export { AuthModule } from './auth.module.js';
export { AuthService } from './auth.service.js';
export type { AuthenticatedUser } from './principal.loader.js';
export {
  Public,
  RequirePermissions,
  RequireAnyPermission,
  RequireReauth,
  CurrentUser,
  CurrentBrandScope,
  CurrentMachineScope,
  InMachineScope,
} from './decorators.js';
export { hashPassword, generateTemporaryPassword } from './password.js';
export {
  EMAIL_VERIFICATION_SENDER,
  DefaultEmailVerificationSender,
  LoggingEmailVerificationSender,
  type EmailVerificationSender,
} from './email-verification-sender.js';
export { BRAND_SIGNUP_LISTENER, type BrandSignupListener } from './brand-signup-listener.js';
export {
  PASSWORD_RESET_SENDER,
  DefaultPasswordResetSender,
  type PasswordResetSender,
} from './password-reset-sender.js';
