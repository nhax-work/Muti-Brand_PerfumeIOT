import type { MessageKey } from '@scentstation/i18n';
import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Input,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import { OrderDispenseCommand } from '@/routes/orders/OrderDispenseCommand';
import { errorMessage } from '@/shared/api';
import { ReauthCancelled, useAuth } from '@/shared/auth';
import { formatBankName } from '@/shared/banks';
import { EvidencePanel } from '@/shared/evidence';
import { useI18n } from '@/shared/i18n';
import { useNameLookups } from '@/shared/lookups';
import { useRecordParam } from '@/shared/record-param';
import { StatusChips } from '@/shared/table';
import {
  type RefundAccountView,
  type RefundClaim,
  type RefundClaimStatus,
  useAssignClaim,
  useOperationsStaff,
  useRecordPayout,
  useRefundClaim,
  useRefundClaims,
  useRejectClaim,
  useRevealAccount,
} from './api';
import { ManualClaimPanel } from './ManualClaimPanel';
import { formatDateTime, formatVnd } from '@/shared/format';
import { Page, PageCard, PageHead } from '@/shared/ui';

const STATUS_TAGS: Record<RefundClaimStatus, { color: string; label: MessageKey }> = {
  OPEN: { color: 'gold', label: 'ui.claimStatusOpen' },
  REFUNDED: { color: 'green', label: 'ui.claimStatusRefunded' },
  REJECTED: { color: 'default', label: 'ui.claimStatusRejected' },
  EXPIRED: { color: 'red', label: 'ui.claimStatusExpired' },
};

function money(amount: string, _currency: string): string {
  return formatVnd(amount);
}

/**
 * Hàng phiếu khiếu nại hoàn tiền thủ công (ADR-0012, FR-ORD-20, FR-ORD-30). Operations Staff nhận
 * phiếu, xem tài khoản nhận tiền (xác thực lại, có nhật ký), chuyển khoản ngoài hệ thống rồi ghi
 * nhận mã giao dịch hoặc từ chối. Super Admin theo dõi và phân công.
 */
export default function RefundClaimsPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const { userName } = useNameLookups();
  const isOps = user?.roles.includes('OPERATIONS_STAFF') ?? false;
  const isAdmin = user?.roles.includes('PLATFORM_SUPER_ADMIN') ?? false;

  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<RefundClaimStatus | undefined>('OPEN');
  const [onlyMine, setOnlyMine] = useState(false);
  const [code, setCode] = useState('');
  const [selectedId, setSelectedId] = useRecordParam();

  // Tìm theo mã thì bỏ lọc trạng thái — khách gọi hỏi phiếu nào cũng phải ra.
  const { data, isLoading } = useRefundClaims({
    page,
    status: code ? undefined : status,
    assignedToMe: onlyMine || undefined,
    code: code || undefined,
  });

  const listed = data?.items.find((c) => c.id === selectedId);
  const fetched = useRefundClaim(listed ? null : selectedId);
  const selected = listed ?? fetched.data ?? null;

  const assigneeLabel = (claim: RefundClaim) =>
    !claim.assignedTo
      ? t('ui.claimUnassigned')
      : claim.assignedTo === user?.id
        ? t('ui.claimAssignedToMe')
        : userName(claim.assignedTo);

  const columns: ColumnsType<RefundClaim> = [
    {
      title: t('ui.claimCodeLabel'),
      dataIndex: 'code',
      key: 'code',
      render: (value: string) => (
        <Typography.Text strong copyable>
          {value}
        </Typography.Text>
      ),
    },
    {
      title: t('ui.claimPaymentReference'),
      dataIndex: 'paymentReference',
      key: 'paymentReference',
      render: (ref: string | null) =>
        ref ? <Typography.Text>{ref}</Typography.Text> : <NoOrderTag />,
    },
    {
      title: t('ui.claimAmount'),
      key: 'amount',
      render: (_, c) => money(c.amount, c.currency),
    },
    {
      title: t('ui.claimType'),
      key: 'type',
      render: (_, c) => (c.refundOrder ? t('ui.claimTypeOrder') : t('ui.claimTypeExtra')),
    },
    {
      title: t('ui.claimSlaDue'),
      key: 'slaDueAt',
      render: (_, c) => {
        const overdue = c.status === 'OPEN' && new Date(c.slaDueAt).getTime() < Date.now();
        return (
          <Space direction="vertical" size={0}>
            <span>{formatDateTime(c.slaDueAt)}</span>
            {overdue && <Tag color="red">{t('ui.claimOverdue')}</Tag>}
          </Space>
        );
      },
    },
    { title: t('ui.claimAssignee'), key: 'assignee', render: (_, c) => assigneeLabel(c) },
    {
      title: t('ui.claimStatus'),
      dataIndex: 'status',
      key: 'status',
      render: (s: RefundClaimStatus) => (
        <Tag color={STATUS_TAGS[s].color}>{t(STATUS_TAGS[s].label)}</Tag>
      ),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      render: (_, c) => (
        <Button type="link" size="small" onClick={() => setSelectedId(c.id)}>
          {t('ui.claimDetail')}
        </Button>
      ),
    },
  ];

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF']}>
      <Page>
        <PageHead title={t('ui.refundClaims')} />
        <PageCard
          filters={
            <>
              {' '}
              <StatusChips
                value={status}
                disabled={code !== ''}
                onChange={(v) => {
                  setStatus(v);
                  setPage(1);
                }}
                options={(Object.keys(STATUS_TAGS) as RefundClaimStatus[]).map((s) => ({
                  value: s,
                  label: t(STATUS_TAGS[s].label),
                }))}
              />
              <Input.Search
                allowClear
                style={{ width: 240 }}
                placeholder={t('ui.claimSearchByCode')}
                aria-label={t('ui.claimSearchByCode')}
                onSearch={(value) => {
                  setCode(value.trim());
                  setPage(1);
                }}
              />
              {isOps && (
                <Space>
                  <Switch
                    checked={onlyMine}
                    onChange={setOnlyMine}
                    aria-label={t('ui.claimOnlyMine')}
                  />
                  <span>{t('ui.claimOnlyMine')}</span>
                </Space>
              )}
            </>
          }
        >
          <Table<RefundClaim>
            rowKey="id"
            loading={isLoading}
            columns={columns}
            dataSource={data?.items ?? []}
            pagination={{
              current: page,
              pageSize: 20,
              total: data?.meta.total ?? 0,
              onChange: setPage,
            }}
          />
        </PageCard>

        {/* `key`: đổi phiếu là bỏ hết dữ liệu đang giữ, không để tài khoản khách này hiện dưới phiếu khác. */}
        <ClaimDrawer
          key={selectedId ?? 'closed'}
          claim={selected}
          isOps={isOps}
          isAdmin={isAdmin}
          currentUserId={user?.id ?? null}
          onClose={() => setSelectedId(null)}
        />
      </Page>
    </RequireRole>
  );
}

