import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  IMMUTABLE_CACHE_CONTROL,
  MEDIA_STORAGE,
  type MediaStorage,
} from '../../adapters/media/index.js';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import { AppError, invalidField } from '../../shared/errors/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { InvQueries } from './inv.queries.js';
import { toShipmentDto } from './inv.service.js';
import { prepareShipmentEvidence } from './shipment-evidence-media.js';

@Injectable()
export class ShipmentEvidenceService {
  private readonly logger = new Logger(ShipmentEvidenceService.name);
  constructor(
    @Inject(InvQueries) private readonly queries: InvQueries,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async add(actor: AuthenticatedUser, id: string, data: Buffer) {
    const initial = await this.queries.findShipment(id);
    if (!initial) throw new AppError('NOT_FOUND', 'inv.shipmentNotFound');
    if (initial.status !== 'DECLARED')
      throw new AppError('SHIPMENT_ALREADY_PROCESSED', 'inv.shipmentAlreadyProcessed');
    if (data.length > this.config.constraint('SHIPMENT_EVIDENCE_VIDEO_MAX_BYTES'))
      throw new AppError('FILE_TOO_LARGE', 'inv.shipmentEvidenceTooLarge', { maxMb: 50 });
    const media = await prepareShipmentEvidence(
      data,
      this.config.constraint('SHIPMENT_PHOTO_MAX_BYTES'),
      this.config.constraint('SHIPMENT_PHOTO_MAX_EDGE_PX'),
    );
    const evidenceId = randomUUID();
    const key = `shipment-evidence/${id}/${evidenceId}.${media.extension}`;
    const url = await this.storage.put({
      key,
      body: media.body,
      contentType: media.contentType,
      cacheControl: IMMUTABLE_CACHE_CONTROL,
    });
    try {
      await this.queries.transaction(async (tx) => {
        const shipment = await this.queries.lockShipment(id, tx);
        if (!shipment) throw new AppError('NOT_FOUND', 'inv.shipmentNotFound');
        if (shipment.status !== 'DECLARED')
          throw new AppError('SHIPMENT_ALREADY_PROCESSED', 'inv.shipmentAlreadyProcessed');
        if (
          shipment.discrepancyEvidence.length >=
          this.config.constraint('SHIPMENT_EVIDENCE_MAX_FILES')
        )
          throw invalidField('file', 'inv.shipmentEvidenceLimit', {
            max: this.config.constraint('SHIPMENT_EVIDENCE_MAX_FILES'),
          });
        const evidence = {
          id: evidenceId,
          url,
          mediaType: media.mediaType,
          contentType: media.contentType,
          createdAt: this.clock.now().toISOString(),
        };
        await this.queries.setShipmentEvidence(id, [...shipment.discrepancyEvidence, evidence], tx);
        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            brandId: shipment.brandId,
            action: 'inv.shipment.evidence_added',
            targetType: 'ShipmentDeclaration',
            targetId: id,
            after: { evidenceId, mediaType: media.mediaType },
          },
          tx,
        );
      });
    } catch (error) {
      await this.removeObject(key);
      throw error;
    }
    return toShipmentDto((await this.queries.findShipment(id))!, actor);
  }

  async remove(actor: AuthenticatedUser, id: string, evidenceId: string) {
    const url = await this.queries.transaction(async (tx) => {
      const shipment = await this.queries.lockShipment(id, tx);
      if (!shipment) throw new AppError('NOT_FOUND', 'inv.shipmentNotFound');
      if (shipment.status !== 'DECLARED')
        throw new AppError('SHIPMENT_ALREADY_PROCESSED', 'inv.shipmentAlreadyProcessed');
      const evidence = shipment.discrepancyEvidence.find((item) => item.id === evidenceId);
      if (!evidence) throw new AppError('NOT_FOUND', 'inv.shipmentEvidenceNotFound');
      await this.queries.setShipmentEvidence(
        id,
        shipment.discrepancyEvidence.filter((item) => item.id !== evidenceId),
        tx,
      );
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: shipment.brandId,
          action: 'inv.shipment.evidence_removed',
          targetType: 'ShipmentDeclaration',
          targetId: id,
          before: { evidenceId },
        },
        tx,
      );
      return evidence.url;
    });
    const key = this.storage.keyFromUrl(url);
    if (key) await this.removeObject(key);
    return toShipmentDto((await this.queries.findShipment(id))!, actor);
  }
  private async removeObject(key: string) {
    try {
      await this.storage.delete(key);
    } catch {
      this.logger.warn(`Không xóa được đối tượng bằng chứng ${key}`);
    }
  }
}
