import { PlusOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Input,
  List,
  Modal,
  Popconfirm,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMemo, useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import { useBrandNames } from '@/routes/brand-payouts/api';
import { errorMessage } from '@/shared/api';
import { useAuth } from '@/shared/auth';
import { codeLabel } from '@/shared/codes';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { StatusChips } from '@/shared/table';
import { Page, PageCard, PageHead } from '@/shared/ui';
import {
  COMPLAINT_CATEGORIES,
  type BrandComplaint,
  type BrandComplaintCategory,
  type BrandComplaintCreate,
  type BrandComplaintDetail,
  type BrandComplaintStatus,
  useBrandComplaint,
  useBrandComplaints,
  useCloseBrandComplaint,
  useCreateBrandComplaint,
  useReplyBrandComplaint,
} from './api';

const PAGE_SIZE = 20;
const SUBJECT_MAX = 200;
const REFERENCE_MAX = 100;
const MESSAGE_MAX = 4000;

/** Chờ người làm gì → gold; nền tảng đã trả lời, chờ thương hiệu → blue; đóng → default (QUY_TAC 2.4). */
const STATUS_COLOR: Record<BrandComplaintStatus, string> = {
  OPEN: 'gold',
  ANSWERED: 'blue',
  CLOSED: 'default',
};

/**
 * Khiếu nại & hỗ trợ (ADR-0039, FR-BND-12..14). Brand Admin mở phiếu và nhắn với nền tảng; Super Admin
 * thấy phiếu của mọi thương hiệu, trả lời và đóng. Nút chỉ hiện theo trạng thái máy chủ trả về — máy chủ
 * vẫn là nơi quyết định (FE5).
 */
export default function BrandComplaintsPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const isPlatform = user?.roles.includes('PLATFORM_SUPER_ADMIN') ?? false;

  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<BrandComplaintStatus | undefined>();
  const [category, setCategory] = useState<BrandComplaintCategory | undefined>();
  const [brandId, setBrandId] = useState<string | undefined>();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const complaints = useBrandComplaints({ page, pageSize: PAGE_SIZE, status, category, brandId });
  const brands = useBrandNames(isPlatform);

  const columns: ColumnsType<BrandComplaint> = [
    {
      title: t('ui.complaintNumber'),
      key: 'number',
      width: 100,
      render: (_, c) => <Typography.Text strong>#{c.complaintNumber}</Typography.Text>,
    },
    {
      title: t('ui.complaintSubject'),
      key: 'subject',
      render: (_, c) => (
        <Space direction="vertical" size={0}>
          <Typography.Text>{c.subject}</Typography.Text>
          {c.referenceText && <Typography.Text type="secondary">{c.referenceText}</Typography.Text>}
        </Space>
      ),
    },
    ...(isPlatform
      ? [{ title: t('ui.complaintBrand'), dataIndex: 'brandName', key: 'brand' }]
      : []),
    {
      title: t('ui.complaintCategory'),
      key: 'category',
      render: (_, c) => codeLabel(t, 'brandComplaintCategory', c.category),
    },
    {
      title: t('ui.pricingStatus'),
      key: 'status',
      render: (_, c) => (
        <Tag color={STATUS_COLOR[c.status]}>{codeLabel(t, 'brandComplaintStatus', c.status)}</Tag>
      ),
    },
    {
      title: t('ui.complaintLastMessage'),
      key: 'lastMessageAt',
      render: (_, c) => formatDateTime(c.lastMessageAt),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      render: (_, c) => (
        <Button type="link" size="small" onClick={() => setSelectedId(c.id)}>
          {t('ui.payoutDetail')}
        </Button>
      ),
    },
  ];

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN', 'BRAND_ADMIN']}>
      <Page>
        <PageHead title={t('ui.brandComplaints')} />
        {complaints.error && (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 16 }}
            message={errorMessage(complaints.error, t)}
          />
        )}
        <PageCard
          lead={t(isPlatform ? 'ui.complaintHintPlatform' : 'ui.complaintHintBrand')}
          actions={
            !isPlatform && (
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
                {t('ui.complaintNew')}
              </Button>
            )
          }
          filters={
            <>
              {' '}
              <StatusChips
                value={status}
                onChange={(v) => {
                  setStatus(v);
                  setPage(1);
                }}
                options={(Object.keys(STATUS_COLOR) as BrandComplaintStatus[]).map((s) => ({
                  value: s,
                  label: codeLabel(t, 'brandComplaintStatus', s),
                }))}
              />
              <Select<BrandComplaintCategory | 'ALL'>
                style={{ width: 220 }}
                value={category ?? 'ALL'}
                onChange={(v) => {
                  setCategory(v === 'ALL' ? undefined : v);
                  setPage(1);
                }}
                options={[
                  { value: 'ALL', label: t('ui.complaintAllCategories') },
                  ...COMPLAINT_CATEGORIES.map((c) => ({
                    value: c,
                    label: codeLabel(t, 'brandComplaintCategory', c),
                  })),
                ]}
              />
              {isPlatform && (
                <Select<string>
                  style={{ width: 240 }}
                  value={brandId ?? 'ALL'}
                  showSearch
                  optionFilterProp="label"
                  onChange={(v) => {
                    setBrandId(v === 'ALL' ? undefined : v);
                    setPage(1);
                  }}
                  options={[
                    { value: 'ALL', label: t('ui.allBrands') },
                    ...(brands.data?.items ?? []).map((b) => ({ value: b.id, label: b.name })),
                  ]}
                />
              )}
            </>
          }
        >
          <Table
            rowKey="id"
            loading={complaints.isLoading}
            columns={columns}
            dataSource={complaints.data?.items ?? []}
            scroll={{ x: 900 }}
            locale={{ emptyText: <Empty description={t('ui.complaintEmpty')} /> }}
            onRow={(c) => ({ onClick: () => setSelectedId(c.id), style: { cursor: 'pointer' } })}
            pagination={{
              current: page,
              pageSize: PAGE_SIZE,
              total: complaints.data?.meta.total ?? 0,
              onChange: setPage,
            }}
          />
        </PageCard>
        <CreateComplaintModal
          open={creating}
          onClose={() => setCreating(false)}
          onCreated={(detail) => {
            setCreating(false);
            setSelectedId(detail.id);
          }}
        />
        <ComplaintDrawer
          id={selectedId}
          isPlatform={isPlatform}
          onClose={() => setSelectedId(null)}
        />
      </Page>
    </RequireRole>
  );
}

function CreateComplaintModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (detail: BrandComplaintDetail) => void;
}) {
  const { t } = useI18n();
  const [form] = Form.useForm<BrandComplaintCreate>();
  const create = useCreateBrandComplaint();
  const category = Form.useWatch('category', form);

  const submit = async () => {
    const v = await form.validateFields();
    try {
      const detail = await create.mutateAsync({
        category: v.category,
        subject: v.subject.trim(),
        message: v.message.trim(),
        ...(v.referenceText?.trim() ? { referenceText: v.referenceText.trim() } : {}),
      });
      message.success(t('ui.complaintSent'));
      form.resetFields();
      onCreated(detail);
    } catch (error) {
      message.error(errorMessage(error, t));
    }
  };

  return (
    <Modal
      open={open}
      title={t('ui.complaintNew')}
      okText={t('ui.complaintNew')}
      cancelText={t('ui.cancel')}
      confirmLoading={create.isPending}
      onOk={() => void submit()}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" preserve={false}>
        <Form.Item
          name="category"
          label={t('ui.complaintCategory')}
          rules={[{ required: true, message: t('validation.required') }]}
        >
          <Select
            options={COMPLAINT_CATEGORIES.map((c) => ({
              value: c,
              label: codeLabel(t, 'brandComplaintCategory', c),
            }))}
          />
        </Form.Item>
        {category === 'PAYOUT' && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 16 }}
            message={t('ui.complaintPayoutHint')}
          />
        )}
        <Form.Item
          name="subject"
          label={t('ui.complaintSubject')}
          rules={[{ required: true, whitespace: true, message: t('validation.required') }]}
        >
          <Input maxLength={SUBJECT_MAX} placeholder={t('ui.complaintSubjectPlaceholder')} />
        </Form.Item>
        <Form.Item
          name="referenceText"
          label={t('ui.complaintReference')}
          extra={t('ui.complaintReferenceHint')}
        >
          <Input maxLength={REFERENCE_MAX} />
        </Form.Item>
        <Form.Item
          name="message"
          label={t('ui.complaintMessage')}
          rules={[{ required: true, whitespace: true, message: t('validation.required') }]}
        >
          <Input.TextArea
            rows={5}
            maxLength={MESSAGE_MAX}
            showCount
            placeholder={t('ui.complaintMessagePlaceholder')}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function ComplaintDrawer({
  id,
  isPlatform,
  onClose,
}: {
  id: string | null;
  isPlatform: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const detail = useBrandComplaint(id);
  const reply = useReplyBrandComplaint();
  const close = useCloseBrandComplaint();
  const [text, setText] = useState('');
  const c = detail.data;

  const author = useMemo(
    () => (side: 'BRAND' | 'PLATFORM', name: string | null) => {
      if (side === 'PLATFORM') {
        return name
          ? `${name} · ${t('ui.complaintPlatformAuthor')}`
          : t('ui.complaintPlatformAuthor');
      }
      return name ? `${name} · ${c?.brandName ?? ''}` : (c?.brandName ?? '');
    },
    [c?.brandName, t],
  );

  if (id === null) return null;

  const send = async () => {
    try {
      await reply.mutateAsync({ id, body: text.trim() });
      setText('');
      message.success(t('ui.complaintReplied'));
    } catch (error) {
      message.error(errorMessage(error, t));
    }
  };

  const closeTicket = async () => {
    try {
      await close.mutateAsync(id);
      message.success(t('ui.complaintClosedDone'));
    } catch (error) {
      message.error(errorMessage(error, t));
    }
  };

  return (
    <Drawer
      open
      width={640}
      title={c ? `#${c.complaintNumber} · ${c.subject}` : t('ui.brandComplaints')}
      onClose={() => {
        setText('');
        onClose();
      }}
      destroyOnHidden
      extra={
        c &&
        c.status !== 'CLOSED' && (
          <Popconfirm
            title={t('ui.complaintCloseConfirm')}
            okText={t('ui.complaintClose')}
            cancelText={t('ui.cancel')}
            okButtonProps={{ danger: true }}
            onConfirm={() => closeTicket()}
          >
            <Button danger loading={close.isPending}>
              {t('ui.complaintClose')}
            </Button>
          </Popconfirm>
        )
      }
    >
      {detail.isLoading && (
        <div style={{ textAlign: 'center', padding: 48 }}>
          <Spin />
        </div>
      )}
      {detail.error && <Alert type="error" showIcon message={errorMessage(detail.error, t)} />}
      {c && (
        <>
          <Descriptions column={1} size="small" bordered style={{ marginBottom: 16 }}>
            <Descriptions.Item label={t('ui.pricingStatus')}>
              <Tag color={STATUS_COLOR[c.status]}>
                {codeLabel(t, 'brandComplaintStatus', c.status)}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.complaintCategory')}>
              {codeLabel(t, 'brandComplaintCategory', c.category)}
            </Descriptions.Item>
            {isPlatform && (
              <Descriptions.Item label={t('ui.complaintBrand')}>{c.brandName}</Descriptions.Item>
            )}
            {c.referenceText && (
              <Descriptions.Item label={t('ui.complaintReference')}>
                {c.referenceText}
              </Descriptions.Item>
            )}
            <Descriptions.Item label={t('ui.createdAt')}>
              {formatDateTime(c.createdAt)}
            </Descriptions.Item>
          </Descriptions>

          <List
            dataSource={c.messages}
            rowKey="id"
            renderItem={(m) => (
              <List.Item>
                <List.Item.Meta
                  title={
                    <Space wrap>
                      <Typography.Text strong>{author(m.authorSide, m.authorName)}</Typography.Text>
                      <Typography.Text type="secondary">
                        {formatDateTime(m.createdAt)}
                      </Typography.Text>
                    </Space>
                  }
                  description={
                    <Typography.Paragraph style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>
                      {m.body}
                    </Typography.Paragraph>
                  }
                />
              </List.Item>
            )}
          />

          {c.status === 'CLOSED' ? (
            <Alert
              type="info"
              showIcon
              style={{ marginTop: 16 }}
              message={t('ui.complaintClosedNote', { at: formatDateTime(c.closedAt) })}
            />
          ) : (
            <div style={{ marginTop: 16 }}>
              <Input.TextArea
                rows={3}
                maxLength={MESSAGE_MAX}
                showCount
                placeholder={t('ui.complaintReplyPlaceholder')}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <Button
                type="primary"
                style={{ marginTop: 12 }}
                loading={reply.isPending}
                disabled={!text.trim()}
                onClick={() => void send()}
              >
                {t('ui.complaintReply')}
              </Button>
            </div>
          )}
        </>
      )}
    </Drawer>
  );
}
