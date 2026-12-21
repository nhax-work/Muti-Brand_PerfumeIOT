/**
 * SQL của phiếu chiết (FR-INV-40, ADR-0038 mục 5.2). Chỉ module inv được import file này (QT3, ADR-0003).
 *
 * Hàm `lock…` dùng `FOR UPDATE` — chỉ gọi trong transaction. Phiếu chiết khóa lô trước rồi mới khóa chai
 * gốc, nên hai phiếu chiết cùng lô chạy lần lượt và không dùng trùng chai gốc.
 */

import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import type {
  BatchAuthenticityStatus,
  BottleKind,
  BottleStatus,
  RevenueOwnerType,
} from '../../shared/db/types.generated.js';
import {
  brandScopedByColumn,
  machineScopedBrand,
  type BrandScope,
  type MachineScope,
} from '../../shared/scoping/index.js';

type Executor = Kysely<DB>;

export interface DecantBatch {
  readonly id: string;
  readonly brandId: string;
  readonly batchNumber: string;
  readonly fragranceProductId: string;
  readonly productSku: string;
  readonly productName: string;
  readonly expiresAt: Date | null;
  readonly authenticityStatus: BatchAuthenticityStatus;
}

export interface DecantOriginal {
  readonly id: string;
  readonly identifier: string;
  readonly owner: RevenueOwnerType;
  readonly currentEstimatedMl: string;
  readonly expiresAt: Date | null;
}

export interface DecantBottleRecord {
  readonly id: string;
  readonly identifier: string;
  readonly kind: BottleKind;
  readonly status: BottleStatus;
  readonly initialVolumeMl: string;
  readonly sealCode: string | null;
}

export interface DecantSessionRecord {
  readonly id: string;
  readonly brandId: string;
  readonly brandName: string;
  readonly batchId: string;
  readonly batchNumber: string;
  readonly fragranceProductId: string;
  readonly productName: string;
  readonly originalCount: number;
  readonly volumeInMl: string;
  readonly volumeOutMl: string;
  readonly lossMl: string;
  readonly notes: string | null;
  readonly photos: readonly { readonly url: string }[];
  readonly performedBy: string;
  readonly performedByName: string | null;
  readonly createdAt: Date;
  readonly bottles: readonly DecantBottleRecord[];
  readonly cancelledAt: Date | null;
  readonly cancelledBy: string | null;
  readonly cancelledByName: string | null;
  readonly cancelReason: string | null;
  readonly cancelledBottles: readonly CancelledBottle[];
}

/** Một chai phiếu đã đổi, ghi vào `decant_sessions.cancelled_bottles` lúc hủy (ADR-0041). */
export interface CancelledBottle {
  readonly identifier: string;
  readonly kind: BottleKind;
  readonly volumeMl: number;
}

/** Phiếu chiết khóa để hủy (ADR-0041). */
export interface LockedDecantSession {
  readonly id: string;
  readonly brandId: string;
  readonly batchId: string;
  readonly createdAt: Date;
  readonly cancelledAt: Date | null;
}

/** Chai của phiếu chiết khóa để hủy (ADR-0041). */
export interface LockedDecantBottle {
  readonly id: string;
  readonly identifier: string;
  readonly kind: BottleKind;
  readonly status: BottleStatus;
  readonly initialVolumeMl: string;
  readonly currentEstimatedMl: string;
  readonly preDecantMl: string | null;
}

export interface SealLabelRecord {
  readonly bottleId: string;
  readonly identifier: string;
  readonly sealCode: string;
  readonly brandName: string;
  readonly productName: string;
  readonly volumeMl: string;
  readonly expiresAt: Date | null;
}

