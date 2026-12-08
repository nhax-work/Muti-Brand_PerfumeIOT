/**
 * Khung email dùng chung (FR-USR-07, FR-AUTH-13, FR-ORD-37, FR-ALR-16).
 *
 * Bản HTML phải thoát mọi chuỗi đưa vào, có nút hành động trỏ đúng liên kết; bản chữ thuần phải giữ
 * đủ nội dung (liên kết, bảng thông tin, ghi chú) cho trình đọc không hiển thị HTML.
 */

import { describe, expect, it } from 'vitest';
import { escapeHtml, renderEmail } from '../../apps/api/src/adapters/email/index.js';

const LINK = 'https://admin.scentstation.vn/verify-email?token=abc&x=1';

describe('renderEmail', () => {
  it('test_FR_USR_07_email_html_has_action_button_and_fallback_link', () => {
    const { html, text } = renderEmail({
      locale: 'vi',
      eyebrow: 'Xác minh tài khoản',
      heading: 'Chào mừng',
      greeting: 'Kính gửi Quý đối tác,',
      paragraphs: ['Đoạn một'],
      action: { label: 'Xác minh email', url: LINK },
      notes: ['Hiệu lực 24 giờ'],
    });

    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="vi">');
    // Nút và đường dẫn dự phòng cùng trỏ tới liên kết, `&` đã được thoát.
    expect(
      html.match(/href="https:\/\/admin\.scentstation\.vn\/verify-email\?token=abc&amp;x=1"/g),
    ).toHaveLength(2);
    expect(html).toContain('Xác minh email');
    expect(html).toContain('Trân trọng,');
    expect(html).toContain('Đội ngũ ScentStation');

    expect(text).toContain(`Xác minh email: ${LINK}`);
    expect(text).toContain('Hiệu lực 24 giờ');
    expect(text).toContain('Kính gửi Quý đối tác,');
    expect(text).toContain('vui lòng không trả lời');
  });

  it('test_FR_ORD_37_email_escapes_html_in_every_field', () => {
    const evil = '<script>alert("x")</script>';
    const { html } = renderEmail({
      locale: 'en',
      heading: evil,
      greeting: evil,
      paragraphs: [evil],
      details: [{ label: evil, value: evil }],
      notes: [evil],
    });

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    // Không có hành động thì không có nút, không có đường dẫn dự phòng.
    expect(html).not.toContain('<a ');
    expect(html).toContain('Kind regards,');
  });

  it('test_FR_ORD_37_email_text_lists_details', () => {
    const { text } = renderEmail({
      locale: 'vi',
      heading: 'H',
      greeting: 'G',
      paragraphs: ['P'],
      details: [
        { label: 'Mã khiếu nại', value: 'KN-001' },
        { label: 'Số tiền', value: '50000 VND' },
      ],
    });

    expect(text).toContain('Mã khiếu nại: KN-001\nSố tiền: 50000 VND');
  });

  it('test_FR_USR_07_email_renders_6_digit_code_in_html_and_text', () => {
    const { html, text } = renderEmail({
      locale: 'vi',
      eyebrow: 'Xác minh tài khoản',
      heading: 'Chào mừng',
      greeting: 'Kính gửi Quý đối tác,',
      paragraphs: ['Nhập mã bên dưới.'],
      code: '042918',
      notes: ['Hiệu lực 15 phút'],
    });

    expect(text).toContain('Mã xác minh: 042918');
    expect(html).toContain('042918');
    expect(html).not.toContain('<a ');
  });

  it('escapeHtml thoát đủ năm ký tự đặc biệt', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });
});
