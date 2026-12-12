import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { MqttClientAdapter } from '../../adapters/mqtt/mqtt.client.js';
import { allDevicesTopic, deviceTopic, serialFromTopic } from '../../adapters/mqtt/topics.js';
import { DeviceTestService } from './device-test.service.js';

const Reply = z.object({
  machine_serial: z.string().min(1).max(100),
  command_token: z.string().min(1).max(100),
  accepted: z.boolean(),
  test_mode: z.boolean(),
  managed_test_version: z.number().int().min(1).max(100).optional(),
  session_id: z.string().uuid().optional(),
  sequence: z.number().int().positive().max(2147483647).optional(),
  pump_running: z.boolean().optional(),
  continuous_running: z.boolean().optional(),
  repeat_active: z.boolean().optional(),
  repeat_completed: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  test_slot: z.number().int().min(0).max(5).optional(),
  target_ms: z.number().int().nonnegative().max(60000).optional(),
  remaining_ms: z.number().int().nonnegative().max(60000).optional(),
  door_open: z.boolean().optional(),
  cycle_state: z.enum(['OFF', 'WAITING', 'RUNNING', 'FINISHED']).optional(),
  cycle_slot: z.number().int().min(0).max(5).optional(),
  driver: z
    .object({ healthy: z.boolean(), hard_timeout: z.boolean(), fault_code: z.string().max(100) })
    .optional(),
});

@Injectable()
export class DeviceTestMqttGateway {
  private started = false;
  private running = false;
  private readonly logger = new Logger('TEST/MQTT');
  constructor(
    @Inject(MqttClientAdapter) private readonly mqtt: MqttClientAdapter,
    @Inject(DeviceTestService) private readonly tests: DeviceTestService,
  ) {}
  get connected() {
    return this.mqtt.connected;
  }
  start() {
    if (this.started) return;
    this.started = true;
    this.mqtt.subscribe(allDevicesTopic('test/result'), 0, (topic, payload) =>
      this.mqtt.observeInbound(topic, payload, async () => {
        const serial = serialFromTopic(topic, 'test/result');
        if (!serial || payload.length > 16384) return false;
        let raw: unknown;
        try {
          raw = JSON.parse(payload.toString('utf8'));
        } catch {
          return false;
        }
        const reply = Reply.safeParse(raw);
        if (!reply.success || reply.data.machine_serial !== serial) return false;
        return this.tests.result(serial, reply.data);
      }),
    );
  }
  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.tests.tick(this.mqtt.connected, (message) =>
        this.mqtt.publish(deviceTopic(message.serial, 'test/command'), message.payload, {
          qos: 1,
          retain: false,
        }),
      );
    } catch {
      this.logger.error('Không hoàn tất nhịp giám sát TEST; lease thiết bị vẫn bắt buộc.');
    } finally {
      this.running = false;
    }
  }
}
