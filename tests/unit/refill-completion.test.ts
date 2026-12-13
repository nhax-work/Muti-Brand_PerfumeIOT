import 'reflect-metadata';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaStorage } from '../../apps/api/src/adapters/media/index.js';
import { SPEC_CONSTRAINTS, type AppConfig } from '../../apps/api/src/shared/config/index.js';
import type { AuthenticatedUser } from '../../apps/api/src/modules/auth/index.js';
import type { InvQueries } from '../../apps/api/src/modules/inv/inv.queries.js';
import type { InvService } from '../../apps/api/src/modules/inv/inv.service.js';
import { RefillCompletionService } from '../../apps/api/src/modules/inv/refill-completion.service.js';

const actor = { userId: 'staff' } as AuthenticatedUser;
const input = { machineTestConfirmed: true, newBottleId: 'bottle', sealCode: 'ABCDE-12345' };
const find = vi.fn();
const close = vi.fn();
const put = vi.fn();
const remove = vi.fn();
let image: Buffer;
let service: RefillCompletionService;
beforeEach(async () => {
  vi.resetAllMocks();
  find.mockResolvedValue({ status: 'STARTED' });
  close.mockResolvedValue({ status: 'COMPLETED' });
  put.mockImplementation(async ({ key }: { key: string }) => `https://media.example.test/${key}`);
  image = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#708040' } })
    .png()
    .toBuffer();
  service = new RefillCompletionService(
    { findRefillSession: find } as unknown as InvQueries,
    { closeRefillSession: close } as unknown as InvService,
    {
      put,
      delete: remove,
      keyFromUrl: (url: string) => new URL(url).pathname.slice(1),
    } as unknown as MediaStorage,
    { constraint: (key: keyof typeof SPEC_CONSTRAINTS) => SPEC_CONSTRAINTS[key] } as Pick<
      AppConfig,
      'constraint'
    >,
  );
});
describe('ảnh hoàn tất nạp', () => {
  it('thiếu ảnh, quá số ảnh hoặc phiếu đã đóng đều không lưu ảnh', async () => {
    await expect(service.close(actor, 'refill', input, [])).rejects.toMatchObject({
      messageKey: 'inv.refillPhotoRequired',
    });
    await expect(
      service.close(actor, 'refill', input, [image, image, image, image]),
    ).rejects.toMatchObject({ messageKey: 'inv.refillPhotoLimit' });
    find.mockResolvedValue({ status: 'COMPLETED' });
    await expect(service.close(actor, 'refill', input, [image])).rejects.toMatchObject({
      code: 'REFILL_SESSION_NOT_OPEN',
    });
    expect(put).not.toHaveBeenCalled();
  });
  it('từ chối nội dung giả và ảnh quá 5 MB', async () => {
    await expect(
      service.close(actor, 'refill', input, [Buffer.from('not an image')]),
    ).rejects.toMatchObject({ messageKey: 'inv.refillPhotoUnsupported' });
    await expect(
      service.close(actor, 'refill', input, [Buffer.alloc(5242881)]),
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    expect(close).not.toHaveBeenCalled();
  });
  it('chuẩn hóa WebP, chuyển URL do server tạo vào transaction đóng phiếu', async () => {
    await service.close(actor, 'refill', input, [image]);
    const stored = put.mock.calls[0]![0];
    expect(stored.contentType).toBe('image/webp');
    expect((await sharp(stored.body).metadata()).format).toBe('webp');
    expect(close).toHaveBeenCalledWith(actor, 'refill', input, [
      `https://media.example.test/${stored.key}`,
    ]);
    expect(remove).not.toHaveBeenCalled();
  });
  it('lỗi kiểm tem hoặc transaction thì dọn ảnh vừa ghi', async () => {
    close.mockRejectedValue(new Error('seal mismatch'));
    await expect(service.close(actor, 'refill', input, [image])).rejects.toThrow('seal mismatch');
    expect(remove).toHaveBeenCalledWith(put.mock.calls[0]![0].key);
  });
  it('lỗi ảnh thứ hai thì dọn ảnh đầu và không đóng phiếu', async () => {
    await expect(
      service.close(actor, 'refill', input, [image, Buffer.from('invalid')]),
    ).rejects.toMatchObject({ messageKey: 'inv.refillPhotoUnsupported' });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
  });
});
