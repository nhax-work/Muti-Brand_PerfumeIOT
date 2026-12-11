import { Space, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { MachineConnectionStatus, MachineOperatingMode } from '@scentstation/contracts';
import type { MessageKey, MessageParams } from '@scentstation/i18n';
import type { Location, Machine } from './api';
import { formatDateTime } from '@/shared/format';
import { RowActions } from '@/shared/table';
import {
  MACHINE_CONNECTION_COLOR as STATUS_COLOR_MAP,
  MACHINE_MODE_COLOR as MODE_COLOR_MAP,
} from '@/shared/status-colors';

export function getMachineColumns({
  t,
  locationsMap,
  refillMachineIds,
  onViewDetail,
}: {
  t: (key: MessageKey, params?: MessageParams) => string;
  locationsMap: ReadonlyMap<string, Location>;
  refillMachineIds?: ReadonlySet<string>;
  onViewDetail: (machine: Machine) => void;
}): ColumnsType<Machine> {
  return [
    {
      title: t('ui.serialNumber'),
      dataIndex: 'serialNumber',
      key: 'serialNumber',
      render: (val: string) => <Typography.Text strong>{val}</Typography.Text>,
    },
    {
      title: t('ui.displayName'),
      dataIndex: 'displayName',
      key: 'displayName',
    },
    {
      title: t('ui.location'),
      dataIndex: 'locationId',
      key: 'locationId',
      render: (locId: string) => {
        const loc = locationsMap.get(locId);
        return loc ? loc.name : '—';
      },
    },
    {
      title: t('ui.slotCount'),
      dataIndex: 'slotCount',
      key: 'slotCount',
      align: 'center',
    },
    {
      title: t('ui.connectionStatus'),
      dataIndex: 'status',
      key: 'status',
      align: 'center',
      render: (status: MachineConnectionStatus) => (
        <span style={{ display: 'inline-flex', alignItems: 'center' }}>
          <span className={`iot-status-dot ${status.toLowerCase()}`} />
          <Tag color={STATUS_COLOR_MAP[status]} style={{ margin: 0, fontWeight: 500 }}>
            {t(`machineStatus.${status}`)}
          </Tag>
        </span>
      ),
    },

    {
      title: t('ui.operatingMode'),
      dataIndex: 'operatingMode',
      key: 'operatingMode',
      align: 'center',
      render: (mode: MachineOperatingMode, record: Machine) => {
        const isRefilling = mode === 'NORMAL' && Boolean(refillMachineIds?.has(record.id));
        return (
          <Space size={4} wrap>
            {isRefilling ? (
              <Tag color="orange">{t('ui.machineRefilling')}</Tag>
            ) : (
              <Tag color={MODE_COLOR_MAP[mode]}>{t(`machineOperatingMode.${mode}`)}</Tag>
            )}
            {mode === 'DRAINING' &&
              record.drainingOrdersCount !== undefined &&
              record.drainingOrdersCount > 0 && (
                <Tag color="gold" style={{ fontWeight: 600 }}>
                  {t('ui.drainingOrdersCountBadge', { count: record.drainingOrdersCount })}
                </Tag>
              )}
          </Space>
        );
      },
    },
    {
      title: t('ui.lastSeenAt'),
      dataIndex: 'lastSeenAt',
      key: 'lastSeenAt',
      render: (val: string | null) =>
        val ? (
          formatDateTime(val)
        ) : (
          <Typography.Text type="secondary">{t('ui.never')}</Typography.Text>
        ),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      align: 'center',
      render: (_, record) => (
        <RowActions
          primary={{
            key: 'view',
            label: t('ui.viewDetail'),
            onClick: () => onViewDetail(record),
          }}
        />
      ),
    },
  ];
}
