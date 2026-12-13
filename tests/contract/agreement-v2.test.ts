/**
 * Hợp đồng khung v2 của dữ liệu mẫu (FR-SLT-48, ADR-0037 mục 9): con số phải khớp ngưỡng hệ thống đang
 * chạy, và không lọt ghi chú của nhóm.
 */

import { describe, expect, it } from 'vitest';
import { SPEC_CONSTRAINTS as C } from '../../apps/api/src/shared/config/constraints.generated.js';
import { agreementMajor } from '../../apps/api/src/modules/mch/interest-level.js';
import { AGREEMENT_V2_CONTENT, AGREEMENT_V2_VERSION } from '../../scripts/lib/agreement-v2.js';

/** Nội dung của một điều, không gồm dòng tiêu đề chương đứng sau nó. */
function article(number: number): string {
  const start = AGREEMENT_V2_CONTENT.indexOf(`\nĐiều ${number}. `);
  const rest = AGREEMENT_V2_CONTENT.slice(start + 1);
  return rest.split(/\n(?=Điều \d+\. |CHƯƠNG )/u)[0]!;
}

describe('hợp đồng khung v2', () => {
  it('test_FR_SLT_48_agreement_v2_structure — đủ 25 điều, đánh số liên tục trong từng điều', () => {
    const numbers = [...AGREEMENT_V2_CONTENT.matchAll(/^Điều (\d+)\. /gmu)].map((m) =>
      Number(m[1]),
    );
    expect(numbers).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
    for (const n of numbers) {
      const items = [...article(n).matchAll(/^(\d+)\. /gmu)].map((m) => Number(m[1]));
      expect(items, `Điều ${n}`).toEqual(items.map((_, i) => i + 1));
    }
    expect(AGREEMENT_V2_CONTENT).toContain(`Phiên bản: ${AGREEMENT_V2_VERSION}`);
    // Chỉ bật mức quan tâm khi hợp đồng có Điều 19 khoản 3 (FR-SLT-62).
    expect(agreementMajor(AGREEMENT_V2_VERSION)).toBe(2);
    expect(article(19)).toContain('mức quan tâm');
  });

  it('không có ghi chú của nhóm, và mọi "Điều X khoản Y" đều trỏ tới khoản có thật', () => {
    expect(AGREEMENT_V2_CONTENT).not.toMatch(
      /CẦN CHỐT|bản nháp|Ghi chú cho nhóm|TV\d|\bQ\d+\b|R2-\d|ADR-|FR-[A-Z]/iu,
    );
    const references = [...AGREEMENT_V2_CONTENT.matchAll(/Điều (\d+) khoản (\d+)/gu)];
    expect(references.length).toBeGreaterThan(5);
    for (const [text, target, item] of references) {
      expect(article(Number(target)), text).toMatch(new RegExp(`^${item}\\. `, 'mu'));
    }
  });

  it('test_FR_SLT_48_agreement_discloses_test_spray_loss — nạp và bảo trì có hao hụt do xịt thử, không bồi thường', () => {
    expect(article(13)).toMatch(/^6\. \*\*Hao hụt do xịt thử:\*\* mỗi lần nạp hoặc thay chai/mu);
    expect(article(13)).toContain('không tính vào doanh thu');
    expect(article(16)).toContain('xịt thử theo Điều 13 khoản 6');
  });

  it('test_FR_EXP_12_agreement_collects_grace_fee_on_renewal — phí ân hạn còn nợ thu cùng gia hạn, không thu hai lần', () => {
    expect(AGREEMENT_V2_CONTENT).not.toContain('không cộng vào hóa đơn gia hạn');
    expect(article(8)).toContain('được cộng vào tiền gia hạn tại lúc tạo phiên thanh toán');
    expect(article(8)).toContain('khoản đã thu cùng gia hạn không trừ vào kỳ chi trả');
    expect(article(5)).toContain('phí lưu kho ân hạn còn nợ theo Điều 8 khoản 5');
    expect(article(17)).toContain('chưa thu cùng gia hạn (Điều 8 khoản 5)');
    // Hóa đơn cũ vẫn theo bản cũ (Điều 23), nên phải nói rõ ngoại lệ này.
    expect(article(23)).toContain(
      'trừ cách thu phí lưu kho ân hạn khi gia hạn theo Điều 8 khoản 5',
    );
  });

  it('con số khớp spec/constraints.md', () => {
    const expected: [number, string][] = [
      [5, `trong ${C.RENTAL_CHECKOUT_HOLD_MIN} phút`],
      [5, `tối đa ${C.BRAND_MAX_HELD_SLOTS} slot`],
      [5, `Trong ${C.RELOCATION_RESPONSE_DAYS} ngày kể từ lúc được báo`],
      [5, `không quá ${C.RENTAL_MAX_STOCKING_DAYS} ngày`],
      [6, `sau ${C.RENTAL_MAX_STOCKING_DAYS} ngày`],
      [6, `hơn ${C.OUTAGE_COMPENSATION_MIN_HOURS} giờ`],
      [7, `trong ${C.SLOT_SWAP_WINDOW_HOURS} giờ`],
      [8, C.RENTAL_NOTICE_DAYS.map((d) => `${d} ngày`).join(' và ')],
      [8, `ân hạn ${C.GRACE_PERIOD_DEFAULT_DAYS} ngày`],
      [9, `trong ${C.RETURN_PICKUP_MAX_DAYS} ngày`],
      [9, `Quá ${C.RETURN_PICKUP_MAX_DAYS} ngày`],
      [9, `Sau ${C.RETURN_AUTO_RECEIVE_DAYS} ngày`],
      [9, `trong ${C.RETURN_DAMAGE_REPORT_HOURS} giờ`],
      [1, `dung tích tối đa ${C.PLATFORM_BOTTLE_MAX_ML} ml`],
      [11, `tối thiểu ${C.SHIPMENT_MIN_TOTAL_VOLUME_ML} ml`],
      [11, `không quá ${C.DECANT_LOSS_MAX_PERCENT}%`],
      [13, `lỗi ${C.CONSECUTIVE_FAIL_ALERT} lượt liên tiếp`],
      [14, `mỗi ${C.PERIODIC_MAINTENANCE_DEFAULT_DAYS} ngày`],
      [18, `trong vòng ${C.REFUND_CLAIM_SLA_HOURS} giờ`],
      [18, `trong ${C.DISPENSE_PRESS_WINDOW_SEC} giây`],
      [20, `trong ${C.CAMERA_FOOTAGE_REQUEST_MAX_DAYS} ngày`],
      [20, `lưu ${C.CAMERA_REFILL_EVIDENCE_RETENTION_DAYS} ngày`],
    ];
    for (const [number, text] of expected) expect(article(number), text).toContain(text);
  });
});
