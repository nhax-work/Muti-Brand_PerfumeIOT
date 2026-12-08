export {
  ConsoleEmailProvider,
  EMAIL_PROVIDER,
  type EmailProvider,
  type EmailSendOptions,
  type EmailSendResult,
} from './email-provider.js';
export { EmailModule } from './email.module.js';
export { SmtpEmailProvider } from './smtp-email.provider.js';
export {
  escapeHtml,
  renderEmail,
  type EmailContent,
  type EmailDetail,
  type RenderedEmail,
} from './email-template.js';
