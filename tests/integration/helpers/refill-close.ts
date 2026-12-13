import sharp from 'sharp';

/** Gửi đúng hợp đồng multipart hoàn tất nạp, kèm ảnh fixture thật (ADR-0056). */
export async function refillCloseForm(
  opts: { payload?: Record<string, unknown>; headers?: Record<string, string> },
  photos?: readonly Buffer[],
) {
  const boundary = '----refill-completion-test';
  const files = photos ?? [
    await sharp({ create: { width: 12, height: 12, channels: 3, background: '#467050' } })
      .png()
      .toBuffer(),
  ];
  return {
    headers: { ...opts.headers, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="payload"\r\n\r\n${JSON.stringify(opts.payload ?? {})}\r\n`,
      ),
      ...files.flatMap((file, i) => [
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="photos"; filename="refill-${i}.png"\r\nContent-Type: image/png\r\n\r\n`,
        ),
        file,
        Buffer.from('\r\n'),
      ]),
      Buffer.from(`--${boundary}--\r\n`),
    ]),
  };
}
