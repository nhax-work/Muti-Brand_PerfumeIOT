/**
 * Mọi số tiền, số đo, ngày giờ hiển thị trên web quản trị đi qua file này để cả app cùng một kiểu:
 * tiền `25.000 VND`, số thập phân dấu phẩy `239,6`, ngày `30/11/2026`, giờ 24h đứng sau ngày
 * `30/11/2026 23:27`. Màn hình không tự gọi `toLocaleString`.
 */

const pad = (n: number) => String(n).padStart(2, '0');

function toDate(value: string | number | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Số theo kiểu Việt Nam: chấm hàng nghìn, phẩy thập phân. */
export function formatNumber(value: number | string | null | undefined, maxDigits = 0): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString('vi-VN', { maximumFractionDigits: maxDigits }) : '—';
}

/** Tiền trong contract là chuỗi thập phân (NFR-DAT-02); chỉ đổi sang số để hiển thị. */
export function formatVnd(amount: string | number | null | undefined): string {
  if (amount === null || amount === undefined || amount === '') return '—';
  return `${formatNumber(Math.round(Number(amount)))} VND`;
}

/** Tỷ lệ 0..1 thành phần trăm một chữ số thập phân: `0.6` → `60,0%`. */
export function formatPercent(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return '—';
  return `${(rate * 100).toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

/**
 * Số rút gọn cho trục biểu đồ: `1.500` → `1,5 N`, `1.300.000` → `1,3 Tr`, `3.400.000.000` → `3,4 T`.
 * Giao diện tiếng Anh dùng hậu tố tiếng Anh (`1.5K`, `1.3M`): "N", "Tr" không có nghĩa với người đọc
 * tiếng Anh.
 */
export function formatCompact(value: number, locale: 'vi' | 'en' = 'vi'): string {
  return Number.isFinite(value)
    ? value.toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN', {
        notation: 'compact',
        maximumFractionDigits: 1,
      })
    : '—';
}

/** Thể tích nước hoa, tối đa hai chữ số thập phân: `47,88 ml`. */
export function formatMl(value: number | string | null | undefined): string {
  const text = formatNumber(value, 2);
  return text === '—' ? text : `${text} ml`;
}

/** Ngày `30/11/2026` — cho hạn tính theo ngày. */
export function formatDate(value: string | number | Date | null | undefined): string {
  const date = value === null || value === undefined ? null : toDate(value);
  if (!date) return '—';
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

/** Giờ 24h `23:27`, thêm giây khi cần đối chiếu chính xác (nhật ký, sự kiện thiết bị). */
export function formatTime(
  value: string | number | Date | null | undefined,
  { seconds = false }: { seconds?: boolean } = {},
): string {
  const date = value === null || value === undefined ? null : toDate(value);
  if (!date) return '—';
  const hm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return seconds ? `${hm}:${pad(date.getSeconds())}` : hm;
}

/** Thời điểm ISO-8601 từ máy chủ → giờ địa phương, ngày trước giờ sau: `30/11/2026 23:27`. */
export function formatDateTime(
  value: string | number | Date | null | undefined,
  options: { seconds?: boolean } = {},
): string {
  const date = formatDate(value);
  return date === '—' ? date : `${date} ${formatTime(value, options)}`;
}

/** Mốc truy vết cần cả giây và mili giây để phân biệt các bản tin trong cùng một giây. */
export function formatPreciseDateTime(value: string): string {
  const date = toDate(value);
  return date
    ? `${formatDateTime(date, { seconds: true })}.${String(date.getMilliseconds()).padStart(3, '0')}`
    : '—';
}

/**
 * Khoảng thời gian đã qua, trả khóa i18n kèm số để màn hình tự dịch ("5 phút trước"). Mốc ở tương lai
 * (đồng hồ máy người dùng chạy chậm) coi như vừa xong.
 */
export function relativeTime(
  value: string | number | Date,
  now: Date = new Date(),
): {
  key: 'ui.timeJustNow' | 'ui.timeMinutesAgo' | 'ui.timeHoursAgo' | 'ui.timeDaysAgo';
  count: number;
} {
  const minutes = Math.floor((now.getTime() - (toDate(value) ?? now).getTime()) / 60_000);
  if (minutes < 1) return { key: 'ui.timeJustNow', count: 0 };
  if (minutes < 60) return { key: 'ui.timeMinutesAgo', count: minutes };
  if (minutes < 1440) return { key: 'ui.timeHoursAgo', count: Math.floor(minutes / 60) };
  return { key: 'ui.timeDaysAgo', count: Math.floor(minutes / 1440) };
}

/** Định dạng số tiền VND cho InputNumber của Ant Design (dấu chấm phân tách hàng nghìn). */
export function formatVndInput(value: number | string | undefined): string {
  if (value === undefined || value === null || value === '') return '';
  const parts = String(value).split('.');
  const intPart = parts[0]!.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return parts.length > 1 ? `${intPart},${parts[1]}` : intPart;
}

/** Chuyển chuỗi hiển thị tiền VND về dạng số thô cho Form / InputNumber. */
export function parseVndInput(displayValue: string | undefined): string {
  return displayValue ? displayValue.replace(/\D/g, '') : '';
}
