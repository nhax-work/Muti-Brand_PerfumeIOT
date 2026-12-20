import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { BottleSealSheet, BoxSealSheet, type BottleSeal } from './SealPrint';
import { usePrintRoot } from './usePrintRoot';

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ISSUE = '7f3a21c4-9b2e-4d1a-8c3f-2e5b6a9d0f17';
const seals: BottleSeal[] = Array.from({ length: 17 }, (_, i) => ({
  code: `AB3K7${String(i).padStart(5, '0')}`,
  no: i + 1,
  total: 17,
  brandName: 'Maison Lumière',
  issueId: ISSUE,
  receivedAt: '2026-12-18T03:00:00Z',
}));

function BottleHarness() {
  const printer = usePrintRoot();
  return (
    <>
      <button onClick={printer.print}>print</button>
      <BottleSealSheet seals={seals} printRef={printer.ref} />
    </>
  );
}

describe('BottleSealSheet — tem chai hai nửa (ADR-0061)', () => {
  it('xem trước mỗi mã một tem; bản in chia 16 tem mỗi trang A4', () => {
    renderScreen(<BottleHarness />);
    expect(screen.getByTestId('seal-labels').querySelectorAll('svg')).toHaveLength(17);
    const pages = document.querySelectorAll('.seal-sheet-root .seal-sheet-page');
    expect(pages).toHaveLength(2);
    expect(pages[0]!.querySelectorAll(':scope > svg')).toHaveLength(16);
    expect(pages[1]!.querySelectorAll(':scope > svg')).toHaveLength(1);
  });

  it('cuống và dải cùng in mã tem; cuống in đủ mã phiếu trên 2 dòng', () => {
    renderScreen(<BottleHarness />);
    const first = screen.getByRole('img', { name: 'AB3K7-00000' });
    const texts = [...first.querySelectorAll('text')].map((el) => el.textContent);
    expect(texts.filter((s) => s === 'AB3K7-00000')).toHaveLength(2);
    expect(texts).toContain(ISSUE.slice(0, 19));
    expect(texts).toContain(ISSUE.slice(19));
  });

  it('nút in chỉ đánh dấu gốc in của tem này rồi gọi window.print', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderScreen(<BottleHarness />);
    fireEvent.click(screen.getByText('print'));
    expect(print).toHaveBeenCalledOnce();
    expect(document.body.classList.contains('print-seal-sheet')).toBe(true);
    expect(document.querySelector('.seal-sheet-root')!.classList.contains('is-printing')).toBe(
      true,
    );
    window.dispatchEvent(new Event('afterprint'));
    expect(document.body.classList.contains('print-seal-sheet')).toBe(false);
  });
});

describe('BoxSealSheet — tem dán thùng', () => {
  it('in mã thùng, đủ mã phiếu, số chai và một tem duy nhất trên trang in', () => {
    renderScreen(
      <BoxSealSheet
        printRef={{ current: null }}
        seal={{
          code: 'BX7KQ4NRT2',
          issueId: ISSUE,
          issuedAt: '2026-12-18T03:00:00Z',
          brandName: 'Maison Lumière',
          shippingAddress: '12 Nguyễn Thị Minh Khai, P. Đa Kao, Q.1, TP. Hồ Chí Minh',
          quantity: 24,
          plannedVolumeMl: 2400,
        }}
      />,
    );
    const preview = screen.getByTestId('box-seal');
    const texts = [...preview.querySelectorAll('text, tspan')].map((el) => el.textContent);
    expect(texts).toContain('BX7KQ-4NRT2');
    expect(texts).toContain(ISSUE);
    expect(texts).toContain('24');
    expect(document.querySelectorAll('.seal-sheet-root .seal-sheet-page svg')).toHaveLength(1);
  });
});
