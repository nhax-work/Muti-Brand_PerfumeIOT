/**
 * Adapter MQTT (ADR-0003 "Ba chỗ có seam" mục 2). Module DSP/IOT gọi lớp này, không gọi thẳng
 * thư viện `mqtt`.
 *
 * Không tự kết nối khi Nest khởi tạo: cửa vào MQTT (`entrypoints/mqtt.ts`) gọi `connect()` khi có
 * MQTT_URL. Nhờ vậy test tích hợp dựng AppModule mà không cần broker.
 *
 * Kết nối KHÔNG chặn: broker chưa lên thì API vẫn khởi động, thư viện tự thử lại, và mọi subscription
 * được đăng ký lại mỗi lần kết nối thành công. Ai cần biết đã sẵn sàng thì đọc `connected`.
 */

import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { connect, type MqttClient } from 'mqtt';
import { MqttMonitor } from './mqtt.monitor.js';

export type MqttMessageHandler = (topic: string, payload: Buffer) => Promise<void> | void;

export interface PublishOptions {
  readonly qos: 0 | 1;
  readonly retain?: boolean;
}

/**
 * URL broker để ghi log: thay mật khẩu bằng `***`. Ở staging/production MQTT_URL mang credential
 * của backend (`mqtt://user:pass@host`), log không được lộ bí mật (NFR-SEC-05).
 */
export function redactBrokerUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.password) parsed.password = '***';
    return parsed.toString();
  } catch {
    return '<MQTT_URL không hợp lệ>';
  }
}

interface Subscription {
  readonly pattern: string;
  readonly qos: 0 | 1;
  readonly handle: MqttMessageHandler;
}

@Injectable()
export class MqttClientAdapter implements OnApplicationShutdown {
  private readonly logger = new Logger('MQTT');
  private client: MqttClient | null = null;
  private readonly subscriptions: Subscription[] = [];
  private readonly monitor = new MqttMonitor();

  connect(url: string, clientId: string): void {
    if (this.client) return;
    this.monitor.configure();
    const client = connect(url, {
      clientId,
      // Phiên bền: broker giữ bản tin QoS 1 của topic đã subscribe trong lúc API khởi động lại.
      clean: false,
      reconnectPeriod: 2000,
      connectTimeout: 5000,
    });
    client.on('connect', () => {
      this.monitor.connected();
      this.logger.log(`Đã kết nối broker ${redactBrokerUrl(url)} (clientId=${clientId})`);
      for (const s of this.subscriptions) this.sendSubscribe(s);
    });
    // MQTT.js chỉ gửi PUBACK sau callback: commit DB trước khi xác nhận QoS 1 với broker.
    client.handleMessage = (packet, callback) => {
      this.dispatch(packet.topic, packet.payload as Buffer)
        .then(() => callback())
        .catch((error: unknown) => {
          const failure = error instanceof Error ? error : new Error(String(error));
          // Phiên clean=false giữ bản tin chưa ACK để broker gửi lại sau khi DB phục hồi.
          client.stream.destroy(failure);
          callback(failure);
        });
    };
    client.on('offline', () => {
      this.monitor.disconnected();
      this.logger.warn(`Mất kết nối broker ${redactBrokerUrl(url)}, đang thử lại…`);
    });
    client.on('close', () => this.monitor.disconnected());
    client.on('error', (error) => {
      this.monitor.error();
      this.logger.error(`Lỗi MQTT: ${error.message}`);
    });
    this.client = client;
  }

  get connected(): boolean {
    return this.client?.connected ?? false;
  }

  async publish(topic: string, message: unknown, options: PublishOptions): Promise<void> {
    try {
      if (!this.client?.connected) throw new Error('MQTT chưa kết nối');
      await this.client.publishAsync(topic, JSON.stringify(message), {
        qos: options.qos,
        retain: options.retain ?? false,
      });
      this.monitor.record(topic, 'OUT', 'SENT', message);
    } catch (error) {
      this.monitor.record(topic, 'OUT', 'FAILED');
      throw error;
    }
  }

  diagnostics(serial: string) {
    return this.monitor.snapshot(serial, this.connected);
  }

  /** Chỉ đánh dấu ACCEPTED sau khi schema, serial và xử lý nghiệp vụ đều thành công. */
  async observeInbound(
    topic: string,
    payload: Buffer,
    handle: () => Promise<boolean | 'IGNORED'>,
  ): Promise<void> {
    try {
      const accepted = await handle();
      let raw: unknown;
      if (accepted && payload.length <= 65536) raw = JSON.parse(payload.toString('utf8'));
      this.monitor.record(
        topic,
        'IN',
        accepted === 'IGNORED' ? 'IGNORED' : accepted ? 'ACCEPTED' : 'REJECTED',
        raw,
      );
    } catch (error) {
      this.monitor.record(topic, 'IN', 'FAILED');
      throw error;
    }
  }

  /** Đăng ký ngay nếu đang kết nối, và đăng ký lại sau mỗi lần kết nối lại. */
  subscribe(pattern: string, qos: 0 | 1, handle: MqttMessageHandler): void {
    const subscription = { pattern, qos, handle };
    this.subscriptions.push(subscription);
    if (this.client?.connected) this.sendSubscribe(subscription);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.client?.endAsync();
    this.client = null;
  }

  private sendSubscribe({ pattern, qos }: Subscription): void {
    this.client?.subscribe(pattern, { qos }, (error) => {
      if (error) this.logger.error(`Subscribe ${pattern} lỗi: ${error.message}`);
      else this.logger.log(`Đang nghe ${pattern}`);
    });
  }

  private async dispatch(topic: string, payload: Buffer): Promise<void> {
    for (const { pattern, handle } of this.subscriptions) {
      if (!topicMatches(pattern, topic)) continue;
      try {
        await handle(topic, payload);
      } catch (error) {
        this.logger.error(
          `Xử lý bản tin ${topic} lỗi: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw error;
      }
    }
  }
}

/** So topic với mẫu có `+` (một cấp) và `#` (mọi cấp còn lại). */
export function topicMatches(pattern: string, topic: string): boolean {
  const p = pattern.split('/');
  const t = topic.split('/');
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '#') return true;
    if (i >= t.length) return false;
    if (p[i] !== '+' && p[i] !== t[i]) return false;
  }
  return p.length === t.length;
}
