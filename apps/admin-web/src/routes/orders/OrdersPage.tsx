import { ApartmentOutlined, RightOutlined, WarningOutlined } from '@ant-design/icons';
import {
  Alert,
  Badge,
  Button,
  DatePicker,
  Descriptions,
  Drawer,
  Input,
  Select,
  Table,
  Tag,
  Timeline,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { RequireRole } from '@/app/guards/RequireRole';
import { useAuth } from '@/shared/auth';
import { codeLabel } from '@/shared/codes';
import { formatDateTime, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { useRecordParam } from '@/shared/record-param';
import { ORDER_STATUS_LABEL } from '@/shared/order-status';
import { Page, PageCard, PageHead, PageSwitch, TwoLine, When } from '@/shared/ui';
import {
  type Order,
  type OrderStatus,
  useManualReviewOrders,
  useOrder,
  useOrderHistory,
  useOrders,
} from './api';
import { OrderDispenseCommand } from './OrderDispenseCommand';
import { OrderTraceDrawer } from './OrderTraceDrawer';

const STATUS_TAG_COLOR: Record<OrderStatus, string> = {
  CREATED: 'default',
  PENDING_PAYMENT: 'gold',
  PAID: 'blue',
  DISPENSE_REQUESTED: 'blue',
  DISPENSED: 'green',
  FAILED: 'red',
  EXPIRED: 'default',
  REFUND_PENDING: 'orange',
  REFUNDED: 'purple',
  FORFEITED: 'purple',
};

/**
 * Đơn hàng (FR-ORD-18, 19, 22). Mọi vai trò có `order.view` tra cứu được — Brand Admin chỉ thấy đơn
 * của slot mình (máy chủ lọc). Phần "Cần kiểm tra thủ công" dành cho Operations Staff và Super Admin:
 * đơn đã trả tiền mà không nhận lượt xịt, gồm cả đơn do dừng bán an toàn sinh ra (QUEUE_TIMEOUT, từ
 * chối trước khi đèn sáng — ADR-0015). Hoàn tiền đi qua phiếu khiếu nại (ADR-0012).
 */
export default function OrdersPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isPlatform = !user?.brandId;
  const canReview =
    user?.roles.some((r) => r === 'PLATFORM_SUPER_ADMIN' || r === 'OPERATIONS_STAFF') ?? false;
  // FR-AUD-11: truy vết đọc nhật ký kiểm toán — chỉ hiện khi có `audit.read`, máy chủ vẫn kiểm.
  const canTrace = user?.permissions.includes('audit.read') ?? false;
  const [tracing, setTracing] = useState<string | null>(null);
  // `?tab=review` chỉ đọc lúc vào trang (Tổng quan dẫn tới); mở chi tiết đơn ghi đè query nên phần đang
  // xem giữ ở state.
  const [searchParams] = useSearchParams();
  const [section, setSection] = useState<'search' | 'review'>(
    canReview && searchParams.get('tab') === 'review' ? 'review' : 'search',
  );

  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<OrderStatus | undefined>();
  const [reference, setReference] = useState<string | undefined>();
  const [range, setRange] = useState<[string, string] | undefined>();
  const [reviewPage, setReviewPage] = useState(1);
  const [selectedId, setSelectedId] = useRecordParam();

  const orders = useOrders({
    page,
    pageSize: 20,
    status,
    paymentReference: reference,
    from: range?.[0],
    to: range?.[1],
  });
  const review = useManualReviewOrders(reviewPage, canReview);
  const listed = [...(orders.data?.items ?? []), ...(review.data?.items ?? [])].find(
    (o) => o.id === selectedId,
  );
  const fetched = useOrder(listed ? null : selectedId);
  const selected = listed ?? fetched.data ?? null;

  const columns: ColumnsType<Order> = [
    {
      title: t('ui.orderColumn'),
      key: 'ref',
      render: (_, o) => (
        <TwoLine
          main={o.productNameSnapshot}
          sub={<span className="text-nowrap">{o.paymentReference}</span>}
        />
      ),
    },
    {
      title: t('ui.pricingStatus'),
      dataIndex: 'status',
      key: 'status',
      render: (s: OrderStatus, o) => (
        <span className="status-reason">
          <Tag color={STATUS_TAG_COLOR[s]}>{t(ORDER_STATUS_LABEL[s])}</Tag>
          {(o.failureCode || o.needsManualReview) && (
            <span className="two-line-sub">
              {o.needsManualReview && (
                <Typography.Text type="warning">
                  <WarningOutlined />{' '}
                </Typography.Text>
              )}
              {o.failureCode && codeLabel(t, 'orderCode', o.failureCode)}
            </span>
          )}
        </span>
      ),
    },
    {
      title: t('ui.createdAt'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 190,
      render: (v: string) => <When value={v} />,
    },
    {
      title: t('ui.orderAmount'),
      key: 'amount',
      align: 'right',
      width: 140,
      render: (_, o) => <span className="text-nowrap">{formatVnd(o.amount)}</span>,
    },
    {
      key: 'actions',
      align: 'right',
      fixed: 'right',
      width: 120,
      render: (_, o) => (
        <Button type="link" className="link-strong" onClick={() => setSelectedId(o.id)}>
          {t('ui.orderDetail')} <RightOutlined />
        </Button>
      ),
    },
  ];

  const table = (
    list: typeof orders | typeof review,
    current: number,
    onPage: (page: number) => void,
  ) => (
    <Table
      rowKey="id"
      loading={list.isLoading}
      columns={columns}
      dataSource={list.data?.items ?? []}
      rowClassName={(o) => (o.id === selectedId ? 'is-selected' : '')}
      scroll={{ x: 860 }}
      pagination={{
        current,
        pageSize: 20,
        total: list.data?.meta.total ?? 0,
        showTotal: (total, [from, to]) => t('ui.orderTotalCount', { from, to, total }),
        onChange: onPage,
      }}
    />
  );

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF', 'BRAND_ADMIN']}>
      <Page>
        <PageHead title={t('ui.orders')} />
        {canReview && (
          <PageSwitch
            label={t('ui.pageSections')}
            value={section}
            onChange={setSection}
            options={[
              { value: 'search', label: t('ui.orderSearchTab') },
              {
                value: 'review',
                label: (
                  <span className="switch-label">
                    {t('ui.orderReviewTab')}
                    <Badge count={review.data?.meta.total ?? 0} size="small" />
                  </span>
                ),
              },
            ]}
          />
        )}
        {section === 'review' ? (
          <PageCard lead={t('ui.orderReviewHint')}>
            {table(review, reviewPage, setReviewPage)}
          </PageCard>
        ) : (
          <PageCard
            lead={t(isPlatform ? 'ui.orderLead' : 'ui.orderLeadBrand')}
            filters={
              <>
                <Input.Search
                  allowClear
                  style={{ width: 260 }}
                  placeholder={t('ui.orderReference')}
                  onSearch={(v) => {
                    setReference(v.trim() || undefined);
                    setPage(1);
                  }}
                />
                <Select<OrderStatus | 'ALL'>
                  style={{ width: 200 }}
                  value={status ?? 'ALL'}
                  onChange={(v) => {
                    setStatus(v === 'ALL' ? undefined : v);
                    setPage(1);
                  }}
                  options={[
                    { value: 'ALL', label: t('ui.allStatuses') },
                    ...(Object.keys(STATUS_TAG_COLOR) as OrderStatus[]).map((s) => ({
                      value: s,
                      label: t(ORDER_STATUS_LABEL[s]),
                    })),
                  ]}
                />
                <DatePicker.RangePicker
                  onChange={(dates) => {
                    setRange(
                      dates?.[0] && dates[1]
                        ? [
                            dates[0].startOf('day').toISOString(),
                            dates[1].add(1, 'day').startOf('day').toISOString(),
                          ]
                        : undefined,
                    );
                    setPage(1);
                  }}
                />
              </>
            }
          >
            {table(orders, page, setPage)}
          </PageCard>
        )}
        <OrderDrawer
          order={selected}
          showOwner={isPlatform}
          onClose={() => setSelectedId(null)}
          onOpenClaims={canReview ? () => void navigate('/refund-claims') : undefined}
          onTrace={canTrace ? setTracing : undefined}
        />
        <OrderTraceDrawer orderId={tracing} onClose={() => setTracing(null)} />
      </Page>
    </RequireRole>
  );
}

/** Chi tiết một đơn. Không phủ mờ danh sách phía sau, để đối chiếu nhiều đơn liên tiếp. */
function OrderDrawer({
  order,
  showOwner,
  onClose,
  onOpenClaims,
  onTrace,
}: {
  order: Order | null;
  showOwner: boolean;
  onClose: () => void;
  onOpenClaims?: (() => void) | undefined;
  onTrace?: ((orderId: string) => void) | undefined;
}) {
  const { t } = useI18n();
  const history = useOrderHistory(order?.id);
  if (!order) return null;
  const canClaim = order.needsManualReview && onOpenClaims;
  return (
    <Drawer
      open
      mask={false}
      size={500}
      title={t('ui.orderDetailTitle')}
      onClose={onClose}
      destroyOnHidden
      footer={
        onTrace || canClaim ? (
          <div className="drawer-actions">
            {onTrace && (
              <Button icon={<ApartmentOutlined />} onClick={() => onTrace(order.id)}>
                {t('ui.orderTrace')}
              </Button>
            )}
            {canClaim && (
              <Button type="primary" onClick={onOpenClaims}>
                {t('ui.refundClaims')}
              </Button>
            )}
          </div>
        ) : null
      }
    >
      <div className="detail-top">
        <Typography.Text copyable className="detail-code">
          {order.paymentReference}
        </Typography.Text>
        <Tag color={STATUS_TAG_COLOR[order.status]}>{t(ORDER_STATUS_LABEL[order.status])}</Tag>
      </div>
      {order.needsManualReview && (
        <Alert type="warning" showIcon style={{ marginTop: 14 }} title={t('ui.orderNeedsReview')} />
      )}
      <div className="detail-top detail-product">
        <TwoLine main={order.productNameSnapshot} sub={t('ui.mySlotsProduct')} />
        <span className="detail-amount">{formatVnd(order.amount)}</span>
      </div>

      <Typography.Title level={5} className="detail-section">
        {t('ui.orderHistory')}
      </Typography.Title>
      <Timeline
        items={(history.data ?? []).map((h) => ({
          key: h.id,
          color: h.toStatus === 'FAILED' ? 'red' : h.toStatus === 'DISPENSED' ? 'green' : 'gray',
          content: (
            <TwoLine
              main={t(ORDER_STATUS_LABEL[h.toStatus])}
              sub={`${formatDateTime(h.occurredAt)} · ${codeLabel(t, 'actorType', h.actorType)}${
                h.reason ? ` · ${codeLabel(t, 'orderCode', h.reason)}` : ''
              }`}
            />
          ),
        }))}
      />

      <Typography.Title level={5} className="detail-section">
        {t('ui.orderOtherInfo')}
      </Typography.Title>
      <Descriptions
        column={1}
        size="small"
        colon={false}
        className="detail-kv"
        items={[
          { key: 'created', label: t('ui.createdAt'), children: formatDateTime(order.createdAt) },
          { key: 'paid', label: t('ui.orderPaidAt'), children: formatDateTime(order.paidAt) },
          {
            key: 'dispensed',
            label: t('ui.orderDispensedAt'),
            children: formatDateTime(order.dispensedAt),
          },
          ...(order.failureCode
            ? [
                {
                  key: 'failure',
                  label: t('ui.orderFailureCode'),
                  children: codeLabel(t, 'orderCode', order.failureCode),
                },
              ]
            : []),
          ...(showOwner
            ? [
                {
                  key: 'owner',
                  label: t('ui.orderRevenueOwner'),
                  children: codeLabel(t, 'revenueOwner', order.revenueOwner),
                },
              ]
            : []),
        ]}
      />
      <OrderDispenseCommand orderId={order.id} />
    </Drawer>
  );
}
