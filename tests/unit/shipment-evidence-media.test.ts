import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  prepareShipmentEvidence,
  videoContentType,
} from '../../apps/api/src/modules/inv/shipment-evidence-media.js';
import { bmffVideo } from '../helpers/bmff.js';

/** Container tối thiểu để kiểm parser; không dùng làm clip có thể phát. */
describe('Bằng chứng đối soát: kiểm nội dung tệp', () => {
  it('nhận MP4/MOV có track video, từ chối chỉ track audio và tệp hỏng', () => {
    expect(videoContentType(bmffVideo())).toBe('video/mp4');
    expect(videoContentType(bmffVideo('qt  '))).toBe('video/quicktime');
    expect(videoContentType(bmffVideo('isom', 'soun'))).toBeNull();
    expect(videoContentType(Buffer.from('ftypisom<script>alert(1)</script>'))).toBeNull();
    expect(videoContentType(bmffVideo().subarray(0, -1))).toBeNull();
  });
  it('chuẩn hóa ảnh và giới hạn ảnh riêng với giới hạn video', async () => {
    const png = await sharp({ create: { width: 20, height: 10, channels: 3, background: 'red' } })
      .png()
      .toBuffer();
    const media = await prepareShipmentEvidence(png, 10000, 1600);
    expect(media).toMatchObject({ mediaType: 'IMAGE', contentType: 'image/webp' });
    expect((await sharp(media.body).metadata()).format).toBe('webp');
    await expect(prepareShipmentEvidence(png, 1, 1600)).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
    });
    await expect(
      prepareShipmentEvidence(Buffer.from('<html>not an image</html>'), 10000, 1600),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE' });
  });
});
