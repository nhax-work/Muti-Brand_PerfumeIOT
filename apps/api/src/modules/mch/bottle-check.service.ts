/**
 * Khóa slot khi bình bị rút (FR-MCH-21, FR-ALR-19, ADR-0062 mục 1) và nhật ký chai của slot (FR-MCH-23,
 * ADR-0066 mục 3–6).
 *
 *   telemetry ─PRESENT/ABSENT đổi─▶ dòng REMOVED / REINSERTED (ai chịu trách nhiệm suy từ phiếu đang mở)
 *            └─ABSENT─▶ machine_slots.bottle_check_required_at = lúc báo
 *                       ├▶ ngoài bảo trì: cảnh báo BOTTLE_REMOVED (thương hiệu được báo qua cảnh báo)
 *                       ├▶ trong bảo trì: thông báo thẳng cho Brand Admin của slot
 *                       └▶ không ai chịu trách nhiệm: tự tạo yêu cầu trích camera
 *   nhập lại mã tem + ảnh tem ─▶ confirm ─▶ gỡ khóa, dòng UNLOCKED, báo Brand Admin
 *                                           └▶ người mở cũng là người rút: gắn cờ, tự tạo yêu cầu trích camera
 *   đóng phiếu nạp của slot ─▶ INV gỡ khóa và ghi REFILL_CLOSED trong cùng transaction (FR-INV-43)
 *
 * `UNKNOWN` không ghi gì, không tạo khóa và không gỡ khóa: máy chưa đấu công tắc chạy như trước ADR-0062.
 * Phần mềm không chặn được tráo chai (công tắc chỉ biết có bình); mục tiêu là truy vết được (ADR-0066).
 */

import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import type { Kysely } from 'kysely';
import {
  normalizeImage,
  PRIVATE_MEDIA_STORAGE,
  type PrivateMediaStorage,
} from '../../adapters/media/index.js';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import type { DB } from '../../shared/db/index.js';
import {
  attributeBottleHandling,
  attributedToUser,
  recordSlotBottleEvent,
  type HandlingAttribution,
  type RecordedSlotBottleEvent,
} from '../../shared/db/slot-bottle-events.js';
import {
  currentBottlePresence,
  type BottlePresenceState,
} from '../../shared/device/bottle-presence.js';
import { AppError } from '../../shared/errors/index.js';
import { formatVnDateTime } from '../../shared/format/index.js';
import { normalizeSealCode } from '../../shared/format/seal-code.js';
import {
  signedFileUrls,
  signFile,
  verifyFile,
  type SignedFileUrls,
} from '../../shared/http/signed-file-url.js';
import type { BrandScope } from '../../shared/scoping/index.js';
import { AlrService, BOTTLE_REMOVED } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { EvdService } from '../evd/index.js';
import { BottleEventsQueries, type BottleEventRecord } from './bottle-events.queries.js';
import { MchQueries } from './mch.queries.js';
import { toSlotDto, type MachineSlotDto } from './mch.service.js';

export interface BottleReport {
  readonly machineId: string;
  readonly slotId: string;
  readonly state: BottlePresenceState;
  /** Lúc máy chủ nhận bản tin. */
  readonly at: Date;
}

export interface BottleUnlock {
  readonly sealCode: string;
  /** Ảnh tem trên chai đang nằm trong slot (ADR-0066 mục 4). */
  readonly photo: Buffer;
  readonly note?: string | undefined;
}

export interface BottleEventDto {
  readonly id: string;
  readonly machineId: string;
  readonly slotId: string;
  readonly slotNumber: number;
  readonly bottleId: string | null;
  readonly bottleIdentifier: string | null;
  readonly slotRentalId: string | null;
  readonly kind: BottleEventRecord['kind'];
  readonly occurredAt: string;
  readonly attribution: BottleEventRecord['attribution'];
  readonly responsibleUserId: string | null;
  readonly responsibleName: string | null;
  readonly refillSessionId: string | null;
  readonly maintenanceTicketId: string | null;
  readonly ticketNumber: string | null;
  readonly operationsStaffName: string | null;
  readonly inventoryStaffName: string | null;
  readonly note: string | null;
  readonly selfConfirmed: boolean | null;
  readonly sealPhotoUrl: string | null;
  readonly footageRequestId: string | null;
  readonly footageRequestStatus: BottleEventRecord['footageRequestStatus'];
}

