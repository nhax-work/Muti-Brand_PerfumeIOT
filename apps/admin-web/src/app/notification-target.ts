import type { components, RoleCode } from '@scentstation/contracts';
import { activeNavPath, visibleNav } from './navigation';

type Notification = components['schemas']['Notification'];

const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;

/** Trang có thể mở thẳng bản ghi bằng `?id=` (`useRecordParam`). */
const withId = (path: string) => (id: string | undefined) => (id ? `${path}?id=${id}` : path);
/** Trang chi tiết có đường dẫn riêng; không có id thì về danh sách. */
const detail = (path: string, list: string) => (id: string | undefined) =>
  id ? `${path}/${id}` : list;
const page = (path: string) => () => path;

/**
 * Loại thông báo → nơi xem hoặc xử lý. So theo tiền tố, dòng đứng trước được ưu tiên. Chỉ truyền id khi
 * `referenceId` của loại đó đúng là id bản ghi mà trang đích mở được.
 */
const TARGETS: readonly (readonly [prefix: string, target: (id: string | undefined) => string])[] =
  [
    ['ALERT_', withId('/alerts')],
    ['MAINTENANCE_', withId('/maintenance-tickets')],
    ['PERIODIC_MAINTENANCE_', withId('/maintenance-tickets')],
    ['ORDER_', withId('/orders')],
    ['REFUND_CLAIM_', withId('/refund-claims')],
    ['RELOCATION_', withId('/rental-relocations')],
    ['MACHINE_DECOMMISSIONED', page('/rental-relocations')],
    ['MACHINE_MAINTENANCE', page('/my-slots')],
    ['RENTAL_CHECKOUT_', detail('/rentals/checkouts', '/rentals')],
    // Gom nhiều hóa đơn, hoặc trỏ tới sự cố máy — không có một hóa đơn để mở.
    ['RENTAL_EXPIRING', page('/rentals')],
    ['RENTAL_EXTENDED', page('/rentals')],
    // Gửi Thủ Kho để chuẩn bị tháo chai, trả hàng.
    ['RENTAL_NON_RENEWAL_', page('/bottle-returns')],
    ['RENTAL_', detail('/rentals', '/rentals')],
    ['SLOT_PRODUCT_CHANGED', page('/shipments?tab=refill')],
    ['BATCH_', page('/shipments?tab=batches')],
    ['EMPTY_BOTTLE_', page('/shipments?tab=empty-bottles')],
    ['SHIPMENT_', page('/shipments?tab=shipments')],
    ['DECANT_', page('/shipments?tab=decant')],
    ['FOOTAGE_', page('/shipments?tab=footage')],
    ['BOTTLE_RETURN_', page('/bottle-returns')],
    ['RETURN_DAMAGE_', page('/bottle-returns')],
    ['REFILL_REQUEST_', page('/refill-requests')],
    ['STORAGE_COMPENSATION_', page('/storage-compensations')],
    ['PAYOUT_', page('/brand-payouts')],
    ['BRAND_COMPLAINT_', page('/brand-complaints')],
    ['BRAND_LEGAL_VERIFIED', page('/brand-profile')],
    ['BRAND_', page('/brands')],
  ];

/**
 * Đường dẫn tới nơi xử lý của một thông báo; null khi loại này không có trang riêng hoặc vai trò không
 * mở được trang đó — khi ấy thông báo chỉ để đọc.
 */
export function notificationTarget(
  notification: Pick<Notification, 'type' | 'referenceId'>,
  roles: readonly RoleCode[],
): string | null {
  const build = TARGETS.find(([prefix]) => notification.type.startsWith(prefix))?.[1];
  if (!build) return null;
  // Tìm id trong chuỗi: ân hạn ghi `GRACE_<id>`, cảnh báo cũ có thể ghi khóa gộp thay vì id.
  const url = build(UUID.exec(notification.referenceId ?? '')?.[0]);
  const pathname = url.split('?')[0]!;
  return activeNavPath(visibleNav(roles), pathname) ? url : null;
}
