import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import sharp from 'sharp';

export async function imageEvidence() {
  return sharp({ create: { width: 24, height: 24, channels: 3, background: '#b03030' } })
    .png()
    .toBuffer();
}

export function uploadShipmentEvidence(
  app: NestFastifyApplication,
  token: string,
  id: string,
  data: Buffer,
  contentType = 'image/png',
) {
  const boundary = '----shipment-evidence-test-boundary';
  return app.inject({
    method: 'POST',
    url: `/api/v1/shipment-declarations/${id}/discrepancy-evidence`,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="evidence.bin"\r\nContent-Type: ${contentType}\r\n\r\n`,
      ),
      data,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
}
