/**
 * FR-RPT-14 (ADR-0038 mục 6.2): dựng và tải file CSV từ đúng dữ liệu bảng đang hiện. Không có API xuất
 * riêng — dữ liệu đã qua lọc phạm vi của máy chủ, nên Brand Admin chỉ xuất được dữ liệu của mình (FR-RPT-10).
 */

/** Một cột CSV: tiêu đề (lấy từ i18n như tiêu đề cột của bảng) và cách lấy giá trị từ một dòng. */
export interface CsvColumn<T> {
  readonly header: string;
  readonly value: (row: T) => string | number | null | undefined;
}

/** BOM để Excel nhận đúng UTF-8 và hiện đúng tiếng Việt. */
const BOM = '\uFEFF';

/**
 * Chống chèn công thức (CSV injection): Excel coi ô bắt đầu bằng `=`, `+`, `-`, `@` là công thức; tab và
 * CR đầu ô cũng bị một số bản dùng để lách. Thêm `'` phía trước để ô thành chữ. Chỉ áp cho chuỗi — số do
 * chương trình tạo (kể cả số âm) giữ nguyên để Excel còn tính được.
 */
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'number' ? String(value) : value;
  if (typeof value === 'string' && FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Nội dung CSV gồm BOM, dòng tiêu đề và các dòng dữ liệu, ngăn dòng bằng CRLF như RFC 4180. */
export function toCsv<T>(columns: readonly CsvColumn<T>[], rows: readonly T[]): string {
  const lines = [
    columns.map((c) => cell(c.header)).join(','),
    ...rows.map((row) => columns.map((c) => cell(c.value(row))).join(',')),
  ];
  return BOM + lines.join('\r\n') + '\r\n';
}

/** Tên file `{tên}-{yyyy-mm-dd}.csv`, bỏ ký tự không hợp lệ trong tên file. */
export function csvFileName(base: string, now: Date = new Date()): string {
  const safe = base.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'bao-cao';
  const date = new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return `${safe}-${date}.csv`;
}

/** Tải nội dung CSV về máy qua một liên kết tạm. */
export function downloadCsv(fileName: string, content: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
