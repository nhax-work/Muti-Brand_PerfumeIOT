import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildTestCommand, validateTestAction } from '../../scripts/lib/device-test-command.js';
import { createCommandVerifier } from '../../scripts/lib/command-verifier.js';

describe('Lệnh test qua Wi-Fi', () => {
  it.each([
    'TEST ON',
    'TEST OFF',
    'STOP',
    'SHOW',
    'RUN 5',
    'SET 1 3499',
    'PRIME 5 60000',
    'LIGHT 1 1',
    'LIGHT 5 3000',
    'CYCLE 1 2000',
    'CYCLE 5 3499',
  ])('chấp nhận %s', (action) => expect(validateTestAction(action)).toBe(action));
  it.each([
    'FLOW 1 FOREVER',
    'REPEAT 1',
    'FLOW 1 30',
    'CYCLE 0 2000',
    'CYCLE 6 2000',
    'CYCLE 1 0',
    'CYCLE 1 3500',
    'CYCLE 1 -1',
    'CYCLE 1 1.5',
    'CYCLE 1 2000 extra',
    'CYCLE 1',
    'RUN 0',
    'RUN 6',
    'SET 1 3500',
    'PRIME 1 60001',
    'PRIME 1 -1',
    'PRIME 1 0',
    'PRIME 1 1 extra',
    'PRIME 1 1.5',
    'LIGHT 0 1000',
    'LIGHT 6 1000',
    'LIGHT 1 0',
    'LIGHT 1 3001',
    'LIGHT 1 -1',
    'LIGHT 1 1.5',
    'LIGHT 1 1000 extra',
  ])('từ chối %s', (action) => expect(() => validateTestAction(action)).toThrow());
  it('chuẩn hóa khoảng trắng và chữ thường', () => {
    expect(validateTestAction(' prime   1  00100 ')).toBe('PRIME 1 100');
    expect(validateTestAction(' light   2  01000 ')).toBe('LIGHT 2 1000');
    expect(validateTestAction(' cycle  3  02000 ')).toBe('CYCLE 3 2000');
  });
  it('ký đúng payload, chống sửa lệnh và cấp token mới cho mỗi lần gửi', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const command = buildTestCommand('M001', 'PRIME 1 10000', pem, 0);
    const verifier = createCommandVerifier(publicKey);
    expect(command.expires_at).toBe('1970-01-01T00:00:20.000Z');
    expect(verifier.check(command).ok).toBe(true);
    expect(verifier.check({ ...command, action: 'PRIME 2 10000' }).ok).toBe(false);
    expect(buildTestCommand('M001', 'STOP', pem, 0).command_token).not.toBe(command.command_token);
    expect(() => buildTestCommand('M001/other', 'STOP', pem)).toThrow();
  });
});

describe('Lệnh lặp tại terminal USB', () => {
  const script = readFileSync('scripts/device-test.ps1', 'utf8');
  const pattern = script.match(/\$command -match '([^']+)'/)?.[1];
  it('script terminal cho phép REPEAT ở đúng năm slot', () => {
    expect(pattern).toBeDefined();
    for (let slot = 1; slot <= 5; ++slot)
      expect(new RegExp(pattern!).test(`REPEAT ${slot}`)).toBe(true);
    for (const duration of [1, 100, 250, 999, 1000, 2999, 3000, 3499])
      expect(new RegExp(pattern!).test(`REPEAT 1 ${duration}`)).toBe(true);
  });
  it.each([
    'REPEAT',
    'REPEAT 0',
    'REPEAT 6',
    'REPEAT -1',
    'REPEAT 1.5',
    'REPEAT 1 0',
    'REPEAT 1 3500',
    'REPEAT 1 -1',
    'REPEAT 1 1.5',
    'REPEAT 1 250 extra',
  ])('từ chối lệnh sai %s', (command) => expect(new RegExp(pattern!).test(command)).toBe(false));
});
