/**
 * Đọc file Word (.docx) thành nội dung hợp đồng khung (FR-SLT-48). Chạy trong trình duyệt: kết quả chỉ điền
 * vào ô soạn để Super Admin xem lại, máy chủ vẫn nhận chuỗi thuần như khi gõ tay.
 *
 * Số điều, khoản do Word tự đánh không nằm trong chữ của đoạn mà nằm ở `numbering.xml`, nên phải tính lại ở
 * đây. Mất hoặc lệch số thì mọi câu "theo Điều X khoản Y" trỏ sai.
 *
 * Đầu ra theo đúng quy ước của `parseAgreement`. Phần không đưa được vào văn bản thuần (hình, chú thích,
 * khung bảng…) trả về ở `warnings`, không bỏ qua im lặng.
 */
import { strFromU8, unzipSync } from 'fflate';

export type DocxWarning = 'table' | 'image' | 'note' | 'tracked' | 'numbering';

export interface DocxAgreement {
  content: string;
  warnings: DocxWarning[];
}

/** File không phải .docx đọc được: sai định dạng, file .doc cũ, file đặt mật khẩu, file hỏng. */
export class InvalidDocxError extends Error {}

interface Style {
  name: string;
  basedOn: string | null;
  /** Định dạng chữ và đoạn khai trong style; phần không khai thì lấy của style cha. */
  rPr: Element | null;
  pPr: Element | null;
}

interface Level {
  format: string;
  text: string;
  start: number;
  /** `w:lvlRestart="0"`: số không quay về đầu khi sang mục cấp trên. */
  neverRestarts: boolean;
  /** `w:isLgl`: mọi cấp hiện bằng số thường, kể cả cấp trên là số La Mã. */
  legal: boolean;
  paragraphStyle: string | null;
}

interface NumberingInstance {
  abstractId: string;
  startOverrides: Map<number, number>;
  levels: Map<number, Level>;
}

interface Segment {
  text: string;
  bold: boolean;
}

interface Line {
  text: string;
  /** Dòng mở đầu một chương, điều hay mục. */
  section: boolean;
}

const ARTICLE_RE = /^điều\s+\d+/iu;
/** "Điều 5. Tên" là tiêu đề; "Điều 5 khoản 6 quy định…" có thể chỉ là câu thường. */
const ARTICLE_PUNCTUATED_RE = /^điều\s+\d+[a-z]?\s*[.:\-–]/iu;
const CHAPTER_RE = /^chương\s+[IVXLC]+[.:]\s/iu;

export function docxToAgreement(file: Uint8Array): DocxAgreement {
  return new DocxReader(file).read();
}

class DocxReader {
  private readonly body: Element;
  private readonly styles = new Map<string, Style>();
  private readonly numbering = new Map<string, NumberingInstance>();
  /** Số hiện tại từng cấp, chung cho mọi danh sách cùng `abstractNum` như Word. */
  private readonly counters = new Map<string, (number | undefined)[]>();
  private readonly startedLevels = new Set<string>();
  private readonly warnings = new Set<DocxWarning>();

  constructor(file: Uint8Array) {
    const parts = unzipParts(file);
    const documentName = Object.keys(parts).find((name) => /^word\/document\d*\.xml$/.test(name));
    const body = documentName && first(parseXml(parts[documentName]!), 'body');
    if (!body) throw new InvalidDocxError('Không có word/document.xml');
    this.body = body;
    if (parts['word/styles.xml']) this.readStyles(parseXml(parts['word/styles.xml']));
    if (parts['word/numbering.xml']) this.readNumbering(parseXml(parts['word/numbering.xml']));
  }

  read(): DocxAgreement {
    const lines = this.readBlocks(this.body);
    return { content: layout(lines), warnings: [...this.warnings] };
  }

  // ---- Thân văn bản ----

