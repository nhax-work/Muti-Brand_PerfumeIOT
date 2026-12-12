import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Schema } from '@scentstation/contracts';
import type { Kysely, Selectable } from 'kysely';
import { createCommandSigner } from '../../adapters/mqtt/command-signature.js';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import { AppError, notFoundFor } from '../../shared/errors/index.js';
import {
  SERVICE_TEST_CLIENT_LEASE_MS,
  SERVICE_TEST_DEVICE_LEASE_MS,
  SERVICE_TEST_ENTER_WAIT_MS,
  SERVICE_TEST_FRAME_TTL_MS,
  SERVICE_TEST_PING_MS,
  serviceTestAction,
} from '../../shared/device/service-test-policy.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { MchQueries } from '../mch/index.js';

type Session = Selectable<DB['device_test_sessions']>;
type Executor = Kysely<DB>;
type Open = Schema<'DeviceTestOpen'>;
type Action = Schema<'DeviceTestAction'>;
const LIVE = ['PREPARING', 'STARTING', 'ACTIVE', 'STOPPING'];
export interface ServiceTestReply {
  machine_serial: string;
  command_token: string;
  accepted: boolean;
  managed_test_version?: number;
  session_id?: string;
  sequence?: number;
  test_mode: boolean;
  pump_running?: boolean;
  continuous_running?: boolean;
  repeat_active?: boolean;
  repeat_completed?: number;
  test_slot?: number;
  target_ms?: number;
  remaining_ms?: number;
  door_open?: boolean;
  cycle_state?: 'OFF' | 'WAITING' | 'RUNNING' | 'FINISHED';
  cycle_slot?: number;
  driver?: { healthy: boolean; hard_timeout: boolean; fault_code: string };
}
export interface ServiceTestOutgoing {
  serial: string;
  payload: Record<string, unknown>;
}
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

