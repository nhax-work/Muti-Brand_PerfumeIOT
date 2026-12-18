import { z } from 'zod';

const Common = z.object({
  schema_version: z.literal(1),
  machine_serial: z.string().min(1).max(100),
  ts: z.string().datetime({ offset: true }),
});

const ConnectionId = z.string().regex(/^[0-9a-f]{8,32}$/);

export const HeartbeatMessage = Common.extend({
  firmware_version: z.string().min(1).max(100),
  configuration_version: z.number().int().nonnegative(),
  operating_mode: z.enum(['NORMAL', 'MAINTENANCE', 'DISABLED', 'TEST']),
  uptime_sec: z.number().int().nonnegative().optional(),
  connection_id: ConnectionId.optional(),
});

/** Tin di chúc broker phát thay thiết bị khi kết nối mất đột ngột (mqtt.md §2.1, ADR-0062 mục 8). */
export const StatusMessage = Common.extend({
  state: z.literal('OFFLINE'),
  connection_id: ConnectionId,
});

export const BottlePresence = z
  .object({
    state: z.enum(['PRESENT', 'ABSENT', 'UNKNOWN']),
    sample_valid: z.boolean(),
    sample_age_ms: z.number().int().nonnegative().max(4294967295).nullable(),
  })
  .refine(
    (bottle) =>
      bottle.state === 'UNKNOWN' ||
      (bottle.sample_valid && bottle.sample_age_ms !== null && bottle.sample_age_ms <= 100),
    'Known bottle state requires a valid fresh input sample',
  );

export const TelemetryMessage = Common.extend({
  door_open: z.boolean(),
  wifi: z
    .object({
      connected: z.boolean(),
      ssid: z.string().min(1).max(32).nullable(),
      role: z.enum(['PRIMARY', 'BACKUP', 'UNKNOWN']),
      rssi_dbm: z.number().int().min(-127).max(0).nullable().optional(),
      channel: z.number().int().min(1).max(14).nullable().optional(),
    })
    .refine(
      (wifi) => wifi.connected === (wifi.ssid !== null),
      'SSID must match Wi-Fi connection state',
    )
    .optional(),
  door_alarm: z
    .object({
      sensor_present: z.boolean(),
      authorized: z.boolean(),
      buzzer_on: z.boolean(),
      inputs_valid: z.boolean().optional(),
      door_1_open: z.boolean().optional(),
      door_2_open: z.boolean().optional(),
    })
    .optional(),
  power_status: z.enum(['AC', 'BATTERY', 'LOW_BATTERY']),
  driver: z
    .object({
      healthy: z.boolean(),
      hard_timeout: z.boolean(),
      fault_code: z.enum([
        'NONE',
        'ACTUATOR_FAULT',
        'HARD_TIMEOUT',
        'WRITE_ERROR',
        'READ_SHORT',
        'READ_MISMATCH',
      ]),
      pcf_expected: z.number().int().min(0).max(65535),
      pcf_actual: z.number().int().min(0).max(65535),
      i2c_detail: z.number().int().min(0).max(255),
    })
    .optional(),
  slots: z
    .array(
      z.object({
        slot_number: z.number().int().positive(),
        actuator_status: z.enum(['IDLE', 'RUNNING', 'FAULT']),
        bottle_presence: BottlePresence.optional(),
        estimated_remaining_ml: z.number().finite().nonnegative().optional(),
      }),
    )
    .max(100)
    .refine(
      (slots) => new Set(slots.map((s) => s.slot_number)).size === slots.length,
      'Duplicate slot numbers',
    ),
}).superRefine((message, ctx) => {
  const alarm = message.door_alarm;
  if (
    alarm?.sensor_present &&
    alarm.inputs_valid !== false &&
    typeof alarm.door_1_open === 'boolean' &&
    typeof alarm.door_2_open === 'boolean' &&
    message.door_open !== (alarm.door_1_open || alarm.door_2_open)
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['door_open'],
      message: 'door_open must match the two independent door states',
    });
  }
});

export const EventMessage = Common.extend({
  device_event_id: z.string().min(1).max(150),
  event_type: z.enum([
    'BOOT',
    'SHUTDOWN',
    'RECONNECTED',
    'MODE_CHANGED',
    'SENSOR_ERROR',
    'DISPENSE_ERROR',
    'DOOR_OPENED',
    'DOOR_CLOSED',
  ]),
  payload: z.record(z.unknown()).optional(),
});

export type Heartbeat = z.infer<typeof HeartbeatMessage>;
export type DeviceStatus = z.infer<typeof StatusMessage>;
export type Telemetry = z.infer<typeof TelemetryMessage>;
export type DeviceEvent = z.infer<typeof EventMessage>;

/** A shared driver fault gates every load, even if a client supplied stale IDLE slot values. */
export function telemetrySlots(message: Telemetry): Telemetry['slots'] {
  if (!message.driver || (message.driver.healthy && !message.driver.hard_timeout))
    return message.slots;
  return message.slots.map((slot) => ({ ...slot, actuator_status: 'FAULT' }));
}
