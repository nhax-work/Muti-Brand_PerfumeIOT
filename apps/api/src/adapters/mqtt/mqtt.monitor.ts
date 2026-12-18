import { createHash } from 'node:crypto';
import { systemClock, type Clock } from '../../shared/clock.js';
import { serialFromTopic, type DeviceTopicSuffix } from './topics.js';

type Field = string | number | boolean | null;
export interface MqttTraceMessage {
  id: string;
  at: string;
  direction: 'IN' | 'OUT';
  topic: string;
  kind: DeviceTopicSuffix;
  status: 'ACCEPTED' | 'IGNORED' | 'REJECTED' | 'SENT' | 'FAILED';
  fields: Record<string, Field>;
}
interface MachineTrace {
  since: string;
  touchedAt: number;
  received: number;
  sent: number;
  rejected: number;
  failed: number;
  heartbeat: MqttTraceMessage | null;
  config: MqttTraceMessage | null;
  telemetry: MqttTraceMessage | null;
  messages: MqttTraceMessage[];
}

/** Bộ đệm chẩn đoán hữu hạn, không lưu payload thô, chữ ký hoặc credential. */
export class MqttMonitor {
  static readonly MAX_MESSAGES = 100;
  static readonly MAX_MACHINES = 200;
  static readonly TTL_MS = 60 * 60 * 1000;
  private readonly machines = new Map<string, MachineTrace>();
  private sequence = 0;
  private connectedAt: string | null = null;
  private disconnectedAt: string | null = null;
  private errorAt: string | null = null;
  private reconnects = 0;
  private configured = false;

  constructor(private readonly clock: Clock = systemClock) {}

  configure() {
    this.configured = true;
  }
  connected() {
    if (this.connectedAt) ++this.reconnects;
    this.connectedAt = this.clock.now().toISOString();
  }
  disconnected() {
    this.disconnectedAt = this.clock.now().toISOString();
  }
  error() {
    this.errorAt = this.clock.now().toISOString();
  }

