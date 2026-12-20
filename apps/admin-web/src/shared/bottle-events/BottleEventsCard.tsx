import type { MessageKey } from '@scentstation/i18n';
import { Button, Image, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { errorMessage } from '@/shared/api';
import {
  evidenceSrc,
  FOOTAGE_STATUS_COLOR,
  type RefillEvidenceSession,
  RefillEvidenceDrawer,
} from '@/shared/evidence';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { PageCard } from '@/shared/ui';
import { type BottleEventSource, type SlotBottleEvent, useBottleEvents } from './api';

const KIND_COLOR: Record<SlotBottleEvent['kind'], string> = {
  REMOVED: 'red',
  REINSERTED: 'blue',
  UNLOCKED: 'green',
  REFILL_CLOSED: 'green',
};

/**
 * Nhật ký chai (FR-MCH-23, ADR-0066 mục 3, 6): ai rút, cắm lại, mở khóa hay lắp chai mới, lúc nào,
 * trong phiếu nào, kèm ảnh tem và yêu cầu trích camera. Rút không rõ người và tự xác nhận được gắn cờ.
 * Nhân sự xem theo máy; thương hiệu xem theo hóa đơn thuê của mình (máy chủ giới hạn).
 */
export function BottleEventsCard({
  source,
  canOperate,
  isBrand,
  currentUserId,
}: {
  source: BottleEventSource;
  canOperate: boolean;
  isBrand: boolean;
  currentUserId: string | null;
}) {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [evidence, setEvidence] = useState<RefillEvidenceSession | null>(null);
  const { data, isLoading, error } = useBottleEvents(source, page);

  const who = (e: SlotBottleEvent) => {
    if (e.attribution === 'UNATTRIBUTED') {
      return <Tag color="orange">{t('ui.bottleEventUnattributed')}</Tag>;
    }
    const via =
      e.attribution === 'REFILL_SESSION'
        ? t('ui.bottleEventViaRefill')
        : e.attribution === 'MAINTENANCE_TICKET'
          ? t('ui.bottleEventViaTicket', { ticket: e.ticketNumber ?? '—' })
          : null;
    return (
      <Space direction="vertical" size={0}>
        <Typography.Text>{e.responsibleName ?? '—'}</Typography.Text>
        {via && <Typography.Text type="secondary">{via}</Typography.Text>}
      </Space>
    );
  };

  const columns: ColumnsType<SlotBottleEvent> = [
    {
      title: t('ui.bottleEventTime'),
      key: 'time',
      width: 150,
      render: (_, e) => formatDateTime(e.occurredAt),
    },
    ...(source.kind === 'machine'
      ? [
          {
            title: t('ui.slot'),
            key: 'slot',
            width: 70,
            render: (_: unknown, e: SlotBottleEvent) => `#${e.slotNumber}`,
          },
        ]
      : []),
    {
      title: t('ui.bottleEventKind'),
      key: 'kind',
      render: (_, e) => (
        <Space direction="vertical" size={4}>
          <Tag color={KIND_COLOR[e.kind]}>{t(`slotBottleEventKind.${e.kind}` as MessageKey)}</Tag>
          {e.selfConfirmed && <Tag color="volcano">{t('ui.bottleEventSelfConfirmed')}</Tag>}
        </Space>
      ),
    },
    { title: t('ui.bottleEventWho'), key: 'who', render: (_, e) => who(e) },
    {
      title: t('ui.bottleEventBottle'),
      key: 'bottle',
      render: (_, e) => e.bottleIdentifier ?? '—',
    },
    {
      title: t('ui.bottleEventSealPhoto'),
      key: 'photo',
      width: 90,
      render: (_, e) =>
        e.sealPhotoUrl ? (
          <Image
            src={evidenceSrc(e.sealPhotoUrl)}
            width={56}
            height={56}
            style={{ objectFit: 'cover' }}
            alt={t('ui.bottleEventSealPhoto')}
          />
        ) : (
          '—'
        ),
    },
    {
      title: t('ui.bottleEventNote'),
      key: 'note',
      render: (_, e) => e.note ?? '—',
    },
    {
      title: t('ui.bottleEventFootage'),
      key: 'footage',
      render: (_, e) =>
        e.footageRequestStatus ? (
          <Space direction="vertical" size={4}>
            <Tag color={FOOTAGE_STATUS_COLOR[e.footageRequestStatus]}>
              {t(`footageRequestStatus.${e.footageRequestStatus}` as MessageKey)}
            </Tag>
            <Button
              size="small"
              type="link"
              onClick={() =>
                setEvidence({
                  kind: 'bottleEvent',
                  id: e.id,
                  performedBy: e.responsibleUserId ?? '',
                  startedAt: e.occurredAt,
                  slotNumber: e.slotNumber,
                })
              }
            >
              {t('ui.refillEvidenceAction')}
            </Button>
          </Space>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <PageCard title={t('ui.bottleEventsTitle')} lead={t('ui.bottleEventsLead')}>
      {error && <Typography.Text type="danger">{errorMessage(error, t)}</Typography.Text>}
      <Table<SlotBottleEvent>
        rowKey="id"
        size="small"
        loading={isLoading}
        columns={columns}
        dataSource={data?.items ?? []}
        scroll={{ x: 900 }}
        locale={{ emptyText: t('ui.bottleEventsEmpty') }}
        pagination={{
          current: page,
          pageSize: 10,
          total: data?.meta.total ?? 0,
          onChange: setPage,
          hideOnSinglePage: true,
        }}
      />
      <RefillEvidenceDrawer
        session={evidence}
        canOperate={canOperate}
        isBrand={isBrand}
        currentUserId={currentUserId}
        onClose={() => setEvidence(null)}
      />
    </PageCard>
  );
}
