import { RightOutlined } from '@ant-design/icons';
import { Button, Space, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { MachineConnectionStatus, MachineOperatingMode } from '@scentstation/contracts';
import type { MessageKey, MessageParams } from '@scentstation/i18n';
import type { Location, Machine } from './api';
import { formatDateTime } from '@/shared/format';
import { TwoLine } from '@/shared/ui';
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
      title: t('ui.machine'),
      dataIndex: 'displayName',
      key: 'displayName',
      render: (name: string, m) => (
        <TwoLine
          main={name}
          sub={
            <>
              <span>{m.serialNumber}</span> · {locationsMap.get(m.locationId)?.name ?? '—'}
            </>
          }
        />
      ),
    },
    {
      title: t('ui.dashConnection'),
      dataIndex: 'status',
      key: 'status',
      render: (status: MachineConnectionStatus, m) => (
        <TwoLine
          main={<Tag color={STATUS_COLOR_MAP[status]}>{t(`machineStatus.${status}`)}</Tag>}
          sub={
            m.lastSeenAt
              ? t('ui.machineLastSeen', { time: formatDateTime(m.lastSeenAt) })
              : status === 'ONLINE'
                ? undefined
                : t('ui.machineNeverSeen')
          }
        />
      ),
    },
    {
      title: t('ui.operatingMode'),
      dataIndex: 'operatingMode',
      key: 'operatingMode',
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
                <Tag color="gold">
                  {t('ui.drainingOrdersCountBadge', { count: record.drainingOrdersCount })}
                </Tag>
              )}
          </Space>
        );
      },
    },
    {
      title: t('ui.slotCount'),
      dataIndex: 'slotCount',
      key: 'slotCount',
      align: 'right',
    },
    {
      key: 'actions',
      align: 'right',
      width: 140,
      render: (_, record) => (
        <Button type="link" className="link-strong" onClick={() => onViewDetail(record)}>
          {t('ui.viewDetail')} <RightOutlined />
        </Button>
      ),
    },
  ];
}
