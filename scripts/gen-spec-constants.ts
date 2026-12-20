/**
 * Sinh hằng ngưỡng và mã lỗi cho apps/api từ đặc tả.
 *
 *   npm run spec:generate
 *
 * `spec/constraints.md` và `spec/errors.md` là nguồn duy nhất (spec/PROJECT.md Mục 3). Sinh mã từ
 * chúng thay vì chép tay nghĩa là:
 *   - ngưỡng không bao giờ bị hardcode ở chỗ thứ hai;
 *   - `new AppError('MA_KHONG_CO')` là lỗi BIÊN DỊCH — quy tắc "agent không được tự nghĩ mã lỗi"
 *     được cưỡng chế bằng kiểu chứ không bằng trí nhớ.
 *
 * `tests/contract/spec-constants.test.ts` báo đỏ nếu quên chạy lại sau khi sửa đặc tả.
 */

import { writeFileSync } from 'node:fs';
import { readConstraints, readErrorCodes } from './lib/spec-tables.js';

const HEADER = (source: string) =>
  `// SINH TỰ ĐỘNG từ ${source} bằng \`npm run spec:generate\`. KHÔNG SỬA TAY.\n` +
  `// Muốn đổi: sửa ${source} rồi chạy lại lệnh trên.\n\n`;

/**
 * Mỗi ứng dụng một bản, cùng nội dung. Không đặt vào `packages/contracts` vì gói đó chỉ chứa kiểu
 * ("hằng số thuộc về ứng dụng, không thuộc về contract"); không để kiosk import từ `apps/api` vì
 * client không được chạm ruột server. `tests/contract/spec-constants.test.ts` kiểm mọi bản.
 */
const CONSTRAINT_TARGETS = [
  'apps/api/src/shared/config/constraints.generated.ts',
  'apps/kiosk/src/shared/config/constraints.generated.ts',
  // Web quản trị cần ngưỡng hiện cho người dùng, ví dụ hạn xử lý khiếu nại (ADR-0012).
  'apps/admin-web/src/shared/constraints.generated.ts',
] as const;

const constraints = readConstraints();
const constraintsSource =
  HEADER('spec/constraints.md') +
  'export const SPEC_CONSTRAINTS = {\n' +
  constraints.map((c) => `  ${c.name}: ${JSON.stringify(c.value)},\n`).join('') +
  '} as const;\n\n' +
  'export type ConstraintName = keyof typeof SPEC_CONSTRAINTS;\n';
for (const target of CONSTRAINT_TARGETS) {
  writeFileSync(target, constraintsSource);
}

// Lịch Wi-Fi chạy tại ESP, không nhận các ngưỡng này qua cấu hình MQTT.
const WIFI_CONSTRAINT_NAMES = [
  'WIFI_CONNECT_TIMEOUT_MS',
  'WIFI_CLOUD_UNREACHABLE_MS',
  'WIFI_PRIMARY_PROBE_MS',
] as const;
writeFileSync(
  'arduino/ScentStationValveDevice/WifiTiming.generated.h',
  HEADER('spec/constraints.md') +
    '#pragma once\n#include <stdint.h>\n\nnamespace WifiTiming {\n' +
    WIFI_CONSTRAINT_NAMES.map((name) => {
      const value = constraints.find((c) => c.name === name)?.value;
      if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
        throw new Error(`Ngưỡng ${name} phải là số nguyên dương trong spec/constraints.md`);
      }
      return `  static constexpr uint32_t ${name} = ${value}U;\n`;
    }).join('') +
    '}\n',
);

/**
 * Bản Dart cho ứng dụng kiosk Flutter (ADR-0033). Giữ nguyên tên hằng như đặc tả để tìm được bằng
 * grep ở mọi ứng dụng. `tests/contract/spec-constants.test.ts` kiểm cả bản này.
 */
export const DART_CONSTRAINT_TARGET = 'apps/kiosk-app/lib/generated/constraints.g.dart';
const dartValue = (v: number | readonly number[]): string =>
  Array.isArray(v) ? `[${v.join(', ')}]` : String(v);
const dartType = (v: number | readonly number[]): string => {
  const all = Array.isArray(v) ? v : [v];
  const scalar = all.every((n) => Number.isInteger(n)) ? 'int' : 'double';
  return Array.isArray(v) ? `List<${scalar}>` : scalar;
};
writeFileSync(
  DART_CONSTRAINT_TARGET,
  HEADER('spec/constraints.md') +
    '// ignore_for_file: constant_identifier_names\n\n' +
    '/// Ngưỡng số của hệ thống — đọc ở đây, không viết số thẳng trong mã (spec/PROJECT.md Mục 3).\n' +
    'abstract final class SpecConstraints {\n' +
    constraints
      .map((c) => `  static const ${dartType(c.value)} ${c.name} = ${dartValue(c.value)};\n`)
      .join('') +
    '}\n',
);

const codes = readErrorCodes();
writeFileSync(
  'apps/api/src/shared/errors/codes.generated.ts',
  HEADER('spec/errors.md') +
    '/** Mã lỗi -> HTTP status. `null` là mã do thiết bị trả về, không đi qua HTTP. */\n' +
    'export const ERROR_CODES = {\n' +
    codes.map((c) => `  ${c.code}: ${c.httpStatus},\n`).join('') +
    '} as const;\n\n' +
    'export type ErrorCode = keyof typeof ERROR_CODES;\n',
);

console.log(`Đã sinh ${constraints.length} hằng ngưỡng và ${codes.length} mã lỗi.`);
