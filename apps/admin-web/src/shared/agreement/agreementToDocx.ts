/**
 * Xuất hợp đồng khung thành file Word (.docx) để thương hiệu tải về lưu trữ (FR-SLT-49). Chạy trong trình
 * duyệt, từ đúng chuỗi máy chủ trả về — không có bản nào khác ngoài nội dung thương hiệu đã đồng ý.
 *
 * Mỗi khối của `parseAgreement` thành một đoạn Word theo style tương ứng (Title, Heading 1 cho điều,
 * Heading 2 cho chương/mục con), `**chữ đậm**` thành chữ đậm. Nhờ vậy file mở bằng Word trình bày như văn
 * bản pháp lý, và `docxToAgreement` đọc lại vẫn ra cùng các khối.
 */
import { strToU8, zipSync } from 'fflate';
import { type AgreementBlock, parseAgreement } from './parseAgreement';

export interface AgreementDocxNote {
  readonly label: string;
  readonly value: string;
}

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function run(text: string, { bold = false, italic = false } = {}): string {
  if (!text) return '';
  const props = `${bold ? '<w:b/><w:bCs/>' : ''}${italic ? '<w:i/><w:iCs/>' : ''}`;
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

/** `**chữ đậm**` → các đoạn chữ đậm/thường. */
function inlineRuns(text: string): string {
  return text
    .split(/\*\*(.+?)\*\*/g)
    .map((part, i) => run(part, { bold: i % 2 === 1 }))
    .join('');
}

function paragraph(
  runs: string,
  {
    style,
    center = false,
    indent = false,
  }: { style?: string; center?: boolean; indent?: boolean } = {},
): string {
  const props =
    (style ? `<w:pStyle w:val="${style}"/>` : '') +
    (indent ? '<w:ind w:left="567" w:hanging="425"/>' : '') +
    (center ? '<w:jc w:val="center"/>' : '');
  return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${runs}</w:p>`;
}

function blockToXml(block: AgreementBlock): string {
  switch (block.kind) {
    case 'title':
      return paragraph(run(block.text.replaceAll('**', '')), { style: 'Title' });
    case 'meta':
      return paragraph(run(`${block.label}:`, { bold: true }) + run(' ') + inlineRuns(block.value));
    case 'article':
      return paragraph(
        run((block.label ? `${block.label}. ${block.text}` : block.text).replaceAll('**', '')),
        { style: 'Heading1' },
      );
    case 'subheading':
      return paragraph(run(block.text.replaceAll('**', '')), { style: 'Heading2' });
    case 'ordered':
      return paragraph(run(`${block.marker} `) + inlineRuns(block.text), { indent: true });
    case 'bullet':
      return paragraph(run('• ') + inlineRuns(block.text), { indent: true });
    case 'paragraph':
      return paragraph(inlineRuns(block.text));
  }
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault><w:rPr>
      <w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>
      <w:sz w:val="26"/><w:szCs w:val="26"/><w:lang w:val="vi-VN"/>
    </w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr></w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>
    <w:pPr><w:spacing w:before="120" w:after="360"/><w:jc w:val="center"/></w:pPr>
    <w:rPr><w:b/><w:bCs/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:jc w:val="left"/><w:outlineLvl w:val="0"/></w:pPr>
    <w:rPr><w:b/><w:bCs/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="360" w:after="120"/><w:jc w:val="left"/><w:outlineLvl w:val="1"/></w:pPr>
    <w:rPr><w:b/><w:bCs/></w:rPr>
  </w:style>
</w:styles>`;

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const DOCUMENT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

/**
 * Dựng file .docx từ toàn văn hợp đồng. `notes` (công bố lúc, đồng ý lúc…) in thành các dòng nghiêng ở cuối
 * văn bản, tách khỏi phần nội dung hợp đồng.
 */
export function agreementToDocx(
  content: string,
  notes: readonly AgreementDocxNote[] = [],
): Uint8Array {
  const body = parseAgreement(content).map(blockToXml).join('');
  const footer = notes.length
    ? paragraph('') +
      notes
        .map((n) =>
          paragraph(run(`${n.label}: `, { italic: true }) + run(n.value, { italic: true })),
        )
        .join('')
    : '';
  // A4, lề trái 3 cm, các lề còn lại 2 cm theo thể thức văn bản hành chính.
  const section =
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>';
  const document =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${body}${footer}${section}</w:body></w:document>`;

  return zipSync({
    '[Content_Types].xml': strToU8(CONTENT_TYPES),
    '_rels/.rels': strToU8(ROOT_RELS),
    'word/document.xml': strToU8(document),
    'word/styles.xml': strToU8(STYLES),
    'word/_rels/document.xml.rels': strToU8(DOCUMENT_RELS),
  });
}

/** Tên file từ tiêu đề hợp đồng, bỏ ký tự không hợp lệ trong tên file. */
export function agreementFileName(title: string, version?: string | null): string {
  const base =
    title
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
      .trim() || 'hop-dong-khung';
  return `${base}${version ? ` (${version.replace(/[\\/:*?"<>|]+/g, '-')})` : ''}.docx`;
}

/** Tải file .docx về máy qua một liên kết tạm. */
export function downloadDocx(fileName: string, bytes: Uint8Array): void {
  const blob = new Blob([bytes as BlobPart], { type: DOCX_MIME });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