  private readBlocks(container: Element): Line[] {
    const lines: Line[] = [];
    for (const el of container.children) {
      switch (el.localName) {
        case 'p':
          lines.push(...this.readParagraph(el));
          break;
        case 'tbl':
          this.warnings.add('table');
          lines.push(...this.readTable(el));
          break;
        case 'sdt':
          // Mục lục tự động lặp lại tên mọi điều, đưa vào thì thành hai lần.
          if (!all(el, 'docPartGallery').some((g) => attr(g, 'val') === 'Table of Contents')) {
            lines.push(...this.readBlocks(el));
          }
          break;
        case 'sdtContent':
        case 'customXml':
        case 'ins':
        case 'moveTo':
          lines.push(...this.readBlocks(el));
          break;
      }
    }
    return lines;
  }

  /** Mỗi hàng một dòng, các ô cách nhau bằng " | ". */
  private readTable(table: Element): Line[] {
    return all(table, 'tr')
      .filter((row) => closest(row, 'tbl') === table)
      .filter((row) => {
        const deleted = child(child(row, 'trPr'), 'del');
        if (deleted) this.warnings.add('tracked');
        return !deleted;
      })
      .map((row) =>
        all(row, 'tc')
          .filter((cell) => closest(cell, 'tr') === row)
          .map((cell) =>
            this.readBlocks(cell)
              .map((line) => line.text)
              .join(' '),
          )
          .filter(Boolean)
          .join(' | '),
      )
      .filter(Boolean)
      .map((text) => ({ text, section: false }));
  }

  private readParagraph(p: Element): Line[] {
    const pPr = child(p, 'pPr');
    const styleId = attr(child(pPr, 'pStyle'), 'val');
    const styleName = (styleId && this.styles.get(styleId)?.name) || '';
    if (/^toc \d/.test(styleName)) return [];

    // Đoạn trống vẫn chiếm một số trong danh sách của Word, nên tính số trước khi xét chữ.
    const marker = this.nextMarker(pPr, styleId);
    const segments: Segment[] = [];
    this.readInline(p, styleId, segments);

    const lines = splitLines(segments).map(toLine).filter(Boolean);
    if (lines.length === 0) return [];
    const [head, ...rest] = lines;
    return [
      toParagraphStart(head!, marker, styleName),
      ...rest.map((text) => ({ text, section: false })),
    ];
  }

  private readInline(parent: Element, styleId: string | null, out: Segment[]): void {
    for (const el of parent.children) {
      switch (el.localName) {
        case 'r':
          this.readRun(el, styleId, out);
          break;
        case 'del':
        case 'moveFrom':
          this.warnings.add('tracked');
          break;
        case 'ins':
        case 'moveTo':
          this.warnings.add('tracked');
          this.readInline(el, styleId, out);
          break;
        case 'hyperlink':
        case 'smartTag':
        case 'fldSimple':
        case 'customXml':
        case 'sdt':
        case 'sdtContent':
          this.readInline(el, styleId, out);
          break;
      }
    }
  }

  private readRun(run: Element, paragraphStyle: string | null, out: Segment[]): void {
    const rPr = child(run, 'rPr');
    const runStyle = attr(child(rPr, 'rStyle'), 'val');
    const has = (name: string) =>
      toggle(child(rPr, name)) ??
      toggle(this.styleProperty(runStyle, 'rPr', name)) ??
      toggle(this.styleProperty(paragraphStyle, 'rPr', name)) ??
      false;
    if (has('vanish')) return;
    const bold = has('b');
    const caps = has('caps');

    for (const el of run.children) {
      switch (el.localName) {
        case 't': {
          const text = el.textContent ?? '';
          out.push({ text: caps ? text.toLocaleUpperCase('vi') : text, bold });
          break;
        }
        case 'tab':
          out.push({ text: ' ', bold });
          break;
        case 'br':
        case 'cr':
          out.push({ text: '\n', bold });
          break;
        case 'noBreakHyphen':
          out.push({ text: '-', bold });
          break;
        case 'footnoteReference':
        case 'endnoteReference':
          this.warnings.add('note');
          break;
        case 'drawing':
        case 'pict':
        case 'object':
        case 'AlternateContent':
          this.warnings.add('image');
          break;
      }
    }
  }

