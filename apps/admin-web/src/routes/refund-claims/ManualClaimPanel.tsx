import { Alert, Button, Descriptions, Popconfirm, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { INCIDENT_LABEL } from '@/routes/claim/incident';
import { errorMessage } from '@/shared/api';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { formatDateTime, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { ORDER_STATUS_LABEL } from '@/shared/order-status';
import { type ClaimCandidate, type RefundClaim, useClaimDeclaration, useLinkOrder } from './api';

/**
 * Phiếu không cần mã (FR-ORD-42, ADR-0052): thông tin khách khai và các đơn có khả năng khớp. Hệ thống
 * chỉ gợi ý; người được phân công đối chiếu sao kê rồi chọn đơn. Chưa chọn thì chưa hoàn tiền được.
 */
export function ManualClaimPanel({
  claim,
  canLink,
  onLinked,
  onError,
}: {
  claim: RefundClaim;
  /** Phiếu đang mở và người xem là người được phân công. */
  canLink: boolean;
  onLinked: () => void;
  onError: (error: unknown) => void;
}) {
  const { t } = useI18n();
  const declaration = useClaimDeclaration(claim.id);
  const link = useLinkOrder();
  const data = declaration.data;

  const columns: ColumnsType<ClaimCandidate> = [
    {
      // Một cột cho cả đơn: ngăn kéo hẹp, tách thêm cột là nút chọn đơn bị đẩy khuất sang phải.
      title: t('ui.claimCandidateOrder'),
      key: 'order',
      render: (_, c) => (
        <Space direction="vertical" size={0}>
          <Typography.Text strong className="text-nowrap">
            {c.paymentReference}
          </Typography.Text>
          {c.referenceMatched && <Tag color="green">{t('ui.claimReferenceMatched')}</Tag>}
          <span>
            {formatVnd(c.amount)} · {formatDateTime(c.paidAt)}
          </span>
          <Typography.Text type="secondary">
            {c.productName} · {t('ui.slotNumber', { slotNumber: c.slotNumber })} · {c.machineSerial}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      align: 'right',
      render: (_, c) => {
        if (c.orderId === claim.orderId) return <Tag color="green">{t('ui.claimOrderChosen')}</Tag>;
        // Đơn không chọn được thì nói luôn vì sao, không để nút bấm rồi mới báo lỗi.
        if (c.hasClaim) {
          return <Typography.Text type="secondary">{t('ui.claimOrderHasClaim')}</Typography.Text>;
        }
        if (!c.claimable || !canLink) {
          return (
            <Typography.Text type="secondary">{t(ORDER_STATUS_LABEL[c.status])}</Typography.Text>
          );
        }
        return (
          <Popconfirm
            title={t('ui.claimChooseOrderConfirm', { amount: formatVnd(c.amount) })}
            okText={t('ui.claimChooseOrder')}
            onConfirm={() =>
              link.mutate(
                { id: claim.id, orderId: c.orderId },
                { onSuccess: onLinked, onError: (error) => onError(error) },
              )
            }
          >
            <Button size="small" loading={link.isPending}>
              {t('ui.claimChooseOrder')}
            </Button>
          </Popconfirm>
        );
      },
    },
  ];

  return (
    <div style={{ marginTop: 24 }}>
      <Typography.Title level={5}>{t('ui.claimDeclarationTitle')}</Typography.Title>
      {declaration.isError && (
        <Alert type="error" showIcon title={errorMessage(declaration.error, t)} />
      )}
      {data && (
        <>
          <Descriptions column={1} size="small" bordered>
            <Descriptions.Item label={t('ui.manualClaimMachine')}>
              {data.machineName} ({data.machineSerial})
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.manualClaimIncident')}>
              {t(INCIDENT_LABEL[data.incident])}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.manualClaimPaidAt')}>
              {formatDateTime(data.paidAt)}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.manualClaimAmount')}>
              {formatVnd(data.amount)}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.manualClaimTransferContent')}>
              {data.transferContent ?? '—'}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.manualClaimProduct')}>
              {data.product ?? '—'}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.manualClaimDescription')}>
              {data.description ?? '—'}
            </Descriptions.Item>
          </Descriptions>

          {claim.status === 'OPEN' && (
            <>
              <Typography.Title level={5} style={{ marginTop: 24 }}>
                {t('ui.claimCandidatesTitle')}
              </Typography.Title>
              <Typography.Paragraph type="secondary">
                {t('ui.claimCandidatesHint', {
                  hours: SPEC_CONSTRAINTS.REFUND_CLAIM_MATCH_WINDOW_HOURS,
                })}
              </Typography.Paragraph>
              <Table<ClaimCandidate>
                rowKey="orderId"
                size="small"
                columns={columns}
                dataSource={data.candidates}
                pagination={false}
                locale={{ emptyText: t('ui.claimCandidatesEmpty') }}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
