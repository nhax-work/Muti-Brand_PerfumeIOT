/**
 * Truy vấn phiếu khiếu nại hoàn tiền (ADR-0012). Khối mã hóa (`account_ciphertext`,
 * `contact_ciphertext`) chỉ được đọc ở `findSecretsById` — mọi truy vấn khác không select chúng.
 */

import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { machineStaffOf } from '../../../shared/db/machine-staff.js';
import { DATABASE, type Database, type DB } from '../../../shared/db/index.js';
import { MACHINE_OF, machineScopedById, type MachineScope } from '../../../shared/scoping/index.js';
import type {
  OrderStatus,
  RefundClaimIncident,
  RefundClaimSource,
  RefundClaimStatus,
} from '../../../shared/db/types.generated.js';

type Executor = Kysely<DB>;

export interface ClaimOrderRecord {
  readonly id: string;
  readonly brandId: string;
  readonly machineId: string;
  readonly status: OrderStatus;
  readonly paidAt: Date | null;
  readonly needsManualReview: boolean;
  readonly amount: string;
  readonly currency: string;
  readonly extraTransfers: number;
  readonly hasClaim: boolean;
}

export interface RefundClaimRecord {
  readonly id: string;
  /** Mã khiếu nại dạng lưu, 10 ký tự (ADR-0031). */
  readonly publicCode: string;
  readonly locale: string;
  readonly source: RefundClaimSource;
  /** `null` cùng `brandId`, `paymentReference` khi phiếu không cần mã chưa được nối đơn (ADR-0052). */
  readonly orderId: string | null;
  readonly brandId: string | null;
  readonly paymentReference: string | null;
  readonly status: RefundClaimStatus;
  readonly refundOrder: boolean;
  readonly amount: string;
  readonly currency: string;
  readonly hasRefundAccount: boolean;
  readonly assignedTo: string | null;
  readonly assignedAt: Date | null;
  readonly payoutReference: string | null;
  readonly resolutionNote: string | null;
  readonly createdAt: Date;
  readonly closedAt: Date | null;
}

export interface NewRefundClaim {
  readonly publicCode: string;
  readonly locale: string;
  readonly orderId: string;
  readonly brandId: string;
  readonly refundOrder: boolean;
  readonly amount: string;
  readonly currency: string;
  readonly accountCiphertext: Buffer;
  readonly contactCiphertext: Buffer;
  readonly keyVersion: number;
  readonly consentedAt: Date;
}

export interface NewManualClaim {
  readonly publicCode: string;
  readonly locale: string;
  readonly currency: string;
  readonly machineId: string;
  readonly incident: RefundClaimIncident;
  readonly paidAt: Date;
  readonly amount: string;
  readonly statementCiphertext: Buffer;
  readonly contactDigest: Buffer;
  readonly accountCiphertext: Buffer;
  readonly contactCiphertext: Buffer;
  readonly keyVersion: number;
  readonly consentedAt: Date;
}

/** Thông tin khách khai trong form không cần mã (ADR-0052) — `statement` còn mã hóa. */
export interface ManualReportRecord {
  readonly machineId: string;
  readonly machineSerial: string;
  readonly machineName: string;
  readonly incident: RefundClaimIncident;
  readonly paidAt: Date;
  readonly amount: string;
  readonly statement: Buffer | null;
}

export interface ClaimCandidateRecord extends ClaimOrderRecord {
  readonly paymentReference: string;
  readonly settledAt: Date;
  readonly productName: string;
  readonly slotNumber: number;
  readonly machineSerial: string;
}

export interface ClaimListFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly status?: RefundClaimStatus | undefined;
  readonly assignedTo?: string | undefined;
  /** Mã khiếu nại đã chuẩn hóa (ADR-0031). */
  readonly publicCode?: string | undefined;
  /** Nhân sự chỉ thấy phiếu của máy mình phụ trách (ADR-0070). */
  readonly machineScope?: MachineScope | undefined;
}

const EXTRA_TRANSFER_RESULT = 'EXTRA_TRANSFER_REFUND_PENDING';

