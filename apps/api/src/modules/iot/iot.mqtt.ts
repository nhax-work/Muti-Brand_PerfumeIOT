import { Inject, Injectable, Logger } from '@nestjs/common';
import { MqttClientAdapter } from '../../adapters/mqtt/mqtt.client.js';
import { allDevicesTopic, deviceTopic, serialFromTopic } from '../../adapters/mqtt/topics.js';
import { EventMessage, HeartbeatMessage, StatusMessage, TelemetryMessage } from './iot.messages.js';
import { IotService } from './iot.service.js';

type InboundSuffix = 'heartbeat' | 'status' | 'telemetry' | 'event';

@Injectable()
export class IotMqttGateway {
  private readonly logger = new Logger('IOT/MQTT');
  private started = false;
  private running = false;

  constructor(
    @Inject(MqttClientAdapter) private readonly mqtt: MqttClientAdapter,
    @Inject(IotService) private readonly iot: IotService,
  ) {}

  start(): void {
    if (this.started) return;
    this.started = true;
    for (const suffix of ['heartbeat', 'status', 'telemetry', 'event'] as const) {
      // Di chúc và event là QoS 1 (mqtt.md §1): mất một tin di chúc thì phải chờ MACHINE_OFFLINE_SEC.
      const qos = suffix === 'event' || suffix === 'status' ? 1 : 0;
      this.mqtt.subscribe(allDevicesTopic(suffix), qos, (topic, payload) =>
        this.receive(suffix, topic, payload),
      );
    }
  }

  async tick(): Promise<boolean> {
    if (this.running) return false;
    this.running = true;
    try {
      await this.iot.sweepConnections();
      if (this.mqtt.connected) {
        await this.iot.syncConfigurations((message) =>
          this.mqtt.publish(deviceTopic(message.machineSerial, 'config'), message.payload, {
            qos: 1,
            retain: true,
          }),
        );
        return true;
      }
      return false;
    } catch (error) {
      this.logger.error(`Device synchronization failed: ${String(error)}`);
      return false;
    } finally {
      this.running = false;
    }
  }

  /**
   * FR-IOT-06: đẩy lại cấu hình một máy theo yêu cầu người vận hành. Chưa nối broker thì chỉ tăng
   * version — nhịp đồng bộ kế tiếp publish khi có kết nối.
   *
   * @returns version mới, `null` nếu máy không tồn tại
   */
  pushConfig(machineId: string): Promise<number | null> {
    return this.iot.pushConfiguration(
      machineId,
      this.mqtt.connected
        ? (message) =>
            this.mqtt.publish(deviceTopic(message.machineSerial, 'config'), message.payload, {
              qos: 1,
              retain: true,
            })
        : null,
    );
  }

  private async receive(suffix: InboundSuffix, topic: string, payload: Buffer): Promise<void> {
    await this.mqtt.observeInbound(topic, payload, () => this.ingest(suffix, topic, payload));
  }

  diagnostics(serial: string) {
    return this.mqtt.diagnostics(serial);
  }

  private async ingest(suffix: InboundSuffix, topic: string, payload: Buffer): Promise<boolean> {
    const serial = serialFromTopic(topic, suffix);
    if (!serial || payload.length > 65536) return false;
    let raw: unknown;
    try {
      raw = JSON.parse(payload.toString('utf8'));
    } catch {
      return false;
    }
    if (suffix === 'heartbeat') {
      const message = HeartbeatMessage.safeParse(raw);
      if (message.success && message.data.machine_serial === serial)
        return this.iot.heartbeat(message.data);
    } else if (suffix === 'status') {
      const message = StatusMessage.safeParse(raw);
      if (message.success && message.data.machine_serial === serial)
        return this.iot.connectionWill(message.data);
    } else if (suffix === 'telemetry') {
      const message = TelemetryMessage.safeParse(raw);
      if (message.success && message.data.machine_serial === serial)
        return this.iot.telemetry(message.data);
    } else {
      const message = EventMessage.safeParse(raw);
      if (message.success && message.data.machine_serial === serial)
        return this.iot.event(message.data);
    }
    return false;
  }
}
