/**
 * Log kết nối MQTT không được lộ mật khẩu broker (NFR-SEC-05). Staging truyền credential của
 * backend qua MQTT_URL (infra/staging/docker-compose.yml).
 */
import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  MqttClientAdapter,
  redactBrokerUrl,
} from '../../apps/api/src/adapters/mqtt/mqtt.client.js';

const handlers = vi.hoisted(() => new Map<string, () => void>());
vi.mock('mqtt', () => ({
  connect: () => ({
    on: (event: string, handler: () => void) => {
      handlers.set(event, handler);
    },
  }),
}));

describe('MQTT — ẩn mật khẩu trong URL broker khi ghi log', () => {
  it('nhánh mất kết nối thật của adapter không ghi mật khẩu broker', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    try {
      const adapter = new MqttClientAdapter();
      adapter.connect('mqtt://scent-backend:private-test-password@broker:1883', 'observer-test');
      handlers.get('offline')!();
      expect(warn).toHaveBeenCalled();
      const shown = warn.mock.calls.flat().join(' ');
      expect(shown).toContain('***');
      expect(shown).not.toContain('private-test-password');
    } finally {
      warn.mockRestore();
    }
  });
  it('thay mật khẩu bằng *** và giữ user, host, cổng', () => {
    const shown = redactBrokerUrl('mqtt://scent-backend:s3cr3t-value@mqtt:1883');
    expect(shown).toBe('mqtt://scent-backend:***@mqtt:1883');
    expect(shown).not.toContain('s3cr3t-value');
  });

  it('giữ nguyên URL không có credential (máy dev)', () => {
    expect(redactBrokerUrl('mqtt://localhost:1883')).toBe('mqtt://localhost:1883');
  });

  it('không in lại chuỗi không phải URL, vì chuỗi đó có thể chứa bí mật', () => {
    expect(redactBrokerUrl('broker scent-backend:s3cr3t-value')).not.toContain('s3cr3t-value');
  });
});
