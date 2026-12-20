import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { docxToAgreement } from '@/routes/agreements/docxToAgreement';
import { agreementFileName, agreementToDocx } from './agreementToDocx';
import { parseAgreement } from './parseAgreement';

const CONTENT = [
  '# HỢP ĐỒNG KHUNG THUÊ SLOT',
  'Áp dụng cho: Mọi thương hiệu',
  'CHƯƠNG I. QUY ĐỊNH CHUNG',
  '## Phụ lục kèm theo',
  '### Mục con',
  'Điều 1. Phạm vi',
  'Nền tảng cho thuê **slot trên máy** & thu phí <theo kỳ>.',
  '1. Thương hiệu tự chiết nước hoa.',
  'a) Dán tem niêm phong.',
  '- Không mở nắp khi chưa có kho xác nhận.',
  'Điều 2. Thanh toán',
  'Thanh toán theo hóa đơn.',
].join('\n');

describe('agreementToDocx — tải hợp đồng khung về file Word', () => {
  it('test_FR_SLT_49_docx_export_round_trips_blocks — đọc lại ra đúng các khối', () => {
    const back = docxToAgreement(agreementToDocx(CONTENT));
    expect(parseAgreement(back.content)).toEqual(parseAgreement(CONTENT));
  });

  it('test_FR_SLT_49_docx_export_escapes_xml_and_appends_notes', () => {
    const files = unzipSync(
      agreementToDocx(CONTENT, [{ label: 'Đồng ý lúc', value: '01/12/2026 10:00' }]),
    );
    const xml = strFromU8(files['word/document.xml']!);
    expect(xml).toContain('&amp; thu phí &lt;theo kỳ&gt;');
    expect(xml).toContain('Đồng ý lúc: ');
    expect(xml).toContain('01/12/2026 10:00');
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(['[Content_Types].xml', '_rels/.rels', 'word/styles.xml']),
    );
  });

  it('test_FR_SLT_49_docx_file_name_strips_invalid_characters', () => {
    expect(agreementFileName('Hợp đồng: thuê/slot', '2.0')).toBe('Hợp đồng- thuê-slot (2.0).docx');
    expect(agreementFileName('  ')).toBe('hop-dong-khung.docx');
  });
});
