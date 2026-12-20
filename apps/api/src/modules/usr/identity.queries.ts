/**
 * CCCD của nhân viên vận hành và nhân viên kho (FR-USR-08, ADR-0066 mục 7). Chỉ module usr import file này.
 */

import { Inject, Injectable } from '@nestjs/common';
import type { Kysely, Transaction } from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';

type Executor = Kysely<DB> | Transaction<DB>;

/** Dòng đã mã hóa, sẵn để ghi — ảnh đã nằm trong kho riêng tư dưới hai khóa. */
export interface IdentityRow {
  readonly idNumberCiphertext: Buffer;
  readonly idNumberLast4: string;
  readonly fullNameCiphertext: Buffer;
  readonly frontImageKey: string;
  readonly backImageKey: string;
  readonly frontContentType: string;
  readonly backContentType: string;
  readonly piiKeyVersion: number;
  readonly consentedAt: Date;
  readonly recordedBy: string;
}

export interface StoredIdentity {
  readonly userId: string;
  readonly idNumberCiphertext: Buffer | null;
  readonly idNumberLast4: string;
  readonly fullNameCiphertext: Buffer | null;
  readonly frontImageKey: string | null;
  readonly backImageKey: string | null;
  readonly piiKeyVersion: number;
  readonly consentedAt: Date;
  readonly recordedBy: string;
  readonly updatedAt: Date;
  readonly purgeAfter: Date | null;
  readonly purgedAt: Date | null;
}

@Injectable()
export class IdentityQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Thêm hoặc thay CCCD. Trả khóa ảnh cũ (nếu có) để xóa sau khi commit. */
  async upsert(
    userId: string,
    row: IdentityRow,
    executor: Executor = this.db,
  ): Promise<{ oldKeys: string[] }> {
    const before = await executor
      .selectFrom('staff_identity_documents')
      .select(['front_image_key', 'back_image_key'])
      .where('user_id', '=', userId)
      .forUpdate()
      .executeTakeFirst();
    const values = {
      id_number_ciphertext: row.idNumberCiphertext,
      id_number_last4: row.idNumberLast4,
      full_name_ciphertext: row.fullNameCiphertext,
      front_image_key: row.frontImageKey,
      back_image_key: row.backImageKey,
      front_content_type: row.frontContentType,
      back_content_type: row.backContentType,
      pii_key_version: row.piiKeyVersion,
      consented_at: row.consentedAt,
      recorded_by: row.recordedBy,
    };
    await executor
      .insertInto('staff_identity_documents')
      .values({ user_id: userId, ...values })
      .onConflict((oc) =>
        oc.column('user_id').doUpdateSet({ ...values, purge_after: null, purged_at: null }),
      )
      .execute();
    return {
      oldKeys: [before?.front_image_key, before?.back_image_key].filter(
        (k): k is string => typeof k === 'string',
      ),
    };
  }

  async find(userId: string): Promise<StoredIdentity | null> {
    const row = await this.db
      .selectFrom('staff_identity_documents')
      .selectAll()
      .where('user_id', '=', userId)
      .executeTakeFirst();
    if (!row) return null;
    return {
      userId: row.user_id,
      idNumberCiphertext: row.id_number_ciphertext,
      idNumberLast4: row.id_number_last4,
      fullNameCiphertext: row.full_name_ciphertext,
      frontImageKey: row.front_image_key,
      backImageKey: row.back_image_key,
      piiKeyVersion: row.pii_key_version,
      consentedAt: row.consented_at,
      recordedBy: row.recorded_by,
      updatedAt: row.updated_at,
      purgeAfter: row.purge_after,
      purgedAt: row.purged_at,
    };
  }

  /** Tài khoản bị vô hiệu hóa: đặt hạn xóa (chưa đặt thì mới đặt, để vô hiệu hóa lại không lùi hạn). */
  async schedulePurge(userId: string, purgeAfter: Date): Promise<void> {
    await this.db
      .updateTable('staff_identity_documents')
      .set({ purge_after: purgeAfter })
      .where('user_id', '=', userId)
      .where('purge_after', 'is', null)
      .where('purged_at', 'is', null)
      .execute();
  }

  async listPurgeDue(now: Date, limit: number): Promise<{ userId: string; keys: string[] }[]> {
    const rows = await this.db
      .selectFrom('staff_identity_documents')
      .select(['user_id', 'front_image_key', 'back_image_key'])
      .where('purge_after', '<=', now)
      .where('purged_at', 'is', null)
      .orderBy('purge_after')
      .limit(limit)
      .execute();
    return rows.map((r) => ({
      userId: r.user_id,
      keys: [r.front_image_key, r.back_image_key].filter((k): k is string => k !== null),
    }));
  }

  async markPurged(userId: string, at: Date): Promise<void> {
    await this.db
      .updateTable('staff_identity_documents')
      .set({
        id_number_ciphertext: null,
        full_name_ciphertext: null,
        front_image_key: null,
        back_image_key: null,
        purged_at: at,
      })
      .where('user_id', '=', userId)
      .where('purged_at', 'is', null)
      .execute();
  }

  /** Cờ cho danh sách tài khoản: có CCCD còn hiệu lực hay chưa, và 4 số cuối. */
  async summaries(userIds: string[]): Promise<Map<string, string>> {
    if (userIds.length === 0) return new Map();
    const rows = await this.db
      .selectFrom('staff_identity_documents')
      .select(['user_id', 'id_number_last4'])
      .where('user_id', 'in', userIds)
      .where('purged_at', 'is', null)
      .execute();
    return new Map(rows.map((r) => [r.user_id, r.id_number_last4]));
  }
}
