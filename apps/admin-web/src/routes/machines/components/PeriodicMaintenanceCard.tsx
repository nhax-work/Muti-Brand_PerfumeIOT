import { CalendarOutlined } from '@ant-design/icons';
import {
  Button,
  Card,
  Col,
  DatePicker,
  InputNumber,
  Row,
  Select,
  Space,
  Typography,
  message,
} from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { errorMessage } from '@/shared/api';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { useAssignableStaff } from '@/shared/lookups';
import { useSetPeriodicMaintenance } from '../api';

/**
 * Lịch kiểm tra định kỳ của máy (FR-MNT-18, ADR-0037 mục 1.2): người phụ trách, chu kỳ và mốc tiếp theo.
 * Máy nào cũng có mốc; chưa gán người phụ trách thì mọi người xử lý được bảo trì đều nhận nhắc nhở.
 */
export function PeriodicMaintenanceCard({
  machineId,
  staffId,
  intervalDays,
  nextDueAt,
  lastDoneAt,
}: {
  machineId: string;
  staffId: string | null;
  intervalDays: number;
  nextDueAt: string;
  lastDoneAt: string | null;
}) {
  const { t } = useI18n();
  const staff = useAssignableStaff();
  const save = useSetPeriodicMaintenance();

  const [selectedStaff, setSelectedStaff] = useState<string | null>(staffId);
  const [days, setDays] = useState<number>(intervalDays);
  const [nextDate, setNextDate] = useState<dayjs.Dayjs>(dayjs(nextDueAt));

  const handleSave = () => {
    save.mutate(
      {
        id: machineId,
        staffId: selectedStaff,
        intervalDays: days,
        nextDueAt: nextDate.toISOString(),
      },
      {
        onSuccess: () => void message.success(t('ui.periodicSaved')),
        onError: (e) => void message.error(errorMessage(e, t)),
      },
    );
  };

  return (
    <Card
      title={
        <Space>
          <CalendarOutlined /> {t('ui.periodicTitle')}
        </Space>
      }
      extra={
        <Button type="primary" loading={save.isPending} onClick={handleSave}>
          {t('ui.save')}
        </Button>
      }
    >
      <Row gutter={[16, 12]}>
        <Col xs={24} md={10}>
          <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
            {t('ui.periodicStaff')}
          </Typography.Text>
          <Select
            allowClear
            showSearch
            style={{ width: '100%' }}
            optionFilterProp="label"
            loading={staff.loading}
            options={staff.options}
            value={selectedStaff ?? undefined}
            placeholder={t('ui.periodicStaffPlaceholder')}
            onChange={(val) => setSelectedStaff(val ?? null)}
          />
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
            {t('ui.periodicInterval')}
          </Typography.Text>
          <InputNumber
            min={1}
            max={365}
            style={{ width: '100%' }}
            value={days}
            onChange={(v) => v !== null && setDays(v)}
          />
        </Col>
        <Col xs={24} sm={12} md={8}>
          <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
            {t('ui.periodicNext')}
          </Typography.Text>
          <DatePicker
            showTime
            format="DD/MM/YYYY HH:mm"
            style={{ width: '100%' }}
            value={nextDate}
            allowClear={false}
            onChange={(d) => d && setNextDate(d)}
          />
        </Col>
      </Row>
      <Typography.Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
        {t('ui.periodicHint', { days: SPEC_CONSTRAINTS.PERIODIC_MAINTENANCE_REMIND_DAYS })}
        {lastDoneAt ? ` ${t('ui.periodicLastDone', { at: formatDateTime(lastDoneAt) })}` : ''}
      </Typography.Paragraph>
    </Card>
  );
}
