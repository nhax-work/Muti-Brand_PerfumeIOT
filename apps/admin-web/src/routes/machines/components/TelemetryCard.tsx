import { DashboardOutlined } from '@ant-design/icons';
import { Alert, Card, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import type { MessageKey } from '@scentstation/i18n';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import {
  type DeviceEvent,
  type MachineSlot,
  type SensorReading,
  useDeviceEvents,
  useSensorReadings,
} from '../api';

/** Loại số đo backend ghi từ bản tin telemetry (`iot.service.ts`, spec/contracts/mqtt.md). */
const READING_TYPES = [
  'ESTIMATED_REMAINING_ML',
  'ACTUATOR_STATUS',
  'BOTTLE_PRESENT',
  'DRIVER_STATUS',
  'DOOR_OPEN',
  'DOOR_1_OPEN',
  'DOOR_2_OPEN',
  'DOOR_ALARM',
  'POWER_STATUS',
  'WIFI_STATUS',
] as const;

/** Sự kiện cần người vận hành chú ý. */
const ERROR_EVENTS = new Set(['SENSOR_ERROR', 'DISPENSE_ERROR', 'CONNECTION_LOST']);
const EVENT_LABELS: Record<string, MessageKey> = {
  CONNECTION_LOST: 'ui.machineEventLost',
  CONNECTION_UNSTABLE: 'ui.machineEventUnstable',
  CONNECTION_RESTORED: 'ui.machineEventRestored',
  DEVICE_RESTARTED: 'ui.machineEventRestarted',
};

/**
 * Telemetry và sự kiện thiết bị của máy (FR-IOT-04, 05, FR-MNT-08) — dữ liệu chẩn đoán cho Operations
 * Staff. Giá trị hiển thị nguyên văn máy chủ trả về (FE5).
 */
export function TelemetryCard({
  machineId,
  slots,
}: {
  machineId: string;
  slots: readonly MachineSlot[];
}) {
  const { t } = useI18n();
  const slotNumber = new Map(slots.map((s) => [s.id, s.slotNumber]));

  return (
    <Card
      className="premium-card"
      style={{ marginTop: 24 }}
      title={
        <Space>
          <DashboardOutlined style={{ color: '#0284c7' }} />
          <span>{t('ui.telemetryTitle')}</span>
        </Space>
      }
    >
      <Tabs
        items={[
          {
            key: 'readings',
            label: t('ui.telemetryReadings'),
            children: <ReadingsTab machineId={machineId} slotNumber={slotNumber} slots={slots} />,
          },
          {
            key: 'events',
            label: t('ui.telemetryEvents'),
            children: <EventsTab machineId={machineId} />,
          },
        ]}
      />
    </Card>
  );
}

function ReadingsTab({
  machineId,
  slots,
  slotNumber,
}: {
  machineId: string;
  slots: readonly MachineSlot[];
  slotNumber: ReadonlyMap<string, number>;
}) {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [slotId, setSlotId] = useState<string | undefined>();
  const [readingType, setReadingType] = useState<string | undefined>();
  const { data, isLoading } = useSensorReadings(machineId, {
    page,
    ...(slotId ? { slotId } : {}),
    ...(readingType ? { readingType } : {}),
  });

  const columns: ColumnsType<SensorReading> = [
    { title: t('ui.telemetryAt'), key: 'at', render: (_, r) => formatDateTime(r.measuredAt) },
    {
      title: t('ui.mySlotsSlot'),
      key: 'slot',
      render: (_, r) =>
        r.slotId ? `#${slotNumber.get(r.slotId) ?? '?'}` : t('ui.telemetryMachine'),
    },
    {
      title: t('ui.telemetryType'),
      key: 'type',
      render: (_, r) =>
        /^DOOR_[12]_OPEN$/.test(r.readingType)
          ? t('ui.doorNumber', { door: r.readingType.charAt(5) })
          : r.readingType,
    },
    {
      title: t('ui.telemetryValue'),
      key: 'value',
      render: (_, r) => {
        if (r.readingType === 'WIFI_STATUS')
          return typeof r.payload?.ssid === 'string'
            ? r.payload.ssid
            : t('ui.machineWifiDisconnected');
        if (/^DOOR_[12]_OPEN$/.test(r.readingType)) {
          const value = r.numericValue;
          return (
            <Tag color={value === 1 ? 'red' : value === 0 ? 'green' : 'default'}>
              {t(
                value === 1
                  ? 'ui.doorStateOpen'
                  : value === 0
                    ? 'ui.doorStateClosed'
                    : 'ui.doorStateUnknown',
              )}
            </Tag>
          );
        }
        if (r.readingType === 'BOTTLE_PRESENT') {
          const val = r.numericValue;
          return (
            <Tag color={val === 1 ? 'green' : val === 0 ? 'orange' : 'default'}>
              {val === 1 ? 'Có chai' : val === 0 ? 'Không có chai' : 'Chưa rõ'}
            </Tag>
          );
        }
        if (r.readingType === 'ACTUATOR_STATUS' && typeof r.payload?.actuator_status === 'string') {
          const status = r.payload.actuator_status;
          const valve = r.payload.valve_active;
          const pump = r.payload.pump_active;
          return (
            <Space size={4}>
              <Tag color={status === 'FAULT' ? 'red' : status === 'RUNNING' ? 'blue' : 'green'}>
                {status}
              </Tag>
              {typeof valve === 'boolean' && (
                <Tag color={valve ? 'blue' : 'default'}>{`Van: ${valve ? 'ON' : 'OFF'}`}</Tag>
              )}
              {typeof pump === 'boolean' && (
                <Tag color={pump ? 'blue' : 'default'}>{`Bơm: ${pump ? 'ON' : 'OFF'}`}</Tag>
              )}
            </Space>
          );
        }
        if (r.readingType === 'DRIVER_STATUS' && r.payload) {
          const healthy = r.payload.healthy === true && r.payload.hard_timeout !== true;
          return (
            <Tag color={healthy ? 'green' : 'red'}>
              {String(r.payload.fault_code ?? (healthy ? 'NONE' : 'ACTUATOR_FAULT'))}
            </Tag>
          );
        }
        return r.numericValue === null || r.numericValue === undefined
          ? '—'
          : `${r.numericValue}${r.unit ? ` ${r.unit}` : ''}`;
      },
    },
  ];

  return (
    <>
      <Space style={{ marginBottom: 12 }} wrap>
        <Select<string>
          style={{ width: 160 }}
          value={slotId ?? 'ALL'}
          onChange={(v) => {
            setSlotId(v === 'ALL' ? undefined : v);
            setPage(1);
          }}
          options={[
            { value: 'ALL', label: t('ui.telemetryAllSlots') },
            ...slots.map((s) => ({ value: s.id, label: `Slot #${s.slotNumber}` })),
          ]}
        />
        <Select<string>
          style={{ width: 240 }}
          value={readingType ?? 'ALL'}
          onChange={(v) => {
            setReadingType(v === 'ALL' ? undefined : v);
            setPage(1);
          }}
          options={[
            { value: 'ALL', label: t('ui.telemetryAllTypes') },
            ...READING_TYPES.map((type) => ({ value: type, label: type })),
          ]}
        />
      </Space>
      <Table
        rowKey="id"
        size="small"
        loading={isLoading}
        columns={columns}
        dataSource={data?.items ?? []}
        expandable={{
          rowExpandable: (r) => Boolean(r.payload && Object.keys(r.payload).length),
          expandedRowRender: (r) => (
            <Typography.Text code>{JSON.stringify(r.payload)}</Typography.Text>
          ),
        }}
        locale={{ emptyText: t('ui.telemetryEmpty') }}
        pagination={{
          current: page,
          pageSize: 20,
          total: data?.meta.total ?? 0,
          onChange: setPage,
        }}
      />
    </>
  );
}

function EventsTab({ machineId }: { machineId: string }) {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const { data, isLoading } = useDeviceEvents(machineId, page);

  const columns: ColumnsType<DeviceEvent> = [
    { title: t('ui.telemetryAt'), key: 'at', render: (_, e) => formatDateTime(e.occurredAt) },
    {
      title: t('ui.telemetryType'),
      key: 'type',
      render: (_, e) => (
        <Tag
          color={
            ERROR_EVENTS.has(e.eventType)
              ? 'red'
              : e.eventType === 'CONNECTION_UNSTABLE'
                ? 'orange'
                : e.eventType === 'CONNECTION_RESTORED'
                  ? 'green'
                  : 'blue'
          }
        >
          {EVENT_LABELS[e.eventType] ? t(EVENT_LABELS[e.eventType]!) : e.eventType}
        </Tag>
      ),
    },
    {
      title: t('ui.telemetryPayload'),
      key: 'payload',
      render: (_, e) =>
        e.payload?.source === 'SERVER' ? (
          <Space orientation="vertical" size={0}>
            {typeof e.payload.last_heartbeat_at === 'string' && (
              <Typography.Text>
                {t('ui.machineEventLastHeartbeat', {
                  at: formatDateTime(e.payload.last_heartbeat_at),
                })}
              </Typography.Text>
            )}
            {typeof e.payload.heartbeat_gap_sec === 'number' && (
              <Typography.Text>
                {t('ui.machineEventGap', { seconds: e.payload.heartbeat_gap_sec })}
              </Typography.Text>
            )}
            <Typography.Text type="secondary">{t('ui.machineEventCauseUnknown')}</Typography.Text>
          </Space>
        ) : e.payload && Object.keys(e.payload).length > 0 ? (
          <Typography.Text code style={{ fontSize: 12, wordBreak: 'break-word' }}>
            {JSON.stringify(e.payload)}
          </Typography.Text>
        ) : (
          '—'
        ),
    },
    {
      title: t('ui.telemetryReceivedAt'),
      key: 'received',
      render: (_, e) => formatDateTime(e.receivedAt),
    },
  ];

  return (
    <Space orientation="vertical" style={{ width: '100%' }}>
      <Alert type="info" showIcon message={t('ui.machineEventHelp')} />
      <Table
        rowKey="id"
        size="small"
        loading={isLoading}
        columns={columns}
        dataSource={data?.items ?? []}
        expandable={{
          rowExpandable: (e) => !!e.payload && Object.keys(e.payload).length > 0,
          expandedRowRender: (e) => (
            <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {JSON.stringify(e.payload, null, 2)}
            </pre>
          ),
        }}
        locale={{ emptyText: t('ui.telemetryEventsEmpty') }}
        pagination={{
          current: page,
          pageSize: 20,
          total: data?.meta.total ?? 0,
          onChange: setPage,
        }}
      />
    </Space>
  );
}
