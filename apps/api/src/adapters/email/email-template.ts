/**
 * Khung email dùng chung cho mọi thư gửi ra ngoài (xác minh, đặt lại mật khẩu, khiếu nại, thông báo).
 *
 * Mỗi thư mô tả nội dung bằng `EmailContent`; hàm `renderEmail` dựng cùng lúc bản HTML (bảng + style
 * nội tuyến để Gmail, Outlook hiển thị giống nhau) và bản chữ thuần (cho trình đọc không hiển thị
 * HTML, và là bản các test đối chiếu). Nhận diện theo trang đăng nhập và landing: dải than chì
 * `#111111`, chữ ScentStation kiểu serif, nút chính đen góc vuông, đường kẻ mảnh thay cho khung.
 *
 * Mọi chuỗi đưa vào đều được thoát HTML ở đây — người gọi truyền chuỗi thô từ `packages/i18n`.
 */

import { translate, type Locale } from '@scentstation/i18n';

export interface EmailDetail {
  readonly label: string;
  readonly value: string;
}

export interface EmailContent {
  readonly locale: Locale;
  /** Dòng nhãn nhỏ phía trên tiêu đề, ví dụ "Xác minh tài khoản". */
  readonly eyebrow?: string;
  readonly heading: string;
  readonly greeting: string;
  readonly paragraphs: readonly string[];
  /** Mã xác minh 6 số hiển thị nổi bật (ADR-0040). */
  readonly code?: string;
  /** Bảng thông tin ngắn (mã, số tiền, hạn…) đặt sau phần nội dung. */
  readonly details?: readonly EmailDetail[];
  readonly action?: { readonly label: string; readonly url: string };
  /** Ghi chú chữ nhỏ dưới nút: hạn liên kết, "nếu không phải bạn"… */
  readonly notes?: readonly string[];
}

export interface RenderedEmail {
  readonly text: string;
  readonly html: string;
}

const FONT_BODY = "'Be Vietnam Pro', 'Helvetica Neue', Helvetica, Arial, sans-serif";
// Không dùng Georgia: bản trên Windows vỡ dấu tiếng Việt chồng (ế, ấ…). Times New Roman đủ dấu.
const FONT_SERIF = "'Playfair Display', 'Times New Roman', Times, serif";
const WEB_FONTS =
  'https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;600&family=Playfair+Display:wght@400&display=swap';
const INK = '#111111';
const TEXT = '#333333';
const MUTED = '#777777';
const LINE = '#e6e6e6';
const CANVAS = '#f3f3f1';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Giữ xuống dòng đơn bên trong một đoạn. */
function paragraphHtml(value: string): string {
  return escapeHtml(value).replace(/\n/g, '<br>');
}

export function renderEmail(content: EmailContent): RenderedEmail {
  return { text: renderText(content), html: renderHtml(content) };
}

function chrome(locale: Locale) {
  return {
    signOff: translate(locale, 'common.emailSignOff'),
    signature: translate(locale, 'common.emailSignature'),
    linkFallback: translate(locale, 'common.emailLinkFallback'),
    automated: translate(locale, 'common.emailAutomatedNotice'),
    tagline: translate(locale, 'common.emailTagline'),
  };
}

function renderText(content: EmailContent): string {
  const c = chrome(content.locale);
  const blocks: string[] = [content.heading, content.greeting, ...content.paragraphs];
  if (content.code) {
    const label = translate(content.locale, 'auth.verificationEmailCodeLabel');
    blocks.push(`${label}: ${content.code}`);
  }
  if (content.details?.length) {
    blocks.push(content.details.map((d) => `${d.label}: ${d.value}`).join('\n'));
  }
  if (content.action) blocks.push(`${content.action.label}: ${content.action.url}`);
  if (content.notes?.length) blocks.push(...content.notes);
  blocks.push(`${c.signOff}\n${c.signature}`);
  blocks.push(`—\n${c.automated}`);
  return blocks.join('\n\n');
}

