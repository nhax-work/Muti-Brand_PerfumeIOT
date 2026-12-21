/**
 * Cửa vào HTTP của module MCH (Machine, Slot, Location).
 * Tuân thủ đường dẫn và schemas trong spec/contracts/openapi.yaml.
 */

import {
  Body,
  Controller,
  Delete,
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
import type { BrandScope, MachineScope } from '../../shared/scoping/index.js';
import {
  CurrentBrandScope,
  CurrentMachineScope,
  CurrentUser,
  InMachineScope,
  Public,
  RequirePermissions,
  RequireReauth,
  type AuthenticatedUser,
} from '../auth/index.js';
import { BottleCheckService } from './bottle-check.service.js';
import { MachineModeService } from './machine-mode.service.js';
import { MachineStaffService } from './machine-staff.service.js';
import { MchService } from './mch.service.js';
import { SalesStopsService } from './sales-stops.service.js';

const MACHINE_MANAGE = 'machine.manage';
const MACHINE_VIEW = 'machine.view';
const MACHINE_OPERATE = 'machine.operate';
const RENTAL_REQUEST = 'rental.request';

const IdParam = z.string().uuid();

const PageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
});

// =============================================================================
// 1. LOCATIONS CONTROLLER
// =============================================================================

/** Tọa độ phải có đủ cả hai hoặc không có cái nào; `null` là xóa tọa độ (FR-MCH-03, FR-SLT-62). */
const coordinates = {
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
};
const hasBothOrNone = (v: { latitude?: number | null; longitude?: number | null }) =>
  v.latitude === undefined || v.latitude === null
    ? v.latitude === v.longitude
    : typeof v.longitude === 'number';
const COORDINATES_TOGETHER = { path: ['longitude'], message: 'mch.coordinatesTogether' };

const LocationCreateBody = z
  .object({
    code: z.string().min(1).max(50),
    name: z.string().min(1).max(200),
    address: z.string().optional(),
    timezone: z.string().default('Asia/Ho_Chi_Minh'),
    ...coordinates,
  })
  .refine(hasBothOrNone, COORDINATES_TOGETHER);

const LocationUpdateBody = z
  .object({
    name: z.string().min(1).max(200).optional(),
    address: z.string().optional(),
    timezone: z.string().optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
    ...coordinates,
  })
  .refine(hasBothOrNone, COORDINATES_TOGETHER);

