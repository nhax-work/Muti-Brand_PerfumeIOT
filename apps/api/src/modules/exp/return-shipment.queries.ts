/**
 * SQL của hàng trả gửi qua vận chuyển: ảnh đóng gói, xác nhận đã nhận và báo hỏng (FR-EXP-29 ÷ 31,
 * ADR-0037 mục 8). Chỉ module exp được import file này (QT3). Chai và khoản bồi thường chỉ ĐỌC.
 */

import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import type {
  BottleReturnMethod,
  ReturnDamageReportStatus,
  StorageCompensationStatus,
} from '../../shared/db/types.generated.js';

type Executor = Kysely<DB>;

/** Vì sao báo cáo đã duyệt mà không có khoản đền (openapi `ReturnDamageNoCompensationReason`). */
export type NoCompensationReason =
  'BOTTLE_EXPIRED' | 'NO_COVERAGE' | 'NO_RETAIL_PRICE' | 'COVERAGE_USED_UP';

export interface ReturnShipmentState {
  readonly id: string;
  readonly brandId: string;
  readonly invoiceNumber: string | null;
  readonly returnMethod: BottleReturnMethod;
  readonly packingPhotos: readonly string[];
  readonly handedOverAt: Date | null;
  readonly handedOverBy: string | null;
  readonly receivedAt: Date | null;
  readonly forfeitedAt: Date | null;
}

export interface DamageReportRecord {
  readonly id: string;
  readonly bottleReturnId: string;
  readonly bottleId: string;
  readonly bottleIdentifier: string;
  readonly productName: string;
  readonly brandId: string;
  readonly description: string;
  readonly evidenceUrl: string;
  readonly status: ReturnDamageReportStatus;
  readonly decidedByName: string | null;
  readonly decidedAt: Date | null;
  readonly decisionNote: string | null;
  readonly compensationAmount: string | null;
  readonly compensationStatus: StorageCompensationStatus | null;
  readonly noCompensationReason: NoCompensationReason | null;
  readonly createdAt: Date;
}

