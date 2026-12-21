/**
 * Cửa vào HTTP của IOT (tag IOT, FR-IOT-04 ÷ 06). Bản tin thiết bị đi vào qua MQTT
 * (`iot.mqtt.ts`, spec/contracts/mqtt.md), không qua REST; ở đây chỉ có đường đọc và đẩy lại cấu hình.
 *
 *   Telemetry, sự kiện thiết bị — `machine.view` (Super Admin, Operations Staff, Inventory Staff).
 *   Đẩy lại cấu hình — `machine.operate` + xác thực lại (nhóm "đổi cấu hình máy", FR-AUTH-09).
 */

import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../../shared/audit/index.js';
import { invalidField, notFoundFor } from '../../shared/errors/index.js';
import { parseBody } from '../../shared/http/validation.js';
import {
  CurrentUser,
  InMachineScope,
  RequirePermissions,
  RequireReauth,
  type AuthenticatedUser,
} from '../auth/index.js';
import { MchService } from '../mch/index.js';
import { IotMqttGateway } from './iot.mqtt.js';
import { IotQueries, type TelemetryFilter } from './iot.queries.js';
import { IotService } from './iot.service.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import { buildMqttMonitor } from './iot.monitor.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { buildSlotReconciliation } from './slot-reconciliation.js';

const MACHINE_VIEW = 'machine.view';
const MACHINE_OPERATE = 'machine.operate';

const IdParam = z.object({ id: z.string().uuid() });

const Page = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
};

const ReadingsQuery = z.object({
  ...Page,
  slotId: z.string().uuid().optional(),
  readingType: z.string().trim().min(1).max(100).optional(),
});

const EventsQuery = z.object(Page);

function assertPeriod(filter: TelemetryFilter): void {
  if (filter.from && filter.to && filter.from >= filter.to) {
    throw invalidField('to', 'validation.periodEndBeforeStart');
  }
}

@Controller('machines')
export class IotController {
  constructor(
    @Inject(IotQueries) private readonly queries: IotQueries,
    @Inject(IotMqttGateway) private readonly gateway: IotMqttGateway,
    @Inject(MchService) private readonly machines: MchService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(IotService) private readonly iot: IotService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  @Get(':id/mqtt-monitor')
  @InMachineScope('machine')
  @RequirePermissions(MACHINE_VIEW)
  async mqttMonitor(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown) {
    const { id } = parseBody(IdParam, params);
    const machine = await this.queries.monitorMachine(id);
    if (!machine) throw notFoundFor(actor);
    return buildMqttMonitor(
      machine,
      this.gateway.diagnostics(machine.serial_number),
      this.config.constraint('HEARTBEAT_INTERVAL_SEC') *
        this.config.constraint('MACHINE_UNSTABLE_MISSED'),
      this.config.constraint('MACHINE_OFFLINE_SEC'),
    );
  }

  /** FR-IOT-16 (ADR-0062 mục 3): đối chiếu chai hệ thống ghi với công tắc bình máy báo, theo slot. */
  @Get(':id/slot-reconciliation')
  @InMachineScope('machine')
  @RequirePermissions(MACHINE_VIEW)
  async slotReconciliation(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown) {
    const { id } = parseBody(IdParam, params);
    const data = await this.queries.slotReconciliation(id);
    if (!data) throw notFoundFor(actor);
    return buildSlotReconciliation(data.rows, {
      online: data.online,
      now: this.clock.now(),
      maxAgeMs: this.config.constraint('MACHINE_OFFLINE_SEC') * 1000,
    });
  }

  /** FR-IOT-04, FR-IOT-14, FR-MNT-08 */
  @Get(':id/sensor-readings')
  @InMachineScope('machine')
  @RequirePermissions(MACHINE_VIEW)
  async sensorReadings(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: unknown,
    @Query() rawQuery: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    const query = parseBody(ReadingsQuery, rawQuery);
    assertPeriod(query);
    if (!(await this.queries.machineExists(id))) throw notFoundFor(actor);
    const { items, total } = await this.queries.sensorReadings(id, query);
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }

  /** FR-IOT-05, FR-MNT-08 */
  @Get(':id/device-events')
  @InMachineScope('machine')
  @RequirePermissions(MACHINE_VIEW)
  async deviceEvents(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: unknown,
    @Query() rawQuery: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    const query = parseBody(EventsQuery, rawQuery);
    assertPeriod(query);
    if (!(await this.queries.machineExists(id))) throw notFoundFor(actor);
    const { items, total } = await this.queries.deviceEvents(id, query);
    return { items, meta: { page: query.page, pageSize: query.pageSize, total } };
  }

  /** FR-IOT-06: tăng configurationVersion và publish ngay bản tin `config` (retain). */
  @Post(':id/config/push')
  @InMachineScope('machine')
  @HttpCode(202)
  @RequirePermissions(MACHINE_OPERATE)
  @RequireReauth()
  async pushConfig(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown) {
    const { id } = parseBody(IdParam, params);
    const version = await this.gateway.pushConfig(id);
    if (version === null) throw notFoundFor(actor);
    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'iot.config.pushed',
      targetType: 'machine',
      targetId: id,
      severity: 'WARNING',
      after: { configurationVersion: version },
    });
    return this.machines.getMachine(id);
  }

  @Get(':id/door-access')
  @InMachineScope('machine')
  @RequirePermissions(MACHINE_VIEW)
  async doorAccess(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown) {
    const { id } = parseBody(IdParam, params);
    const state = await this.iot.doorAccessState(id);
    if (!state) throw notFoundFor(actor);
    return state;
  }

  @Post(':id/door-access')
  @InMachineScope('machine')
  @HttpCode(202)
  @RequirePermissions(MACHINE_OPERATE)
  @RequireReauth()
  async allowDoor(
    @CurrentUser() actor: AuthenticatedUser,
    @Param() params: unknown,
    @Body() rawBody: unknown,
  ) {
    const { id } = parseBody(IdParam, params);
    const { seconds } = parseBody(
      z.object({ seconds: z.number().int().min(0).max(600) }).strict(),
      rawBody,
    );
    if (!(await this.iot.setDoorAccess(id, seconds))) throw notFoundFor(actor);
    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'iot.door_access.changed',
      targetType: 'machine',
      targetId: id,
      severity: 'WARNING',
      after: { seconds },
    });
    await this.gateway.pushConfig(id);
    return this.iot.doorAccessState(id);
  }
}
