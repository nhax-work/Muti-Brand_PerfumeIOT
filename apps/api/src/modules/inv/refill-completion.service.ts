import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  IMMUTABLE_CACHE_CONTROL,
  MEDIA_STORAGE,
  normalizeImage,
  type MediaStorage,
} from '../../adapters/media/index.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import { AppError, invalidField } from '../../shared/errors/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { InvQueries } from './inv.queries.js';
import { InvService, type CloseRefillInput } from './inv.service.js';

/** Ảnh do người nạp chụp; không phải hình camera giám sát độc lập (ADR-0056). */
@Injectable()
export class RefillCompletionService {
  private readonly logger = new Logger(RefillCompletionService.name);
  constructor(
    @Inject(InvQueries) private readonly queries: InvQueries,
    @Inject(InvService) private readonly inv: InvService,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'constraint'>,
  ) {}

  async close(
    actor: AuthenticatedUser,
    id: string,
    input: CloseRefillInput,
    photos: readonly Buffer[],
  ) {
    const session = await this.queries.findRefillSession(id);
    if (!session) throw new AppError('NOT_FOUND', 'inv.refillSessionNotFound');
    if (session.status !== 'STARTED')
      throw new AppError('REFILL_SESSION_NOT_OPEN', 'inv.refillSessionNotOpen');
    if (!photos.length) throw invalidField('photos', 'inv.refillPhotoRequired');
    const max = this.config.constraint('SHIPMENT_PHOTO_MAX_PER_KIND');
    if (photos.length > max) throw invalidField('photos', 'inv.refillPhotoLimit', { max });
    const urls: string[] = [];
    try {
      for (const data of photos) {
        const maxBytes = this.config.constraint('SHIPMENT_PHOTO_MAX_BYTES');
        if (data.length > maxBytes)
          throw new AppError('FILE_TOO_LARGE', 'inv.shipmentPhotoTooLarge', {
            maxMb: maxBytes / 1024 / 1024,
          });
        const image = await normalizeImage(
          data,
          this.config.constraint('SHIPMENT_PHOTO_MAX_EDGE_PX'),
          'inv.refillPhotoUnsupported',
        );
        // UUID riêng cho mỗi lần gửi: request thất bại không được xóa ảnh của request đã thành công.
        urls.push(
          await this.storage.put({
            key: `refill-completions/${id}/${randomUUID()}.webp`,
            body: image.body,
            contentType: 'image/webp',
            cacheControl: IMMUTABLE_CACHE_CONTROL,
          }),
        );
      }
      return await this.inv.closeRefillSession(actor, id, input, urls);
    } catch (error) {
      await Promise.all(
        urls.map(async (url) => {
          const key = this.storage.keyFromUrl(url);
          if (!key) return;
          try {
            await this.storage.delete(key);
          } catch {
            this.logger.warn(`Không xóa được ảnh nạp ${key}`);
          }
        }),
      );
      throw error;
    }
  }
}