@Injectable()
export class ReturnShipmentQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Trạng thái phiếu, khóa dòng khi `lock` để ảnh, bàn giao và xác nhận nhận hàng không chen nhau. */
  async findState(
    id: string,
    executor: Executor = this.db,
    lock = false,
  ): Promise<ReturnShipmentState | null> {
    const row = await executor
      .selectFrom('bottle_returns as br')
      .innerJoin('slot_rentals as sr', 'sr.id', 'br.slot_rental_id')
      .select([
        'br.id',
        'br.brand_id',
        'sr.invoice_number',
        'br.return_method',
        'br.packing_photos',
        'br.handed_over_at',
        'br.handed_over_by',
        'br.received_at',
        'br.forfeited_at',
      ])
      .where('br.id', '=', id)
      .$if(lock, (qb) => qb.forUpdate('br'))
      .executeTakeFirst();
    return row
      ? {
          id: row.id,
          brandId: row.brand_id,
          invoiceNumber: row.invoice_number,
          returnMethod: row.return_method,
          packingPhotos: row.packing_photos as string[],
          handedOverAt: row.handed_over_at,
          handedOverBy: row.handed_over_by,
          receivedAt: row.received_at,
          forfeitedAt: row.forfeited_at,
        }
      : null;
  }

  async addPackingPhoto(id: string, key: string, tx: Executor): Promise<void> {
    await tx
      .updateTable('bottle_returns')
      .set({ packing_photos: sql`packing_photos || to_jsonb(${key}::text)` })
      .where('id', '=', id)
      .execute();
  }

  async markReceived(
    id: string,
    receipt: { readonly at: Date; readonly by: string },
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('bottle_returns')
      .set({ received_at: receipt.at, received_by: receipt.by })
      .where('id', '=', id)
      .execute();
  }

  /**
   * Quá `days` ngày từ lúc bàn giao mà chưa xác nhận: ghi đúng mốc hết hạn, không phải lúc job chạy. Phiếu
   * không có ảnh là phiếu bàn giao trước ADR-0037 nên không áp dụng.
   */
  async autoReceive(
    now: Date,
    days: number,
    tx: Executor,
  ): Promise<{ id: string; brandId: string; invoiceNumber: string | null; receivedAt: Date }[]> {
    const { rows } = await sql<{
      id: string;
      brand_id: string;
      invoice_number: string | null;
      received_at: Date;
    }>`
      update bottle_returns br
         set received_at = br.handed_over_at + ${days}::int * interval '24 hours'
        from slot_rentals sr
       where sr.id = br.slot_rental_id
         and br.return_method = 'SHIP_TO_BRAND'
         and br.received_at is null
         and br.packing_photos <> '[]'::jsonb
         and br.handed_over_at + ${days}::int * interval '24 hours' <= ${now}
      returning br.id, br.brand_id, sr.invoice_number, br.received_at`.execute(tx);
    return rows.map((r) => ({
      id: r.id,
      brandId: r.brand_id,
      invoiceNumber: r.invoice_number,
      receivedAt: r.received_at,
    }));
  }

  /** Trạng thái chai nếu chai thuộc đúng phiếu. */
  async bottleInReturn(
    bottleId: string,
    returnId: string,
    executor: Executor,
  ): Promise<{ status: string } | null> {
    const row = await executor
      .selectFrom('bottles')
      .select('status')
      .where('id', '=', bottleId)
      .where('bottle_return_id', '=', returnId)
      .executeTakeFirst();
    return row ?? null;
  }

  async insertReport(
    report: {
      readonly returnId: string;
      readonly bottleId: string;
      readonly brandId: string;
      readonly description: string;
      readonly evidenceUrl: string;
      readonly createdBy: string;
      readonly at: Date;
    },
    tx: Executor,
  ): Promise<string> {
    const row = await tx
      .insertInto('bottle_return_damage_reports')
      .values({
        bottle_return_id: report.returnId,
        bottle_id: report.bottleId,
        brand_id: report.brandId,
        description: report.description,
        evidence_url: report.evidenceUrl,
        created_by: report.createdBy,
        created_at: report.at,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return row.id;
  }

  async listReports(returnId: string): Promise<DamageReportRecord[]> {
    const rows = await this.reports(this.db)
      .where('rp.bottle_return_id', '=', returnId)
      .orderBy('rp.created_at')
      .orderBy('rp.id')
      .execute();
    return rows.map(toReport);
  }

  async findReport(id: string, executor: Executor = this.db): Promise<DamageReportRecord | null> {
    const row = await this.reports(executor).where('rp.id', '=', id).executeTakeFirst();
    return row ? toReport(row) : null;
  }

  async lockReport(id: string, tx: Executor): Promise<DamageReportRecord | null> {
    await tx
      .selectFrom('bottle_return_damage_reports')
      .select('id')
      .where('id', '=', id)
      .forUpdate()
      .execute();
    return this.findReport(id, tx);
  }

  async decideReport(
    id: string,
    decision: {
      readonly status: 'APPROVED' | 'REJECTED';
      readonly by: string;
      readonly at: Date;
      readonly note: string | null;
    },
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('bottle_return_damage_reports')
      .set({
        status: decision.status,
        decided_by: decision.by,
        decided_at: decision.at,
        decision_note: decision.note,
      })
      .where('id', '=', id)
      .execute();
  }

  private reports(executor: Executor) {
    return executor
      .selectFrom('bottle_return_damage_reports as rp')
      .innerJoin('bottle_returns as br', 'br.id', 'rp.bottle_return_id')
      .innerJoin('slot_rentals as sr', 'sr.id', 'br.slot_rental_id')
      .innerJoin('bottles as bt', 'bt.id', 'rp.bottle_id')
      .innerJoin('fragrance_products as fp', 'fp.id', 'bt.fragrance_product_id')
      .leftJoin('users as u', 'u.id', 'rp.decided_by')
      .leftJoin('storage_compensations as sc', 'sc.bottle_id', 'rp.bottle_id')
      .select([
        'rp.id',
        'rp.bottle_return_id',
        'rp.bottle_id',
        'bt.identifier',
        'fp.name as product_name',
        'rp.brand_id',
        'rp.description',
        'rp.evidence_url',
        'rp.status',
        'u.full_name as decided_by_name',
        'rp.decided_at',
        'rp.decision_note',
        'sc.amount as compensation_amount',
        'sc.status as compensation_status',
        'rp.created_at',
        // Cùng thứ tự kiểm với CompensationService.compensateDamagedBottle.
        sql<NoCompensationReason | null>`case
          when rp.status <> 'APPROVED' or sc.id is not null then null
          when bt.expires_at <= rp.created_at then 'BOTTLE_EXPIRED'
          when bt.owner <> 'BRAND' or sr.storage_coverage_percent is null
            or sr.storage_coverage_cap is null then 'NO_COVERAGE'
          when fp.full_bottle_retail_price is null then 'NO_RETAIL_PRICE'
          else 'COVERAGE_USED_UP' end`.as('no_compensation_reason'),
      ]);
  }
}

function toReport(r: {
  id: string;
  bottle_return_id: string;
  bottle_id: string;
  identifier: string;
  product_name: string;
  brand_id: string;
  description: string;
  evidence_url: string;
  status: ReturnDamageReportStatus;
  decided_by_name: string | null;
  decided_at: Date | null;
  decision_note: string | null;
  compensation_amount: string | null;
  compensation_status: StorageCompensationStatus | null;
  no_compensation_reason: NoCompensationReason | null;
  created_at: Date;
}): DamageReportRecord {
  return {
    id: r.id,
    bottleReturnId: r.bottle_return_id,
    bottleId: r.bottle_id,
    bottleIdentifier: r.identifier,
    productName: r.product_name,
    brandId: r.brand_id,
    description: r.description,
    evidenceUrl: r.evidence_url,
    status: r.status,
    decidedByName: r.decided_by_name,
    decidedAt: r.decided_at,
    decisionNote: r.decision_note,
    compensationAmount: r.compensation_amount,
    compensationStatus: r.compensation_status,
    noCompensationReason: r.no_compensation_reason,
    createdAt: r.created_at,
  };
}