function renderHtml(content: EmailContent): string {
  const c = chrome(content.locale);
  const preheader = content.paragraphs[0] ?? content.heading;

  const eyebrow = content.eyebrow
    ? `<tr><td style="padding:0 0 14px;font-family:${FONT_BODY};font-size:11px;letter-spacing:2.5px;text-transform:uppercase;color:${MUTED};">
        <span style="display:inline-block;width:24px;height:1px;background:${MUTED};vertical-align:middle;margin-right:10px;"></span>${escapeHtml(content.eyebrow)}
      </td></tr>`
    : '';

  const paragraphs = content.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-family:${FONT_BODY};font-size:15px;line-height:1.7;color:${TEXT};">${paragraphHtml(p)}</p>`,
    )
    .join('');

  const codeBox = content.code
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 28px;background:${CANVAS};border:1px solid ${LINE};">
        <tr><td style="padding:20px 24px;text-align:center;">
          <div style="font-family:${FONT_BODY};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${MUTED};margin-bottom:8px;">${escapeHtml(translate(content.locale, 'auth.verificationEmailCodeLabel'))}</div>
          <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:${INK};">${escapeHtml(content.code)}</div>
        </td></tr>
      </table>`
    : '';

  const details = content.details?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;border-top:1px solid ${LINE};">
        ${content.details
          .map(
            (d) => `<tr>
            <td style="padding:12px 0;border-bottom:1px solid ${LINE};font-family:${FONT_BODY};font-size:13px;color:${MUTED};width:42%;vertical-align:top;">${escapeHtml(d.label)}</td>
            <td style="padding:12px 0;border-bottom:1px solid ${LINE};font-family:${FONT_BODY};font-size:14px;font-weight:600;color:${INK};text-align:right;vertical-align:top;">${escapeHtml(d.value)}</td>
          </tr>`,
          )
          .join('')}
      </table>`
    : '';

  const action = content.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 28px;">
        <tr><td bgcolor="${INK}" style="background:${INK};">
          <a href="${escapeHtml(content.action.url)}" target="_blank" style="display:inline-block;padding:15px 36px;font-family:${FONT_BODY};font-size:13px;font-weight:600;letter-spacing:2px;text-transform:uppercase;color:#ffffff;text-decoration:none;">${escapeHtml(content.action.label)}</a>
        </td></tr>
      </table>`
    : '';

  const notes = content.notes?.length
    ? content.notes
        .map(
          (n) =>
            `<p style="margin:0 0 10px;font-family:${FONT_BODY};font-size:13px;line-height:1.6;color:${MUTED};">${paragraphHtml(n)}</p>`,
        )
        .join('')
    : '';

  const fallback = content.action
    ? `<tr><td style="padding:24px 0 0;border-top:1px solid ${LINE};font-family:${FONT_BODY};font-size:12px;line-height:1.6;color:${MUTED};">
        ${escapeHtml(c.linkFallback)}<br>
        <a href="${escapeHtml(content.action.url)}" target="_blank" style="color:${INK};word-break:break-all;">${escapeHtml(content.action.url)}</a>
      </td></tr>`
    : '';

  return `<!DOCTYPE html>
<html lang="${content.locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<link rel="stylesheet" href="${WEB_FONTS}">
<title>${escapeHtml(content.heading)}</title>
</head>
<body style="margin:0;padding:0;background:${CANVAS};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${CANVAS};">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${CANVAS}" style="background:${CANVAS};">
  <tr><td align="center" style="padding:32px 12px;">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
      <tr><td bgcolor="${INK}" style="background:${INK};padding:28px 40px;">
        <div style="font-family:${FONT_SERIF};font-size:24px;letter-spacing:1px;color:#ffffff;">ScentStation</div>
        <div style="padding-top:6px;font-family:${FONT_BODY};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#a3a3a3;">${escapeHtml(c.tagline)}</div>
      </td></tr>
      <tr><td bgcolor="#ffffff" style="background:#ffffff;padding:40px 40px 36px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${eyebrow}
          <tr><td style="padding:0 0 24px;font-family:${FONT_SERIF};font-size:26px;line-height:1.35;font-weight:400;color:${INK};">${escapeHtml(content.heading)}</td></tr>
          <tr><td>
            <p style="margin:0 0 16px;font-family:${FONT_BODY};font-size:15px;line-height:1.7;color:${TEXT};">${escapeHtml(content.greeting)}</p>
            ${paragraphs}
            ${codeBox}
            ${details}
            ${action}
            ${notes}
            <p style="margin:24px 0 28px;font-family:${FONT_BODY};font-size:15px;line-height:1.7;color:${TEXT};">${escapeHtml(c.signOff)}<br><strong style="color:${INK};">${escapeHtml(c.signature)}</strong></p>
          </td></tr>
          ${fallback}
        </table>
      </td></tr>
      <tr><td style="padding:20px 40px;font-family:${FONT_BODY};font-size:12px;line-height:1.6;color:${MUTED};text-align:center;">
        ${escapeHtml(c.automated)}<br>&copy; ScentStation
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}
