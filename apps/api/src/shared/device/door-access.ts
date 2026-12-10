import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../clock.js';

/** Quyền mở tạm thuộc tiến trình API duy nhất (ADR-0003); restart thu hồi, không tự cấp lại. */
@Injectable()
export class DoorAccessStore {
  private readonly grants = new Map<string, number>();
  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  until(machineId: string): number | null {
    const until = this.grants.get(machineId);
    if (until === undefined) return null;
    if (until <= this.clock.now().getTime()) {
      this.grants.delete(machineId);
      return null;
    }
    return until;
  }

  set(machineId: string, seconds: number): void {
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 600)
      throw new Error('Invalid door access duration');
    if (seconds === 0) this.grants.delete(machineId);
    else this.grants.set(machineId, this.clock.now().getTime() + seconds * 1000);
  }

  activeMachineIds(): string[] {
    return [...this.grants.keys()].filter((id) => this.until(id) !== null);
  }
}
