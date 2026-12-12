import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { docxToAgreement, InvalidDocxError } from './docxToAgreement';
import { docx, p } from './docx-fixture';

const NUMBERING = `
  <w:abstractNum w:abstractNumId="0">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="Điều %1."/></w:lvl>
    <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%2."/></w:lvl>
    <w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%3)"/></w:lvl>
    <w:lvl w:ilvl="3"><w:numFmt w:val="bullet"/><w:lvlText w:val="&#xF0B7;"/></w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="1">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperRoman"/><w:lvlText w:val="CHƯƠNG %1."/></w:lvl>
    <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:isLgl/><w:lvlText w:val="%1.%2."/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
  <w:num w:numId="3"><w:abstractNumId w:val="0"/>
    <w:lvlOverride w:ilvl="1"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`;

const read = (body: string, parts = {}) => docxToAgreement(docx(body, parts));

describe('docxToAgreement — đọc hợp đồng khung từ file Word', () => {
  it('test_FR_SLT_48_docx_import_keeps_automatic_numbers — số điều, khoản do Word tự đánh', () => {
    const result = read(
      [
        p('HỢP ĐỒNG KHUNG', { bold: true }),
        p('Áp dụng cho: Mọi thương hiệu'),
        p('QUY ĐỊNH CHUNG', { num: [2, 0], bold: true }),
        p('Giải thích từ ngữ', { num: [1, 0], bold: true }),
        p('Khoản một', { num: [1, 1] }),
        p('Khoản hai', { num: [1, 1] }),
        p('Điểm a', { num: [1, 2] }),
        p('Gạch đầu dòng', { num: [1, 3] }),
        p('VẬN HÀNH', { num: [2, 0] }),
        p('Mục con', { num: [2, 1] }),
        p('Vận hành Máy', { num: [1, 0] }),
        p('Khoản đếm lại từ một', { num: [1, 1] }),
        p('Danh sách khác đặt lại số', { num: [3, 1] }),
      ].join(''),
      { numbering: NUMBERING },
    );
    expect(result).toEqual({
      warnings: [],
      content: [
        'HỢP ĐỒNG KHUNG',
        '',
        'Áp dụng cho: Mọi thương hiệu',
        '',
        'CHƯƠNG I. QUY ĐỊNH CHUNG',
        '',
        'Điều 1. Giải thích từ ngữ',
        '1. Khoản một',
        '2. Khoản hai',
        'a) Điểm a',
        '- Gạch đầu dòng',
        '',
        'CHƯƠNG II. VẬN HÀNH',
        '2.1. Mục con',
        '',
        'Điều 2. Vận hành Máy',
        '1. Khoản đếm lại từ một',
        '1. Danh sách khác đặt lại số',
      ].join('\n'),
    });
  });

  it('nhảy cấp thì cấp giữa coi như đã dùng một số, đoạn trống vẫn chiếm số — như Word', () => {
    const { content } = read(
      [
        p('Một', { num: [1, 0] }),
        p('Nhảy cấp', { num: [1, 2] }),
        p('Khoản kế', { num: [1, 1] }),
        p('', { num: [1, 1] }),
        p('Sau đoạn trống', { num: [1, 1] }),
      ].join(''),
      { numbering: NUMBERING },
    );
    expect(content).toBe('Điều 1. Một\na) Nhảy cấp\n2. Khoản kế\n4. Sau đoạn trống');
  });

  it('lấy số và tên tiêu đề từ style; bỏ mục lục tự động', () => {
    const styles = `
      <w:style w:styleId="u1"><w:name w:val="heading 1"/>
        <w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style>
      <w:style w:styleId="Con"><w:name w:val="Con"/><w:basedOn w:val="u1"/></w:style>
      <w:style w:styleId="u2"><w:name w:val="heading 2"/></w:style>
      <w:style w:styleId="ML1"><w:name w:val="toc 1"/></w:style>`;
    const { content } = read(
      p('Điều 1. Phạm vi 3', { style: 'ML1' }) +
        p('Phạm vi', { style: 'u1' }) +
        p('Giá', { style: 'Con' }) +
        p('Ghi chú', { style: 'u2' }),
      { styles, numbering: NUMBERING },
    );
    expect(content).toBe('Điều 1. Phạm vi\n\nĐiều 2. Giá\n\n### Ghi chú');
  });

  it('số gõ tay, chữ đậm, gạch đầu dòng và câu mở đầu bằng "Điều X khoản Y"', () => {
    const { content } = read(
      [
        `<w:p>${'<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">1. Nền </w:t></w:r>'}${'<w:r><w:rPr><w:b/></w:rPr><w:t>tảng:</w:t></w:r>'}<w:r><w:t xml:space="preserve"> bên vận hành</w:t></w:r></w:p>`,
        p('● Ý thứ nhất'),
        p('Điều 5 khoản 6 vẫn áp dụng.'),
        p('Điều 6 Thời hạn', { bold: true }),
      ].join(''),
    );
    expect(content).toBe(
      '1. **Nền tảng:** bên vận hành\n- Ý thứ nhất\nĐiều 5 khoản 6 vẫn áp dụng.\n\nĐiều 6 Thời hạn',
    );
  });

  it('báo phần không nhập trọn vẹn thay vì bỏ qua im lặng', () => {
    const { content, warnings } = read(
      [
        `<w:p><w:r><w:t>Giữ </w:t></w:r><w:del><w:r><w:delText>bỏ</w:delText></w:r></w:del><w:ins><w:r><w:t xml:space="preserve"> thêm</w:t></w:r></w:ins><w:r><w:footnoteReference w:id="1"/><w:drawing/></w:r></w:p>`,
        `<w:tbl><w:tr><w:tc>${p('Bên A')}</w:tc><w:tc>${p('Bên B')}</w:tc></w:tr></w:tbl>`,
        p('Mục lạc số', { num: [99, 0] }),
      ].join(''),
    );
    expect(content).toBe('Giữ thêm\nBên A | Bên B\nMục lạc số');
    expect([...warnings].sort()).toEqual(['image', 'note', 'numbering', 'table', 'tracked']);
  });

  it('từ chối file không phải .docx', () => {
    expect(() => docxToAgreement(strToU8('không phải file nén'))).toThrow(InvalidDocxError);
    expect(() => docxToAgreement(zipSync({ 'xl/workbook.xml': strToU8('<a/>') }))).toThrow(
      InvalidDocxError,
    );
    expect(() => docxToAgreement(zipSync({ 'word/document.xml': strToU8('<a>') }))).toThrow(
      InvalidDocxError,
    );
  });
});
