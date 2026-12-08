/**
 * SQL của phiếu khiếu nại thương hiệu (ADR-0039, FR-BND-12..14). BND sở hữu `brand_complaints` và
 * `brand_complaint_messages`. Chỉ module bnd được import file này (QT3, ADR-0003).
 *
 * Mọi truy vấn theo phiếu đều lọc qua `brandScopedByColumn(scope, 'c.brand_id')`: phiếu thuộc thẳng một
 * thương hiệu, nên cột `brand_id` là ranh giới cô lập (BR-012, FR-BND-14 AC2).
 */

import { Inject, Injectable } from '@nestjs/common';
import type { Kysely, Transaction } from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import type {
  BrandComplaintAuthorSide,
  BrandComplaintCategory,
  BrandComplaintStatus,
} from '../../shared/db/types.generated.js';
import { brandScopedByColumn, type BrandScope } from '../../shared/scoping/index.js';

type Executor = Kysely<DB>;

export type ComplaintCategory = BrandComplaintCategory;
export type ComplaintStatus = BrandComplaintStatus;
export type ComplaintSide = BrandComplaintAuthorSide;

export interface ComplaintRecord {
  readonly id: string;
  readonly complaintNumber: number;
  readonly brandId: string;
  readonly brandName: string;
  readonly category: ComplaintCategory;
  readonly subject: string;
  readonly referenceText: string | null;
  readonly status: ComplaintStatus;
  readonly lastMessageAt: Date;
  readonly closedAt: Date | null;
  readonly createdAt: Date;
}

export interface ComplaintMessageRecord {
  readonly id: string;
  readonly authorSide: ComplaintSide;
  readonly authorName: string;
  readonly body: string;
  readonly createdAt: Date;
}

export interface ComplaintFilter {
  readonly status?: ComplaintStatus | undefined;
  readonly category?: ComplaintCategory | undefined;
  readonly brandId?: string | undefined;
  readonly page: number;
  readonly pageSize: number;
}

export interface NewComplaint {
  readonly brandId: string;
  readonly createdBy: string;
  readonly category: ComplaintCategory;
  readonly subject: string;
  readonly referenceText: string | null;
  readonly at: Date;
}

export interface NewMessage {
  readonly complaintId: string;
  readonly authorUserId: string;
  readonly authorSide: ComplaintSide;
  readonly body: string;
  readonly at: Date;
}

const COMPLAINT_COLUMNS = [
  'c.id',
  'c.complaint_number',
  'c.brand_id',
  'b.name as brand_name',
  'c.category',
  'c.subject',
  'c.reference_text',
  'c.status',
  'c.last_message_at',
  'c.closed_at',
  'c.created_at',
] as const;