/** Phiếu khách gửi không có mã QR, chưa được nối với đơn (ADR-0052). */
function NoOrderTag() {
  const { t } = useI18n();
  return <Tag color="gold">{t('ui.claimNoOrder')}</Tag>;
}

function ClaimDrawer({
  claim,
  isOps,
  isAdmin,
  currentUserId,
  onClose,
}: {
  claim: RefundClaim | null;
  isOps: boolean;
  isAdmin: boolean;
  currentUserId: string | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const assign = useAssignClaim();
  const reveal = useRevealAccount();
  const payout = useRecordPayout();
  const reject = useRejectClaim();
  const staff = useOperationsStaff(isAdmin && claim?.status === 'OPEN');
  const [account, setAccount] = useState<RefundAccountView | null>(null);
  const [payoutReference, setPayoutReference] = useState('');
  const [reason, setReason] = useState('');

  const close = () => {
    // Không giữ tài khoản khách trong bộ nhớ trang khi đóng ngăn kéo.
    setAccount(null);
    setPayoutReference('');
    setReason('');
    onClose();
  };

  const report = (error: unknown) => {
    if (!(error instanceof ReauthCancelled)) void message.error(errorMessage(error, t));
  };

  if (!claim) return <Drawer open={false} onClose={close} />;
  const open = claim.status === 'OPEN';
  const mine = claim.assignedTo === currentUserId;

  return (
    <Drawer open width={560} title={t('ui.claimDetail')} onClose={close} destroyOnHidden>
      <Descriptions column={1} size="small" bordered>
        <Descriptions.Item label={t('ui.claimCodeLabel')}>
          <Typography.Text copyable>{claim.code}</Typography.Text>
        </Descriptions.Item>
        <Descriptions.Item label={t('ui.claimPaymentReference')}>
          {claim.paymentReference ?? <NoOrderTag />}
        </Descriptions.Item>
        <Descriptions.Item label={t('ui.claimAmount')}>
          {money(claim.amount, claim.currency)}
        </Descriptions.Item>
        <Descriptions.Item label={t('ui.claimType')}>
          {claim.refundOrder ? t('ui.claimTypeOrder') : t('ui.claimTypeExtra')}
        </Descriptions.Item>
        <Descriptions.Item label={t('ui.claimCreatedAt')}>
          {formatDateTime(claim.createdAt)}
        </Descriptions.Item>
        <Descriptions.Item label={t('ui.claimSlaDue')}>
          {formatDateTime(claim.slaDueAt)}
        </Descriptions.Item>
        <Descriptions.Item label={t('ui.claimStatus')}>
          <Tag color={STATUS_TAGS[claim.status].color}>{t(STATUS_TAGS[claim.status].label)}</Tag>
        </Descriptions.Item>
        {claim.payoutReference && (
          <Descriptions.Item label={t('ui.claimPayoutReference')}>
            {claim.payoutReference}
          </Descriptions.Item>
        )}
        {claim.resolutionNote && (
          <Descriptions.Item label={t('ui.claimRejectReason')}>
            {claim.resolutionNote}
          </Descriptions.Item>
        )}
      </Descriptions>

      {/* Đối chiếu máy có thật sự xịt hay không trước khi hoàn hoặc từ chối. */}
      {claim.orderId && <OrderDispenseCommand orderId={claim.orderId} />}

      {claim.source === 'MANUAL_FORM' && (
        <ManualClaimPanel
          claim={claim}
          canLink={open && mine}
          onLinked={() => void message.success(t('ui.claimOrderLinked'))}
          onError={report}
        />
      )}

      {open && isOps && !mine && currentUserId && (
        <Button
          type="primary"
          block
          style={{ marginTop: 16 }}
          loading={assign.isPending}
          onClick={() =>
            assign.mutate(
              { id: claim.id, assigneeId: currentUserId },
              {
                onSuccess: () => void message.success(t('ui.claimAssignedNotice')),
                onError: report,
              },
            )
          }
        >
          {t('ui.claimTakeOver')}
        </Button>
      )}

      {open && isAdmin && (
        <Space direction="vertical" style={{ width: '100%', marginTop: 16 }}>
          <Typography.Text>{t('ui.claimAssignTo')}</Typography.Text>
          <Select
            style={{ width: '100%' }}
            loading={staff.isLoading}
            value={claim.assignedTo ?? undefined}
            options={(staff.data?.items ?? []).map((u) => ({ value: u.id, label: u.fullName }))}
            onChange={(assigneeId: string) =>
              assign.mutate(
                { id: claim.id, assigneeId },
                {
                  onSuccess: () => void message.success(t('ui.claimAssignedNotice')),
                  onError: report,
                },
              )
            }
          />
        </Space>
      )}

      {/* ADR-0032: hình camera độc lập — điều kiện để bác khiếu nại "không nhận được lượt xịt". */}
      {claim.orderId && (
        <div className="claim-evidence">
          {open && mine && claim.refundOrder && (
            <Alert type="info" showIcon title={t('ui.evidenceRequiredHint')} />
          )}
          <EvidencePanel
            target={{ kind: 'claim', id: claim.id }}
            canUpload={open && mine}
            closed={!open}
            currentUserId={currentUserId}
          />
        </div>
      )}

      {open && mine && (
        <Space direction="vertical" style={{ width: '100%', marginTop: 24 }} size="middle">
          {account ? (
            <>
              <Alert type="warning" showIcon message={t('ui.claimAccountWarning')} />
              <Descriptions column={1} size="small" bordered>
                <Descriptions.Item label={t('ui.claimBank')}>
                  {formatBankName(account.bankBin)}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.claimAccountNumber')}>
                  <Typography.Text copyable={false} strong>
                    {account.accountNumber}
                  </Typography.Text>
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.claimAccountName')}>
                  {account.accountName}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.claimContactLabel')}>
                  {account.contact ?? '-'}
                </Descriptions.Item>
              </Descriptions>
            </>
          ) : (
            <Button
              block
              loading={reveal.isPending}
              onClick={() => reveal.mutate(claim.id, { onSuccess: setAccount, onError: report })}
            >
              {t('ui.claimViewAccount')}
            </Button>
          )}

          {claim.orderId ? (
            <>
              <Input
                placeholder={t('ui.claimPayoutReference')}
                value={payoutReference}
                maxLength={100}
                onChange={(e) => setPayoutReference(e.target.value)}
              />
              <Button
                type="primary"
                block
                disabled={!payoutReference.trim()}
                loading={payout.isPending}
                onClick={() =>
                  payout.mutate(
                    { id: claim.id, payoutReference: payoutReference.trim() },
                    {
                      onSuccess: () => {
                        void message.success(t('ui.claimPayoutRecorded'));
                        close();
                      },
                      onError: report,
                    },
                  )
                }
              >
                {t('ui.claimRecordPayout')}
              </Button>
            </>
          ) : (
            <Alert type="info" showIcon title={t('ui.claimChooseOrderFirst')} />
          )}

          <Input.TextArea
            placeholder={t('ui.claimRejectReasonForCustomer')}
            aria-label={t('ui.claimRejectReasonForCustomer')}
            value={reason}
            maxLength={1000}
            rows={2}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button
            danger
            block
            disabled={!reason.trim()}
            loading={reject.isPending}
            onClick={() =>
              reject.mutate(
                { id: claim.id, reason: reason.trim() },
                {
                  onSuccess: () => {
                    void message.success(t('ui.claimRejectedNotice'));
                    close();
                  },
                  onError: report,
                },
              )
            }
          >
            {t('ui.claimReject')}
          </Button>
        </Space>
      )}
    </Drawer>
  );
}
