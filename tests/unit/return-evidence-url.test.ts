/** Link bằng chứng hàng hỏng (FR-EXP-31, ADR-0037 mục 8). */

import { describe, expect, it } from 'vitest';
import { safeEvidenceUrl } from '../../apps/api/src/modules/exp/return-shipment.service.js';

describe('test_FR_EXP_31_evidence_url', () => {
  it('nhận link https và trả dạng đã chuẩn hóa', () => {
    expect(safeEvidenceUrl('  https://drive.google.com/file/d/abc?usp=sharing ')).toBe(
      'https://drive.google.com/file/d/abc?usp=sharing',
    );
    expect(safeEvidenceUrl('HTTPS://Example.com/a b')).toBe('https://example.com/a%20b');
  });

  it.each([
    ['http', 'http://example.com/a.jpg'],
    ['javascript', 'javascript:alert(1)'],
    ['data', 'data:text/html,<script>1</script>'],
    ['có mật khẩu', 'https://user:pass@example.com/a'],
    ['chỉ có tên đăng nhập', 'https://user@example.com/a'],
    ['không phải link', 'ảnh của tôi'],
    ['thiếu tên miền', 'https://'],
    ['quá dài', `https://example.com/${'a'.repeat(2048)}`],
    // Mỗi ký tự có dấu thành nhiều ký tự sau khi mã hóa, nên phải đo độ dài sau khi chuẩn hóa.
    ['quá dài sau khi mã hóa', `https://example.com/${'ệ'.repeat(400)}`],
  ])('từ chối: %s', (_, url) => {
    expect(() => safeEvidenceUrl(url)).toThrow();
  });
});