@Injectable()
export class DeviceTestService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(MchQueries) private readonly machines: MchQueries,
  ) {}

  private async machine(actor: AuthenticatedUser, id: string, tx: Executor = this.db) {
    const machine = await tx
      .selectFrom('machines')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!machine) throw notFoundFor(actor);
    if (
      actor.brandId !== null ||
      actor.scope.type === 'BRAND' ||
      (actor.scope.type === 'MACHINE' && actor.scope.machineId !== id) ||
      (actor.scope.type === 'LOCATION' && actor.scope.locationId !== machine.location_id)
    )
      throw new AppError('FORBIDDEN_SCOPE', 'mch.testForbidden');
    return machine;
  }

  async view(actor: AuthenticatedUser, machineId: string): Promise<Schema<'DeviceTestView'>> {
    const machine = await this.machine(actor, machineId);
    const session = await this.db
      .selectFrom('device_test_sessions')
      .selectAll()
      .where('machine_id', '=', machineId)
      .orderBy('created_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    const allowed =
      actor.permissions.has('machine.test') &&
      (await this.accessProfile(this.db, actor.userId, machineId)).allowed;
    return {
      session: session ? await this.dto(session, actor) : null,
      canStart:
        allowed &&
        (!session || !LIVE.includes(session.status)) &&
        !machine.decommissioned_at &&
        !machine.simulator_enabled &&
        ['NORMAL', 'MAINTENANCE'].includes(machine.operating_mode),
      canStop: allowed && !!session && LIVE.includes(session.status),
    };
  }

  async open(actor: AuthenticatedUser, machineId: string, input: Open, connected: boolean) {
    if (!actor.permissions.has('machine.test'))
      throw new AppError('FORBIDDEN_SCOPE', 'mch.testForbidden');
    if (!connected) throw new AppError('MACHINE_OFFLINE', 'mch.testOffline');
    if (!this.config.dispenseSigningKey)
      throw new AppError('VALIDATION_ERROR', 'mch.testSigningRequired');
    const id = await this.db.transaction().execute(async (tx) => {
      await this.machines.lockMachineMode(machineId, tx);
      const machine = await this.machine(actor, machineId, tx);
      if (
        machine.decommissioned_at ||
        machine.simulator_enabled ||
        !['NORMAL', 'MAINTENANCE'].includes(machine.operating_mode)
      )
        throw new AppError('VALIDATION_ERROR', 'mch.testUnavailableMode');
      if (
        !machine.last_seen_at ||
        this.clock.now().getTime() - machine.last_seen_at.getTime() >=
          this.config.constraint('MACHINE_OFFLINE_SEC') * 1000
      )
        throw new AppError('MACHINE_OFFLINE', 'mch.testOffline');
      const existing = await tx
        .selectFrom('device_test_sessions')
        .select('id')
        .where('machine_id', '=', machineId)
        .where('status', 'in', LIVE)
        .executeTakeFirst();
      if (existing || (await this.machines.hasActiveDispenseWork(machineId, tx)))
        throw new AppError('MACHINE_BUSY', 'mch.testBusy');
      const profile = await this.accessProfile(tx, actor.userId, machineId);
      if (!profile.allowed) throw new AppError('FORBIDDEN_SCOPE', 'mch.testForbidden');
      const staff = profile.operator;
      let contextKind = input.contextKind ?? 'MACHINE';
      let contextId = input.contextId ?? null;
      if (contextKind === 'MACHINE' && !staff) {
        const refill = await tx
          .selectFrom('refill_sessions')
          .select('id')
          .where('machine_id', '=', machineId)
          .where('performed_by', '=', actor.userId)
          .where('status', '=', 'STARTED')
          .executeTakeFirst();
        const ticket = refill
          ? undefined
          : await tx
              .selectFrom('maintenance_tickets')
              .select('id')
              .where('machine_id', '=', machineId)
              .where('assigned_to', '=', actor.userId)
              .where('status', 'in', ['IN_PROGRESS', 'POST_TEST'])
              .executeTakeFirst();
        contextKind = refill ? 'REFILL' : 'MAINTENANCE';
        contextId = refill?.id ?? ticket?.id ?? null;
        if (!contextId) throw new AppError('FORBIDDEN_SCOPE', 'mch.testContextRequired');
      }
      if ((contextKind === 'MACHINE') !== (contextId === null))
        throw new AppError('VALIDATION_ERROR', 'mch.testContextRequired');
      if (
        !(await this.contextValid(
          tx,
          {
            machine_id: machineId,
            owner_id: actor.userId,
            context_kind: contextKind,
            context_id: contextId,
          },
          staff,
        ))
      )
        throw new AppError('FORBIDDEN_SCOPE', 'mch.testContextClosed');
      const now = this.clock.now();
      const row = await tx
        .insertInto('device_test_sessions')
        .values({
          machine_id: machineId,
          owner_id: actor.userId,
          context_kind: contextKind,
          context_id: contextId,
          previous_mode: machine.operating_mode,
          previous_ticket_id: machine.maintenance_ticket_id,
          lease_until: new Date(now.getTime() + SERVICE_TEST_CLIENT_LEASE_MS),
          reason: input.reason?.trim() || null,
          created_at: now,
          updated_at: now,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await this.machines.changeMode(
        machineId,
        () => 'TEST',
        {
          actorId: actor.userId,
          at: now,
          reason: `TEST ${row.id}`,
          ticketId: machine.maintenance_ticket_id,
        },
        tx,
      );
      await this.enqueue(tx, row.id, 'PROBE', 'SHOW');
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          action: 'iot.test.opened',
          targetType: 'machine',
          targetId: machineId,
          after: { sessionId: row.id, contextKind, contextId },
          severity: 'WARNING',
        },
        tx,
      );
      return row.id;
    });
    return this.getDto(actor, machineId, id);
  }

  async renew(actor: AuthenticatedUser, machineId: string, id: string) {
    await this.withSession(actor, machineId, id, async (tx, row) => {
      this.assertOwner(actor, row);
      if (
        !['PREPARING', 'STARTING', 'ACTIVE'].includes(row.status) ||
        (row.status !== 'ACTIVE' && row.lease_until <= this.clock.now())
      )
        throw new AppError('MACHINE_BUSY', 'mch.testSessionExpired');
      if (
        !(await this.contextValid(
          tx,
          row,
          (await this.accessProfile(tx, actor.userId, machineId)).operator,
        ))
      )
        throw new AppError('MACHINE_BUSY', 'mch.testContextClosed');
      if (row.status === 'ACTIVE' && row.lease_until <= this.clock.now()) await this.pause(tx, row);
      await tx
        .updateTable('device_test_sessions')
        .set({
          lease_until: new Date(this.clock.now().getTime() + SERVICE_TEST_CLIENT_LEASE_MS),
          updated_at: this.clock.now(),
        })
        .where('id', '=', id)
        .execute();
    });
    return this.getDto(actor, machineId, id);
  }

  async action(actor: AuthenticatedUser, machineId: string, id: string, input: Action) {
    await this.withSession(actor, machineId, id, async (tx, row) => {
      if (input.action !== 'STOP') this.assertOwner(actor, row);
      if (input.action === 'STOP' && LIVE.includes(row.status) && row.status !== 'ACTIVE') {
        await this.requestStop(tx, row);
        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            action: 'iot.test.commanded',
            targetType: 'machine',
            targetId: machineId,
            after: { sessionId: id, action: 'STOP' },
            severity: 'WARNING',
          },
          tx,
        );
        return;
      }
      if (
        row.status !== 'ACTIVE' ||
        (input.action !== 'STOP' && row.lease_until <= this.clock.now())
      )
        throw new AppError('MACHINE_BUSY', 'mch.testSessionExpired');
      if (
        input.action !== 'STOP' &&
        !(await this.contextValid(
          tx,
          row,
          (await this.accessProfile(tx, actor.userId, machineId)).operator,
        ))
      )
        throw new AppError('MACHINE_BUSY', 'mch.testContextClosed');
      const slot = input.slot
        ? await tx
            .selectFrom('machine_slots')
            .select(['id', 'actuator_run_ms', 'status'])
            .where('machine_id', '=', machineId)
            .where('slot_number', '=', input.slot)
            .executeTakeFirst()
        : undefined;
      if (
        input.action !== 'STOP' &&
        input.action !== 'STATUS' &&
        (!slot || slot.status === 'DISABLED')
      )
        throw new AppError('VALIDATION_ERROR', 'mch.testInvalidAction');
      if (
        slot &&
        row.context_kind === 'REFILL' &&
        !(await this.accessProfile(tx, actor.userId, machineId)).operator
      ) {
        const refill = await tx
          .selectFrom('refill_sessions')
          .select('slot_id')
          .where('id', '=', row.context_id!)
          .executeTakeFirst();
        if (refill?.slot_id !== slot.id) throw new AppError('FORBIDDEN_SCOPE', 'mch.testForbidden');
      }
      const command = serviceTestAction(input, slot?.actuator_run_ms ?? null);
      if (!command) throw new AppError('VALIDATION_ERROR', 'mch.testInvalidAction');
      const pending = await tx
        .selectFrom('device_test_commands')
        .select('id')
        .where('session_id', '=', id)
        .where('status', 'in', ['QUEUED', 'SENT'])
        .executeTakeFirst();
      if (pending && input.action !== 'STOP') throw new AppError('MACHINE_BUSY', 'mch.testBusy');
      const device = object(row.device_state);
      if (
        input.action !== 'STOP' &&
        input.action !== 'STATUS' &&
        (!row.last_device_at ||
          this.clock.now().getTime() - row.last_device_at.getTime() >=
            SERVICE_TEST_DEVICE_LEASE_MS ||
          device.testMode !== true ||
          device.driverHealthy !== true)
      )
        throw new AppError('MACHINE_BUSY', 'mch.testBusy');
      if (
        input.action !== 'STOP' &&
        input.action !== 'STATUS' &&
        (device.pumpRunning === true ||
          device.continuousRunning === true ||
          device.repeatActive === true ||
          device.cycleState === 'WAITING' ||
          device.cycleState === 'RUNNING')
      )
        throw new AppError('MACHINE_BUSY', 'mch.testBusy');
      if (input.action === 'STOP') await this.expirePending(tx, id);
      await this.enqueue(tx, id, input.action, command.wire, { run_for_ms: command.runForMs });
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          action: 'iot.test.commanded',
          targetType: 'machine',
          targetId: machineId,
          after: { sessionId: id, ...input },
          severity: 'WARNING',
        },
        tx,
      );
    });
    return this.getDto(actor, machineId, id);
  }

  async stop(actor: AuthenticatedUser, machineId: string, id: string) {
    await this.withSession(actor, machineId, id, async (tx, row) => {
      if (LIVE.includes(row.status)) await this.requestStop(tx, row);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          action: 'iot.test.stop_requested',
          targetType: 'machine',
          targetId: machineId,
          after: { sessionId: id },
          severity: 'WARNING',
        },
        tx,
      );
    });
    return this.getDto(actor, machineId, id);
  }

  private async withSession(
    actor: AuthenticatedUser,
    machineId: string,
    id: string,
    work: (tx: Executor, row: Session) => Promise<void>,
  ) {
    if (!actor.permissions.has('machine.test'))
      throw new AppError('FORBIDDEN_SCOPE', 'mch.testForbidden');
    await this.db.transaction().execute(async (tx) => {
      await this.machines.lockMachineMode(machineId, tx);
      await this.machine(actor, machineId, tx);
      if (!(await this.accessProfile(tx, actor.userId, machineId)).allowed)
        throw new AppError('FORBIDDEN_SCOPE', 'mch.testForbidden');
      const row = await tx
        .selectFrom('device_test_sessions')
        .selectAll()
        .where('id', '=', id)
        .where('machine_id', '=', machineId)
        .forUpdate()
        .executeTakeFirst();
      if (!row) throw notFoundFor(actor);
      await work(tx, row);
    });
  }
  private assertOwner(actor: AuthenticatedUser, row: Session) {
    if (row.owner_id !== actor.userId)
      throw new AppError('FORBIDDEN_SCOPE', 'mch.testOwnerRequired');
  }
  private isOperator(roles: readonly string[]) {
    return roles.includes('PLATFORM_SUPER_ADMIN') || roles.includes('OPERATIONS_STAFF');
  }
  private async contextValid(
    tx: Executor,
    row: Pick<Session, 'machine_id' | 'owner_id' | 'context_kind' | 'context_id'>,
    staff: boolean,
  ) {
    if (row.context_kind === 'MACHINE') return staff;
    if (row.context_kind === 'REFILL') {
      const context = await tx
        .selectFrom('refill_sessions')
        .select('performed_by')
        .where('id', '=', row.context_id!)
        .where('machine_id', '=', row.machine_id)
        .where('status', '=', 'STARTED')
        .executeTakeFirst();
      return !!context && (staff || context.performed_by === row.owner_id);
    }
    const context = await tx
      .selectFrom('maintenance_tickets')
      .select('assigned_to')
      .where('id', '=', row.context_id!)
      .where('machine_id', '=', row.machine_id)
      .where('status', 'in', ['IN_PROGRESS', 'POST_TEST'])
      .executeTakeFirst();
    return !!context && (staff || context.assigned_to === row.owner_id);
  }
  private async ownerValid(tx: Executor, row: Session) {
    const profile = await this.accessProfile(tx, row.owner_id, row.machine_id);
    return profile.allowed && (await this.contextValid(tx, row, profile.operator));
  }
  private async accessProfile(tx: Executor, userId: string, machineId: string) {
    const machine = await tx
      .selectFrom('machines')
      .select('location_id')
      .where('id', '=', machineId)
      .executeTakeFirst();
    const roles = await tx
      .selectFrom('user_roles as ur')
      .innerJoin('roles as r', 'r.id', 'ur.role_id')
      .innerJoin('role_permissions as rp', 'rp.role_id', 'ur.role_id')
      .innerJoin('permissions as p', 'p.id', 'rp.permission_id')
      .innerJoin('users as u', 'u.id', 'ur.user_id')
      .select(['r.code', 'ur.scope_type', 'ur.scope_id'])
      .where('ur.user_id', '=', userId)
      .where('u.status', '=', 'ACTIVE')
      .where('p.code', '=', 'machine.test')
      .execute();
    const matching = roles.filter(
      (role) =>
        role.scope_type === 'PLATFORM' ||
        (role.scope_type === 'MACHINE' && role.scope_id === machineId) ||
        (role.scope_type === 'LOCATION' && role.scope_id === machine?.location_id),
    );
    return {
      allowed: matching.length > 0,
      operator: this.isOperator(matching.map((role) => role.code)),
    };
  }
  private async enqueue(
    tx: Executor,
    id: string,
    action: string,
    wire: string,
    args: Record<string, unknown> = {},
  ) {
    await tx
      .insertInto('device_test_commands')
      .values({
        session_id: id,
        command_token: `web-test-${randomUUID()}`,
        action,
        wire_action: wire,
        arguments: JSON.stringify(args),
        created_at: this.clock.now(),
      })
      .execute();
  }
  private async expirePending(tx: Executor, id: string) {
    await tx
      .updateTable('device_test_commands')
      .set({ status: 'EXPIRED' })
      .where('session_id', '=', id)
      .where('status', 'in', ['QUEUED', 'SENT'])
      .execute();
  }
  private async requestStop(tx: Executor, row: Session) {
    if (row.status === 'STOPPING') return;
    await this.expirePending(tx, row.id);
    await tx
      .updateTable('device_test_sessions')
      .set({
        status: 'STOPPING',
        stop_requested_at: this.clock.now(),
        updated_at: this.clock.now(),
      })
      .where('id', '=', row.id)
      .execute();
    await this.enqueue(tx, row.id, 'STOP', 'STOP');
  }

  /** Hết quyền điều khiển chỉ dừng tải; TEST giữ nguyên tới khi người dùng thoát. */
  private async pause(tx: Executor, row: Session) {
    if (row.status !== 'ACTIVE') return this.requestStop(tx, row);
    await this.expirePending(tx, row.id);
    await tx
      .updateTable('device_test_sessions')
      .set({ lease_until: this.clock.now(), updated_at: this.clock.now() })
      .where('id', '=', row.id)
      .execute();
    await this.enqueue(tx, row.id, 'STOP', 'STOP');
  }

  /** Chạy sau nhịp publish config; một lệnh có hiệu lực mỗi phiên, không retry mù thao tác bơm. */
  async tick(connected: boolean, publish: (message: ServiceTestOutgoing) => Promise<void>) {
    const rows = await this.db
      .selectFrom('device_test_sessions')
      .select(['id', 'machine_id'])
      .where('status', 'in', LIVE)
      .orderBy('id')
      .limit(200)
      .execute();
    for (const reference of rows) {
      const outgoing = await this.db
        .transaction()
        .execute(async (tx): Promise<ServiceTestOutgoing | null> => {
          await this.machines.lockMachineMode(reference.machine_id, tx);
          let row = await tx
            .selectFrom('device_test_sessions')
            .selectAll()
            .where('id', '=', reference.id)
            .forUpdate()
            .executeTakeFirst();
          if (!row || !LIVE.includes(row.status)) return null;
          const now = this.clock.now();
          const mode = await tx
            .selectFrom('machines')
            .select(['operating_mode', 'serial_number'])
            .where('id', '=', row.machine_id)
            .executeTakeFirstOrThrow();
          if (
            row.status !== 'STOPPING' &&
            ((row.status !== 'ACTIVE' && row.lease_until <= now) ||
              mode.operating_mode !== 'TEST' ||
              !(await this.ownerValid(tx, row)))
          ) {
            await this.requestStop(tx, row);
            row = await tx
              .selectFrom('device_test_sessions')
              .selectAll()
              .where('id', '=', row.id)
              .executeTakeFirstOrThrow();
          }
          if (
            row.status === 'STOPPING' &&
            row.stop_requested_at &&
            now.getTime() - row.stop_requested_at.getTime() >= 15000
          ) {
            await this.finish(tx, row, 'FAILED', 'STOP_TIMEOUT', true);
            return null;
          }
          const sent = await tx
            .selectFrom('device_test_commands')
            .selectAll()
            .where('session_id', '=', row.id)
            .where('status', '=', 'SENT')
            .executeTakeFirst();
          if (sent) {
            if (sent.expires_at && sent.expires_at <= now) {
              await tx
                .updateTable('device_test_commands')
                .set({ status: 'EXPIRED' })
                .where('id', '=', sent.id)
                .execute();
              if (row.status !== 'STOPPING' && sent.action !== 'STOP') await this.pause(tx, row);
            }
            return null;
          }
          if (!connected) return null;
          let queued = await tx
            .selectFrom('device_test_commands')
            .selectAll()
            .where('session_id', '=', row.id)
            .where('status', '=', 'QUEUED')
            .orderBy('created_at')
            .orderBy('id')
            .limit(1)
            .executeTakeFirst();
          // Không đóng phiên vì tab/app im lặng. STOP một lần, không phát lại lệnh tải cũ.
          if (row.status === 'ACTIVE' && row.lease_until <= now && queued?.action !== 'STOP') {
            const previousStop = await tx
              .selectFrom('device_test_commands')
              .select('id')
              .where('session_id', '=', row.id)
              .where('action', '=', 'STOP')
              .where('created_at', '>=', row.lease_until)
              .executeTakeFirst();
            if (!previousStop) {
              await this.pause(tx, row);
              queued = await tx
                .selectFrom('device_test_commands')
                .selectAll()
                .where('session_id', '=', row.id)
                .where('status', '=', 'QUEUED')
                .orderBy('created_at')
                .orderBy('id')
                .executeTakeFirst();
            } else if (queued) {
              await this.expirePending(tx, row.id);
              return null;
            }
          }
          if (queued && now.getTime() - queued.created_at.getTime() >= SERVICE_TEST_FRAME_TTL_MS) {
            await tx
              .updateTable('device_test_commands')
              .set({ status: 'EXPIRED' })
              .where('id', '=', queued.id)
              .execute();
            if (row.status !== 'STOPPING' && queued.action !== 'STOP') await this.pause(tx, row);
            return null;
          }
          const ping =
            !queued &&
            row.status === 'ACTIVE' &&
            row.lease_until > now &&
            (!row.last_keepalive_at ||
              now.getTime() - row.last_keepalive_at.getTime() >= SERVICE_TEST_PING_MS);
          if (!queued && !ping) return null;
          const sequence = row.next_sequence + 1;
          const token = queued?.command_token ?? `web-ping-${randomUUID()}`;
          const expires = new Date(now.getTime() + SERVICE_TEST_FRAME_TTL_MS);
          const args = queued ? object(queued.arguments) : {};
          const payload = {
            schema_version: 1,
            machine_serial: mode.serial_number,
            command_type: 'TEST',
            command_token: token,
            session_id: row.id,
            sequence,
            expires_at: expires.toISOString(),
            action: queued?.wire_action ?? 'KEEPALIVE',
            run_for_ms: typeof args.run_for_ms === 'number' ? args.run_for_ms : 0,
          };
          await tx
            .updateTable('device_test_sessions')
            .set({
              next_sequence: sequence,
              last_keepalive_at: now,
              updated_at: now,
              ...(ping ? { last_keepalive_token: token, last_keepalive_sequence: sequence } : {}),
            })
            .where('id', '=', row.id)
            .execute();
          if (queued) {
            // Hạn chờ phản hồi của server, không phải hạn khung đã ký: ESP vẫn bỏ khung quá 5 giây.
            const replyDeadline =
              queued.action === 'ENTER'
                ? new Date(now.getTime() + SERVICE_TEST_ENTER_WAIT_MS)
                : expires;
            await tx
              .updateTable('device_test_commands')
              .set({ status: 'SENT', sequence, expires_at: replyDeadline })
              .where('id', '=', queued.id)
              .execute();
          }
          return {
            serial: mode.serial_number,
            payload: {
              ...payload,
              signature: createCommandSigner(this.config.dispenseSigningKey).sign(payload),
            },
          };
        });
      if (outgoing) {
        try {
          await publish(outgoing);
        } catch {
          await this.db
            .updateTable('device_test_commands')
            .set({ status: 'FAILED' })
            .where('command_token', '=', String(outgoing.payload.command_token))
            .where('status', '=', 'SENT')
            .execute();
          // No new pulse is automatically re-sent after an uncertain publish.
          await this.db.transaction().execute(async (tx) => {
            await this.machines.lockMachineMode(reference.machine_id, tx);
            const row = await tx
              .selectFrom('device_test_sessions')
              .selectAll()
              .where('id', '=', reference.id)
              .forUpdate()
              .executeTakeFirst();
            if (row && LIVE.includes(row.status)) await this.pause(tx, row);
          });
        }
      }
    }
  }

  async result(serial: string, message: ServiceTestReply): Promise<boolean | 'IGNORED'> {
    if (
      message.managed_test_version === 1 &&
      (typeof message.pump_running !== 'boolean' ||
        typeof message.continuous_running !== 'boolean' ||
        !message.driver)
    )
      return false;
    const reference = await this.db
      .selectFrom('device_test_sessions as s')
      .innerJoin('machines as m', 'm.id', 's.machine_id')
      .select(['s.id', 's.machine_id'])
      .where('m.serial_number', '=', serial)
      .where('s.status', 'in', LIVE)
      .executeTakeFirst();
    if (!reference) return false;
    return this.db.transaction().execute(async (tx) => {
      await this.machines.lockMachineMode(reference.machine_id, tx);
      const row = await tx
        .selectFrom('device_test_sessions')
        .selectAll()
        .where('id', '=', reference.id)
        .forUpdate()
        .executeTakeFirstOrThrow();
      const command = await tx
        .selectFrom('device_test_commands')
        .selectAll()
        .where('session_id', '=', row.id)
        .where('command_token', '=', message.command_token)
        .executeTakeFirst();
      const ping =
        row.last_keepalive_token === message.command_token &&
        message.session_id === row.id &&
        row.last_keepalive_sequence === message.sequence;
      if (!command && !ping) return 'IGNORED';
      if (command && command.status !== 'SENT') return 'IGNORED';
      if (
        command?.action !== 'PROBE' &&
        (message.session_id !== row.id ||
          message.sequence !== (command?.sequence ?? row.last_keepalive_sequence))
      )
        return false;
      const now = this.clock.now();
      const device = {
        testMode: message.test_mode,
        pumpRunning: message.pump_running ?? false,
        continuousRunning: message.continuous_running ?? false,
        repeatActive: message.repeat_active ?? false,
        repeatCompleted: message.repeat_completed ?? 0,
        slot: message.test_slot ?? 0,
        targetMs: message.target_ms ?? 0,
        remainingMs: message.remaining_ms ?? 0,
        driverHealthy: message.driver
          ? message.driver.healthy && !message.driver.hard_timeout
          : null,
        faultCode: message.driver?.fault_code ?? null,
        doorOpen: message.door_open ?? null,
        cycleState: message.cycle_state ?? 'OFF',
        cycleSlot: message.cycle_slot ?? 0,
      };
      await tx
        .updateTable('device_test_sessions')
        .set({ device_state: JSON.stringify(device), last_device_at: now, updated_at: now })
        .where('id', '=', row.id)
        .execute();
      const updated = { ...row, device_state: device, last_device_at: now };
      if (command)
        await tx
          .updateTable('device_test_commands')
          .set({ status: message.accepted ? 'ACCEPTED' : 'REJECTED', responded_at: now })
          .where('id', '=', command.id)
          .execute();
      if (command?.action === 'PROBE') {
        if (!message.accepted || message.managed_test_version !== 1 || message.test_mode) {
          await this.finish(
            tx,
            updated,
            'FAILED',
            message.managed_test_version !== 1 ? 'FIRMWARE_REQUIRED' : 'DEVICE_BUSY',
            message.test_mode,
          );
        } else {
          await tx
            .updateTable('device_test_sessions')
            .set({ status: 'STARTING', capability_confirmed: true })
            .where('id', '=', row.id)
            .execute();
          await this.enqueue(tx, row.id, 'ENTER', 'TEST ON');
        }
      } else if (command?.action === 'ENTER') {
        if (message.accepted && message.test_mode)
          await tx
            .updateTable('device_test_sessions')
            .set({ status: 'ACTIVE' })
            .where('id', '=', row.id)
            .execute();
        else await this.requestStop(tx, updated);
      } else if (row.status === 'STOPPING') {
        if (!message.test_mode && !device.pumpRunning)
          await this.finish(tx, updated, 'ENDED', null, false);
        else if (command?.action === 'STOP') await this.enqueue(tx, row.id, 'EXIT', 'TEST OFF');
      } else if (ping && !message.test_mode) {
        // TEST OFF tại USB (hoặc ESP vừa reset): đồng bộ việc thoát thật trên bo.
        await this.requestStop(tx, updated);
      } else if (ping && !message.accepted) await this.pause(tx, updated);
      return true;
    });
  }

  private async finish(
    tx: Executor,
    row: Session,
    status: 'ENDED' | 'FAILED',
    reason: string | null,
    uncertain: boolean,
  ) {
    await this.expirePending(tx, row.id);
    const current = await this.machines.lockMachineMode(row.machine_id, tx);
    const state = object(row.device_state);
    if (current?.operatingMode === 'TEST') {
      const otherTicket = await tx
        .selectFrom('maintenance_tickets')
        .select('id')
        .where('machine_id', '=', row.machine_id)
        .where('status', 'in', ['IN_PROGRESS', 'POST_TEST'])
        .where('post_test_result', 'is distinct from', 'PASS')
        .executeTakeFirst();
      const target =
        uncertain ||
        state.driverHealthy === false ||
        state.doorOpen === true ||
        (row.previous_mode === 'NORMAL' && otherTicket)
          ? 'MAINTENANCE'
          : row.previous_mode;
      await this.machines.changeMode(
        row.machine_id,
        () => target,
        {
          actorId: row.owner_id,
          at: this.clock.now(),
          reason: `TEST ${row.id}: ${reason ?? status}`,
          ticketId: row.previous_ticket_id,
        },
        tx,
      );
    }
    await tx
      .updateTable('device_test_sessions')
      .set({
        status,
        updated_at: this.clock.now(),
        device_state: JSON.stringify({ ...state, backendError: reason }),
      })
      .where('id', '=', row.id)
      .execute();
    await this.audit.log(
      {
        actorType: 'SYSTEM',
        action: 'iot.test.ended',
        targetType: 'machine',
        targetId: row.machine_id,
        after: { sessionId: row.id, status, reason },
        severity: 'WARNING',
      },
      tx,
    );
  }
  private async getDto(actor: AuthenticatedUser, machineId: string, id: string) {
    const row = await this.db
      .selectFrom('device_test_sessions')
      .selectAll()
      .where('id', '=', id)
      .where('machine_id', '=', machineId)
      .executeTakeFirst();
    if (!row) throw notFoundFor(actor);
    return this.dto(row, actor);
  }
  private async dto(row: Session, actor: AuthenticatedUser): Promise<Schema<'DeviceTestSession'>> {
    const restriction =
      row.context_kind === 'REFILL' &&
      !(await this.accessProfile(this.db, actor.userId, row.machine_id)).operator
        ? await this.db
            .selectFrom('refill_sessions as r')
            .innerJoin('machine_slots as s', 's.id', 'r.slot_id')
            .select('s.slot_number')
            .where('r.id', '=', row.context_id!)
            .executeTakeFirst()
        : undefined;
    const commands = await this.db
      .selectFrom('device_test_commands')
      .select(['id', 'action', 'status', 'created_at', 'responded_at'])
      .where('session_id', '=', row.id)
      .orderBy('created_at', 'desc')
      .limit(20)
      .execute();
    const raw = object(row.device_state);
    const number = (name: string) => (typeof raw[name] === 'number' ? (raw[name] as number) : 0);
    return {
      id: row.id,
      machineId: row.machine_id,
      ownerId: row.owner_id,
      isOwner: row.owner_id === actor.userId,
      contextKind: row.context_kind as Schema<'DeviceTestSession'>['contextKind'],
      contextId: row.context_id,
      restrictedSlot: restriction?.slot_number ?? null,
      status: row.status as Schema<'DeviceTestSession'>['status'],
      leaseUntil: row.lease_until.toISOString(),
      createdAt: row.created_at.toISOString(),
      lastDeviceAt: row.last_device_at?.toISOString() ?? null,
      failureReason: typeof raw.backendError === 'string' ? raw.backendError : null,
      device:
        typeof raw.testMode !== 'boolean'
          ? null
          : {
              testMode: raw.testMode,
              pumpRunning: raw.pumpRunning === true,
              continuousRunning: raw.continuousRunning === true,
              repeatActive: raw.repeatActive === true,
              repeatCompleted: number('repeatCompleted'),
              slot: number('slot'),
              targetMs: number('targetMs'),
              remainingMs: number('remainingMs'),
              driverHealthy: typeof raw.driverHealthy === 'boolean' ? raw.driverHealthy : null,
              faultCode: typeof raw.faultCode === 'string' ? raw.faultCode : null,
              doorOpen: typeof raw.doorOpen === 'boolean' ? raw.doorOpen : null,
              cycleState: ['WAITING', 'RUNNING', 'FINISHED'].includes(String(raw.cycleState))
                ? (raw.cycleState as 'WAITING' | 'RUNNING' | 'FINISHED')
                : 'OFF',
              cycleSlot: number('cycleSlot'),
            },
      commands: commands.map((command) => ({
        id: command.id,
        action: command.action,
        status: command.status as Schema<'DeviceTestSession'>['commands'][number]['status'],
        createdAt: command.created_at.toISOString(),
        respondedAt: command.responded_at?.toISOString() ?? null,
      })),
    };
  }
}
