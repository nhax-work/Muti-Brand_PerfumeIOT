/**
 * Khóa slot khi bình bị rút (FR-MCH-21, FR-ALR-19, ADR-0062 mục 1).
 *
 *   telemetry ─ABSENT─▶ onBottleReported ─▶ machine_slots.bottle_check_required_at = lúc báo
 *                                          └▶ cảnh báo BOTTLE_REMOVED (trừ khi máy đang sửa)
 *   nhập lại mã tem ─▶ confirm ─▶ gỡ khóa (chỉ khi công tắc không báo ABSENT)
 *   đóng phiếu nạp của slot ─▶ INV gỡ khóa trong cùng transaction (FR-INV-43)
 *
 * `UNKNOWN` không tạo khóa và không gỡ khóa: máy chưa đấu công tắc chạy như trước ADR-0062.
 */

import { Inject, Injectable } from '@nestjs/common';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import type { Kysely } from 'kysely';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import type { DB } from '../../shared/db/index.js';
import {
  currentBottlePresence,
  type BottlePresenceState,
} from '../../shared/device/bottle-presence.js';
import { AppError } from '../../shared/errors/index.js';
import { normalizeSealCode } from '../../shared/format/seal-code.js';
import { AlrService, BOTTLE_REMOVED } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { MchQueries } from './mch.queries.js';
import { toSlotDto, type MachineSlotDto } from './mch.service.js';

export interface BottleReport {
  readonly machineId: string;
  readonly slotId: string;
  readonly state: BottlePresenceState;
  /** Lúc máy chủ nhận bản tin. */
  readonly at: Date;
}

@Injectable()
export class BottleCheckService {
  constructor(
    @Inject(MchQueries) private readonly queries: MchQueries,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'constraint'>,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Gọi trong transaction lưu telemetry, cho từng slot máy báo. Slot đang có chai, chưa khóa, không có
   * phiếu nạp mở mà máy báo ABSENT thì khóa; mỗi lần khóa là một lần rút, một cảnh báo.
   *
   * @returns true nếu vừa khóa slot
   */
  async onBottleReported(tx: Kysely<DB>, report: BottleReport): Promise<boolean> {
    if (report.state !== 'ABSENT') return false;
    const locked = await this.queries.lockSlotForMissingBottle(report.slotId, report.at, tx);
    if (!locked) return false;

    const brandId = await this.queries.sellingBrandOfSlot(report.slotId, tx);
    const underRepair = await this.queries.machineUnderRepair(locked.machineId, tx);
    await this.audit.log(
      {
        actorType: 'DEVICE',
        brandId,
        action: 'mch.slot.bottle_check_required',
        targetType: 'machine_slot',
        targetId: report.slotId,
        severity: 'WARNING',
        before: { bottleCheckRequiredAt: null },
        after: { bottleCheckRequiredAt: report.at.toISOString() },
        metadata: {
          machineId: locked.machineId,
          slotNumber: locked.slotNumber,
          activeBottleId: locked.activeBottleId,
          alerted: !underRepair,
        },
      },
      tx,
    );
    // Máy đang bảo trì hay có phiếu sửa đang làm: người sửa được phép rút bình, vẫn khóa nhưng không báo.
    if (underRepair) return true;

    const params = { slot: locked.slotNumber };
    await this.alr.raiseAlert(
      {
        brandId,
        machineId: locked.machineId,
        slotId: report.slotId,
        type: BOTTLE_REMOVED,
        severity: 'HIGH',
        // Thời điểm trong khóa: mỗi lần rút một cảnh báo, không gộp vào lần rút trước.
        deduplicationKey: `bottle-removed:${report.slotId}:${report.at.toISOString()}`,
        title: translate(DEFAULT_LOCALE, 'alr.bottleRemovedTitle', params),
        description: translate(DEFAULT_LOCALE, 'alr.bottleRemovedContent', params),
        at: report.at,
      },
      tx,
      'IGNORE',
    );
    return true;
  }

  /**
   * Cách mở khóa thứ hai của FR-MCH-21: nhân sự nền tảng nhập lại mã tem của chai đang lắp. Chỉ nhận khi
   * công tắc không báo ABSENT. Slot không bị khóa thì trả nguyên slot.
   */
  async confirm(
    actor: AuthenticatedUser,
    slotId: string,
    sealCode: string,
  ): Promise<MachineSlotDto> {
    await this.queries.transaction(async (tx) => {
      const slot = await this.queries.lockSlotForBottleCheck(slotId, tx);
      if (!slot) throw new AppError('NOT_FOUND', 'mch.slotNotFound');
      if (slot.bottleCheckRequiredAt === null) return;
      if (!slot.activeBottleId) throw new AppError('SLOT_UNAVAILABLE', 'mch.bottleCheckNoBottle');
      const presence = await currentBottlePresence(
        tx,
        slotId,
        this.clock.now(),
        this.config.constraint('MACHINE_OFFLINE_SEC') * 1000,
      );
      if (presence === 'ABSENT') throw new AppError('BOTTLE_NOT_DETECTED', 'mch.bottleCheckAbsent');
      if (slot.sealCode === null || normalizeSealCode(sealCode) !== slot.sealCode)
        throw new AppError('SEAL_CODE_INVALID', 'mch.bottleCheckSealInvalid');

      await this.queries.clearBottleCheck(slotId, tx);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: slot.brandId,
          action: 'mch.slot.bottle_check_confirmed',
          targetType: 'machine_slot',
          targetId: slotId,
          before: { bottleCheckRequiredAt: slot.bottleCheckRequiredAt.toISOString() },
          after: { bottleCheckRequiredAt: null },
          metadata: {
            machineId: slot.machineId,
            slotNumber: slot.slotNumber,
            activeBottleId: slot.activeBottleId,
            reportedPresence: presence,
          },
        },
        tx,
      );
    });
    const updated = await this.queries.findSlotById(slotId);
    if (!updated) throw new AppError('NOT_FOUND', 'mch.slotNotFound');
    return toSlotDto(updated);
  }
}
