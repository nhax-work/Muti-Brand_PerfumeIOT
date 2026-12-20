/**
 * Người phụ trách máy (FR-MCH-22, ADR-0066 mục 1, 2): mỗi máy một nhân viên vận hành và một nhân viên kho.
 * Việc phát sinh trên máy tự giao cho họ lúc tạo (shared/db/machine-staff.ts); đổi người thì việc chưa xong
 * chuyển theo trong cùng transaction.
 */

import { Inject, Injectable } from '@nestjs/common';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import type { MachineStaffRole } from '../../shared/db/machine-staff.js';
import { AppError, invalidField } from '../../shared/errors/index.js';
import { AlrService } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import {
  MachineStaffQueries,
  type MachineStaff,
  type ReassignedWork,
} from './machine-staff.queries.js';

export interface MachineStaffInput {
  /** `undefined` là giữ nguyên, `null` là bỏ trống. */
  readonly operationsStaffId?: string | null | undefined;
  readonly inventoryStaffId?: string | null | undefined;
}

@Injectable()
export class MachineStaffService {
  constructor(
    @Inject(MachineStaffQueries) private readonly queries: MachineStaffQueries,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async setStaff(
    actor: AuthenticatedUser,
    machineId: string,
    input: MachineStaffInput,
  ): Promise<void> {
    await this.assertEligible('operationsStaffId', input.operationsStaffId, 'OPERATIONS');
    await this.assertEligible('inventoryStaffId', input.inventoryStaffId, 'INVENTORY');
    const at = this.clock.now();

    await this.queries.transaction(async (tx) => {
      const before = await this.queries.lockStaff(machineId, tx);
      if (!before) throw new AppError('NOT_FOUND', 'mch.machineNotFound');
      const after: MachineStaff = {
        operationsStaffId:
          input.operationsStaffId === undefined
            ? before.operationsStaffId
            : input.operationsStaffId,
        inventoryStaffId:
          input.inventoryStaffId === undefined ? before.inventoryStaffId : input.inventoryStaffId,
      };
      const opsChanged = after.operationsStaffId !== before.operationsStaffId;
      const invChanged = after.inventoryStaffId !== before.inventoryStaffId;
      if (!opsChanged && !invChanged) return;

      await this.queries.updateStaff(machineId, after, opsChanged, tx);
      const moved: Partial<Record<MachineStaffRole, ReassignedWork>> = {};
      if (opsChanged) {
        moved.OPERATIONS = await this.queries.reassignOpenWork(
          machineId,
          'OPERATIONS',
          after.operationsStaffId,
          actor.userId,
          at,
          tx,
        );
      }
      if (invChanged) {
        moved.INVENTORY = await this.queries.reassignOpenWork(
          machineId,
          'INVENTORY',
          after.inventoryStaffId,
          actor.userId,
          at,
          tx,
        );
      }

      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          action: 'mch.machine.staff_updated',
          targetType: 'machine',
          targetId: machineId,
          before: { ...before },
          after: { ...after },
          metadata: { reassigned: moved },
        },
        tx,
      );

      const machine = await this.queries.machineName(machineId, tx);
      const notices: [string | null, MachineStaffRole][] = [];
      if (opsChanged) notices.push([after.operationsStaffId, 'OPERATIONS']);
      if (invChanged) notices.push([after.inventoryStaffId, 'INVENTORY']);
      for (const [userId, role] of notices) {
        if (!userId || userId === actor.userId) continue;
        const work = moved[role]!;
        const params = {
          machine,
          role: translate(
            DEFAULT_LOCALE,
            role === 'OPERATIONS' ? 'mch.staffRoleOperations' : 'mch.staffRoleInventory',
          ),
          count:
            work.tickets.length +
            work.alerts.length +
            work.refundClaims.length +
            work.footageRequests.length,
        };
        await this.alr.notifyUsers(
          tx,
          {
            brandId: null,
            type: 'MACHINE_STAFF_ASSIGNED',
            subject: translate(DEFAULT_LOCALE, 'mch.staffAssignedSubject', params),
            content: translate(DEFAULT_LOCALE, 'mch.staffAssignedContent', params),
            referenceId: machineId,
            at,
          },
          [userId],
        );
      }
    });
  }

  private async assertEligible(
    field: string,
    userId: string | null | undefined,
    role: MachineStaffRole,
  ): Promise<void> {
    if (!userId) return;
    const result = await this.queries.eligibility(userId, role);
    if (result === 'WRONG_ROLE') {
      throw invalidField(
        field,
        role === 'OPERATIONS' ? 'mch.staffNotOperations' : 'mch.staffNotInventory',
      );
    }
    if (result === 'NO_IDENTITY') {
      throw new AppError('IDENTITY_DOCUMENT_REQUIRED', 'mch.staffNeedsIdentity');
    }
  }
}
