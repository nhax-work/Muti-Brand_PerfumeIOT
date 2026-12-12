import {
  ClockCircleOutlined,
  EyeOutlined,
  FileSearchOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import {
  Button,
  Card,
  Col,
  DatePicker,
  Descriptions,
  Drawer,
  Empty,
  Input,
  Row,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import { auditActionLabel, codeLabel } from '@/shared/codes';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { type AuditLogEntry, useAuditLogs } from './api';

const { RangePicker } = DatePicker;

/** `MachineSlot` / `machine_slot` cùng một loại đối tượng — đưa về dạng khóa nhãn `machine_slot`. */
const targetKey = (type: string) => type.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();

const SEVERITY_COLOR: Record<string, string> = {
  CRITICAL: 'red',
  WARNING: 'gold',
  INFO: 'default',
};

export default function AuditLogsPage() {
  const { t } = useI18n();

  const [dateRange, setDateRange] = useState<[string | undefined, string | undefined]>([
    dayjs().subtract(7, 'day').format('YYYY-MM-DD'),
    dayjs().format('YYYY-MM-DD'),
  ]);
  const [action, setAction] = useState<string | undefined>(undefined);
  const [targetType, setTargetType] = useState<string | undefined>(undefined);
  const [actorId, setActorId] = useState<string | undefined>(undefined);
  const [page, setPage] = useState<number>(1);
  const pageSize = 20;

  const {
    data: logsRes,
    isLoading,
    refetch,
  } = useAuditLogs({
    page,
    pageSize,
    from: dateRange[0],
    to: dateRange[1],
    action,
    targetType,
    actorId,
  });

  const [viewingLog, setViewingLog] = useState<AuditLogEntry | null>(null);

  const logs = useMemo(() => logsRes?.items ?? [], [logsRes]);

  const columns: ColumnsType<AuditLogEntry> = [
    {
      title: t('ui.occurredAt'),
      dataIndex: 'occurredAt',
      key: 'occurredAt',
      width: 170,
      render: (date: string) => (
        <span>
          <ClockCircleOutlined style={{ marginRight: 6 }} />
          {formatDateTime(date)}
        </span>
      ),
    },
    {
      title: t('ui.auditActor'),
      key: 'actor',
      render: (_, record) => (
        <div>
          <Tag>{codeLabel(t, 'actorType', record.actorType)}</Tag>
        </div>
      ),
    },
    {
      title: t('ui.auditAction'),
      dataIndex: 'action',
      key: 'action',
      render: (act: string) => auditActionLabel(t, act),
    },
    {
      title: t('ui.auditTarget'),
      key: 'target',
      render: (_, record) => (
        <div>
          {record.targetType ? codeLabel(t, 'auditTarget', targetKey(record.targetType)) : '—'}
        </div>
      ),
    },
    {
      title: t('ui.auditSeverity'),
      dataIndex: 'severity',
      key: 'severity',
      width: 100,
      render: (sev?: string) => {
        const s = sev?.toUpperCase() ?? 'INFO';
        return <Tag color={SEVERITY_COLOR[s]}>{codeLabel(t, 'auditSeverity', s)}</Tag>;
      },
    },
    {
      title: t('ui.auditIp'),
      dataIndex: 'sourceIp',
      key: 'sourceIp',
      width: 130,
      render: (ip?: string | null) => (ip ? <Typography.Text code>{ip}</Typography.Text> : '—'),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      width: 100,
      render: (_, record) => (
        <Button size="small" icon={<EyeOutlined />} onClick={() => setViewingLog(record)}>
          {t('ui.auditDetails')}
        </Button>
      ),
    },
  ];

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN']}>
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>
            <FileSearchOutlined style={{ marginRight: 8 }} />
            {t('ui.auditLogTitle')}
          </Typography.Title>
          <Typography.Text type="secondary">{t('ui.auditLogSubtitle')}</Typography.Text>
        </div>

        <Card size="small">
          <Row justify="space-between" align="middle" gutter={[16, 16]}>
            <Col>
              <Space wrap>
                <RangePicker
                  value={
                    dateRange[0] && dateRange[1] ? [dayjs(dateRange[0]), dayjs(dateRange[1])] : null
                  }
                  onChange={(dates) => {
                    if (dates && dates[0] && dates[1]) {
                      setDateRange([dates[0].format('YYYY-MM-DD'), dates[1].format('YYYY-MM-DD')]);
                    } else {
                      setDateRange([undefined, undefined]);
                    }
                  }}
                />
                <Input
                  placeholder={t('ui.auditAction')}
                  allowClear
                  value={action}
                  onChange={(e) => setAction(e.target.value || undefined)}
                  style={{ width: 180 }}
                />
                <Input
                  placeholder={t('ui.auditTarget')}
                  allowClear
                  value={targetType}
                  onChange={(e) => setTargetType(e.target.value || undefined)}
                  style={{ width: 160 }}
                />
                <Input
                  placeholder={t('ui.auditActor')}
                  allowClear
                  value={actorId}
                  onChange={(e) => setActorId(e.target.value || undefined)}
                  style={{ width: 140 }}
                />
              </Space>
            </Col>
            <Col>
              <Button icon={<ReloadOutlined />} onClick={() => void refetch()} loading={isLoading}>
                {t('ui.refresh')}
              </Button>
            </Col>
          </Row>
        </Card>

        <Table<AuditLogEntry>
          rowKey="id"
          columns={columns}
          dataSource={logs}
          loading={isLoading}
          pagination={{
            current: page,
            pageSize,
            total: logsRes?.meta?.total,
            onChange: setPage,
          }}
        />

        {/* Drawer xem Payload Before / After */}
        <Drawer
          title={viewingLog ? t('ui.auditDetailTitle') : ''}
          open={Boolean(viewingLog)}
          onClose={() => setViewingLog(null)}
          width={650}
        >
          {viewingLog && (
            <Space direction="vertical" size="large" style={{ width: '100%' }}>
              <Descriptions column={2} bordered size="small">
                <Descriptions.Item label={t('ui.occurredAt')} span={2}>
                  {formatDateTime(viewingLog.occurredAt)}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.auditActor')}>
                  <Tag>{codeLabel(t, 'actorType', viewingLog.actorType)}</Tag>
                  {viewingLog.actorId && (
                    <Typography.Text type="secondary" copyable className="table-subline">
                      {viewingLog.actorId}
                    </Typography.Text>
                  )}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.auditIp')}>
                  {viewingLog.sourceIp ?? '—'}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.auditAction')}>
                  {auditActionLabel(t, viewingLog.action)}{' '}
                  <Typography.Text type="secondary" code>
                    {viewingLog.action}
                  </Typography.Text>
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.auditTarget')}>
                  {viewingLog.targetType
                    ? codeLabel(t, 'auditTarget', targetKey(viewingLog.targetType))
                    : '—'}
                  {viewingLog.targetId && (
                    <Typography.Text type="secondary" copyable className="table-subline">
                      {viewingLog.targetId}
                    </Typography.Text>
                  )}
                </Descriptions.Item>
              </Descriptions>

              <div>
                <Typography.Title level={5}>{t('ui.auditPayload')}</Typography.Title>
                <Row gutter={16}>
                  <Col span={12}>
                    <Card size="small" title={t('ui.auditBefore')}>
                      {viewingLog.beforeData ? (
                        <pre style={{ margin: 0, fontSize: 12, maxHeight: 300, overflow: 'auto' }}>
                          {JSON.stringify(viewingLog.beforeData, null, 2)}
                        </pre>
                      ) : (
                        <Empty
                          image={Empty.PRESENTED_IMAGE_SIMPLE}
                          description={t('ui.auditNoData')}
                        />
                      )}
                    </Card>
                  </Col>
                  <Col span={12}>
                    <Card size="small" title={t('ui.auditAfter')}>
                      {viewingLog.afterData ? (
                        <pre style={{ margin: 0, fontSize: 12, maxHeight: 300, overflow: 'auto' }}>
                          {JSON.stringify(viewingLog.afterData, null, 2)}
                        </pre>
                      ) : (
                        <Empty
                          image={Empty.PRESENTED_IMAGE_SIMPLE}
                          description={t('ui.auditNoData')}
                        />
                      )}
                    </Card>
                  </Col>
                </Row>
              </div>
            </Space>
          )}
        </Drawer>
      </Space>
    </RequireRole>
  );
}