@Injectable()
export class DecantQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(work: (tx: Transaction<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(work);
  }

  async lockBatch(batchId: string, tx: Executor): Promise<DecantBatch | null> {
    const row = await tx
      .selectFrom('inventory_batches as b')
      .innerJoin('fragrance_products as fp', 'fp.id', 'b.fragrance_product_id')
      .select([
        'b.id',
        'b.brand_id',
        'b.batch_number',
        'b.fragrance_product_id',
        'b.expires_at',
        'b.authenticity_status',
        'fp.sku',
        'fp.name',
      ])
      .where('b.id', '=', batchId)
      .forUpdate('b')
      .executeTakeFirst();
    return row
      ? {
          id: row.id,
          brandId: row.brand_id,
          batchNumber: row.batch_number,
          fragranceProductId: row.fragrance_product_id,
          productSku: row.sku,
          productName: row.name,
          expiresAt: row.expires_at,
          authenticityStatus: row.authenticity_status,
        }
      : null;
  }

  /** Tối đa `count` chai gốc IN_STOCK của lô, xếp theo identifier (ADR-0038 mục 5.2). */
  async lockOriginals(batchId: string, count: number, tx: Executor): Promise<DecantOriginal[]> {
    const rows = await tx
      .selectFrom('bottles')
      .select(['id', 'identifier', 'owner', 'current_estimated_ml', 'expires_at'])
      .where('batch_id', '=', batchId)
      .where('kind', '=', 'ORIGINAL')
      .where('status', '=', 'IN_STOCK')
      .where('owner', '=', 'BRAND')
      .orderBy('identifier')
      .limit(count)
      .forUpdate()
      .execute();
    return rows.map((r) => ({
      id: r.id,
      identifier: r.identifier,
      owner: r.owner,
      currentEstimatedMl: r.current_estimated_ml,
      expiresAt: r.expires_at,
    }));
  }

  /**
   * Số chai nền tảng từng chiết từ lô, kể cả chai đã xóa khi hủy phiếu (ADR-0041) — số thứ tự chai kế tiếp
   * bắt đầu sau số này, nên mã chai không bao giờ dùng lại.
   */
  async countPlatformBottles(batchId: string, tx: Executor): Promise<number> {
    const row = await tx
      .selectNoFrom([
        sql<string>`(SELECT count(*) FROM bottles
                      WHERE batch_id = ${batchId} AND kind = 'PLATFORM')`.as('live'),
        sql<string>`(SELECT count(*)
                       FROM decant_sessions ds,
                            jsonb_array_elements(ds.cancelled_bottles) AS cb
                      WHERE ds.batch_id = ${batchId} AND cb ->> 'kind' = 'PLATFORM')`.as('voided'),
      ])
      .executeTakeFirstOrThrow();
    return Number(row.live) + Number(row.voided);
  }

  async insertSession(
    data: {
      readonly brandId: string;
      readonly batchId: string;
      readonly originalCount: number;
      readonly volumeInMl: string;
      readonly volumeOutMl: string;
      readonly lossMl: string;
      readonly notes: string | null;
      readonly photoUrls: readonly string[];
      readonly performedBy: string;
      readonly at: Date;
    },
    tx: Executor,
  ): Promise<string> {
    const row = await tx
      .insertInto('decant_sessions')
      .values({
        brand_id: data.brandId,
        batch_id: data.batchId,
        original_count: data.originalCount,
        volume_in_ml: data.volumeInMl,
        volume_out_ml: data.volumeOutMl,
        loss_ml: data.lossMl,
        notes: data.notes,
        photos: JSON.stringify(data.photoUrls.map((url) => ({ url }))),
        performed_by: data.performedBy,
        created_at: data.at,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return row.id;
  }

  /** Chai gốc đã rót hết: DECANTED, không còn hàng, gắn phiếu chiết, nhớ số ml lúc chiết (ADR-0041). */
  async markOriginalsDecanted(
    ids: readonly string[],
    sessionId: string,
    at: Date,
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('bottles')
      .set({
        status: 'DECANTED',
        pre_decant_ml: sql<string>`current_estimated_ml`,
        current_estimated_ml: '0',
        decant_session_id: sessionId,
        opened_at: sql<Date>`coalesce(opened_at, ${at})`,
        updated_at: at,
      })
      .where('id', 'in', [...ids])
      .execute();
  }

  async insertPlatformBottles(
    rows: readonly {
      readonly brandId: string;
      readonly owner: RevenueOwnerType;
      readonly batchId: string;
      readonly fragranceProductId: string;
      readonly identifier: string;
      readonly volumeMl: string;
      readonly expiresAt: Date | null;
      readonly sessionId: string;
      readonly sealCode: string;
    }[],
    tx: Executor,
  ): Promise<void> {
    await tx
      .insertInto('bottles')
      .values(
        rows.map((r) => ({
          brand_id: r.brandId,
          owner: r.owner,
          batch_id: r.batchId,
          fragrance_product_id: r.fragranceProductId,
          identifier: r.identifier,
          initial_volume_ml: r.volumeMl,
          current_estimated_ml: r.volumeMl,
          expires_at: r.expiresAt,
          kind: 'PLATFORM' as const,
          decant_session_id: r.sessionId,
          seal_code: r.sealCode,
        })),
      )
      .execute();
  }

  /** Khóa phiếu chiết để hủy (ADR-0041). */
  async lockSession(id: string, tx: Executor): Promise<LockedDecantSession | null> {
    const row = await tx
      .selectFrom('decant_sessions')
      .select(['id', 'brand_id', 'batch_id', 'created_at', 'cancelled_at'])
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    return row
      ? {
          id: row.id,
          brandId: row.brand_id,
          batchId: row.batch_id,
          createdAt: row.created_at,
          cancelledAt: row.cancelled_at,
        }
      : null;
  }

  /** Chai gốc và chai nền tảng của phiếu, khóa để hủy (ADR-0041). */
  async lockSessionBottles(sessionId: string, tx: Executor): Promise<LockedDecantBottle[]> {
    const rows = await tx
      .selectFrom('bottles')
      .select([
        'id',
        'identifier',
        'kind',
        'status',
        'initial_volume_ml',
        'current_estimated_ml',
        'pre_decant_ml',
      ])
      .where('decant_session_id', '=', sessionId)
      .orderBy('kind')
      .orderBy('identifier')
      .forUpdate()
      .execute();
    return rows.map((r) => ({
      id: r.id,
      identifier: r.identifier,
      kind: r.kind,
      status: r.status,
      initialVolumeMl: r.initial_volume_ml,
      currentEstimatedMl: r.current_estimated_ml,
      preDecantMl: r.pre_decant_ml,
    }));
  }

  /**
   * Chai gốc trở lại kho với số ml lúc chiết, bỏ phiếu chiết. `opened_at` do chính phiếu đặt thì trả về
   * NULL (ADR-0041).
   */
  async restoreOriginals(
    ids: readonly string[],
    sessionCreatedAt: Date,
    at: Date,
    tx: Executor,
  ): Promise<void> {
    if (ids.length === 0) return;
    await tx
      .updateTable('bottles')
      .set({
        status: 'IN_STOCK',
        current_estimated_ml: sql<string>`pre_decant_ml`,
        pre_decant_ml: null,
        decant_session_id: null,
        opened_at: sql<Date | null>`CASE WHEN opened_at = ${sessionCreatedAt} THEN NULL
                                         ELSE opened_at END`,
        updated_at: at,
      })
      .where('id', 'in', [...ids])
      .execute();
  }

  /** Xóa chai nền tảng chưa dùng của phiếu bị hủy (ADR-0041). Bị tham chiếu thì CSDL trả 23503. */
  async deletePlatformBottles(ids: readonly string[], tx: Executor): Promise<void> {
    if (ids.length === 0) return;
    await tx
      .deleteFrom('bottles')
      .where('id', 'in', [...ids])
      .execute();
  }

  async markSessionCancelled(
    id: string,
    data: {
      readonly at: Date;
      readonly by: string;
      readonly reason: string;
      readonly bottles: readonly CancelledBottle[];
    },
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('decant_sessions')
      .set({
        cancelled_at: data.at,
        cancelled_by: data.by,
        cancel_reason: data.reason,
        cancelled_bottles: JSON.stringify(data.bottles),
      })
      .where('id', '=', id)
      .execute();
  }

  private sessionQuery(executor: Executor) {
    return executor
      .selectFrom('decant_sessions as ds')
      .innerJoin('inventory_batches as b', 'b.id', 'ds.batch_id')
      .innerJoin('fragrance_products as fp', 'fp.id', 'b.fragrance_product_id')
      .innerJoin('brands as br', 'br.id', 'ds.brand_id')
      .leftJoin('users as u', 'u.id', 'ds.performed_by')
      .leftJoin('users as cu', 'cu.id', 'ds.cancelled_by')
      .select([
        'ds.id',
        'ds.brand_id',
        'br.name as brand_name',
        'ds.batch_id',
        'b.batch_number',
        'b.fragrance_product_id',
        'fp.name as product_name',
        'ds.original_count',
        'ds.volume_in_ml',
        'ds.volume_out_ml',
        'ds.loss_ml',
        'ds.notes',
        'ds.photos',
        'ds.performed_by',
        'u.full_name as performed_by_name',
        'ds.created_at',
        'ds.cancelled_at',
        'ds.cancelled_by',
        'cu.full_name as cancelled_by_name',
        'ds.cancel_reason',
        'ds.cancelled_bottles',
      ])
      .select(
        sql<DecantBottleJson[]>`(
          SELECT coalesce(json_agg(json_build_object(
                   'id', bt.id, 'identifier', bt.identifier, 'kind', bt.kind, 'status', bt.status,
                   'initial_volume_ml', bt.initial_volume_ml, 'seal_code', bt.seal_code)
                 ORDER BY bt.kind, bt.identifier), '[]'::json)
            FROM bottles bt WHERE bt.decant_session_id = ds.id)`.as('bottles'),
      );
  }

  async findSession(id: string, executor: Executor = this.db): Promise<DecantSessionRecord | null> {
    const row = await this.sessionQuery(executor).where('ds.id', '=', id).executeTakeFirst();
    return row ? toSession(row) : null;
  }

  async listSessions(
    scope: BrandScope,
    filter: {
      readonly page: number;
      readonly pageSize: number;
      readonly batchId?: string;
      readonly machineScope?: MachineScope | undefined;
    },
  ): Promise<{ items: DecantSessionRecord[]; total: number }> {
    let base = this.db
      .selectFrom('decant_sessions as ds')
      .where(brandScopedByColumn(scope, 'ds.brand_id'))
      .where(machineScopedBrand(filter.machineScope ?? { kind: 'UNRESTRICTED' }, 'ds.brand_id'));
    if (filter.batchId) base = base.where('ds.batch_id', '=', filter.batchId);
    const { total } = await base
      .select((eb) => eb.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow();
    const rows = await this.sessionQuery(this.db)
      .where(brandScopedByColumn(scope, 'ds.brand_id'))
      .where(machineScopedBrand(filter.machineScope ?? { kind: 'UNRESTRICTED' }, 'ds.brand_id'))
      .$if(filter.batchId !== undefined, (qb) => qb.where('ds.batch_id', '=', filter.batchId!))
      .orderBy('ds.created_at', 'desc')
      .orderBy('ds.id', 'desc')
      .limit(filter.pageSize)
      .offset((filter.page - 1) * filter.pageSize)
      .execute();
    return { items: rows.map(toSession), total: Number(total) };
  }

  async sealLabels(sessionId: string): Promise<SealLabelRecord[]> {
    const rows = await this.db
      .selectFrom('bottles as bt')
      .innerJoin('brands as br', 'br.id', 'bt.brand_id')
      .innerJoin('fragrance_products as fp', 'fp.id', 'bt.fragrance_product_id')
      .select([
        'bt.id',
        'bt.identifier',
        'bt.seal_code',
        'br.name as brand_name',
        'fp.name as product_name',
        'bt.initial_volume_ml',
        'bt.expires_at',
      ])
      .where('bt.decant_session_id', '=', sessionId)
      .where('bt.kind', '=', 'PLATFORM')
      .orderBy('bt.identifier')
      .execute();
    return rows.map((r) => ({
      bottleId: r.id,
      identifier: r.identifier,
      sealCode: r.seal_code!,
      brandName: r.brand_name,
      productName: r.product_name,
      volumeMl: r.initial_volume_ml,
      expiresAt: r.expires_at,
    }));
  }
}

/** Một chai trong cột `bottles` dựng bằng json_agg. */
interface DecantBottleJson {
  id: string;
  identifier: string;
  kind: BottleKind;
  status: BottleStatus;
  initial_volume_ml: number | string;
  seal_code: string | null;
}

function toSession(r: {
  id: string;
  brand_id: string;
  brand_name: string;
  batch_id: string;
  batch_number: string;
  fragrance_product_id: string;
  product_name: string;
  original_count: number;
  volume_in_ml: string;
  volume_out_ml: string;
  loss_ml: string;
  notes: string | null;
  photos: unknown;
  performed_by: string;
  performed_by_name: string | null;
  created_at: Date;
  bottles: DecantBottleJson[];
  cancelled_at: Date | null;
  cancelled_by: string | null;
  cancelled_by_name: string | null;
  cancel_reason: string | null;
  cancelled_bottles: unknown;
}): DecantSessionRecord {
  return {
    id: r.id,
    brandId: r.brand_id,
    brandName: r.brand_name,
    batchId: r.batch_id,
    batchNumber: r.batch_number,
    fragranceProductId: r.fragrance_product_id,
    productName: r.product_name,
    originalCount: r.original_count,
    volumeInMl: r.volume_in_ml,
    volumeOutMl: r.volume_out_ml,
    lossMl: r.loss_ml,
    notes: r.notes,
    photos: Array.isArray(r.photos) ? (r.photos as { url: string }[]) : [],
    performedBy: r.performed_by,
    performedByName: r.performed_by_name,
    createdAt: r.created_at,
    bottles: r.bottles.map((b) => ({
      id: b.id,
      identifier: b.identifier,
      kind: b.kind,
      status: b.status,
      initialVolumeMl: String(b.initial_volume_ml),
      sealCode: b.seal_code,
    })),
    cancelledAt: r.cancelled_at,
    cancelledBy: r.cancelled_by,
    cancelledByName: r.cancelled_by_name,
    cancelReason: r.cancel_reason,
    cancelledBottles: Array.isArray(r.cancelled_bottles)
      ? (r.cancelled_bottles as CancelledBottle[])
      : [],
  };
}
