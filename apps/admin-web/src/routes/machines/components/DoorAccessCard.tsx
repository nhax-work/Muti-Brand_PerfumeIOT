import { Alert, Button, Card, InputNumber, Space, Typography, message } from 'antd';
import { useState } from 'react';
import { ReauthCancelled } from '@/shared/auth';
import { errorMessage } from '@/shared/api';
import { useI18n } from '@/shared/i18n';
import { useDoorAccess, useSetDoorAccess } from '../api';

export function DoorAccessCard({
  machineId,
  canOperate,
}: {
  machineId: string;
  canOperate: boolean;
}) {
  const { t } = useI18n();
  const access = useDoorAccess(machineId);
  const set = useSetDoorAccess(machineId);
  const [seconds, setSeconds] = useState(120);
  const change = (duration: number) =>
    set.mutate(duration, {
      onError: (error) => {
        if (!(error instanceof ReauthCancelled)) void message.error(errorMessage(error, t));
      },
    });
  return (
    <Card title={t('ui.doorAccessTitle')} style={{ marginBottom: 24 }}>
      <Space direction="vertical" size="middle">
        {access.isError && <Alert type="error" message={errorMessage(access.error, t)} />}
        <Typography.Text>
          {access.data?.authorized ? t('ui.doorAccessAllowed') : t('ui.doorAccessDenied')}
        </Typography.Text>
        {access.data?.serviceAuthorized && (
          <Alert type="info" message={t('ui.doorAccessService')} />
        )}
        {access.data?.manualUntil && (
          <Typography.Text>
            {t('ui.doorAccessUntil', { until: new Date(access.data.manualUntil).toLocaleString() })}
          </Typography.Text>
        )}
        <Typography.Paragraph type="secondary">{t('ui.doorAccessHint')}</Typography.Paragraph>
        {canOperate && (
          <Space wrap>
            <InputNumber
              min={1}
              max={600}
              precision={0}
              value={seconds}
              aria-label={t('ui.doorAccessSeconds')}
              onChange={(n) => setSeconds(n ?? 120)}
            />
            <Button
              type="primary"
              loading={set.isPending}
              disabled={access.isPending || access.isError}
              onClick={() => change(seconds)}
            >
              {t('ui.doorAccessAllow')}
            </Button>
            <Button
              loading={set.isPending}
              disabled={!access.data?.manualUntil}
              onClick={() => change(0)}
            >
              {t('ui.doorAccessRevoke')}
            </Button>
          </Space>
        )}
      </Space>
    </Card>
  );
}
