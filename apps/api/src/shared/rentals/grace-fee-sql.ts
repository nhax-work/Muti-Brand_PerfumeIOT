import { sql, type RawBuilder } from 'kysely';

/** Phần phí của f đã được thu qua checkout gia hạn (ADR-0058). */
export const renewalPaidFee = sql`case when exists (
  select 1 from rental_checkouts rc where rc.id = f.renewal_checkout_id and rc.paid_at is not null
) then f.renewal_amount else 0 end`;

/** Khoản đã thu hoặc đang giữ cho QR còn hạn: REV không được trừ lại phần này. */
export function renewalAllocatedFee(at: Date | RawBuilder<unknown> = sql`now()`) {
  return sql`case when exists (
    select 1 from rental_checkouts rc where rc.id = f.renewal_checkout_id and (
      rc.paid_at is not null or (rc.cancelled_at is null and rc.hold_expires_at > ${at})
    )
  ) then f.renewal_amount else 0 end`;
}
