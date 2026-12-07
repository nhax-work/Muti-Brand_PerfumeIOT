import { describe, expect, it } from 'vitest';
import { csvFileName, toCsv, type CsvColumn } from './csv';

interface Row {
  readonly name: string;
  readonly amount: number | null;
}

const COLUMNS: CsvColumn<Row>[] = [
  { header: 'Tên sản phẩm', value: (r) => r.name },
  { header: 'Số tiền', value: (r) => r.amount },
];

describe('toCsv (FR-RPT-14, ADR-0038 mục 6.2)', () => {
  it('test_FR_RPT_14_bom_and_vietnamese_headers — có BOM, tiêu đề tiếng Việt, ngăn dòng CRLF', () => {
    const csv = toCsv(COLUMNS, [{ name: 'Hương Sen', amount: 1500000 }]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.slice(1)).toBe('Tên sản phẩm,Số tiền\r\nHương Sen,1500000\r\n');
  });

  it('test_FR_RPT_14_formula_injection_escaped — ô chữ bắt đầu bằng = + - @ bị thêm dấu nháy', () => {
    const rows: Row[] = [
      { name: '=HYPERLINK("http://x")', amount: null },
      { name: '+1', amount: -5 },
      { name: '-2', amount: 0 },
      { name: '@SUM(A1)', amount: 1 },
      { name: '\tTab', amount: 2 },
    ];
    const lines = toCsv(COLUMNS, rows).slice(1).split('\r\n');
    expect(lines[1]).toBe(`"'=HYPERLINK(""http://x"")",`);
    // Số âm do chương trình tạo giữ nguyên để Excel còn tính được.
    expect(lines[2]).toBe("'+1,-5");
    expect(lines[3]).toBe("'-2,0");
    expect(lines[4]).toBe("'@SUM(A1),1");
    expect(lines[5]).toBe("'\tTab,2");
  });

  it('test_FR_RPT_14_quotes_commas_and_newlines — ô có dấu phẩy, ngoặc kép, xuống dòng được bọc', () => {
    const csv = toCsv(COLUMNS, [{ name: 'A, "B"\nC', amount: 1 }]);
    expect(csv.slice(1).split('\r\n')[1]).toBe('"A, ""B""\nC",1');
  });

  it('test_FR_RPT_14_file_name — tên file có ngày theo giờ Việt Nam, bỏ ký tự không hợp lệ', () => {
    expect(csvFileName('Doanh thu/Kỳ\\Quý: 10', new Date('2026-12-06T18:00:00Z'))).toBe(
      'Doanh thu-Kỳ-Quý- 10-2026-12-07.csv',
    );
  });
});
