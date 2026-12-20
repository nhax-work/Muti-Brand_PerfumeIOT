import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('./constraints.generated');
  vi.resetModules();
});

it('test_FR_ORD_08_35_payment_timeout_and_busy_retry_are_independent_of_heartbeat', async () => {
  vi.doMock('./constraints.generated', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./constraints.generated')>();
    return {
      ...actual,
      SPEC_CONSTRAINTS: { ...actual.SPEC_CONSTRAINTS, HEARTBEAT_INTERVAL_SEC: 1 },
    };
  });
  const { config } = await import('./index');
  expect(config.requestTimeoutMs).toBe(30_000);
  expect(config.busyRetryMs).toBe(30_000);
  expect(config.catalogPollMs).toBe(2_000);
  expect(config.requestTimeoutMs).toBeGreaterThan(config.catalogPollMs);
});
