import { AlertOutlined, CheckCircleOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  Button,
  Card,
  Col,
  Row,
  Select,
  Space,
  Statistic,
  Switch,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMemo, useState } from 'react';
import { useAuth } from '@/shared/auth';
import { formatMl, formatNumber } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { useNameLookups } from '@/shared/lookups';
import {
  type InventoryReportItem,
  useInventoryBatches,
  useInventoryReport,
  useMachinesForRefill,
} from './api';

export function InventoryReportTab() {
  const { t } = useI18n();
  const { user } = useAuth();
  // Brand Admin không đọc được danh sách máy toàn nền tảng: không lọc theo máy, tên máy/slot lấy
  // từ hóa đơn của chính họ (useNameLookups).
  const canListMachines = user?.permissions?.includes('machine.view') ?? false;
  const names = useNameLookups();
  const { data: batchesRes } = useInventoryBatches();
  const batchNumber = (batchId: string) =>
    batchesRes?.items.find((b) => b.id === batchId)?.batchNumber ?? `${batchId.slice(0, 8)}…`;
  const [lowStockOnly, setLowStockOnly] = useState<boolean>(false);
  const [selectedMachineId, setSelectedMachineId] = useState<string | undefined>(undefined);

  const { data: machinesRes } = useMachinesForRefill(canListMachines);
  const { data, isLoading, refetch } = useInventoryReport({
    lowStockOnly: lowStockOnly || undefined,
    machineId: selectedMachineId || undefined,
  });

  const items = useMemo(() => data ?? [], [data]);

  const stats = useMemo(() => {
    const total = items.length;
    const lowStockCount = items.filter((i) => i.lowStock).length;
    const totalMl = items.reduce((acc, curr) => acc + (curr.estimatedRemainingMl || 0), 0);
    return { total, lowStockCount, totalMl };
  }, [items]);

  const machineOptions = useMemo(() => {
    const list = machinesRes?.items ?? [];
    return [
      { label: t('ui.all'), value: '' },
      ...list.map((m) => ({
        label: `${m.displayName} (${m.serialNumber})`,
        value: m.id,
      })),
    ];
  }, [machinesRes, t]);

  const columns: ColumnsType<InventoryReportItem> = [
    {
      title: t('ui.productName'),
      dataIndex: 'productName',
      key: 'productName',
      render: (name: string | undefined) => (
        <div>
          <Typography.Text strong>{name || '—'}</Typography.Text>
        </div>
      ),
    },
    {
      title: t('ui.machine'),
      dataIndex: 'machineId',
      key: 'machineId',
      render: (mId: string | null) => {
        if (!mId) return '—';
        return <span>{names.machineName(mId)}</span>;
      },
    },
    {
      title: t('ui.slot'),
      dataIndex: 'slotId',
      key: 'slotId',
      render: (sId: string | null) =>
        sId ? <span>{names.slotLabel(sId).split(' · ').pop()}</span> : '—',
    },
    {
      title: t('ui.batch'),
      dataIndex: 'batchId',
      key: 'batchId',
      render: (bId: string | null) => (bId ? <span>{batchNumber(bId)}</span> : '—'),
    },
    {
      title: t('ui.estimatedRemainingMl'),
      dataIndex: 'estimatedRemainingMl',
      key: 'estimatedRemainingMl',
      align: 'right',
      render: (ml: number) => <strong>{formatMl(ml)}</strong>,
      sorter: (a, b) => a.estimatedRemainingMl - b.estimatedRemainingMl,
    },
    {
      title: t('ui.estimatedRemainingSprays'),
      dataIndex: 'estimatedRemainingSprays',
      key: 'estimatedRemainingSprays',
      align: 'right',
      render: (sprays: number | undefined) => formatNumber(sprays),
      sorter: (a, b) => (a.estimatedRemainingSprays ?? 0) - (b.estimatedRemainingSprays ?? 0),
    },
    {
      title: t('ui.stockStatus'),
      dataIndex: 'lowStock',
      key: 'lowStock',
      align: 'center',
      render: (isLow: boolean) =>
        isLow ? (
          <Tag color="error" icon={<AlertOutlined />}>
            {t('ui.lowStock')}
          </Tag>
        ) : (
          <Tag color="success" icon={<CheckCircleOutlined />}>
            {t('ui.normalStock')}
          </Tag>
        ),
      filters: [
        { text: t('ui.lowStock'), value: true },
        { text: t('ui.normalStock'), value: false },
      ],
      onFilter: (value, record) => record.lowStock === value,
    },
  ];

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Row gutter={[16, 16]}>
        <Col xs={24} sm={8}>
          <Card size="small">
            <Statistic title={t('ui.totalInventoryItems')} value={stats.total} />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card size="small">
            <Statistic
              title={t('ui.lowStockSlots')}
              value={stats.lowStockCount}
              className={stats.lowStockCount > 0 ? 'kpi-value-danger' : undefined}
            />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card size="small">
            <Statistic title={t('ui.totalEstimatedVolume')} value={formatMl(stats.totalMl)} />
          </Card>
        </Col>
      </Row>

      <Card size="small">
        <Row justify="space-between" align="middle" gutter={[16, 16]}>
          <Col>
            <Space wrap size="middle">
              {canListMachines && (
                <Space>
                  <span>{t('ui.machine')}:</span>
                  <Select
                    style={{ width: 220 }}
                    options={machineOptions}
                    value={selectedMachineId ?? ''}
                    onChange={(val) => setSelectedMachineId(val ? val : undefined)}
                    placeholder={t('ui.selectMachine')}
                  />
                </Space>
              )}
              <Space>
                <span>{t('ui.lowStockOnly')}:</span>
                <Switch checked={lowStockOnly} onChange={setLowStockOnly} />
              </Space>
            </Space>
          </Col>
          <Col>
            <Button icon={<ReloadOutlined />} onClick={() => void refetch()} loading={isLoading}>
              {t('ui.refresh')}
            </Button>
          </Col>
        </Row>
      </Card>

      <Table<InventoryReportItem>
        rowKey={(r) => `${r.slotId ?? ''}-${r.fragranceProductId}-${r.batchId ?? ''}`}
        columns={columns}
        dataSource={items}
        loading={isLoading}
        pagination={{ pageSize: 20, showSizeChanger: true }}
      />
    </Space>
  );
}
