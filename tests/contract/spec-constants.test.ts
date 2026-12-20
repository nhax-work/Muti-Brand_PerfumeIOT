/**
 * Hằng ngưỡng và mã lỗi đã sinh trong apps/api — cùng bản hằng ngưỡng của apps/kiosk, apps/admin-web — phải khớp
 * đúng đặc tả.
 *
 * Đỏ nghĩa là ai đó sửa spec/constraints.md hoặc spec/errors.md mà quên `npm run spec:generate` —
 * hoặc tệ hơn, sửa tay file .generated.ts.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SPEC_CONSTRAINTS } from '../../apps/api/src/shared/config/constraints.generated.js';
import { ERROR_CODES } from '../../apps/api/src/shared/errors/codes.generated.js';
import { SPEC_CONSTRAINTS as ADMIN_CONSTRAINTS } from '../../apps/admin-web/src/shared/constraints.generated.js';
import { SPEC_CONSTRAINTS as KIOSK_CONSTRAINTS } from '../../apps/kiosk/src/shared/config/constraints.generated.js';
import { readConstraints, readErrorCodes } from '../../scripts/lib/spec-tables.js';

describe('mã đã sinh khớp đặc tả', () => {
  it('hằng ngưỡng khớp spec/constraints.md', () => {
    const fromSpec = Object.fromEntries(readConstraints().map((c) => [c.name, c.value]));
    expect(SPEC_CONSTRAINTS).toEqual(fromSpec);
    expect(KIOSK_CONSTRAINTS).toEqual(fromSpec);
    expect(ADMIN_CONSTRAINTS).toEqual(fromSpec);
  });

  it('bản Dart của apps/kiosk-app khớp spec/constraints.md (ADR-0033)', () => {
    const dart = readFileSync('apps/kiosk-app/lib/generated/constraints.g.dart', 'utf8');
    const fromDart = Object.fromEntries(
      [...dart.matchAll(/static const \S+ ([A-Z][A-Z0-9_]+) = (.+);/g)].map(([, name, raw]) => [
        name,
        JSON.parse(raw ?? 'null') as unknown,
      ]),
    );
    expect(fromDart).toEqual(Object.fromEntries(readConstraints().map((c) => [c.name, c.value])));
  });

  it('mã lỗi và HTTP status khớp spec/errors.md', () => {
    const fromSpec = Object.fromEntries(readErrorCodes().map((c) => [c.code, c.httpStatus]));
    expect(ERROR_CODES).toEqual(fromSpec);
  });

  it('test_NFR_REL_04_firmware_wifi_timing_matches_spec', () => {
    const header = readFileSync('arduino/ScentStationValveDevice/WifiTiming.generated.h', 'utf8');
    const fromFirmware = Object.fromEntries(
      [...header.matchAll(/static constexpr uint32_t ([A-Z_]+) = (\d+)U;/g)].map(
        ([, name, raw]) => [name, Number(raw)],
      ),
    );
    expect(fromFirmware).toEqual({
      WIFI_CONNECT_TIMEOUT_MS: SPEC_CONSTRAINTS.WIFI_CONNECT_TIMEOUT_MS,
      WIFI_CLOUD_UNREACHABLE_MS: SPEC_CONSTRAINTS.WIFI_CLOUD_UNREACHABLE_MS,
      WIFI_PRIMARY_PROBE_MS: SPEC_CONSTRAINTS.WIFI_PRIMARY_PROBE_MS,
    });
  });

  it('thời gian xịt mặc định và cutoff firmware khớp cấu hình backend', () => {
    const firmware = readFileSync('arduino/ScentStationValveDevice/PumpTiming.h', 'utf8');
    const duration = firmware.match(/constexpr uint32_t DEFAULT_RUN_MS = (\d+);/);
    expect(duration).not.toBeNull();
    expect(Number(duration?.[1])).toBe(SPEC_CONSTRAINTS.ACTUATOR_RUN_MS);
    const cutoff = firmware.match(/constexpr uint32_t MAX_CYCLE_MS = (\d+);/);
    expect(Number(cutoff?.[1])).toBe(SPEC_CONSTRAINTS.ACTUATOR_MAX_MS);
  });

  it('các ngưỡng mà module xác thực phụ thuộc đều có mặt', () => {
    for (const name of [
      'ACCESS_TOKEN_TTL_MIN',
      'REFRESH_TOKEN_TTL_DAYS',
      'LOGIN_LOCKOUT_ATTEMPTS',
      'LOGIN_LOCKOUT_MIN',
      'SESSION_REVOKE_MAX_SEC',
      'REAUTH_TOKEN_TTL_SEC',
    ]) {
      expect(SPEC_CONSTRAINTS).toHaveProperty(name);
    }
  });
});
