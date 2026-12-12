/** Lệnh ngữ nghĩa cho UI; không cho nhân viên đưa chuỗi lệnh tùy ý vào MQTT. */
export const SERVICE_TEST_ACTIONS = [
  'SPRAY',
  'BUTTON',
  'LIGHT',
  'REPEAT',
  'PRIME',
  'CONTINUOUS',
  'STOP',
  'STATUS',
] as const;
export type ServiceTestAction = (typeof SERVICE_TEST_ACTIONS)[number];
export const SERVICE_TEST_CLIENT_LEASE_MS = 40000;
export const SERVICE_TEST_DEVICE_LEASE_MS = 8000;
export const SERVICE_TEST_PRIME_MAX_MS = 60000;
export const SERVICE_TEST_PING_MS = 2000;
export function serviceTestAction(
  input: {
    action: ServiceTestAction;
    slot?: number;
    durationMs?: number;
    runForMs?: number;
  },
  slotDuration: number | null = null,
): { wire: string; runForMs: number } | null {
  if (input.action === 'STOP') return { wire: 'STOP', runForMs: 0 };
  if (input.action === 'STATUS') return { wire: 'SHOW', runForMs: 0 };
  const slot = input.slot;
  if (!Number.isInteger(slot) || slot! < 1 || slot! > 5) return null;
  if (input.action === 'SPRAY') return { wire: `SPRAY ${slot}`, runForMs: 0 };
  if (input.action === 'CONTINUOUS') return { wire: `CONTINUOUS ${slot}`, runForMs: 0 };
  if (input.action === 'REPEAT') {
    const duration = input.runForMs ?? 0;
    return Number.isInteger(duration) && duration >= 0 && duration <= 3600000
      ? { wire: `REPEAT ${slot}`, runForMs: duration }
      : null;
  }
  const duration =
    input.action === 'BUTTON'
      ? (slotDuration ?? 100)
      : (input.durationMs ?? (input.action === 'LIGHT' ? 1000 : 10000));
  const max =
    input.action === 'PRIME' ? SERVICE_TEST_PRIME_MAX_MS : input.action === 'LIGHT' ? 3000 : 3499;
  if (!Number.isInteger(duration) || duration < 1 || duration > max) return null;
  return {
    wire: `${input.action === 'BUTTON' ? 'CYCLE' : input.action} ${slot} ${duration}`,
    runForMs: 0,
  };
}
