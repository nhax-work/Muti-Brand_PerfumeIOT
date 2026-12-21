import { Inject, Injectable } from '@nestjs/common';
import type { Schema } from '@scentstation/contracts';
import type { Kysely, Transaction } from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import type { EmptyBottleIssueStatus } from '../../shared/db/types.generated.js';
import {
  brandScopedByColumn,
  machineScopedBrand,
  type BrandScope,
} from '../../shared/scoping/index.js';
import type { EmptyBottleIssueRecord, PageFilter } from './inv.queries.js';

type Executor = Kysely<DB>;

@Injectable()
export class EmptyBottleQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(fn: (tx: Transaction<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(fn);
  }

  private baseQuery(executor: Executor) {
    return executor
      .selectFrom('empty_bottle_issues as e')
      .innerJoin('brands as b', 'b.id', 'e.brand_id')
      .select([
        'e.id',
        'e.brand_id',
        'b.name as brand_name',
        'e.requested_quantity',
        'e.planned_volume_ml',
        'e.issued_quantity',
        'e.received_quantity',
        'e.status',
        'e.notes',
        'e.discrepancy_notes',
        'e.shipping_address',
        'e.packing_photo_urls',
        'e.seal_codes',
        'e.box_seal_code',
        'e.unboxing_evidence',
        'e.requested_by',
        'e.issued_by',
        'e.issued_at',
        'e.received_by',
        'e.received_at',
        'e.created_at',
        'e.updated_at',
      ]);
  }

  async list(
    scope: BrandScope,
    filter: PageFilter & { readonly status?: EmptyBottleIssueStatus | undefined },
  ): Promise<{ items: EmptyBottleIssueRecord[]; total: number }> {
    let countQ = this.db
      .selectFrom('empty_bottle_issues as e')
      .where(brandScopedByColumn(scope, 'e.brand_id'))
      .where(machineScopedBrand(filter.machineScope ?? { kind: 'UNRESTRICTED' }, 'e.brand_id'));
    if (filter.status) countQ = countQ.where('e.status', '=', filter.status);
    const { total } = await countQ
      .select((eb) => eb.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow();

    const rows = await this.baseQuery(this.db)
      .where(brandScopedByColumn(scope, 'e.brand_id'))
      .where(machineScopedBrand(filter.machineScope ?? { kind: 'UNRESTRICTED' }, 'e.brand_id'))
      .$if(filter.status !== undefined, (qb) => qb.where('e.status', '=', filter.status!))
      .orderBy('e.created_at', 'desc')
      .orderBy('e.id', 'desc')
      .limit(filter.pageSize)
      .offset((filter.page - 1) * filter.pageSize)
      .execute();

    return { items: rows.map(toRecord), total: Number(total) };
  }

  async findById(id: string, executor: Executor = this.db): Promise<EmptyBottleIssueRecord | null> {
    const row = await this.baseQuery(executor).where('e.id', '=', id).executeTakeFirst();
    return row ? toRecord(row) : null;
  }

  async lockById(id: string, tx: Executor): Promise<EmptyBottleIssueRecord | null> {
    const locked = await tx
      .selectFrom('empty_bottle_issues')
      .select('id')
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!locked) return null;
    return this.findById(id, tx);
  }

  async findBrandInfo(
    brandId: string,
    executor: Executor,
  ): Promise<{ name: string; address: string | null } | null> {
    const row = await executor
      .selectFrom('brands')
      .select(['name', 'contact_info'])
      .where('id', '=', brandId)
      .executeTakeFirst();
    if (!row) return null;
    const info = row.contact_info as Record<string, unknown> | null;
    const rawAddr = typeof info?.['address'] === 'string' ? info['address'].trim() : '';
    return { name: row.name, address: rawAddr || null };
  }

  async insertRequested(
    data: {
      readonly brandId: string;
      readonly requestedQuantity: number;
      readonly plannedVolumeMl: string | null;
      readonly shippingAddress: string | null;
      readonly notes: string | null;
      readonly requestedBy: string;
    },
    tx: Executor,
  ): Promise<string> {
    const row = await tx
      .insertInto('empty_bottle_issues')
      .values({
        brand_id: data.brandId,
        requested_quantity: data.requestedQuantity,
        planned_volume_ml: data.plannedVolumeMl,
        shipping_address: data.shippingAddress,
        notes: data.notes,
        requested_by: data.requestedBy,
        status: 'REQUESTED',
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return row.id;
  }

  async insertDirectIssued(
    data: {
      readonly brandId: string;
      readonly quantity: number;
      readonly boxSealCode: string;
      readonly shippingAddress: string | null;
      readonly notes: string | null;
      readonly actorId: string;
      readonly now: Date;
    },
    tx: Executor,
  ): Promise<string> {
    const row = await tx
      .insertInto('empty_bottle_issues')
      .values({
        brand_id: data.brandId,
        requested_quantity: data.quantity,
        issued_quantity: data.quantity,
        box_seal_code: data.boxSealCode,
        shipping_address: data.shippingAddress,
        notes: data.notes,
        requested_by: data.actorId,
        issued_by: data.actorId,
        issued_at: data.now,
        status: 'ISSUED',
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return row.id;
  }

  async setBoxSealCode(id: string, boxSealCode: string, now: Date, tx: Executor): Promise<void> {
    await tx
      .updateTable('empty_bottle_issues')
      .set({ box_seal_code: boxSealCode, updated_at: now })
      .where('id', '=', id)
      .execute();
  }

  async markIssued(
    id: string,
    data: {
      readonly issuedQuantity: number;
      readonly boxSealCode: string;
      readonly notes: string | null;
      readonly issuedBy: string;
      readonly now: Date;
    },
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('empty_bottle_issues')
      .set({
        status: 'ISSUED',
        issued_quantity: data.issuedQuantity,
        box_seal_code: data.boxSealCode,
        notes: data.notes,
        issued_by: data.issuedBy,
        issued_at: data.now,
        updated_at: data.now,
      })
      .where('id', '=', id)
      .execute();
  }

  async setUnboxingEvidence(
    id: string,
    evidence: readonly Schema<'ShipmentDiscrepancyEvidence'>[],
    now: Date,
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('empty_bottle_issues')
      .set({ unboxing_evidence: JSON.stringify(evidence), updated_at: now })
      .where('id', '=', id)
      .execute();
  }

  async markReceived(
    id: string,
    data: {
      readonly status: 'RECEIVED' | 'DISCREPANCY';
      readonly receivedQuantity: number;
      readonly discrepancyNotes: string | null;
      readonly sealCodes: readonly string[];
      readonly receivedBy: string;
      readonly now: Date;
    },
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('empty_bottle_issues')
      .set({
        status: data.status,
        received_quantity: data.receivedQuantity,
        discrepancy_notes: data.discrepancyNotes,
        seal_codes: JSON.stringify(data.sealCodes),
        received_by: data.receivedBy,
        received_at: data.now,
        updated_at: data.now,
      })
      .where('id', '=', id)
      .execute();
  }

  async setPackingPhotos(
    id: string,
    urls: readonly string[],
    now: Date,
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('empty_bottle_issues')
      .set({ packing_photo_urls: JSON.stringify(urls), updated_at: now })
      .where('id', '=', id)
      .execute();
  }

  async markCancelled(id: string, now: Date, tx: Executor): Promise<void> {
    await tx
      .updateTable('empty_bottle_issues')
      .set({ status: 'CANCELLED', updated_at: now })
      .where('id', '=', id)
      .execute();
  }
}

function toRecord(r: {
  id: string;
  brand_id: string;
  brand_name: string;
  requested_quantity: number;
  planned_volume_ml: string | null;
  issued_quantity: number | null;
  received_quantity: number | null;
  status: EmptyBottleIssueStatus;
  notes: string | null;
  discrepancy_notes: string | null;
  shipping_address: string | null;
  packing_photo_urls: unknown;
  seal_codes: unknown;
  box_seal_code: string | null;
  unboxing_evidence: unknown;
  requested_by: string;
  issued_by: string | null;
  issued_at: Date | null;
  received_by: string | null;
  received_at: Date | null;
  created_at: Date;
  updated_at: Date;
}): EmptyBottleIssueRecord {
  return {
    id: r.id,
    brandId: r.brand_id,
    brandName: r.brand_name,
    requestedQuantity: r.requested_quantity,
    plannedVolumeMl: r.planned_volume_ml,
    issuedQuantity: r.issued_quantity,
    receivedQuantity: r.received_quantity,
    status: r.status,
    notes: r.notes,
    discrepancyNotes: r.discrepancy_notes,
    shippingAddress: r.shipping_address,
    packingPhotoUrls: Array.isArray(r.packing_photo_urls) ? (r.packing_photo_urls as string[]) : [],
    sealCodes: Array.isArray(r.seal_codes) ? (r.seal_codes as string[]) : [],
    boxSealCode: r.box_seal_code,
    unboxingEvidence: Array.isArray(r.unboxing_evidence)
      ? (r.unboxing_evidence as Schema<'ShipmentDiscrepancyEvidence'>[])
      : [],
    requestedBy: r.requested_by,
    issuedBy: r.issued_by,
    issuedAt: r.issued_at,
    receivedBy: r.received_by,
    receivedAt: r.received_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