const LocationListQuery = PageQuery.extend({
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

@Controller('locations')
@RequirePermissions(MACHINE_MANAGE)
export class LocationsController {
  constructor(@Inject(MchService) private readonly mch: MchService) {}

  /** FR-MCH-03: Danh sách địa điểm */
  @Get()
  @RequirePermissions(MACHINE_VIEW)
  async list(@CurrentMachineScope() scope: MachineScope, @Query() query: unknown) {
    const filter = parseBody(LocationListQuery, query);
    const { items, total } = await this.mch.listLocations({ ...filter, scope });
    return { items, meta: { page: filter.page, pageSize: filter.pageSize, total } };
  }

  /** FR-MCH-03: Tạo địa điểm mới */
  @Post()
  @HttpCode(201)
  create(@Body() body: unknown) {
    const input = parseBody(LocationCreateBody, body);
    return this.mch.createLocation(input);
  }

  /** Chi tiết địa điểm */
  @Get(':id')
  @RequirePermissions(MACHINE_VIEW)
  @InMachineScope('location')
  get(@Param('id') id: string) {
    return this.mch.getLocation(parseBody(IdParam, id));
  }

  /** Cập nhật địa điểm */
  @Put(':id')
  update(@Param('id') id: string, @Body() body: unknown) {
    const validatedId = parseBody(IdParam, id);
    const input = parseBody(LocationUpdateBody, body);
    return this.mch.updateLocation(validatedId, input);
  }

  /** Xóa mềm địa điểm */
  @Delete(':id')
  softDelete(@Param('id') id: string) {
    const validatedId = parseBody(IdParam, id);
    return this.mch.softDeleteLocation(validatedId);
  }
}

// =============================================================================
// 2. MACHINES CONTROLLER
// =============================================================================

const MachineCreateBody = z.object({
  locationId: z.string().uuid(),
  serialNumber: z.string().min(1).max(100),
  displayName: z.string().min(1).max(200),
  slotCount: z.coerce.number().int().min(1).default(5),
});

const MachineUpdateBody = z.object({
  displayName: z.string().min(1).max(200).optional(),
  locationId: z.string().uuid().optional(),
});

/** openapi `CameraLabelUpdate` (ADR-0032). */
const CameraLabelBody = z.object({ cameraLabel: z.string().max(100).nullable() });

/** openapi `MachineStaffUpdate` (FR-MCH-22, ADR-0066 mục 1). */
const MachineStaffBody = z
  .object({
    operationsStaffId: z.string().uuid().nullable().optional(),
    inventoryStaffId: z.string().uuid().nullable().optional(),
  })
  .strict();

/**
 * openapi `PeriodicMaintenanceUpdate` (FR-MNT-18). `staffId` là tên cũ của người vận hành phụ trách máy
 * (ADR-0066 mục 1): gửi kèm thì đi đúng đường của `PUT /machines/{id}/staff`.
 */
const PeriodicMaintenanceBody = z
  .object({
    staffId: z.string().uuid().nullable().optional(),
    intervalDays: z.number().int().min(1).max(365),
    nextDueAt: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict();

const MachineModeBody = z.object({
  operatingMode: z.enum(['NORMAL', 'DRAINING', 'MAINTENANCE', 'DISABLED']),
  reason: z.string().optional(),
  force: z.boolean().optional(),
});

const MachineListQuery = PageQuery.extend({
  locationId: z.string().uuid().optional(),
  status: z.enum(['ONLINE', 'UNSTABLE', 'OFFLINE']).optional(),
  operatingMode: z.enum(['NORMAL', 'DRAINING', 'MAINTENANCE', 'DISABLED', 'TEST']).optional(),
});

@Controller('machines')
@RequirePermissions(MACHINE_MANAGE)
export class MachinesController {
  constructor(
    @Inject(MchService) private readonly mch: MchService,
    @Inject(MachineModeService) private readonly machineMode: MachineModeService,
    @Inject(MachineStaffService) private readonly machineStaff: MachineStaffService,
    @Inject(BottleCheckService) private readonly bottleCheck: BottleCheckService,
  ) {}

  /** FR-MCH-08..10: Danh sách máy */
  @Get()
  @RequirePermissions(MACHINE_VIEW)
  async list(@CurrentMachineScope() scope: MachineScope, @Query() query: unknown) {
    const filter = parseBody(MachineListQuery, query);
    const { items, total } = await this.mch.listMachines({ ...filter, scope });
    return { items, meta: { page: filter.page, pageSize: filter.pageSize, total } };
  }

  /** FR-MCH-01, FR-MCH-04, FR-MCH-05: Đăng ký máy mới kèm slots */
  @Post()
  @HttpCode(201)
  create(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    const input = parseBody(MachineCreateBody, body);
    return this.mch.createMachine(actor, input);
  }

  /** FR-MCH-08..10: Chi tiết máy */
  @Get(':id')
  @RequirePermissions(MACHINE_VIEW)
  @InMachineScope('machine')
  get(@Param('id') id: string) {
    return this.mch.getMachine(parseBody(IdParam, id));
  }

  /** Cập nhật thông tin máy */
  @Put(':id')
  update(@Param('id') id: string, @Body() body: unknown) {
    const validatedId = parseBody(IdParam, id);
    const input = parseBody(MachineUpdateBody, body);
    return this.mch.updateMachine(validatedId, input);
  }

  /** FR-MCH-20 (ADR-0032): nhãn camera an ninh — Super Admin (machine.manage ở mức lớp). */
  @Put(':id/camera-label')
  setCameraLabel(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const validatedId = parseBody(IdParam, id);
    const { cameraLabel } = parseBody(CameraLabelBody, body);
    return this.mch.setCameraLabel(actor, validatedId, cameraLabel);
  }

  /** FR-MNT-18: lịch kiểm tra định kỳ — Super Admin (machine.manage ở mức lớp). */
  @Put(':id/periodic-maintenance')
  async setPeriodicMaintenance(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const validatedId = parseBody(IdParam, id);
    const { staffId, ...input } = parseBody(PeriodicMaintenanceBody, body);
    if (staffId !== undefined) {
      await this.machineStaff.setStaff(actor, validatedId, { operationsStaffId: staffId });
    }
    return this.mch.setPeriodicMaintenance(actor, validatedId, input);
  }

  /** FR-MCH-22 (ADR-0066 mục 1): nhân viên vận hành và nhân viên kho phụ trách máy — Super Admin. */
  @Put(':id/staff')
  async setStaff(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const validatedId = parseBody(IdParam, id);
    await this.machineStaff.setStaff(actor, validatedId, parseBody(MachineStaffBody, body));
    return this.mch.getMachine(validatedId);
  }

  /** FR-MCH-23 (ADR-0066 mục 3): nhật ký chai của máy, mới nhất trước. */
  @Get(':id/bottle-events')
  @RequirePermissions(MACHINE_OPERATE)
  @InMachineScope('machine')
  async bottleEvents(@Param('id') id: string, @Query() query: unknown) {
    const validatedId = parseBody(IdParam, id);
    const filter = parseBody(BottleEventListQuery, query);
    const { items, total } = await this.bottleCheck.listForMachine(validatedId, filter);
    return { items, meta: { page: filter.page, pageSize: filter.pageSize, total } };
  }

  /** FR-MCH-11, FR-MNT-05, FR-MNT-17: Đổi chế độ hoạt động máy. Thao tác nhạy cảm (FR-AUTH-09). */
  @Put(':id/mode')
  @RequirePermissions(MACHINE_OPERATE)
  @InMachineScope('machine')
  @RequireReauth()
  setMode(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    const validatedId = parseBody(IdParam, id);
    const input = parseBody(MachineModeBody, body);
    return this.machineMode.setMode(actor, validatedId, input);
  }

  /** Xóa mềm máy (chuyển sang DISABLED) */
  @Delete(':id')
  softDelete(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    const validatedId = parseBody(IdParam, id);
    return this.machineMode.softDelete(actor, validatedId);
  }

  /** FR-MCH-15..17: Danh sách slots của máy */
  @Get(':id/slots')
  @RequirePermissions(MACHINE_VIEW)
  @InMachineScope('machine')
  listSlots(@Param('id') id: string) {
    return this.mch.listSlotsByMachine(parseBody(IdParam, id));
  }

  /** FR-MCH-13: Lịch sử chuyển trạng thái kết nối và chế độ hoạt động của máy. */
  @Get(':id/status-history')
  @RequirePermissions(MACHINE_VIEW)
  @InMachineScope('machine')
  async listStatusHistory(@Param('id') id: string, @Query() query: unknown) {
    const validatedId = parseBody(IdParam, id);
    const filter = parseBody(PageQuery, query);
    const { items, total } = await this.mch.listStatusHistory(validatedId, filter);
    return { items, meta: { page: filter.page, pageSize: filter.pageSize, total } };
  }

  /** FR-MCH-02: Metadata credential MQTT. Không bao giờ trả bí mật gốc (NFR-SEC-05). */
  @Get(':id/credentials')
  getCredential(@Param('id') id: string) {
    return this.mch.getDeviceCredential(parseBody(IdParam, id));
  }

  /**
   * FR-MCH-02, NFR-SEC-07: Cấp lại credential MQTT. Thao tác nhạy cảm (FR-AUTH-09) — xoay khóa
   * làm thiết bị đang chạy mất kết nối.
   */
  @Post(':id/credentials')
  @HttpCode(201)
  @RequireReauth()
  issueCredential(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.mch.issueDeviceCredential(actor, parseBody(IdParam, id));
  }

  /** FR-AUTH-11, FR-IOT-08: Thu hồi quyền truy cập của thiết bị. Thao tác nhạy cảm (FR-AUTH-09). */
  @Post(':id/credentials/revoke')
  @HttpCode(204)
  @RequireReauth()
  revokeCredential(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.mch.revokeDeviceCredential(actor, parseBody(IdParam, id));
  }
}

// =============================================================================
// 3. SLOTS CONTROLLER
// =============================================================================

const SlotConfigBody = z.object({
  calibratedDosageMl: z.number().positive().optional(),
  actuatorRunMs: z
    .number()
    .int()
    .positive()
    .lt(SPEC_CONSTRAINTS.ACTUATOR_MAX_MS)
    .nullable()
    .optional(),
  lowStockThresholdMl: z.number().nonnegative().optional(),
});

const SlotEnabledBody = z.object({
  enabled: z.boolean(),
  reason: z.string().optional(),
});

/** Trường chữ của form mở khóa (ADR-0066 mục 4); ảnh tem đi ở trường tệp `photo`. */
const SlotBottleCheckBody = z.object({
  sealCode: z.string().trim().min(1).max(32),
  note: z.string().max(1000).optional(),
});

const BottleEventListQuery = PageQuery.extend({ slotId: z.string().uuid().optional() });
const SignedFileQuery = z.object({
  exp: z.coerce.number().int(),
  sig: z.string().min(1).max(200),
});

const AvailableSlotQuery = PageQuery.extend({
  machineId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
});

/**
 * Slot trống cho Brand Admin chọn thuê (FR-SLT-19, tag SLT trong openapi.yaml). Tách khỏi
 * SlotsController vì dùng quyền khác; nên chuyển sang module SLT khi module đó được viết.
 * Phải đăng ký TRƯỚC SlotsController để `/slots/available` không bị khớp vào `/slots/:id`.
 */
@Controller('slots')
@RequirePermissions(RENTAL_REQUEST)
export class AvailableSlotsController {
  constructor(@Inject(MchService) private readonly mch: MchService) {}

  @Get('available')
  async list(@Query() query: unknown) {
    const filter = parseBody(AvailableSlotQuery, query);
    const { items, total } = await this.mch.listAvailableSlots(filter);
    return { items, meta: { page: filter.page, pageSize: filter.pageSize, total } };
  }
}

@Controller('slots')
@RequirePermissions(MACHINE_MANAGE)
export class SlotsController {
  constructor(
    @Inject(MchService) private readonly mch: MchService,
    @Inject(BottleCheckService) private readonly bottleCheck: BottleCheckService,
  ) {}

  /** Chi tiết một slot */
  @Get(':id')
  @RequirePermissions(MACHINE_VIEW)
  @InMachineScope('slot')
  get(@Param('id') id: string) {
    return this.mch.getSlot(parseBody(IdParam, id));
  }

  /** FR-MCH-06: Hiệu chuẩn liều lượng và ngưỡng cảnh báo slot. Thao tác nhạy cảm (FR-AUTH-09). */
  @Put(':id/config')
  @RequireReauth()
  updateConfig(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const validatedId = parseBody(IdParam, id);
    const input = parseBody(SlotConfigBody, body);
    return this.mch.updateSlotConfig(actor, validatedId, input);
  }

  /** FR-MCH-12: Bật / tắt slot từ xa */
  @Put(':id/enabled')
  @RequirePermissions(MACHINE_OPERATE)
  @InMachineScope('slot')
  setEnabled(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const validatedId = parseBody(IdParam, id);
    const { enabled, reason } = parseBody(SlotEnabledBody, body);
    return this.mch.setSlotEnabled(actor, validatedId, enabled, reason);
  }

  /**
   * FR-MCH-21 (ADR-0062 mục 1, ADR-0066 mục 4): nhập lại mã tem của chai đang lắp, kèm ảnh tem, để mở khóa
   * slot bị rút bình. Multipart: `sealCode`, `note`, tệp `photo`.
   */
  @Post(':id/bottle-check')
  @HttpCode(200)
  @RequirePermissions(MACHINE_OPERATE)
  @InMachineScope('slot')
  async confirmBottle(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Req() request: FastifyRequest,
  ) {
    const validatedId = parseBody(IdParam, id);
    const { fields, files } = await readNamedFileForm(request, {
      fileFields: ['photo'],
      maxBytes: SPEC_CONSTRAINTS.BOTTLE_EVENT_PHOTO_MAX_BYTES,
      maxFields: 2,
      messages: {
        required: 'mch.bottleCheckPhotoRequired',
        tooLarge: 'mch.bottleCheckPhotoTooLarge',
      },
    });
    const { sealCode, note } = parseBody(SlotBottleCheckBody, fields);
    return this.bottleCheck.confirm(actor, validatedId, { sealCode, note, photo: files.photo });
  }

  /** Xóa mềm slot (chuyển sang DISABLED) */
  @Delete(':id')
  softDelete(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    const validatedId = parseBody(IdParam, id);
    return this.mch.softDeleteSlot(actor, validatedId);
  }
}

/**
 * ADR-0028: máy đang dừng bán — banner đầu trang. Mọi tài khoản đăng nhập gọi được; phạm vi thương
 * hiệu lọc ở truy vấn (BR-012).
 */
@Controller('machine-sales-stops')
export class MachineSalesStopsController {
  constructor(@Inject(SalesStopsService) private readonly salesStops: SalesStopsService) {}

  @Get()
  async list(
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
  ) {
    return { items: await this.salesStops.list(scope, machineScope) };
  }
}

/** FR-MCH-23 (ADR-0066 mục 6): lịch sử chai của một hóa đơn — Brand Admin của hóa đơn, hoặc nhân sự nền tảng. */
@Controller('slot-rentals')
export class RentalBottleEventsController {
  constructor(@Inject(BottleCheckService) private readonly bottleCheck: BottleCheckService) {}

  @Get(':id/bottle-events')
  @InMachineScope('slotRental')
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param('id') id: string,
    @Query() query: unknown,
  ) {
    const validatedId = parseBody(IdParam, id);
    const filter = parseBody(PageQuery, query);
    const { items, total } = await this.bottleCheck.listForRental(
      actor,
      scope,
      validatedId,
      filter,
    );
    return { items, meta: { page: filter.page, pageSize: filter.pageSize, total } };
  }
}

/** Ảnh tem lúc mở khóa slot (ADR-0066 mục 4). Thẻ <img> không gửi được Bearer token — quyền nằm ở chữ ký. */
@Controller('bottle-event-photos')
@Public()
export class BottleEventPhotosController {
  constructor(@Inject(BottleCheckService) private readonly bottleCheck: BottleCheckService) {}

  @Get(':id')
  async photo(@Param('id') id: string, @Query() query: unknown, @Res() reply: FastifyReply) {
    const validatedId = parseBody(IdParam, id);
    const { exp, sig } = parseBody(SignedFileQuery, query);
    const file = await this.bottleCheck.openPhoto(validatedId, exp, sig);
    return reply
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Type', file.contentType)
      .header('Content-Length', file.body.length)
      .send(file.body);
  }
}