@Injectable()
export class RefundClaimsQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(work: (tx: Transaction<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(work);
  }

  /** Dữ kiện để quyết định đơn có được khiếu nại không, kèm số lần chuyển khoản thừa. */
  async findClaimOrder(
    orderId: string,
    executor: Executor = this.db,
  ): Promise<ClaimOrderRecord | null> {
    const row = await executor
      .selectFrom('orders as o')
      .select([
        'o.id',
        'o.brand_id',
        'o.machine_id',
        'o.status',
        'o.paid_at',
        'o.needs_manual_review',
        'o.amount',
        'o.currency',
      ])
      .select((eb) => [
        eb
          .selectFrom('payment_events as pe')
          .innerJoin('payments as p', 'p.id', 'pe.payment_id')
          .whereRef('p.order_id', '=', 'o.id')
          .where('pe.processing_result', '=', EXTRA_TRANSFER_RESULT)
          .select((e) => e.fn.countAll<string>().as('n'))
          .as('extra_transfers'),
        eb
          .exists(
            eb
              .selectFrom('refund_claims as rc')
              .whereRef('rc.order_id', '=', 'o.id')
              .select('rc.id'),
          )
          .as('has_claim'),
      ])
      .where('o.id', '=', orderId)
      .executeTakeFirst();
    if (!row) return null;
    return {
      id: row.id,
      brandId: row.brand_id,
      machineId: row.machine_id,
      status: row.status,
      paidAt: row.paid_at,
      needsManualReview: row.needs_manual_review,
      amount: row.amount,
      currency: row.currency,
      extraTransfers: Number(row.extra_transfers ?? 0),
      hasClaim: Boolean(row.has_claim),
    };
  }

  /** @returns id phiếu mới; `null` nếu đơn đã có phiếu (uq_refund_claim_order — hai lần gửi đồng thời). */
  async insert(
    claim: NewRefundClaim,
    executor: Executor = this.db,
  ): Promise<RefundClaimRecord | null> {
    // ADR-0066 mục 2: phiếu tự giao cho nhân viên vận hành phụ trách máy của đơn.
    const order = await executor
      .selectFrom('orders')
      .select('machine_id')
      .where('id', '=', claim.orderId)
      .executeTakeFirst();
    const assignee = order ? await machineStaffOf(executor, order.machine_id, 'OPERATIONS') : null;
    const inserted = await executor
      .insertInto('refund_claims')
      .values({
        assigned_to: assignee,
        assigned_at: assignee ? claim.consentedAt : null,
        public_code: claim.publicCode,
        locale: claim.locale,
        order_id: claim.orderId,
        brand_id: claim.brandId,
        refund_order: claim.refundOrder,
        amount: claim.amount,
        currency: claim.currency,
        account_ciphertext: claim.accountCiphertext,
        contact_ciphertext: claim.contactCiphertext,
        pii_key_version: claim.keyVersion,
        consented_at: claim.consentedAt,
      })
      .onConflict((oc) => oc.column('order_id').doNothing())
      .returning('id')
      .executeTakeFirst();
    return inserted ? this.findById(inserted.id, executor) : null;
  }

  // -----------------------------------------------------------------------------------
  // Khiếu nại không cần mã (ADR-0052, FR-ORD-41, FR-ORD-42)
  // -----------------------------------------------------------------------------------

  async findMachineIdBySerial(serialNumber: string): Promise<string | null> {
    const row = await this.db
      .selectFrom('machines')
      .select('id')
      .where(sql`lower(serial_number)`, '=', serialNumber.toLowerCase())
      .executeTakeFirst();
    return row?.id ?? null;
  }

  async countOpenByContact(contactDigest: Buffer): Promise<number> {
    const row = await this.db
      .selectFrom('refund_claims')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('contact_digest', '=', contactDigest)
      .where('status', '=', 'OPEN')
      .executeTakeFirstOrThrow();
    return Number(row.n);
  }

  async insertManual(claim: NewManualClaim, executor: Executor): Promise<RefundClaimRecord> {
    // ADR-0066 mục 2: máy khách khai có người vận hành phụ trách thì phiếu giao luôn cho người đó.
    const assignee = claim.machineId
      ? await machineStaffOf(executor, claim.machineId, 'OPERATIONS')
      : null;
    const inserted = await executor
      .insertInto('refund_claims')
      .values({
        assigned_to: assignee,
        assigned_at: assignee ? claim.consentedAt : null,
        public_code: claim.publicCode,
        locale: claim.locale,
        source: 'MANUAL_FORM',
        refund_order: true,
        amount: claim.amount,
        currency: claim.currency,
        reported_machine_id: claim.machineId,
        reported_incident: claim.incident,
        reported_paid_at: claim.paidAt,
        reported_amount: claim.amount,
        statement_ciphertext: claim.statementCiphertext,
        contact_digest: claim.contactDigest,
        account_ciphertext: claim.accountCiphertext,
        contact_ciphertext: claim.contactCiphertext,
        pii_key_version: claim.keyVersion,
        consented_at: claim.consentedAt,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return (await this.findById(inserted.id, executor))!;
  }

  /** `null` nếu phiếu mở từ QR sự cố. */
  async findManualReport(claimId: string): Promise<ManualReportRecord | null> {
    const row = await this.db
      .selectFrom('refund_claims as rc')
      .innerJoin('machines as m', 'm.id', 'rc.reported_machine_id')
      .select([
        'm.id as machine_id',
        'm.serial_number',
        'm.display_name',
        'rc.reported_incident',
        'rc.reported_paid_at',
        'rc.reported_amount',
        'rc.statement_ciphertext',
      ])
      .where('rc.id', '=', claimId)
      .executeTakeFirst();
    if (!row) return null;
    // chk_refund_claim_manual_report: bốn cột reported_* luôn có cùng nhau.
    return {
      machineId: row.machine_id,
      machineSerial: row.serial_number,
      machineName: row.display_name,
      incident: row.reported_incident!,
      paidAt: row.reported_paid_at!,
      amount: row.reported_amount!,
      statement: row.statement_ciphertext,
    };
  }

  /**
   * Đơn khách đã trả tiền có khả năng khớp: mã thanh toán nằm trong `transferContent` (đã chuẩn hóa, mọi
   * máy — khách có thể khai nhầm máy), hoặc trên đúng máy trong khoảng giờ. Khớp mã trước, đơn đã phục vụ xong sau cùng, rồi gần giờ nhất.
   */
  async listClaimCandidates(search: {
    readonly machineId: string;
    readonly paidAt: Date;
    readonly windowMs: number;
    readonly oldest: Date;
    readonly transferContent: string;
    readonly excludeClaimId: string;
    readonly limit: number;
  }): Promise<ClaimCandidateRecord[]> {
    // Tiền về sau khi đơn hết hạn thì mốc trả tiền có thể chỉ nằm ở payments.
    const settledAt = sql<Date>`coalesce(o.paid_at,
      (SELECT max(p.paid_at) FROM payments p WHERE p.order_id = o.id))`;
    const matched = sql<boolean>`(
      position(replace(o.payment_reference, '-', '') in ${search.transferContent}::text) > 0
      OR position(left(o.payment_reference, 3) || right(o.payment_reference, 6)
                  in ${search.transferContent}::text) > 0)`;
    const from = new Date(search.paidAt.getTime() - search.windowMs);
    const to = new Date(search.paidAt.getTime() + search.windowMs);
    const rows = await this.db
      .selectFrom('orders as o')
      .innerJoin('machines as m', 'm.id', 'o.machine_id')
      .innerJoin('machine_slots as ms', 'ms.id', 'o.slot_id')
      .select([
        'o.id',
        'o.brand_id',
        'o.machine_id',
        'o.status',
        'o.paid_at',
        'o.needs_manual_review',
        'o.amount',
        'o.currency',
        'o.payment_reference',
        'o.product_name_snapshot',
        'ms.slot_number',
        'm.serial_number',
        settledAt.as('settled_at'),
      ])
      .select((eb) => [
        eb
          .selectFrom('payment_events as pe')
          .innerJoin('payments as p', 'p.id', 'pe.payment_id')
          .whereRef('p.order_id', '=', 'o.id')
          .where('pe.processing_result', '=', EXTRA_TRANSFER_RESULT)
          .select((e) => e.fn.countAll<string>().as('n'))
          .as('extra_transfers'),
        eb
          .exists(
            eb
              .selectFrom('refund_claims as rc')
              .whereRef('rc.order_id', '=', 'o.id')
              .where('rc.id', '<>', search.excludeClaimId)
              .select('rc.id'),
          )
          .as('has_claim'),
      ])
      .where('o.created_at', '>=', search.oldest)
      .where(sql<boolean>`${settledAt} IS NOT NULL`)
      .where((eb) =>
        eb.or([
          matched,
          eb.and([
            eb('o.machine_id', '=', search.machineId),
            eb(settledAt, '>=', from),
            eb(settledAt, '<=', to),
          ]),
        ]),
      )
      .orderBy(matched, 'desc')
      // Máy đông khách: đơn đã phục vụ xong không được chiếm hết `limit` của đơn cần hoàn.
      .orderBy(sql`o.status IN ('DISPENSED', 'FORFEITED', 'REFUNDED')`)
      .orderBy(sql`abs(extract(epoch FROM (${settledAt} - ${search.paidAt}::timestamptz)))`)
      .limit(search.limit)
      .execute();
    return rows.map((row) => ({
      id: row.id,
      brandId: row.brand_id,
      machineId: row.machine_id,
      status: row.status,
      paidAt: row.paid_at,
      needsManualReview: row.needs_manual_review,
      amount: row.amount,
      currency: row.currency,
      extraTransfers: Number(row.extra_transfers ?? 0),
      hasClaim: Boolean(row.has_claim),
      paymentReference: row.payment_reference,
      settledAt: row.settled_at,
      productName: row.product_name_snapshot,
      slotNumber: row.slot_number,
      machineSerial: row.serial_number,
    }));
  }

  /** Nối phiếu với đơn. Đơn đã có phiếu khác thì CSDL báo trùng `uq_refund_claim_order`. */
  async linkOrder(
    id: string,
    link: {
      readonly orderId: string;
      readonly brandId: string;
      readonly refundOrder: boolean;
      readonly amount: string;
      readonly currency: string;
      readonly by: string;
      readonly at: Date;
    },
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('refund_claims')
      .set({
        order_id: link.orderId,
        brand_id: link.brandId,
        refund_order: link.refundOrder,
        amount: link.amount,
        currency: link.currency,
        linked_by: link.by,
        linked_at: link.at,
      })
      .where('id', '=', id)
      .where('status', '=', 'OPEN')
      .execute();
  }

  async list(filter: ClaimListFilter): Promise<{ items: RefundClaimRecord[]; total: number }> {
    let base = this.db
      .selectFrom('refund_claims as rc')
      .leftJoin('orders as o', 'o.id', 'rc.order_id');
    if (filter.status) base = base.where('rc.status', '=', filter.status);
    if (filter.assignedTo) base = base.where('rc.assigned_to', '=', filter.assignedTo);
    if (filter.publicCode) base = base.where('rc.public_code', '=', filter.publicCode);
    if (filter.machineScope) {
      base = base.where(machineScopedById(filter.machineScope, MACHINE_OF.refundClaim('rc')));
    }
    const [rows, count] = await Promise.all([
      base
        .select(PUBLIC_COLUMNS)
        .orderBy('rc.created_at', 'asc')
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { items: rows.map(toRecord), total: Number(count.total) };
  }

  async findById(id: string, executor: Executor = this.db): Promise<RefundClaimRecord | null> {
    const row = await executor
      .selectFrom('refund_claims as rc')
      .leftJoin('orders as o', 'o.id', 'rc.order_id')
      .select(PUBLIC_COLUMNS)
      .where('rc.id', '=', id)
      .executeTakeFirst();
    return row ? toRecord(row) : null;
  }

  /** Tra cứu của khách (FR-ORD-36) — `code` đã chuẩn hóa. */
  async findByCode(code: string): Promise<RefundClaimRecord | null> {
    const row = await this.db
      .selectFrom('refund_claims as rc')
      .leftJoin('orders as o', 'o.id', 'rc.order_id')
      .select(PUBLIC_COLUMNS)
      .where('rc.public_code', '=', code)
      .executeTakeFirst();
    return row ? toRecord(row) : null;
  }

  /** Khóa phiếu trong `tx` trước khi đổi trạng thái. */
  async lockById(id: string, tx: Executor): Promise<RefundClaimRecord | null> {
    await tx.selectFrom('refund_claims').select('id').where('id', '=', id).forUpdate().execute();
    return this.findById(id, tx);
  }

  /** Chỗ DUY NHẤT đọc khối mã hóa — chỉ gọi sau khi đã kiểm người được phân công. */
  async findSecretsById(
    id: string,
  ): Promise<{ account: Buffer | null; contact: Buffer | null; keyVersion: number } | null> {
    const row = await this.db
      .selectFrom('refund_claims')
      .select(['account_ciphertext', 'contact_ciphertext', 'pii_key_version'])
      .where('id', '=', id)
      .executeTakeFirst();
    return row
      ? {
          account: row.account_ciphertext,
          contact: row.contact_ciphertext,
          keyVersion: row.pii_key_version,
        }
      : null;
  }

  async assign(id: string, assigneeId: string, at: Date, tx: Executor): Promise<void> {
    await tx
      .updateTable('refund_claims')
      .set({ assigned_to: assigneeId, assigned_at: at })
      .where('id', '=', id)
      .execute();
  }

  /** Đóng phiếu và xóa tài khoản trong cùng câu lệnh — chk_refund_claim_account_purged_on_close. */
  async close(
    id: string,
    change: {
      readonly status: Exclude<RefundClaimStatus, 'OPEN'>;
      readonly at: Date;
      readonly resolvedBy: string | null;
      readonly payoutReference?: string;
      readonly resolutionNote?: string | null;
    },
    executor: Executor,
  ): Promise<void> {
    await executor
      .updateTable('refund_claims')
      .set({
        status: change.status,
        closed_at: change.at,
        resolved_by: change.resolvedBy,
        account_ciphertext: null,
        account_purged_at: change.at,
        ...(change.payoutReference !== undefined
          ? { payout_reference: change.payoutReference }
          : {}),
        ...(change.resolutionNote !== undefined ? { resolution_note: change.resolutionNote } : {}),
      })
      .where('id', '=', id)
      .where('status', '=', 'OPEN')
      .execute();
  }

  /**
   * Bằng chứng camera chưa gỡ của phiếu (ADR-0032) — đọc chéo bảng của EVD. `stored` chỉ đếm tệp còn
   * trong kho (chưa xóa theo hạn) — điều kiện để khách thấy mục "Hình ảnh đối chiếu".
   */
  async countEvidence(
    claimId: string,
    executor: Executor = this.db,
  ): Promise<{ active: number; stored: number }> {
    const row = await executor
      .selectFrom('camera_evidence')
      .select((eb) => [
        eb.fn.countAll<string>().filterWhere('removed_by', 'is', null).as('active'),
        eb.fn.countAll<string>().filterWhere('storage_key', 'is not', null).as('stored'),
      ])
      .where('refund_claim_id', '=', claimId)
      .executeTakeFirstOrThrow();
    return { active: Number(row.active), stored: Number(row.stored) };
  }

  async isActiveOperationsStaff(userId: string): Promise<boolean> {
    const row = await this.db
      .selectFrom('users as u')
      .innerJoin('user_roles as ur', 'ur.user_id', 'u.id')
      .innerJoin('roles as r', 'r.id', 'ur.role_id')
      .select('u.id')
      .where('u.id', '=', userId)
      .where('u.status', '=', 'ACTIVE')
      .where('r.code', '=', 'OPERATIONS_STAFF')
      .executeTakeFirst();
    return row !== undefined;
  }

  // -----------------------------------------------------------------------------------
  // Job (FR-ORD-31, FR-ORD-32) — quét theo mốc thời gian, chạy bù được sau downtime
  // -----------------------------------------------------------------------------------

  async listStaleOpenIds(openedBefore: Date, limit: number): Promise<string[]> {
    const rows = await this.db
      .selectFrom('refund_claims')
      .select('id')
      .where('status', '=', 'OPEN')
      .where('created_at', '<=', openedBefore)
      .orderBy('created_at')
      .limit(limit)
      .execute();
    return rows.map((r) => r.id);
  }

  /** Phần khách gõ tự do và `contact_digest` (ADR-0052) xóa cùng lúc — chk_refund_claim_statement_purge. */
  async purgeContacts(closedBefore: Date, at: Date): Promise<number> {
    const result = await this.db
      .updateTable('refund_claims')
      .set({
        contact_ciphertext: null,
        statement_ciphertext: null,
        contact_digest: null,
        contact_purged_at: at,
      })
      .where('status', '<>', 'OPEN')
      .where('closed_at', '<=', closedBefore)
      .where('contact_ciphertext', 'is not', null)
      .executeTakeFirst();
    return Number(result.numUpdatedRows);
  }

  /**
   * Phiếu mở quá SLA, kèm máy để gắn cảnh báo (alerts.machine_id NOT NULL): máy của đơn, hoặc máy khách
   * khai khi chưa nối đơn (ADR-0052).
   */
  async listSlaBreaches(
    openedBefore: Date,
  ): Promise<{ id: string; brandId: string | null; machineId: string; createdAt: Date }[]> {
    const rows = await this.db
      .selectFrom('refund_claims as rc')
      .leftJoin('orders as o', 'o.id', 'rc.order_id')
      .select(['rc.id', 'rc.brand_id', 'rc.created_at'])
      .select(sql<string>`coalesce(o.machine_id, rc.reported_machine_id)`.as('machine_id'))
      .where('rc.status', '=', 'OPEN')
      .where('rc.created_at', '<=', openedBefore)
      .execute();
    return rows.map((r) => ({
      id: r.id,
      brandId: r.brand_id,
      machineId: r.machine_id,
      createdAt: r.created_at,
    }));
  }
}

const PUBLIC_COLUMNS = [
  'rc.id',
  'rc.public_code',
  'rc.locale',
  'rc.source',
  'rc.order_id',
  'rc.brand_id',
  'o.payment_reference',
  'rc.status',
  'rc.refund_order',
  'rc.amount',
  'rc.currency',
  'rc.assigned_to',
  'rc.assigned_at',
  'rc.payout_reference',
  'rc.resolution_note',
  'rc.created_at',
  'rc.closed_at',
  sql<boolean>`rc.account_ciphertext IS NOT NULL`.as('has_refund_account'),
] as const;

function toRecord(row: {
  id: string;
  public_code: string;
  locale: string;
  source: RefundClaimSource;
  order_id: string | null;
  brand_id: string | null;
  payment_reference: string | null;
  status: RefundClaimStatus;
  refund_order: boolean;
  amount: string;
  currency: string;
  assigned_to: string | null;
  assigned_at: Date | null;
  payout_reference: string | null;
  resolution_note: string | null;
  created_at: Date;
  closed_at: Date | null;
  has_refund_account: boolean;
}): RefundClaimRecord {
  return {
    id: row.id,
    publicCode: row.public_code,
    locale: row.locale,
    source: row.source,
    orderId: row.order_id,
    brandId: row.brand_id,
    paymentReference: row.payment_reference,
    status: row.status,
    refundOrder: row.refund_order,
    amount: row.amount,
    currency: row.currency,
    hasRefundAccount: row.has_refund_account,
    assignedTo: row.assigned_to,
    assignedAt: row.assigned_at,
    payoutReference: row.payout_reference,
    resolutionNote: row.resolution_note,
    createdAt: row.created_at,
    closedAt: row.closed_at,
  };
}