@Injectable()
export class ComplaintQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(work: (tx: Transaction<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(work);
  }

  /** Phiếu mới ở OPEN; trả id để ghi tin nhắn đầu tiên trong cùng transaction. */
  async insertComplaint(data: NewComplaint, tx: Executor): Promise<string> {
    const row = await tx
      .insertInto('brand_complaints')
      .values({
        brand_id: data.brandId,
        created_by: data.createdBy,
        category: data.category,
        subject: data.subject,
        reference_text: data.referenceText,
        status: 'OPEN',
        last_message_at: data.at,
        created_at: data.at,
        updated_at: data.at,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return row.id;
  }

  async insertMessage(data: NewMessage, tx: Executor): Promise<void> {
    await tx
      .insertInto('brand_complaint_messages')
      .values({
        complaint_id: data.complaintId,
        author_user_id: data.authorUserId,
        author_side: data.authorSide,
        body: data.body,
        created_at: data.at,
      })
      .execute();
  }

  /** Khóa dòng phiếu để hai lượt nhắn hay đóng đồng thời không ghi đè trạng thái của nhau. */
  async lockComplaint(
    scope: BrandScope,
    id: string,
    tx: Executor,
  ): Promise<ComplaintRecord | null> {
    const locked = await tx
      .selectFrom('brand_complaints as c')
      .select('c.id')
      .where('c.id', '=', id)
      .where(brandScopedByColumn(scope, 'c.brand_id'))
      .forUpdate()
      .executeTakeFirst();
    return locked ? this.findComplaint(scope, id, tx) : null;
  }

  async findComplaint(
    scope: BrandScope,
    id: string,
    executor: Executor = this.db,
  ): Promise<ComplaintRecord | null> {
    const row = await executor
      .selectFrom('brand_complaints as c')
      .innerJoin('brands as b', 'b.id', 'c.brand_id')
      .select(COMPLAINT_COLUMNS)
      .where('c.id', '=', id)
      .where(brandScopedByColumn(scope, 'c.brand_id'))
      .executeTakeFirst();
    return row ? toComplaint(row) : null;
  }

  async listComplaints(
    scope: BrandScope,
    filter: ComplaintFilter,
  ): Promise<{ items: ComplaintRecord[]; total: number }> {
    let base = this.db
      .selectFrom('brand_complaints as c')
      .innerJoin('brands as b', 'b.id', 'c.brand_id')
      .where(brandScopedByColumn(scope, 'c.brand_id'));
    // Lọc theo thương hiệu chỉ có nghĩa với tài khoản nền tảng; người dùng thương hiệu đã bị khóa phạm vi.
    if (filter.brandId && scope.kind === 'UNRESTRICTED') {
      base = base.where('c.brand_id', '=', filter.brandId);
    }
    if (filter.status) base = base.where('c.status', '=', filter.status);
    if (filter.category) base = base.where('c.category', '=', filter.category);

    const [count, rows] = await Promise.all([
      base.select((eb) => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
      base
        .select(COMPLAINT_COLUMNS)
        .orderBy('c.last_message_at', 'desc')
        .orderBy('c.complaint_number', 'desc')
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize)
        .execute(),
    ]);
    return { items: rows.map(toComplaint), total: Number(count.total) };
  }

  async listMessages(
    complaintId: string,
    executor: Executor = this.db,
  ): Promise<ComplaintMessageRecord[]> {
    const rows = await executor
      .selectFrom('brand_complaint_messages as m')
      .innerJoin('users as u', 'u.id', 'm.author_user_id')
      .select(['m.id', 'm.author_side', 'u.full_name', 'm.body', 'm.created_at'])
      .where('m.complaint_id', '=', complaintId)
      .orderBy('m.created_at')
      .orderBy('m.id')
      .execute();
    return rows.map((r) => ({
      id: r.id,
      authorSide: r.author_side,
      authorName: r.full_name,
      body: r.body,
      createdAt: r.created_at,
    }));
  }

  /** Sau mỗi tin nhắn: trạng thái theo bên vừa nhắn và mốc sắp xếp. */
  async markMessaged(id: string, status: ComplaintStatus, at: Date, tx: Executor): Promise<void> {
    await tx
      .updateTable('brand_complaints')
      .set({ status, last_message_at: at })
      .where('id', '=', id)
      .execute();
  }

  async markClosed(id: string, by: string, at: Date, tx: Executor): Promise<void> {
    await tx
      .updateTable('brand_complaints')
      .set({ status: 'CLOSED', closed_at: at, closed_by: by })
      .where('id', '=', id)
      .execute();
  }
}

function toComplaint(row: {
  id: string;
  complaint_number: string | number | bigint;
  brand_id: string;
  brand_name: string;
  category: ComplaintCategory;
  subject: string;
  reference_text: string | null;
  status: ComplaintStatus;
  last_message_at: Date;
  closed_at: Date | null;
  created_at: Date;
}): ComplaintRecord {
  return {
    id: row.id,
    complaintNumber: Number(row.complaint_number),
    brandId: row.brand_id,
    brandName: row.brand_name,
    category: row.category,
    subject: row.subject,
    referenceText: row.reference_text,
    status: row.status,
    lastMessageAt: row.last_message_at,
    closedAt: row.closed_at,
    createdAt: row.created_at,
  };
}
