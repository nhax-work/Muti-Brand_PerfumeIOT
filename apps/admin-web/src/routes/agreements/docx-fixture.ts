/** Dựng file .docx tối thiểu cho test. */
import { strToU8, zipSync } from 'fflate';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

/** Một đoạn văn; `num` là [numId, cấp] của danh sách tự đánh số. */
export function p(
  text: string,
  { bold, num, style }: { bold?: boolean; num?: [number, number]; style?: string } = {},
): string {
  const numPr = num
    ? `<w:numPr><w:ilvl w:val="${num[1]}"/><w:numId w:val="${num[0]}"/></w:numPr>`
    : '';
  const pStyle = style ? `<w:pStyle w:val="${style}"/>` : '';
  const rPr = bold ? '<w:rPr><w:b/></w:rPr>' : '';
  return `<w:p><w:pPr>${pStyle}${numPr}</w:pPr><w:r>${rPr}<w:t>${text}</w:t></w:r></w:p>`;
}

export function docx(
  body: string,
  { styles = '', numbering = '' }: { styles?: string; numbering?: string } = {},
): Uint8Array<ArrayBuffer> {
  const xml = (root: string, inner: string) => strToU8(`<w:${root} ${NS}>${inner}</w:${root}>`);
  return zipSync({
    'word/document.xml': xml('document', `<w:body>${body}</w:body>`),
    'word/styles.xml': xml('styles', styles),
    'word/numbering.xml': xml('numbering', numbering),
  });
}
