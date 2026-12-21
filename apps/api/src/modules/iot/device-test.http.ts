import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../shared/http/validation.js';
import { SERVICE_TEST_ACTIONS } from '../../shared/device/service-test-policy.js';
import {
  CurrentUser,
  InMachineScope,
  RequirePermissions,
  RequireReauth,
  type AuthenticatedUser,
} from '../auth/index.js';
import { DeviceTestService } from './device-test.service.js';
import { DeviceTestMqttGateway } from './device-test.mqtt.js';

const Params = z.object({ id: z.string().uuid(), sessionId: z.string().uuid().optional() });
const SessionParams = Params.extend({ sessionId: z.string().uuid() });
const OpenBody = z
  .object({
    contextKind: z.enum(['MACHINE', 'REFILL', 'MAINTENANCE']).default('MACHINE'),
    contextId: z.string().uuid().optional(),
    reason: z.string().trim().max(255).optional(),
  })
  .strict();
const ActionBody = z
  .object({
    action: z.enum(SERVICE_TEST_ACTIONS),
    slot: z.number().int().min(1).max(5).optional(),
    durationMs: z.number().int().min(1).max(60000).optional(),
    runForMs: z.number().int().min(0).max(3600000).optional(),
  })
  .strict();

@Controller('machines')
export class DeviceTestController {
  constructor(
    @Inject(DeviceTestService) private readonly tests: DeviceTestService,
    @Inject(DeviceTestMqttGateway) private readonly gateway: DeviceTestMqttGateway,
  ) {}
  @Get(':id/test-session')
  @InMachineScope('machine')
  @RequirePermissions('machine.view')
  view(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown) {
    return this.tests.view(actor, parseBody(Params, params).id);
  }
  @Post(':id/test-session')
  @InMachineScope('machine')
  @HttpCode(202)
  @RequirePermissions('machine.test')
  @RequireReauth()
  open(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown, @Body() body: unknown) {
    return this.tests.open(
      actor,
      parseBody(Params, params).id,
      parseBody(OpenBody, body),
      this.gateway.connected,
    );
  }
  @Post(':id/test-session/:sessionId/keepalive')
  @InMachineScope('machine')
  @HttpCode(200)
  @RequirePermissions('machine.test')
  renew(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown) {
    const { id, sessionId } = parseBody(SessionParams, params);
    return this.tests.renew(actor, id, sessionId);
  }
  @Post(':id/test-session/:sessionId/commands')
  @InMachineScope('machine')
  @HttpCode(202)
  @RequirePermissions('machine.test')
  action(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown, @Body() body: unknown) {
    const { id, sessionId } = parseBody(SessionParams, params);
    return this.tests.action(actor, id, sessionId, parseBody(ActionBody, body));
  }
  @Post(':id/test-session/:sessionId/stop')
  @InMachineScope('machine')
  @HttpCode(202)
  @RequirePermissions('machine.test')
  stop(@CurrentUser() actor: AuthenticatedUser, @Param() params: unknown) {
    const { id, sessionId } = parseBody(SessionParams, params);
    return this.tests.stop(actor, id, sessionId);
  }
}
