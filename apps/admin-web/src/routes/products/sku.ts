/**
 * Gợi ý mã SKU từ tên sản phẩm để Brand Admin không phải tự nghĩ mã. SKU vẫn là trường bắt buộc,
 * duy nhất trong thương hiệu (`uq_products_brand_sku`) và là tiền tố của mã chai
 * `{sku}-{batchNumber}-{số thứ tự}` (ADR-0025) — nên giữ ngắn, chỉ chữ in hoa, số và gạch nối.
 *
 * Đuôi ngẫu nhiên 4 ký tự để hai sản phẩm cùng tên (khác dung tích) không đụng mã nhau.
 */

/** Phần lấy từ tên, không tính đuôi — mã chai dài tối đa 150 ký tự. */
const NAME_PART_MAX = 20;
/** Bỏ 0/O, 1/I/L cho dễ đọc khi dán nhãn chai. */
const SUFFIX_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const SUFFIX_LENGTH = 4;
const FALLBACK_PREFIX = 'SP';

export function skuSuffix(random: () => number = Math.random): string {
  let out = '';
  for (let i = 0; i < SUFFIX_LENGTH; i++) {
    out += SUFFIX_ALPHABET[Math.floor(random() * SUFFIX_ALPHABET.length)];
  }
  return out;
}

/** "Aurore Soir Eau de Parfum" + "7K2Q" → "AURORE-SOIR-EAU-DE-7K2Q". */
export function suggestSku(name: string, suffix: string): string {
  const words = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  let head = '';
  for (const word of words) {
    const next = head ? `${head}-${word}` : word;
    if (next.length > NAME_PART_MAX) {
      // Một từ dài quá thì cắt bớt; còn lại thì dừng ở ranh giới từ.
      if (!head) head = word.slice(0, NAME_PART_MAX);
      break;
    }
    head = next;
  }
  return `${head || FALLBACK_PREFIX}-${suffix}`;
}
