import { normalizeImage } from '../../adapters/media/index.js';
import { AppError } from '../../shared/errors/index.js';

/** Kiểm tra cấu trúc ISO BMFF (MP4/MOV), không chỉ MIME hoặc chuỗi ftyp ở đầu tệp. */
export function videoContentType(data: Buffer): 'video/mp4' | 'video/quicktime' | null {
  let hasFtyp = false;
  let hasMedia = false;
  let hasVideoTrack = false;
  let quicktime = false;
  let boxCount = 0;
  const visit = (start: number, end: number, depth: number): boolean => {
    if (depth > 4) return false;
    let at = start;
    while (at < end) {
      if (end - at < 8 || ++boxCount > 10000) return false;
      let size = data.readUInt32BE(at);
      const kind = data.toString('ascii', at + 4, at + 8);
      let header = 8;
      if (size === 1) {
        if (end - at < 16) return false;
        const big = data.readBigUInt64BE(at + 8);
        if (big > BigInt(data.length)) return false;
        size = Number(big);
        header = 16;
      } else if (size === 0) size = end - at;
      if (size < header || size > end - at) return false;
      const body = at + header;
      if (depth === 0 && kind === 'ftyp' && size >= header + 8) {
        const brands = [data.toString('ascii', body, body + 4)];
        for (let b = body + 8; b + 4 <= at + size; b += 4)
          brands.push(data.toString('ascii', b, b + 4));
        hasFtyp = brands.some((brand) => /^(isom|iso[2-9]|mp4[12]|avc1|M4V |qt {2})$/.test(brand));
        quicktime = brands.includes('qt  ');
      }
      if (depth === 0 && kind === 'mdat' && size > header) hasMedia = true;
      if (
        depth === 3 &&
        kind === 'hdlr' &&
        size >= header + 12 &&
        data.toString('ascii', body + 8, body + 12) === 'vide'
      )
        hasVideoTrack = true;
      const container =
        (depth === 0 && kind === 'moov') ||
        (depth === 1 && kind === 'trak') ||
        (depth === 2 && kind === 'mdia');
      if (container && !visit(body, at + size, depth + 1)) return false;
      at += size;
    }
    return at === end;
  };
  return visit(0, data.length, 0) && hasFtyp && hasMedia && hasVideoTrack
    ? quicktime
      ? 'video/quicktime'
      : 'video/mp4'
    : null;
}

export async function prepareShipmentEvidence(
  data: Buffer,
  imageMaxBytes: number,
  maxEdge: number,
) {
  const contentType = videoContentType(data);
  if (contentType)
    return {
      body: data,
      contentType,
      mediaType: 'VIDEO' as const,
      extension: contentType === 'video/mp4' ? 'mp4' : 'mov',
    };
  if (data.length > imageMaxBytes)
    throw new AppError('FILE_TOO_LARGE', 'inv.shipmentPhotoTooLarge', {
      maxMb: Math.floor(imageMaxBytes / 1024 / 1024),
    });
  const image = await normalizeImage(data, maxEdge, 'inv.shipmentEvidenceUnsupported');
  return {
    body: image.body,
    contentType: 'image/webp' as const,
    mediaType: 'IMAGE' as const,
    extension: 'webp',
  };
}
