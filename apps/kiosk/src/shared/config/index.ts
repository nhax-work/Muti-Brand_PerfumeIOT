import { SPEC_CONSTRAINTS } from './constraints.generated';

/**
 * Cấu hình của kiosk. Chỗ duy nhất trong app được đọc `import.meta.env`.
 *
 * Ngưỡng thời gian lấy từ `SPEC_CONSTRAINTS` (sinh từ `spec/constraints.md` bằng
 * `npm run spec:generate`) — không hardcode (spec/PROJECT.md Mục 3).
 */
export const config = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '/api/v1',

  /** `?serial=M001` trên URL, rồi tới biến môi trường lúc build. */
  machineSerial:
    new URLSearchParams(window.location.search).get('serial') ??
    import.meta.env.VITE_MACHINE_SERIAL ??
    'M001',

  /** Quá hạn bấm nút, máy chủ chờ kết quả của máy thêm tối đa chừng này rồi báo sự cố (FR-DSP-18). */
  resultTimeoutSec: SPEC_CONSTRAINTS.DISPENSE_RESULT_TIMEOUT_SEC,

  /** NFR-USA-02: không thao tác quá chừng này thì về màn hình chính. */
  idleTimeoutMs: SPEC_CONSTRAINTS.KIOSK_IDLE_TIMEOUT_SEC * 1000,

  /**
   * Chu kỳ kiosk hỏi lại danh mục — cũng là cách nó phát hiện mất liên lạc với hệ thống
   * (FR-IOT-13) và biết máy vừa ngừng bán để hiện màn tạm ngưng trước khi khách chọn hàng
   * (FR-INV-30, FR-MNT-06).
   */
  catalogPollMs: SPEC_CONSTRAINTS.KIOSK_CATALOG_POLL_SEC * 1000,

  /** Máy bận với khách khác thì tự thử tạo đơn lại sau chừng này (FR-ORD-35). */
  busyRetryMs: SPEC_CONSTRAINTS.KIOSK_BUSY_RETRY_SEC * 1000,

  /** Một lời hỏi trạng thái đơn quá thời gian này thì coi như mất mạng và hỏi lại. */
  requestTimeoutMs: SPEC_CONSTRAINTS.KIOSK_REQUEST_TIMEOUT_SEC * 1000,

  /**
   * FR-ORD-11: trạng thái đơn phải hiện trên kiosk trong ORDER_STATUS_POLL_MAX_SEC. Poll dày gấp ba
   * để còn biên cho độ trễ mạng.
   */
  orderStatusPollMs: (SPEC_CONSTRAINTS.ORDER_STATUS_POLL_MAX_SEC * 1000) / 3,

  /** FR-ORD-25: thời gian khách có để bấm nút — hiện trong điều khoản trước khi trả tiền. */
  pressWindowSec: SPEC_CONSTRAINTS.DISPENSE_PRESS_WINDOW_SEC,

  /** NFR-USA-04: cỡ chữ tối thiểu, áp vào biến CSS `--kiosk-min-font` lúc khởi động. */
  minFontPx: SPEC_CONSTRAINTS.KIOSK_MIN_FONT_PX,

  /**
   * Công cụ cho tester (lệnh thanh toán giả lập, payload QR thô). Chỉ bật ở bản dev — bản build cho
   * máy thật không bao giờ hiện cho khách.
   */
  showDevTools: import.meta.env.DEV,

  /** FR-ORD-21: kênh hỗ trợ hiện cho khách khi gặp sự cố; `null` khi chưa cấu hình. */
  supportContact: import.meta.env.VITE_SUPPORT_CONTACT?.trim() || null,

  /** FR-ORD-28: trang khiếu nại hoàn tiền mà QR sự cố dẫn tới; `null` thì không hiện QR. */
  claimPageUrl: import.meta.env.VITE_CLAIM_PAGE_URL?.trim() || null,

  /** Mục tiêu xử lý khiếu nại hiện cho khách (BR-002, ADR-0012). */
  refundClaimSlaHours: SPEC_CONSTRAINTS.REFUND_CLAIM_SLA_HOURS,
} as const;

/** Đường dẫn QR sự cố cho đơn `orderId` (FR-ORD-28); `null` khi chưa cấu hình trang khiếu nại. */
export function claimUrlFor(
  claimPageUrl: string | null,
  orderId: string,
  claimToken: string,
): string | null {
  if (!claimPageUrl) return null;
  const url = new URL(claimPageUrl);
  url.searchParams.set('o', orderId);
  url.searchParams.set('t', claimToken);
  return url.toString();
}
