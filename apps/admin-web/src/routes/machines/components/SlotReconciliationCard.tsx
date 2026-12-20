import { Alert, Button, Form, Input, Modal, Space, Table, Tag, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { errorMessage } from '@/shared/api';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { PhotoField } from '@/shared/PhotoField';
import { formatDateTime, formatNumber } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { PageCard } from '@/shared/ui';
import { type SlotReconciliation, useConfirmSlotBottle, useSlotReconciliation } from '../api';

const { Text } = Typography;

interface UnlockValues {
  sealCode: string;
  photo: File;
  note?: string;
}

const PRESENCE = {
  PRESENT: { color: 'green', key: 'ui.mqttBottlePresent' },
  ABSENT: { color: 'red', key: 'ui.mqttBottleAbsent' },
  UNKNOWN: { color: 'default', key: 'ui.mqttBottleUnknown' },
} as const;

const RESULT = {
  MATCH: { color: 'green', key: 'ui.slotReconciliationMatch' },
  MISMATCH: { color: 'red', key: 'ui.slotReconciliationMismatch' },
  UNKNOWN: { color: 'default', key: 'ui.slotReconciliationUnknown' },
} as const;

/**
 * Đối chiếu bình theo slot (FR-IOT-16, ADR-0062 mục 3): chai hệ thống ghi đặt cạnh công tắc bình máy báo,
 * kèm số lượt và số ml đã xịt của chai đang lắp. Mọi phán định do máy chủ làm (FE5).
 *
 * Slot bị khóa vì bình bị rút (FR-MCH-21, mục 1) hiện nhãn khóa; người có `machine.operate` nhập lại mã
 * tem, chụp ảnh tem trên chai đang lắp và ghi chú để mở khóa (ADR-0066 mục 4). Máy chủ quyết định có mở
 * được không (công tắc, mã tem), ghi nhật ký chai và gắn cờ khi người mở cũng là người vừa rút.
 */
export function SlotReconciliationCard({
  machineId,
  canOperate = false,
}: {
  machineId: string;
  canOperate?: boolean;
}) {
  const { t } = useI18n();
  const { data = [], isLoading, error } = useSlotReconciliation(machineId);
  const confirm = useConfirmSlotBottle(machineId);
  const [target, setTarget] = useState<SlotReconciliation | null>(null);
  const [form] = Form.useForm<UnlockValues>();

  const close = () => {
    setTarget(null);
    form.resetFields();
  };
  const submit = ({ sealCode, photo, note }: UnlockValues) => {
    if (!target) return;
    confirm.mutate(
      { slotId: target.slotId, sealCode, photo, ...(note?.trim() ? { note: note.trim() } : {}) },
      {
        onSuccess: () => {
          void message.success(t('ui.slotBottleCheckDone'));
          close();
        },
        onError: (e) => void message.error(errorMessage(e, t)),
      },
    );
  };

  const sprays = (count: number, ml: number) =>
    t('ui.slotReconciliationSprays', {
      count: formatNumber(count),
      ml: formatNumber(ml, 2),
    });

  const columns: ColumnsType<SlotReconciliation> = [
    { title: t('ui.slot'), key: 'slot', width: 70, render: (_, r) => `#${r.slotNumber}` },
    {
      title: t('ui.slotReconciliationSystem'),
      key: 'system',
      render: (_, r) =>
        r.bottle ? (
          <Space direction="vertical" size={0}>
            <Text>{r.bottle.identifier}</Text>
            {r.bottle.productName && <Text type="secondary">{r.bottle.productName}</Text>}
          </Space>
        ) : (
          <Text type="secondary">{t('ui.slotReconciliationNoBottle')}</Text>
        ),
    },
    {
      title: t('ui.slotReconciliationReported'),
      key: 'reported',
      render: (_, r) => (
        <Space direction="vertical" size={0}>
          <Tag color={PRESENCE[r.reportedPresence].color}>
            {t(PRESENCE[r.reportedPresence].key)}
          </Tag>
          {r.reportedAt && <Text type="secondary">{formatDateTime(r.reportedAt)}</Text>}
        </Space>
      ),
    },
    {
      title: t('ui.slotReconciliationResult'),
      key: 'result',
      render: (_, r) => (
        <Space direction="vertical" size={4}>
          <Tag color={RESULT[r.result].color}>{t(RESULT[r.result].key)}</Tag>
          {r.bottleCheckRequiredAt && (
            <>
              <Tag color="red">{t('ui.slotBottleCheckLocked')}</Tag>
              <Text type="secondary">
                {t('ui.slotBottleCheckSince', { time: formatDateTime(r.bottleCheckRequiredAt) })}
              </Text>
              {canOperate && (
                <Button size="small" onClick={() => setTarget(r)}>
                  {t('ui.slotBottleCheckConfirm')}
                </Button>
              )}
            </>
          )}
        </Space>
      ),
    },
    {
      title: t('ui.slotReconciliationCustomer'),
      key: 'customer',
      align: 'right',
      render: (_, r) => sprays(r.customerDispenseCount, r.customerDispensedMl),
    },
    {
      title: t('ui.slotReconciliationTest'),
      key: 'test',
      align: 'right',
      render: (_, r) => sprays(r.testDispenseCount, r.testDispensedMl),
    },
    {
      title: t('ui.slotReconciliationRemaining'),
      key: 'remaining',
      align: 'right',
      render: (_, r) => (r.remainingMl === null ? '—' : `${formatNumber(r.remainingMl, 2)} ml`),
    },
  ];

  return (
    <PageCard title={t('ui.slotReconciliationTitle')} lead={t('ui.slotReconciliationLead')}>
      {error && <Alert type="error" showIcon message={errorMessage(error, t)} />}
      <Table
        rowKey="slotId"
        size="small"
        loading={isLoading}
        columns={columns}
        dataSource={data}
        pagination={false}
        scroll={{ x: 860 }}
        locale={{ emptyText: t('ui.slotReconciliationEmpty') }}
      />
      <Modal
        open={target !== null}
        title={target ? t('ui.slotBottleCheckModalTitle', { slot: target.slotNumber }) : ''}
        okText={t('ui.slotBottleCheckConfirm')}
        cancelText={t('ui.cancel')}
        confirmLoading={confirm.isPending}
        onOk={() => form.submit()}
        onCancel={close}
        destroyOnHidden
      >
        <Typography.Paragraph type="secondary">
          {t('ui.slotBottleCheckModalHint')}
        </Typography.Paragraph>
        <Form form={form} layout="vertical" onFinish={submit}>
          <Form.Item
            name="sealCode"
            label={t('ui.slotBottleCheckSealCode')}
            rules={[{ required: true, whitespace: true, message: t('ui.slotBottleCheckSealCode') }]}
          >
            <Input autoFocus maxLength={32} autoComplete="off" />
          </Form.Item>
          <Form.Item
            name="photo"
            label={t('ui.slotBottleCheckPhoto')}
            extra={t('ui.slotBottleCheckPhotoHint')}
            rules={[{ required: true, message: t('ui.slotBottleCheckPhotoRequired') }]}
          >
            <PhotoField
              maxBytes={SPEC_CONSTRAINTS.BOTTLE_EVENT_PHOTO_MAX_BYTES}
              label={t('ui.slotBottleCheckPhotoAction')}
            />
          </Form.Item>
          <Form.Item name="note" label={t('ui.slotBottleCheckNote')}>
            <Input.TextArea rows={2} maxLength={500} />
          </Form.Item>
        </Form>
      </Modal>
    </PageCard>
  );
}
