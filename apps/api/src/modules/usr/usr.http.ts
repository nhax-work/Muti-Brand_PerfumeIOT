/**
 * Cửa vào HTTP của module USR. Mọi endpoint đòi quyền `user.manage` — seed chỉ cấp cho Platform
 * Super Admin (FR-USR-05). Đường dẫn và dữ liệu theo spec/contracts/openapi.yaml, nhóm tag USR.
 */

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { SPEC_CONSTRAINTS } from '../../shared/config/constraints.generated.js';
import { readNamedFileForm } from '../../shared/http/multipart.js';
import { parseBody } from '../../shared/http/validation.js';
import { ROLE_CODES } from '../../shared/roles.js';
import { CurrentUser, Public, RequirePermissions, type AuthenticatedUser } from '../auth/index.js';
import { StaffIdentityService, type IdentityInput } from './identity.service.js';
import { UsrService } from './usr.service.js';

const USER_MANAGE = 'user.manage';

/** openapi.yaml: UserCreate. */
const CreateBody = z.object({
  email: z.string().trim().toLowerCase().email(),
  fullName: z.string().trim().min(1).max(200),
  role: z.enum(ROLE_CODES),
  brandId: z.string().uuid().optional(),
});

/** openapi.yaml: components.parameters page/pageSize (tối đa 200). */
const ListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  brandId: z.string().uuid().optional(),
  role: z.enum(ROLE_CODES).optional(),
});

const IdParam = z.string().uuid();

/**
 * Trường chữ của form CCCD (FR-USR-08, ADR-0066 mục 7); ảnh ở hai trường tệp `front`, `back`.
 * `consent` là "true" khi Super Admin xác nhận nhân viên đã đồng ý.
 */
const IdentityFields = z.object({
  idNumber: z.string().trim().min(1).max(20),
  idFullName: z.string().trim().min(1).max(200),
  consent: z.enum(['true', 'false']).transform((v) => v === 'true'),
});
const IDENTITY_FORM_FIELDS = ['idNumber', 'idFullName', 'consent'] as const;
const IdentityFileParams = z.object({
  userId: z.string().uuid(),
  side: z.enum(['front', 'back']),
});
const SignedFileQuery = z.object({
  exp: z.coerce.number().int(),
  sig: z.string().min(1).max(200),
});

async function readIdentityForm(
  request: FastifyRequest,
  extraFields: number,
): Promise<{ fields: Record<string, string>; identity: IdentityInput }> {
  const { fields, files } = await readNamedFileForm(request, {
    fileFields: ['front', 'back'],
    maxBytes: SPEC_CONSTRAINTS.STAFF_IDENTITY_IMAGE_MAX_BYTES,
    maxFields: IDENTITY_FORM_FIELDS.length + extraFields,
    messages: { required: 'usr.identityImagesRequired', tooLarge: 'usr.identityImageTooLarge' },
  });
  const parsed = parseBody(IdentityFields, fields);
  return {
    fields,
    identity: {
      idNumber: parsed.idNumber,
      fullName: parsed.idFullName,
      consent: parsed.consent,
      front: files.front,
      back: files.back,
    },
  };
}

@Controller('users')
@RequirePermissions(USER_MANAGE)
export class UsrController {
  constructor(@Inject(UsrService) private readonly users: UsrService) {}

  /** FR-USR-05 */
  @Get()
  async list(@Query() query: unknown) {
    const filter = parseBody(ListQuery, query);
    const { items, total } = await this.users.list(filter);
    return { items, meta: { page: filter.page, pageSize: filter.pageSize, total } };
  }

  /**
   * FR-USR-01, FR-USR-02, FR-AUTH-05. Operations Staff và Inventory Staff gửi multipart kèm CCCD (FR-USR-08,
   * ADR-0066 mục 7); vai trò khác gửi JSON như trước.
   */
  @Post()
  @HttpCode(201)
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    if (request.isMultipart()) {
      const { fields, identity } = await readIdentityForm(request, 4);
      return this.users.create(actor, parseBody(CreateBody, fields), identity);
    }
    return this.users.create(actor, parseBody(CreateBody, body));
  }

  /** FR-USR-08: số, họ tên và hai đường dẫn ảnh có hạn. Mỗi lần xem ghi AuditLog. */
  @Get(':id/identity')
  identity(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.users.viewIdentity(actor, parseBody(IdParam, id));
  }

  /** FR-USR-08: bổ sung hoặc thay CCCD. Multipart như lúc tạo. */
  @Put(':id/identity')
  async putIdentity(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Req() request: FastifyRequest,
  ) {
    const validatedId = parseBody(IdParam, id);
    const { identity } = await readIdentityForm(request, 0);
    return this.users.putIdentity(actor, validatedId, identity);
  }

  @Get(':id')
  get(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.users.get(actor, parseBody(IdParam, id));
  }

  /** FR-USR-03, FR-AUTH-10, FR-AUTH-11 */
  @Post(':id/disable')
  @HttpCode(204)
  async disable(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    await this.users.disable(actor, parseBody(IdParam, id));
  }

  /** FR-USR-04, ADR-0004 */
  @Post(':id/reset-password')
  @HttpCode(200)
  resetPassword(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.users.resetPassword(actor, parseBody(IdParam, id));
  }
}

/** Ảnh CCCD (ADR-0066 mục 7). Thẻ <img> không gửi được Bearer token — quyền nằm ở chữ ký có hạn. */
@Controller('identity-files')
@Public()
export class IdentityFilesController {
  constructor(@Inject(StaffIdentityService) private readonly identity: StaffIdentityService) {}

  @Get(':userId/:side')
  async file(@Param() params: unknown, @Query() query: unknown, @Res() reply: FastifyReply) {
    const { userId, side } = parseBody(IdentityFileParams, params);
    const { exp, sig } = parseBody(SignedFileQuery, query);
    const file = await this.identity.openFile(userId, side, exp, sig);
    return reply
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Type', file.contentType)
      .header('Content-Length', file.body.length)
      .send(file.body);
  }
}
