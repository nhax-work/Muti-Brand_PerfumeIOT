import sharp from 'sharp';

/** Ảnh PNG nhỏ thật để máy chủ chuẩn hóa được (sharp đọc được). */
export async function testImage(background = '#467050'): Promise<Buffer> {
  return sharp({ create: { width: 16, height: 16, channels: 3, background } })
    .png()
    .toBuffer();
}

/**
 * Thân multipart/form-data cho `app.inject`: trường chữ và tệp theo tên trường. Dùng cho các API nhận
 * ảnh kèm dữ liệu (ADR-0066: mở khóa slot bằng mã tem, tạo tài khoản kèm CCCD).
 */
export function multipartForm(
  fields: Record<string, string>,
  files: Record<string, { data: Buffer; contentType?: string; filename?: string }>,
): { headers: Record<string, string>; payload: Buffer } {
  const boundary = '----scentstation-test-boundary';
  const parts: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  for (const [name, file] of Object.entries(files)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${file.filename ?? `${name}.png`}"\r\nContent-Type: ${file.contentType ?? 'image/png'}\r\n\r\n`,
      ),
      file.data,
      Buffer.from('\r\n'),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat(parts),
  };
}
