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
import { brandScopedByColumn, type BrandScope } from '../../shared/scoping/index.js';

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

  /** Số chai nền tảng đã chiết từ lô — số thứ tự chai kế tiếp bắt đầu sau số này. */
  async countPlatformBottles(batchId: string, tx: Executor): Promise<number> {
    const row = await tx
      .selectFrom('bottles')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('batch_id', '=', batchId)
      .where('kind', '=', 'PLATFORM')
      .executeTakeFirstOrThrow();
    return Number(row.n);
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

  /** Chai gốc đã rót hết: DECANTED, không còn hàng, gắn phiếu chiết. */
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

  private sessionQuery(executor: Executor) {
    return executor
      .selectFrom('decant_sessions as ds')
      .innerJoin('inventory_batches as b', 'b.id', 'ds.batch_id')
      .innerJoin('fragrance_products as fp', 'fp.id', 'b.fragrance_product_id')
      .innerJoin('brands as br', 'br.id', 'ds.brand_id')
      .leftJoin('users as u', 'u.id', 'ds.performed_by')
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
    filter: { readonly page: number; readonly pageSize: number; readonly batchId?: string },
  ): Promise<{ items: DecantSessionRecord[]; total: number }> {
    let base = this.db
      .selectFrom('decant_sessions as ds')
      .where(brandScopedByColumn(scope, 'ds.brand_id'));
    if (filter.batchId) base = base.where('ds.batch_id', '=', filter.batchId);
    const { total } = await base
      .select((eb) => eb.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow();
    const rows = await this.sessionQuery(this.db)
      .where(brandScopedByColumn(scope, 'ds.brand_id'))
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
  };
}