  // ---- Style ----

  private readStyles(root: Element): void {
    for (const el of all(root, 'style')) {
      const id = attr(el, 'styleId');
      if (!id) continue;
      this.styles.set(id, {
        // Tên gốc tiếng Anh ("heading 1", "toc 1") giống nhau ở mọi bản Word; mã style thì đổi theo ngôn ngữ.
        name: (attr(child(el, 'name'), 'val') ?? '').toLowerCase(),
        basedOn: attr(child(el, 'basedOn'), 'val'),
        rPr: child(el, 'rPr'),
        pPr: child(el, 'pPr'),
      });
    }
  }

  /** Thuộc tính khai ở style hoặc ở style cha gần nhất. */
  private styleProperty(
    styleId: string | null,
    group: 'rPr' | 'pPr',
    name: string,
  ): Element | null {
    const visited = new Set<string>();
    for (let id = styleId; id && !visited.has(id); id = this.styles.get(id)?.basedOn ?? null) {
      visited.add(id);
      const found = child(this.styles.get(id)?.[group] ?? null, name);
      if (found) return found;
    }
    return null;
  }

  // ---- Số tự đánh ----

  private readNumbering(root: Element): void {
    const abstracts = new Map<string, Element>();
    for (const el of all(root, 'abstractNum')) {
      abstracts.set(attr(el, 'abstractNumId') ?? '', el);
    }
    const nums = all(root, 'num');
    for (const num of nums) {
      const id = attr(num, 'numId');
      let abstractId = attr(child(num, 'abstractNumId'), 'val');
      if (!id || abstractId === null) continue;

      // Danh sách theo "List Style": định nghĩa thật nằm ở danh sách mà style đó trỏ tới.
      const link = attr(child(abstracts.get(abstractId) ?? null, 'numStyleLink'), 'val');
      if (link) {
        const linkedId = attr(child(this.styleProperty(link, 'pPr', 'numPr'), 'numId'), 'val');
        const linked = nums.find((n) => attr(n, 'numId') === linkedId);
        abstractId = attr(child(linked ?? null, 'abstractNumId'), 'val') ?? abstractId;
      }

      const levels = new Map<number, Level>();
      const startOverrides = new Map<number, number>();
      for (const el of children(abstracts.get(abstractId) ?? null, 'lvl')) {
        levels.set(Number(attr(el, 'ilvl')), readLevel(el));
      }
      for (const override of children(num, 'lvlOverride')) {
        const ilvl = Number(attr(override, 'ilvl'));
        const level = child(override, 'lvl');
        if (level) levels.set(ilvl, readLevel(level));
        const start = attr(child(override, 'startOverride'), 'val');
        if (start !== null) startOverrides.set(ilvl, Number(start));
      }
      this.numbering.set(id, { abstractId, startOverrides, levels });
    }
  }

  /** Tăng bộ đếm rồi trả số của đoạn ("Điều 3.", "2.", "a)"), hoặc "-" với gạch đầu dòng. */
  private nextMarker(pPr: Element | null, styleId: string | null): string {
    const direct = child(pPr, 'numPr');
    const inherited = this.styleProperty(styleId, 'pPr', 'numPr');
    const numId = attr(child(direct, 'numId'), 'val') ?? attr(child(inherited, 'numId'), 'val');
    // numId = 0 nghĩa là đoạn tắt đánh số mà style đang bật.
    if (!numId || numId === '0') return '';

    const instance = this.numbering.get(numId);
    const styleLevel = [...(instance?.levels ?? [])].find(
      ([, level]) => styleId !== null && level.paragraphStyle === styleId,
    )?.[0];
    const ilvl = Number(
      attr(child(direct, 'ilvl'), 'val') ??
        styleLevel ??
        attr(child(inherited, 'ilvl'), 'val') ??
        0,
    );
    const level = instance?.levels.get(ilvl);
    if (!instance || !level) {
      this.warnings.add('numbering');
      return '';
    }

    const counters = this.counters.get(instance.abstractId) ?? [];
    this.counters.set(instance.abstractId, counters);
    const key = `${numId}/${ilvl}`;
    const override = this.startedLevels.has(key) ? undefined : instance.startOverrides.get(ilvl);
    this.startedLevels.add(key);
    const current = counters[ilvl];
    counters[ilvl] = override ?? (current === undefined ? level.start : current + 1);
    for (const [other, otherLevel] of instance.levels) {
      // Nhảy thẳng xuống cấp sâu thì Word coi như cấp trên đã dùng số đầu tiên.
      if (other < ilvl) counters[other] ??= otherLevel.start;
      else if (other > ilvl && !otherLevel.neverRestarts) counters[other] = undefined;
    }

    if (level.format === 'bullet') return '-';
    if (level.format === 'none') return level.text.replace(/%\d/g, '').trim();
    return level.text
      .replace(/%(\d)/g, (_, digit: string) => {
        const index = Number(digit) - 1;
        const source = instance.levels.get(index);
        const value = counters[index] ?? 1;
        return formatNumber(value, level.legal ? 'decimal' : (source?.format ?? 'decimal'));
      })
      .trim();
  }
}