/** Ảnh tem mở qua thẻ <img>, nên quyền nằm ở chữ ký trên đường dẫn như bằng chứng camera. */
export const BOTTLE_EVENT_PHOTO_PATH = '/bottle-event-photos';
const MACHINE_OPERATE = 'machine.operate';

@Injectable()
export class BottleCheckService {
  private readonly photoUrls: SignedFileUrls;

  constructor(
    @Inject(MchQueries) private readonly queries: MchQueries,
    @Inject(BottleEventsQueries) private readonly events: BottleEventsQueries,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(EvdService) private readonly evd: EvdService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PRIVATE_MEDIA_STORAGE) private readonly storage: PrivateMediaStorage,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {
    this.photoUrls = signedFileUrls(
      config.jwtSecret,
      'bottle-event-photo',
      BOTTLE_EVENT_PHOTO_PATH,
    );
  }

  /**
   * Gọi trong transaction lưu telemetry, cho từng slot máy báo. Công tắc đổi trạng thái thì ghi nhật ký chai;
   * slot đang có chai, chưa khóa, không có phiếu nạp mở mà máy báo ABSENT thì khóa — mỗi lần khóa là một lần
   * rút.
   *
   * @returns true nếu vừa khóa slot
   */
  async onBottleReported(tx: Kysely<DB>, report: BottleReport): Promise<boolean> {
    if (report.state === 'UNKNOWN') return false;
    const changed = await this.events.recordPresence(report.slotId, report.state, tx);
    // Lần đầu máy báo có bình chỉ là mốc ban đầu, chưa phải một lần cắm lại.
    let event: { recorded: RecordedSlotBottleEvent; attribution: HandlingAttribution } | null =
      null;
    if (changed && !(changed.previous === null && report.state === 'PRESENT')) {
      const attribution = await attributeBottleHandling(tx, report.machineId, report.slotId);
      const recorded = await recordSlotBottleEvent(tx, {
        slotId: report.slotId,
        kind: report.state === 'ABSENT' ? 'REMOVED' : 'REINSERTED',
        occurredAt: report.at,
        attribution,
      });
      event = { recorded, attribution };
    }
    if (report.state !== 'ABSENT') return false;

    const locked = await this.queries.lockSlotForMissingBottle(report.slotId, report.at, tx);
    const underRepair = await this.queries.machineUnderRepair(report.machineId, tx);
    // ADR-0066 mục 6: thương hiệu biết mọi lần rút, kể cả khi người sửa được phép rút. Rút trong phiếu nạp
    // là việc thương hiệu đã yêu cầu; ngoài bảo trì thì cảnh báo BOTTLE_REMOVED đã báo thương hiệu.
    if (event && event.attribution.attribution !== 'REFILL_SESSION' && underRepair) {
      await this.notifyBrand(tx, event.recorded, 'REMOVED', event.attribution.responsibleUserId);
    }
    if (!locked) return false;

    const brandId = await this.queries.sellingBrandOfSlot(report.slotId, tx);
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
          bottleEventId: event?.recorded.id ?? null,
          responsibleUserId: event?.attribution.responsibleUserId ?? null,
        },
      },
      tx,
    );
    // ADR-0066 mục 5: không ai chịu trách nhiệm lần rút thì camera là nhân chứng duy nhất.
    if (event?.attribution.attribution === 'UNATTRIBUTED') {
      await this.evd.requestFootageForBottleEvent(tx, event.recorded.id, 'UNATTRIBUTED_REMOVAL');
    }
    // Máy đang bảo trì hay có phiếu sửa đang làm: người sửa được phép rút bình, vẫn khóa nhưng không cảnh báo.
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
   * Cách mở khóa thứ hai của FR-MCH-21: nhân sự nền tảng nhập lại mã tem của chai đang lắp, kèm ảnh tem
   * (ADR-0066 mục 4). Chỉ nhận khi công tắc không báo ABSENT. Slot không bị khóa thì trả nguyên slot.
   */
  async confirm(
    actor: AuthenticatedUser,
    slotId: string,
    unlock: BottleUnlock,
  ): Promise<MachineSlotDto> {
    const photo = await normalizeImage(
      unlock.photo,
      this.config.constraint('CAMERA_IMAGE_MAX_EDGE_PX'),
      'mch.bottleCheckPhotoUnsupported',
    );
    const key = `bottle-events/${slotId}/${randomUUID()}.webp`;
    let stored = false;
    try {
      await this.queries.transaction(async (tx) => {
        const slot = await this.queries.lockSlotForBottleCheck(slotId, tx);
        if (!slot) throw new AppError('NOT_FOUND', 'mch.slotNotFound');
        if (slot.bottleCheckRequiredAt === null) return;
        if (!slot.activeBottleId) throw new AppError('SLOT_UNAVAILABLE', 'mch.bottleCheckNoBottle');
        const now = this.clock.now();
        const presence = await currentBottlePresence(
          tx,
          slotId,
          now,
          this.config.constraint('MACHINE_OFFLINE_SEC') * 1000,
        );
        if (presence === 'ABSENT') {
          throw new AppError('BOTTLE_NOT_DETECTED', 'mch.bottleCheckAbsent');
        }
        if (slot.sealCode === null || normalizeSealCode(unlock.sealCode) !== slot.sealCode) {
          throw new AppError('SEAL_CODE_INVALID', 'mch.bottleCheckSealInvalid');
        }

        const selfConfirmed = (await this.events.lastHandler(slotId, tx)) === actor.userId;
        // Ghi tệp trong transaction: lỗi kho thì không có dòng trỏ tới tệp không tồn tại.
        await this.storage.put(key, photo.body, 'image/webp');
        stored = true;
        await this.queries.clearBottleCheck(slotId, tx);
        const recorded = await recordSlotBottleEvent(tx, {
          slotId,
          kind: 'UNLOCKED',
          occurredAt: now,
          attribution: attributedToUser(actor.userId),
          sealPhotoKey: key,
          note: unlock.note?.trim() || null,
          selfConfirmed,
        });
        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            brandId: slot.brandId,
            action: 'mch.slot.bottle_check_confirmed',
            targetType: 'machine_slot',
            targetId: slotId,
            severity: selfConfirmed ? 'WARNING' : 'INFO',
            before: { bottleCheckRequiredAt: slot.bottleCheckRequiredAt.toISOString() },
            after: { bottleCheckRequiredAt: null },
            metadata: {
              machineId: slot.machineId,
              slotNumber: slot.slotNumber,
              activeBottleId: slot.activeBottleId,
              reportedPresence: presence,
              bottleEventId: recorded.id,
              selfConfirmed,
            },
          },
          tx,
        );
        await this.notifyBrand(tx, recorded, 'UNLOCKED', actor.userId, selfConfirmed);
        if (selfConfirmed) {
          await this.evd.requestFootageForBottleEvent(tx, recorded.id, 'SELF_CONFIRMED_UNLOCK');
        }
      });
    } catch (err) {
      // Transaction hỏng sau khi đã ghi ảnh: dọn tệp mồ côi.
      if (stored) await this.storage.delete(key).catch(() => undefined);
      throw err;
    }
    const updated = await this.queries.findSlotById(slotId);
    if (!updated) throw new AppError('NOT_FOUND', 'mch.slotNotFound');
    return toSlotDto(updated);
  }

  // -----------------------------------------------------------------------------------
  // Đọc nhật ký chai (FR-MCH-23)
  // -----------------------------------------------------------------------------------

  async listForMachine(
    machineId: string,
    filter: { page: number; pageSize: number; slotId?: string | undefined },
  ): Promise<{ items: BottleEventDto[]; total: number }> {
    const { items, total } = await this.events.list({ ...filter, machineId });
    const now = this.clock.now();
    return { items: items.map((r) => this.toDto(r, now)), total };
  }

  /** Brand Admin: chỉ sự kiện trong thời gian hóa đơn của mình giữ slot (BR-012). */
  async listForRental(
    actor: AuthenticatedUser,
    scope: BrandScope,
    rentalId: string,
    filter: { page: number; pageSize: number },
  ): Promise<{ items: BottleEventDto[]; total: number }> {
    const brandId = await this.events.rentalBrand(rentalId);
    if (!brandId) throw new AppError('NOT_FOUND', 'mch.rentalNotFound');
    if (scope.kind === 'BRAND' && scope.brandId !== brandId) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }
    if (scope.kind !== 'BRAND' && !actor.permissions.has(MACHINE_OPERATE)) {
      throw new AppError('FORBIDDEN_SCOPE', 'auth.missingPermission');
    }
    const { items, total } = await this.events.list({ ...filter, slotRentalId: rentalId });
    const now = this.clock.now();
    return { items: items.map((r) => this.toDto(r, now)), total };
  }

  /** Mở ảnh tem qua đường dẫn ký. Sai chữ ký, hết hạn, không có ảnh: NOT_FOUND như nhau. */
  async openPhoto(
    eventId: string,
    exp: number,
    sig: string,
  ): Promise<{ body: Buffer; contentType: string }> {
    if (!verifyFile(this.photoUrls, eventId, exp, sig, this.clock.now())) {
      throw new AppError('NOT_FOUND', 'mch.bottleEventNotFound');
    }
    const photo = await this.events.photoKey(eventId);
    const body = photo ? await this.storage.get(photo.key) : null;
    if (!body) throw new AppError('NOT_FOUND', 'mch.bottleEventNotFound');
    return { body, contentType: 'image/webp' };
  }

  private toDto(r: BottleEventRecord, now: Date): BottleEventDto {
    return {
      id: r.id,
      machineId: r.machineId,
      slotId: r.slotId,
      slotNumber: r.slotNumber,
      bottleId: r.bottleId,
      bottleIdentifier: r.bottleIdentifier,
      slotRentalId: r.slotRentalId,
      kind: r.kind,
      occurredAt: r.occurredAt.toISOString(),
      attribution: r.attribution,
      responsibleUserId: r.responsibleUserId,
      responsibleName: r.responsibleName,
      refillSessionId: r.refillSessionId,
      maintenanceTicketId: r.maintenanceTicketId,
      ticketNumber: r.ticketNumber,
      operationsStaffName: r.operationsStaffName,
      inventoryStaffName: r.inventoryStaffName,
      note: r.note,
      selfConfirmed: r.selfConfirmed,
      sealPhotoUrl: r.hasSealPhoto
        ? signFile(this.photoUrls, r.id, now, this.config.constraint('CAMERA_EVIDENCE_URL_TTL_SEC'))
            .url
        : null,
      footageRequestId: r.footageRequestId,
      footageRequestStatus: r.footageRequestStatus,
    };
  }

  /** ADR-0066 mục 6: Brand Admin của hóa đơn đang giữ slot biết chai của mình vừa bị rút hay mở khóa. */
  private async notifyBrand(
    tx: Kysely<DB>,
    event: RecordedSlotBottleEvent,
    kind: 'REMOVED' | 'UNLOCKED',
    userId: string | null,
    selfConfirmed = false,
  ): Promise<void> {
    if (!event.brandId) return;
    const who =
      (userId ? await this.events.userName(userId, tx) : null) ??
      translate(DEFAULT_LOCALE, 'mch.bottleEventUnknownPerson');
    const params = {
      slot: event.slotNumber,
      machine: await this.events.machineName(event.machineId, tx),
      who,
      at: formatVnDateTime(this.clock.now()),
    };
    const unlocked = kind === 'UNLOCKED';
    const content = translate(
      DEFAULT_LOCALE,
      unlocked ? 'mch.bottleUnlockedBrandContent' : 'mch.bottleRemovedBrandContent',
      params,
    );
    await this.alr.notifyBrandAdmins(
      tx,
      {
        brandId: event.brandId,
        type: unlocked ? 'SLOT_BOTTLE_UNLOCKED' : 'SLOT_BOTTLE_REMOVED',
        subject: translate(
          DEFAULT_LOCALE,
          unlocked ? 'mch.bottleUnlockedBrandSubject' : 'mch.bottleRemovedBrandSubject',
          params,
        ),
        content: selfConfirmed
          ? `${content} ${translate(DEFAULT_LOCALE, 'mch.bottleUnlockedSelfConfirmedNote')}`
          : content,
        referenceId: event.id,
        at: this.clock.now(),
      },
      ['IN_APP'],
    );
  }
}
