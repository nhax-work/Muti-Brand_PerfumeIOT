/**
 * Đọc tệp ảnh từ multipart/form-data cho các endpoint upload (ADR-0020, ADR-0022).
 */

import type { MessageKey } from '@scentstation/i18n';
import type { FastifyRequest } from 'fastify';
import { AppError, invalidField } from '../errors/index.js';

export interface UploadMessages {
  /** Không phải multipart, hoặc không có đúng một trường `file`. */
  readonly required: MessageKey;
  /** Tệp vượt `maxBytes`; nhận tham số `{maxMb}`. */
  readonly tooLarge: MessageKey;
}

/**
 * Đọc đúng một tệp `file` vào bộ nhớ, dừng ngay khi vượt `maxBytes` — không bao giờ giữ một tệp quá
 * cỡ trong RAM.
 */
export async function readImageFile(
  request: FastifyRequest,
  maxBytes: number,
  messages: UploadMessages,
): Promise<Buffer> {
  if (!request.isMultipart()) throw invalidField('file', messages.required);
  let part;
  try {
    part = await request.file({ limits: { fileSize: maxBytes, files: 1 } });
  } catch {
    throw invalidField('file', messages.required);
  }
  if (!part || part.fieldname !== 'file') throw invalidField('file', messages.required);
  try {
    // toBuffer() ném lỗi FST_REQ_FILE_TOO_LARGE khi vượt giới hạn fileSize.
    return await part.toBuffer();
  } catch (err) {
    if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
      throw new AppError('FILE_TOO_LARGE', messages.tooLarge, {
        maxMb: Math.floor(maxBytes / (1024 * 1024)),
      });
    }
    throw err;
  }
}

/** Số trường chữ tối đa của một form `readImageForm`. */
const MAX_FORM_FIELDS = 4;

export interface FormMessages extends UploadMessages {
  /** Quá `maxFiles` tệp; nhận tham số `{max}`. */
  readonly tooMany: MessageKey;
}

/**
 * Đọc một form multipart gồm các trường chữ và tối đa `maxFiles` tệp ở trường `fileField`, theo thứ tự
 * bất kỳ. Mỗi tệp dừng ngay khi vượt `maxBytes`. Tệp ở trường khác bị từ chối.
 */
export async function readImageForm(
  request: FastifyRequest,
  options: {
    readonly fileField: string;
    readonly maxFiles: number;
    readonly maxBytes: number;
    readonly messages: FormMessages;
  },
): Promise<{ fields: Record<string, string>; files: Buffer[] }> {
  const { fileField, maxFiles, maxBytes, messages } = options;
  if (!request.isMultipart()) throw invalidField(fileField, messages.required);
  const fields: Record<string, string> = {};
  const files: Buffer[] = [];
  try {
    // Plugin đăng ký giới hạn chung một tệp, không trường chữ (register-media-routes.ts) — form này
    // nới ra: vài trường chữ và tối đa maxFiles + 1 tệp (tệp dư để báo lỗi rõ thay vì cắt ngầm).
    for await (const part of request.parts({
      limits: {
        fileSize: maxBytes,
        files: maxFiles + 1,
        fields: MAX_FORM_FIELDS,
        parts: maxFiles + 1 + MAX_FORM_FIELDS,
      },
    })) {
      if (part.type === 'field') {
        fields[part.fieldname] = String(part.value);
        continue;
      }
      if (part.fieldname !== fileField) throw invalidField(fileField, messages.required);
      if (files.length >= maxFiles) {
        throw invalidField(fileField, messages.tooMany, { max: maxFiles });
      }
      files.push(await part.toBuffer());
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
      throw new AppError('FILE_TOO_LARGE', messages.tooLarge, {
        maxMb: Math.floor(maxBytes / (1024 * 1024)),
      });
    }
    if ((err as { code?: string }).code === 'FST_FILES_LIMIT') {
      throw invalidField(fileField, messages.tooMany, { max: maxFiles });
    }
    throw invalidField(fileField, messages.required);
  }
  return { fields, files };
}

/**
 * Đọc form multipart có các trường chữ và mỗi trường tệp trong `fileFields` đúng một tệp (ảnh CCCD mặt
 * trước, mặt sau…). Tệp ở trường khác, hay hai tệp cùng trường, bị từ chối. Thiếu tệp nào thì báo theo
 * tên trường đó.
 */
export async function readNamedFileForm<F extends string>(
  request: FastifyRequest,
  options: {
    readonly fileFields: readonly F[];
    readonly maxBytes: number;
    readonly maxFields: number;
    readonly messages: UploadMessages;
  },
): Promise<{ fields: Record<string, string>; files: Record<F, Buffer> }> {
  const { fileFields, maxBytes, maxFields, messages } = options;
  const first = fileFields[0]!;
  if (!request.isMultipart()) throw invalidField(first, messages.required);
  const fields: Record<string, string> = {};
  const files: Partial<Record<F, Buffer>> = {};
  try {
    for await (const part of request.parts({
      limits: {
        fileSize: maxBytes,
        files: fileFields.length,
        fields: maxFields,
        parts: fileFields.length + maxFields,
      },
    })) {
      if (part.type === 'field') {
        fields[part.fieldname] = String(part.value);
        continue;
      }
      const name = part.fieldname as F;
      if (!fileFields.includes(name) || files[name])
        throw invalidField(part.fieldname, messages.required);
      files[name] = await part.toBuffer();
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
      throw new AppError('FILE_TOO_LARGE', messages.tooLarge, {
        maxMb: Math.floor(maxBytes / (1024 * 1024)),
      });
    }
    throw invalidField(first, messages.required);
  }
  for (const name of fileFields) {
    if (!files[name]) throw invalidField(name, messages.required);
  }
  return { fields, files: files as Record<F, Buffer> };
}