function readLevel(el: Element): Level {
  return {
    format: attr(child(el, 'numFmt'), 'val') ?? 'decimal',
    text: attr(child(el, 'lvlText'), 'val') ?? '',
    start: Number(attr(child(el, 'start'), 'val') ?? 1),
    neverRestarts: attr(child(el, 'lvlRestart'), 'val') === '0',
    legal: toggle(child(el, 'isLgl')) ?? false,
    paragraphStyle: attr(child(el, 'pStyle'), 'val'),
  };
}

function formatNumber(value: number, format: string): string {
  switch (format) {
    case 'upperRoman':
      return toRoman(value);
    case 'lowerRoman':
      return toRoman(value).toLowerCase();
    case 'upperLetter':
      return toLetters(value);
    case 'lowerLetter':
      return toLetters(value).toLowerCase();
    case 'decimalZero':
      return String(value).padStart(2, '0');
    default:
      return String(value);
  }
}

const ROMAN: readonly [number, string][] = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

function toRoman(value: number): string {
  let rest = value;
  let out = '';
  for (const [size, symbol] of ROMAN) {
    while (rest >= size) {
      out += symbol;
      rest -= size;
    }
  }
  return out;
}

/** 1 → A, 26 → Z, 27 → AA, 28 → BB: Word lặp lại chữ chứ không đếm như cột Excel. */
function toLetters(value: number): string {
  if (value < 1) return String(value);
  return String.fromCharCode(65 + ((value - 1) % 26)).repeat(Math.ceil(value / 26));
}

// ---- Dựng dòng văn bản ----

function splitLines(segments: Segment[]): Segment[][] {
  const lines: Segment[][] = [[]];
  for (const { text, bold } of segments) {
    text.split('\n').forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines[lines.length - 1]!.push({ text: part, bold });
    });
  }
  return lines;
}

/** Ghép các đoạn chữ, phần đậm bọc trong `**…**` như cách hợp đồng khung đang viết. */
function toLine(segments: Segment[]): string {
  const merged: Segment[] = [];
  for (const { text, bold } of segments) {
    const last = merged[merged.length - 1];
    // Khoảng trắng không có đậm hay thường, nên nhập vào đoạn trước cho khỏi cắt vụn cụm chữ đậm.
    if (last && (last.bold === bold || !text.trim())) last.text += text;
    else merged.push({ text, bold });
  }
  return (
    merged
      .map(({ text, bold }) =>
        bold
          ? text.replace(/^(\s*)(.*?)(\s*)$/u, (_, a, b, c) => (b ? `${a}**${b}**${c}` : a + c))
          : text,
      )
      .join('')
      // File soạn trên máy Mac có thể tách dấu khỏi chữ, khi đó "Điều" không khớp mẫu nhận diện.
      .normalize('NFC')
      .replace(/\s+/gu, ' ')
      .trim()
      // "**1. Nền tảng:** …" → "1. **Nền tảng:** …" để số vẫn được nhận là mục đánh số.
      .replace(/^\*\*(\d{1,3}[.)]|[-•●▪◦○■–])\s+/u, '$1 **')
      // Gạch đầu dòng gõ tay bằng ký hiệu khác nhau quy về một kiểu.
      .replace(/^[•●▪◦○■–]\s+/u, '- ')
  );
}

