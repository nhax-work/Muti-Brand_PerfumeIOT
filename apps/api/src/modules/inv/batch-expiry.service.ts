/**
 * Báo lô sắp hết hạn (FR-INV-20, ADR-0038 mục 7).
 *
 *   job ──▶ notifyExpiringBatches: lô hết hạn trong BATCH_EXPIRY_WARN_DAYS ngày tới, còn chai dùng được
 *           → thông báo cho Inventory Staff và Brand Admin của lô, mỗi lô một lần
 *
 * Dùng thông báo, không dùng cảnh báo: lô nằm trong kho không thuộc máy nào, còn `alerts.machine_id` bắt
 * buộc. Không tự tháo chai hay chặn bán — lắp chai đã hết hạn vẫn bị chặn bởi `BOTTLE_EXPIRED`.
 */

import { Inject, Injectable, Logger } from '@nestjs/common';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import { formatVnDate } from '../../shared/format/index.js';
import { AlrService } from '../alr/index.js';
import { BATCH_EXPIRING, InvQueries, type ExpiringBatch } from './inv.queries.js';

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class BatchExpiryService {
  private readonly logger = new Logger(BatchExpiryService.name);

  constructor(
    @Inject(InvQueries) private readonly queries: InvQueries,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'constraint'>,
  ) {}

  /**
   * Chạy bù được sau downtime: điều kiện tính theo mốc hiện tại, và thông báo đã gửi là dấu chống trùng.
   *
   * @returns số lô đã báo
   */
  async notifyExpiringBatches(): Promise<number> {
    const now = this.clock.now();
    const until = new Date(
      now.getTime() + this.config.constraint('BATCH_EXPIRY_WARN_DAYS') * DAY_MS,
    );
    let notified = 0;
    for (const batchId of await this.queries.listExpiringBatchIds(now, until)) {
      try {
        const done = await this.queries.transaction(async (tx) => {
          const batch = await this.queries.lockExpiringBatch(batchId, now, until, tx);
          if (!batch) return false;
          const notification = this.notificationOf(batch, now);
          await this.alr.notifyBrandAdmins(tx, notification, ['IN_APP']);
          await this.alr.notifyUsers(
            tx,
            notification,
            await this.queries.findActiveInventoryStaff(tx, batch.brandId),
          );
          return true;
        });
        if (done) notified++;
      } catch (e: unknown) {
        // Một lô lỗi không chặn các lô sau — nhịp job kế tiếp thử lại.
        this.logger.error(`Lỗi báo lô sắp hết hạn ${batchId}: ${String(e)}`);
      }
    }
    return notified;
  }

  private notificationOf(batch: ExpiringBatch, now: Date) {
    const installed = batch.installedAt.map((at) =>
      translate(DEFAULT_LOCALE, 'inv.batchExpiringSlot', {
        machine: at.machineName,
        slot: at.slotNumber,
      }),
    );
    const params = {
      batch: batch.batchNumber,
      product: batch.productName,
      date: formatVnDate(batch.expiresAt),
      remaining: batch.remaining,
      inStock: batch.inStock,
      installed: installed.length > 0 ? installed.join(', ') : '—',
    };
    return {
      brandId: batch.brandId,
      type: BATCH_EXPIRING,
      subject: translate(DEFAULT_LOCALE, 'inv.batchExpiringSubject', params),
      content: translate(DEFAULT_LOCALE, 'inv.batchExpiringContent', params),
      referenceId: batch.id,
      at: now,
    };
  }
}