  record(
    topic: string,
    direction: MqttTraceMessage['direction'],
    status: MqttTraceMessage['status'],
    raw?: unknown,
  ) {
    const kinds: DeviceTopicSuffix[] = [
      'test/command',
      'test/result',
      'heartbeat',
      'status',
      'telemetry',
      'event',
      'config',
      'command',
      'command/result',
    ];
    const kind = kinds.find((suffix) => serialFromTopic(topic, suffix) !== null);
    if (!kind) return;
    const serial = serialFromTopic(topic, kind)!;
    if (
      serial.length > 100 ||
      /[+#]/.test(serial) ||
      [...serial].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
    )
      return;
    const now = this.clock.now();
    this.prune(now.getTime());
    const trace: MachineTrace = this.machines.get(serial) ?? {
      since: now.toISOString(),
      touchedAt: 0,
      received: 0,
      sent: 0,
      rejected: 0,
      failed: 0,
      heartbeat: null,
      config: null,
      telemetry: null,
      messages: [],
    };
    trace.touchedAt = now.getTime();
    const message: MqttTraceMessage = {
      id: String(++this.sequence),
      at: now.toISOString(),
      direction,
      topic,
      kind,
      status,
      fields: status === 'REJECTED' || status === 'FAILED' ? {} : summary(kind, raw),
    };
    if (direction === 'IN') ++trace.received;
    if (status === 'SENT') ++trace.sent;
    if (status === 'REJECTED') ++trace.rejected;
    if (status === 'FAILED') ++trace.failed;
    if (kind === 'heartbeat' && status === 'ACCEPTED') trace.heartbeat = message;
    if (kind === 'config' && status === 'SENT') trace.config = message;
    if (kind === 'telemetry' && status === 'ACCEPTED') trace.telemetry = message;
    trace.messages.push(message);
    if (trace.messages.length > MqttMonitor.MAX_MESSAGES) trace.messages.shift();
    this.machines.delete(serial);
    this.machines.set(serial, trace);
    while (this.machines.size > MqttMonitor.MAX_MACHINES)
      this.machines.delete(this.machines.keys().next().value!);
  }

  snapshot(serial: string, connected: boolean) {
    const now = this.clock.now();
    this.prune(now.getTime());
    const trace = this.machines.get(serial);
    return {
      observedAt: now.toISOString(),
      windowStartedAt: trace?.since ?? null,
      broker: {
        state: !this.configured
          ? ('DISABLED' as const)
          : connected
            ? ('CONNECTED' as const)
            : ('DISCONNECTED' as const),
        lastConnectedAt: this.connectedAt,
        lastDisconnectedAt: this.disconnectedAt,
        lastErrorAt: this.errorAt,
        reconnectCount: this.reconnects,
      },
      counters: {
        received: trace?.received ?? 0,
        sent: trace?.sent ?? 0,
        rejected: trace?.rejected ?? 0,
        failed: trace?.failed ?? 0,
      },
      latestHeartbeat: trace?.heartbeat ?? null,
      latestConfig: trace?.config ?? null,
      latestTelemetry: trace?.telemetry ?? null,
      messages: [...(trace?.messages ?? [])].reverse(),
    };
  }

  private prune(now: number) {
    for (const [serial, trace] of this.machines)
      if (now - trace.touchedAt >= MqttMonitor.TTL_MS) this.machines.delete(serial);
  }
}

/** Danh sách cho phép thay vì cố xóa một số tên khóa nhạy cảm khỏi JSON tùy ý. */
function summary(kind: DeviceTopicSuffix, raw: unknown): Record<string, Field> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const value = raw as Record<string, unknown>;
  const fields: Record<string, Field> = {};
  const pick = (from: Record<string, unknown>, key: string, label = key) => {
    const field = from[key];
    if (
      typeof field === 'boolean' ||
      (typeof field === 'number' && Number.isFinite(field)) ||
      (typeof field === 'string' && field.length <= 100)
    )
      fields[label] = field;
  };
  pick(value, 'ts', 'device_at');
  if (kind === 'heartbeat' || kind === 'config') {
    for (const key of [
      'configuration_version',
      'operating_mode',
      'firmware_version',
      'uptime_sec',
      'connection_id',
    ])
      pick(value, key);
  }
  if (kind === 'status') {
    pick(value, 'state');
    pick(value, 'connection_id');
  }
  if (kind === 'telemetry') {
    pick(value, 'door_open');
    pick(value, 'power_status');
    for (const [source, prefix, keys] of [
      ['wifi', 'wifi_', ['connected', 'ssid', 'role', 'rssi_dbm', 'channel']],
      [
        'door_alarm',
        '',
        ['sensor_present', 'inputs_valid', 'authorized', 'buzzer_on', 'door_1_open', 'door_2_open'],
      ],
    ] as const) {
      const nested = value[source];
      if (nested && typeof nested === 'object' && !Array.isArray(nested))
        for (const key of keys) pick(nested as Record<string, unknown>, key, `${prefix}${key}`);
    }
    if (Array.isArray(value.slots)) {
      for (const rawSlot of value.slots.slice(0, 100)) {
        if (!rawSlot || typeof rawSlot !== 'object') continue;
        const slot = rawSlot as Record<string, unknown>;
        if (
          !Number.isInteger(slot.slot_number) ||
          Number(slot.slot_number) < 1 ||
          Number(slot.slot_number) > 5
        )
          continue;
        const slotPrefix = `slot_${slot.slot_number}_`;
        pick(slot, 'actuator_status', `${slotPrefix}actuator_status`);
        pick(slot, 'estimated_remaining_ml', `${slotPrefix}estimated_remaining_ml`);
        if (!slot.bottle_presence || typeof slot.bottle_presence !== 'object') continue;
        const bottle = slot.bottle_presence as Record<string, unknown>;
        if (!['PRESENT', 'ABSENT', 'UNKNOWN'].includes(String(bottle.state))) continue;
        const prefix = `slot_${slot.slot_number}_bottle_`;
        pick(bottle, 'state', `${prefix}state`);
        pick(bottle, 'sample_valid', `${prefix}valid`);
        pick(bottle, 'sample_age_ms', `${prefix}age_ms`);
      }
    }
    if (value.driver && typeof value.driver === 'object') {
      const driver = value.driver as Record<string, unknown>;
      pick(driver, 'healthy', 'driver_healthy');
      pick(driver, 'fault_code');
      pick(driver, 'i2c_detail');
      for (const key of ['hard_timeout', 'pcf_expected', 'pcf_actual']) pick(driver, key);
    }
  }
  if (kind === 'event') pick(value, 'event_type');
  if (
    kind === 'command' ||
    kind === 'command/result' ||
    kind === 'test/command' ||
    kind === 'test/result'
  ) {
    for (const key of [
      'slot_number',
      'command_type',
      'stage',
      'success',
      'failure_code',
      'result_code',
    ])
      pick(value, key);
    if (typeof value.command_token === 'string')
      fields.command_ref = createHash('sha256')
        .update(value.command_token)
        .digest('hex')
        .slice(0, 12);
    if (kind === 'test/command' || kind === 'test/result')
      for (const key of [
        'action',
        'accepted',
        'test_mode',
        'pump_running',
        'continuous_running',
        'repeat_completed',
      ])
        pick(value, key);
  }
  return fields;
}
