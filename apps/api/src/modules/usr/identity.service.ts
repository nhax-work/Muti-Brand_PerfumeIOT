/**
 * CCCD của nhân viên vận hành và nhân viên kho (FR-USR-08, NFR-SEC-09, ADR-0066 mục 7).
 *
 *   Super Admin gửi form ─▶ prepare: kiểm số 12 chữ số, chuẩn hóa ảnh (bỏ EXIF), mã hóa AES-GCM, ghi kho riêng tư
 *                        ─▶ attach: ghi dòng staff_identity_documents trong transaction của người gọi
 *   Super Admin xem      ─▶ view: giải mã số, họ tên; hai đường dẫn ký có hạn; ghi AuditLog mỗi lần xem
 *   thẻ <img>            ─▶ openFile: kiểm chữ ký, đọc kho, giải mã rồi trả ảnh
 *   vô hiệu hóa tài khoản ─▶ schedulePurge: hạn xóa = lúc đó + STAFF_IDENTITY_RETENTION_DAYS
 *   job                  ─▶ runPurge: xóa ảnh và bản mã tới hạn, dòng còn `purged_at`
 *
 * Khóa mã hóa là khóa PII của nền tảng (REFUND_ACCOUNT_ENC_KEY, NFR-DAT-04): khóa không đi qua CSDL, bản sao
 * lưu CSDL và kho tệp chỉ chứa dữ liệu đã mã hóa.
 */

import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Kysely, Transaction } from 'kysely';
import {
  normalizeImage,
  PRIVATE_MEDIA_STORAGE,
  type PrivateMediaStorage,
} from '../../adapters/media/index.js';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import {
  decryptBytes,
  decryptJson,
  encryptBytes,
  encryptJson,
  PII_KEY_VERSION,
} from '../../shared/crypto/pii-cipher.js';
import type { DB } from '../../shared/db/index.js';
import { AppError, invalidField } from '../../shared/errors/index.js';
import {
  signedFileUrls,
  signFile,
  verifyFile,
  type SignedFileUrls,
} from '../../shared/http/signed-file-url.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { IdentityQueries, type IdentityRow } from './identity.queries.js';

export interface IdentityInput {
  readonly idNumber: string;
  readonly fullName: string;
  /** Super Admin xác nhận nhân viên đã đồng ý cho lưu (Nghị định 13/2023/NĐ-CP). */
  readonly consent: boolean;
  readonly front: Buffer;
  readonly back: Buffer;
}

export interface PreparedIdentity {
  readonly row: IdentityRow;
  /** Khóa ảnh đã ghi vào kho — xóa đi nếu transaction ghi dòng thất bại. */
  readonly storedKeys: string[];
}

export interface IdentityView {
  readonly userId: string;
  readonly idNumber: string;
  readonly fullName: string;
  readonly consentedAt: string;
  readonly recordedBy: string;
  readonly updatedAt: string;
  readonly frontUrl: string;
  readonly backUrl: string;
  readonly urlExpiresAt: string;
}

export type IdentitySide = 'front' | 'back';