function toParagraphStart(text: string, marker: string, styleName: string): Line {
  const line = marker ? `${marker} ${text}` : text;
  const plain = line.replaceAll('**', '');
  const heading = /^heading (\d)/.exec(styleName);

  const isArticle =
    ARTICLE_PUNCTUATED_RE.test(plain) ||
    (ARTICLE_RE.test(plain) && (marker !== '' || heading !== null || /^\*\*[^*]+\*\*$/.test(line)));
  if (isArticle || CHAPTER_RE.test(plain)) return { text: plain, section: true };

  if (styleName === 'title') return { text: `# ${plain}`, section: false };
  if (heading) return { text: `${heading[1] === '1' ? '##' : '###'} ${plain}`, section: true };
  return { text: line, section: false };
}

/** Bỏ chữ đậm ở tiêu đề và thông tin chung đầu văn bản, chèn dòng trống trước mỗi chương và điều. */
function layout(lines: Line[]): string {
  const out: string[] = [];
  let seenSection = false;
  for (const { text, section } of lines) {
    if (section) {
      seenSection = true;
      if (out.length > 0) out.push('');
      out.push(text);
      continue;
    }
    const plain = text.replaceAll('**', '');
    const isTitle =
      out.length === 0 && /\p{L}/u.test(plain) && plain === plain.toLocaleUpperCase('vi');
    // "**Phiên bản:** v2.1" ở đầu văn bản: bỏ đậm thì mới được nhận là dòng "Nhãn: giá trị".
    const isMeta =
      !seenSection && /^\*\*[^*]+\*\*/u.test(text) && /^\p{L}[^:]{0,39}:\s/u.test(plain);
    out.push(isTitle || isMeta ? plain : text);
    if (isTitle) out.push('');
  }
  return out.join('\n').trim();
}

// ---- Đọc gói file và XML ----

function unzipParts(file: Uint8Array): Record<string, Uint8Array> {
  try {
    // Chỉ giải nén phần cần đọc; hình và font trong file có thể rất nặng.
    return unzipSync(file, {
      filter: ({ name }) => /^word\/(document\d*|styles|numbering)\.xml$/.test(name),
    });
  } catch (error) {
    throw new InvalidDocxError('Không giải nén được file', { cause: error });
  }
}

function parseXml(bytes: Uint8Array): Element {
  const doc = new DOMParser().parseFromString(strFromU8(bytes), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new InvalidDocxError('XML trong file bị hỏng');
  }
  return doc.documentElement;
}

// Tra theo tên không kèm tiền tố: bản "Strict Open XML" dùng namespace khác bản thường.
function children(el: Element | null, name: string): Element[] {
  return el ? [...el.children].filter((c) => c.localName === name) : [];
}

function child(el: Element | null, name: string): Element | null {
  return children(el, name)[0] ?? null;
}

function all(el: Element, name: string): Element[] {
  return [...el.getElementsByTagNameNS('*', name)];
}

function first(el: Element, name: string): Element | null {
  return all(el, name)[0] ?? null;
}

function closest(el: Element, name: string): Element | null {
  let current = el.parentElement;
  while (current && current.localName !== name) current = current.parentElement;
  return current;
}

function attr(el: Element | null, name: string): string | null {
  return (el && [...el.attributes].find((a) => a.localName === name)?.value) ?? null;
}

/** Thuộc tính bật/tắt của Word: có thẻ là bật, trừ khi ghi rõ giá trị tắt. Không có thẻ → null. */
function toggle(el: Element | null): boolean | null {
  if (!el) return null;
  return !['0', 'false', 'off'].includes(attr(el, 'val') ?? '');
}