/** Đường dẫn ảnh CCCD — `/identity-files/{userId}/{front|back}?exp=…&sig=…`. */
export const IDENTITY_FILE_PATH = '/identity-files';
const ID_NUMBER = /^[0-9]{12}$/;
const PURGE_BATCH = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class StaffIdentityService {
  private readonly logger = new Logger('StaffIdentity');
  private readonly urls: SignedFileUrls;

  constructor(
    @Inject(IdentityQueries) private readonly queries: IdentityQueries,
    @Inject(PRIVATE_MEDIA_STORAGE) private readonly storage: PrivateMediaStorage,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {
    this.urls = signedFileUrls(config.jwtSecret, 'staff-identity', IDENTITY_FILE_PATH);
  }

  /** Kiểm và mã hóa, ghi hai ảnh vào kho. Chưa ghi CSDL. */
  async prepare(
    actor: AuthenticatedUser,
    userId: string,
    input: IdentityInput,
  ): Promise<PreparedIdentity> {
    const idNumber = input.idNumber.replace(/\s+/g, '');
    if (!ID_NUMBER.test(idNumber)) throw invalidField('idNumber', 'usr.identityNumberInvalid');
    const fullName = input.fullName.trim();
    if (!fullName) throw invalidField('idFullName', 'usr.identityNameRequired');
    if (!input.consent) throw invalidField('consent', 'usr.identityConsentRequired');
    const key = this.requireKey();
    const edge = this.config.constraint('CAMERA_IMAGE_MAX_EDGE_PX');
    const front = await normalizeImage(input.front, edge, 'usr.identityImageUnsupported');
    const back = await normalizeImage(input.back, edge, 'usr.identityImageUnsupported');

    const base = `identity/${userId}/${randomUUID()}`;
    const keys = { front: `${base}-front.bin`, back: `${base}-back.bin` };
    const stored: string[] = [];
    try {
      await this.storage.put(keys.front, encryptBytes(key, front.body), 'application/octet-stream');
      stored.push(keys.front);
      await this.storage.put(keys.back, encryptBytes(key, back.body), 'application/octet-stream');
      stored.push(keys.back);
    } catch (err) {
      await this.discard({ storedKeys: stored });
      throw err;
    }
    return {
      storedKeys: stored,
      row: {
        idNumberCiphertext: encryptJson(key, idNumber),
        idNumberLast4: idNumber.slice(-4),
        fullNameCiphertext: encryptJson(key, fullName),
        frontImageKey: keys.front,
        backImageKey: keys.back,
        // Ảnh đã chuẩn hóa sang WebP trước khi mã hóa.
        frontContentType: 'image/webp',
        backContentType: 'image/webp',
        piiKeyVersion: PII_KEY_VERSION,
        consentedAt: this.clock.now(),
        recordedBy: actor.userId,
      },
    };
  }

  /** Ghi dòng trong transaction của người gọi. Trả khóa ảnh cũ để xóa sau khi commit. */
  async attach(
    tx: Kysely<DB> | Transaction<DB>,
    userId: string,
    prepared: PreparedIdentity,
  ): Promise<string[]> {
    return (await this.queries.upsert(userId, prepared.row, tx)).oldKeys;
  }

  async discard(prepared: Pick<PreparedIdentity, 'storedKeys'>): Promise<void> {
    for (const key of prepared.storedKeys) {
      await this.storage
        .delete(key)
        .catch((e: unknown) => this.logger.warn(`Không xóa được ảnh CCCD ${key}: ${String(e)}`));
    }
  }

  /** Thay hoặc bổ sung CCCD cho tài khoản đã có (ADR-0066 mục 7). */
  async replace(actor: AuthenticatedUser, userId: string, input: IdentityInput): Promise<void> {
    const prepared = await this.prepare(actor, userId, input);
    let oldKeys: string[];
    try {
      oldKeys = (await this.queries.upsert(userId, prepared.row)).oldKeys;
    } catch (err) {
      await this.discard(prepared);
      throw err;
    }
    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'usr.identity.updated',
      targetType: 'user',
      targetId: userId,
      severity: 'WARNING',
      // Không bao giờ ghi số CCCD hay họ tên vào nhật ký.
      metadata: { idNumberLast4: prepared.row.idNumberLast4, replaced: oldKeys.length > 0 },
    });
    await this.discard({ storedKeys: oldKeys });
  }

  async view(actor: AuthenticatedUser, userId: string): Promise<IdentityView> {
    const stored = await this.queries.find(userId);
    if (!stored || stored.purgedAt || !stored.idNumberCiphertext || !stored.fullNameCiphertext) {
      throw new AppError('NOT_FOUND', 'usr.identityNotFound');
    }
    const key = this.requireKey();
    const now = this.clock.now();
    const ttl = this.config.constraint('CAMERA_EVIDENCE_URL_TTL_SEC');
    const front = signFile(this.urls, `${userId}/front`, now, ttl);
    const back = signFile(this.urls, `${userId}/back`, now, ttl);
    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'usr.identity.viewed',
      targetType: 'user',
      targetId: userId,
      severity: 'WARNING',
      metadata: { idNumberLast4: stored.idNumberLast4 },
    });
    return {
      userId,
      idNumber: decryptJson<string>(key, stored.idNumberCiphertext),
      fullName: decryptJson<string>(key, stored.fullNameCiphertext),
      consentedAt: stored.consentedAt.toISOString(),
      recordedBy: stored.recordedBy,
      updatedAt: stored.updatedAt.toISOString(),
      frontUrl: front.url,
      backUrl: back.url,
      urlExpiresAt: front.expiresAt.toISOString(),
    };
  }

  /** Sai chữ ký, hết hạn, đã xóa: NOT_FOUND như nhau. */
  async openFile(
    userId: string,
    side: IdentitySide,
    exp: number,
    sig: string,
  ): Promise<{ body: Buffer; contentType: string }> {
    if (!verifyFile(this.urls, `${userId}/${side}`, exp, sig, this.clock.now())) {
      throw new AppError('NOT_FOUND', 'usr.identityNotFound');
    }
    const stored = await this.queries.find(userId);
    const storageKey = side === 'front' ? stored?.frontImageKey : stored?.backImageKey;
    const blob = storageKey ? await this.storage.get(storageKey) : null;
    if (!blob) throw new AppError('NOT_FOUND', 'usr.identityNotFound');
    return { body: decryptBytes(this.requireKey(), blob), contentType: 'image/webp' };
  }

  async summaries(userIds: string[]): Promise<Map<string, string>> {
    return this.queries.summaries(userIds);
  }

  async schedulePurge(userId: string): Promise<void> {
    const days = this.config.constraint('STAFF_IDENTITY_RETENTION_DAYS');
    await this.queries.schedulePurge(userId, new Date(this.clock.now().getTime() + days * DAY_MS));
  }

  /** Job: xóa CCCD tới hạn. Lỗi kho thì để lần quét sau thử lại. */
  async runPurge(): Promise<{ purged: number }> {
    const now = this.clock.now();
    let purged = 0;
    for (const due of await this.queries.listPurgeDue(now, PURGE_BATCH)) {
      try {
        for (const key of due.keys) await this.storage.delete(key);
        await this.queries.markPurged(due.userId, now);
        await this.audit.log({
          actorType: 'SYSTEM',
          action: 'usr.identity.purged',
          targetType: 'user',
          targetId: due.userId,
        });
        purged += 1;
      } catch (e: unknown) {
        this.logger.warn(`Không xóa được CCCD của ${due.userId}: ${String(e)}`);
      }
    }
    return { purged };
  }

  private requireKey(): Buffer {
    const key = this.config.refundAccountEncKey;
    if (!key) throw new Error('Thiếu REFUND_ACCOUNT_ENC_KEY để mã hóa CCCD (ADR-0066 mục 7).');
    return key;
  }
}
