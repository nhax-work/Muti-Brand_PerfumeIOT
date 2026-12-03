import { UploadOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Form,
  Image,
  Input,
  Popconfirm,
  Select,
  Space,
  Tag,
  Typography,
  Upload,
  message,
} from 'antd';
import { useState } from 'react';
import { errorMessage } from '@/shared/api';
import { ReauthCancelled, useAuth } from '@/shared/auth';
import { codeLabel } from '@/shared/codes';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { formatDateTime, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import type { BottleReturn } from './api';
import {
  useAddPackingPhoto,
  useCreateDamageReport,
  useDamageReports,
  useDecideDamageReport,
  useReceiveReturn,
  type DamageReport,
  type DamageReportCreate,
} from './shipment-api';

const REPORT_COLOR = { PENDING: 'orange', APPROVED: 'green', REJECTED: 'red' } as const;

/**
 * Hàng trả gửi qua vận chuyển (FR-EXP-29 ÷ 31, ADR-0037 mục 8): ảnh đóng gói, xác nhận đã nhận và báo
 * hỏng. Máy chủ kiểm quyền, hạn và số tiền; màn hình chỉ hiện thao tác phù hợp (FE5).
 */
export function ReturnShipmentSection({ bottleReturn }: { bottleReturn: BottleReturn }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const isBrandAdmin = user?.roles.includes('BRAND_ADMIN') ?? false;
  const isSuperAdmin = user?.roles.includes('PLATFORM_SUPER_ADMIN') ?? false;
  const canUpload = isSuperAdmin || (user?.roles.includes('INVENTORY_STAFF') ?? false);
  if (bottleReturn.returnMethod !== 'SHIP_TO_BRAND') return null;

  return (
    <>
      <PackingPhotos bottleReturn={bottleReturn} canUpload={canUpload} />
      {bottleReturn.awaitingReceipt && (
        <ReceiptBox bottleReturn={bottleReturn} canConfirm={isBrandAdmin} />
      )}
      {bottleReturn.receivedAt && (
        <Alert
          type="success"
          showIcon
          style={{ marginTop: 16 }}
          message={t(
            bottleReturn.autoReceived ? 'ui.returnAutoReceivedAt' : 'ui.returnReceivedAt',
            { at: formatDateTime(bottleReturn.receivedAt) },
          )}
        />
      )}
      {bottleReturn.receivedAt && (isBrandAdmin || isSuperAdmin) && (
        <DamageReports
          bottleReturn={bottleReturn}
          canReport={isBrandAdmin}
          canDecide={isSuperAdmin}
        />
      )}
    </>
  );
}

function PackingPhotos({
  bottleReturn,
  canUpload,
}: {
  bottleReturn: BottleReturn;
  canUpload: boolean;
}) {
  const { t } = useI18n();
  const add = useAddPackingPhoto();
  const photos = bottleReturn.packingPhotoUrls;
  const isOpen = !bottleReturn.handedOverAt && !bottleReturn.forfeitedAt;
  const max = SPEC_CONSTRAINTS.SHIPMENT_PHOTO_MAX_PER_KIND;

  const upload = async (file: File) => {
    try {
      await add.mutateAsync({ id: bottleReturn.id, file });
      message.success(t('ui.packingPhotoAdded'));
    } catch (error) {
      message.error(errorMessage(error, t));
    }
  };

  return (
    <>
      <Typography.Title level={5} style={{ marginTop: 24 }}>
        {t('ui.packingPhotos')}
      </Typography.Title>
      {photos.length > 0 ? (
        <Image.PreviewGroup>
          <Space wrap>
            {photos.map((url) => (
              <Image key={url} src={url} width={120} height={120} alt={t('ui.packingPhotos')} />
            ))}
          </Space>
        </Image.PreviewGroup>
      ) : (
        <Typography.Text type="secondary">
          {t(isOpen ? 'ui.packingPhotosRequired' : 'ui.packingPhotosNone')}
        </Typography.Text>
      )}
      {canUpload && isOpen && photos.length < max && (
        <div style={{ marginTop: 12 }}>
          <Upload
            accept="image/jpeg,image/png,image/webp"
            showUploadList={false}
            beforeUpload={(file) => {
              void upload(file);
              return false;
            }}
          >
            <Button icon={<UploadOutlined />} loading={add.isPending}>
              {t('ui.packingPhotoUpload', { count: photos.length, max })}
            </Button>
          </Upload>
        </div>
      )}
    </>
  );
}

function ReceiptBox({
  bottleReturn,
  canConfirm,
}: {
  bottleReturn: BottleReturn;
  canConfirm: boolean;
}) {
  const { t } = useI18n();
  const receive = useReceiveReturn();

  const confirm = async () => {
    try {
      await receive.mutateAsync(bottleReturn.id);
      message.success(t('ui.returnReceiptConfirmed'));
    } catch (error) {
      message.error(errorMessage(error, t));
    }
  };

  return (
    <Alert
      type="warning"
      showIcon
      style={{ marginTop: 16 }}
      message={t('ui.returnInTransit', { days: SPEC_CONSTRAINTS.RETURN_AUTO_RECEIVE_DAYS })}
      description={
        canConfirm && (
          <Popconfirm
            title={t('ui.returnReceiptConfirmTitle', {
              hours: SPEC_CONSTRAINTS.RETURN_DAMAGE_REPORT_HOURS,
            })}
            okText={t('ui.confirm')}
            cancelText={t('ui.cancel')}
            onConfirm={() => void confirm()}
          >
            <Button type="primary" loading={receive.isPending}>
              {t('ui.returnConfirmReceipt')}
            </Button>
          </Popconfirm>
        )
      }
    />
  );
}

function DamageReports({
  bottleReturn,
  canReport,
  canDecide,
}: {
  bottleReturn: BottleReturn;
  canReport: boolean;
  canDecide: boolean;
}) {
  const { t } = useI18n();
  const reports = useDamageReports(bottleReturn.id, true);
  const items = reports.data?.items ?? [];
  const [openedAt] = useState(() => Date.now());
  const until = bottleReturn.damageReportUntil;
  const isWindowOpen = until !== null && new Date(until).getTime() > openedAt;
  const reportedIds = new Set(items.map((r) => r.bottleId));
  const reportable = bottleReturn.bottles.filter(
    (b) => b.status === 'RETURNED_TO_BRAND' && !reportedIds.has(b.id),
  );

  return (
    <>
      <Typography.Title level={5} style={{ marginTop: 24 }}>
        {t('ui.damageReports')}
      </Typography.Title>
      {reports.error && <Alert type="error" showIcon message={errorMessage(reports.error, t)} />}
      {reports.isSuccess && items.length === 0 && (
        <Typography.Text type="secondary">{t('ui.noDamageReports')}</Typography.Text>
      )}
      {items.map((report) => (
        <ReportCard key={report.id} report={report} canDecide={canDecide} />
      ))}
      {canReport &&
        (isWindowOpen ? (
          reports.isSuccess &&
          reportable.length > 0 && (
            <ReportForm returnId={bottleReturn.id} bottles={reportable} until={until} />
          )
        ) : (
          <Typography.Paragraph type="secondary" style={{ marginTop: 12 }}>
            {t('ui.damageWindowEnded', { until: formatDateTime(until) })}
          </Typography.Paragraph>
        ))}
    </>
  );
}

function ReportCard({ report, canDecide }: { report: DamageReport; canDecide: boolean }) {
  const { t } = useI18n();
  const decide = useDecideDamageReport();
  const [note, setNote] = useState('');

  const submit = async (approve: boolean) => {
    try {
      await decide.mutateAsync({ id: report.id, approve, note: note.trim() });
      message.success(t(approve ? 'ui.damageApprovedDone' : 'ui.damageRejectedDone'));
    } catch (error) {
      if (!(error instanceof ReauthCancelled)) message.error(errorMessage(error, t));
    }
  };

  return (
    <Card
      size="small"
      style={{ marginTop: 12 }}
      title={`${report.bottleIdentifier} — ${report.productName}`}
      extra={
        <Tag color={REPORT_COLOR[report.status]}>
          {codeLabel(t, 'returnDamageReportStatus', report.status)}
        </Tag>
      }
    >
      <Typography.Paragraph>{report.description}</Typography.Paragraph>
      <Typography.Paragraph>
        {/* Link do thương hiệu nhập: không cho trang đích biết nguồn hay điều khiển tab này. */}
        <a href={report.evidenceUrl} target="_blank" rel="noopener noreferrer">
          {t('ui.damageEvidence')}
        </a>{' '}
        <Typography.Text type="secondary">({new URL(report.evidenceUrl).host})</Typography.Text>
      </Typography.Paragraph>
      <Typography.Text type="secondary">
        {t('ui.damageReportedAt', { at: formatDateTime(report.createdAt) })}
      </Typography.Text>
      {report.decidedAt && (
        <Typography.Paragraph style={{ marginTop: 8, marginBottom: 0 }}>
          {t('ui.outageDecidedBy')}: {report.decidedByName ?? '—'} —{' '}
          {formatDateTime(report.decidedAt)}
          {report.decisionNote && ` — ${report.decisionNote}`}
        </Typography.Paragraph>
      )}
      {report.compensationAmount && (
        <Alert
          type="success"
          showIcon
          style={{ marginTop: 12 }}
          message={t('ui.damageCompensation', {
            amount: formatVnd(report.compensationAmount),
            status: codeLabel(t, 'storageCompensationStatus', report.compensationStatus),
          })}
        />
      )}
      {report.noCompensationReason && (
        <Alert
          type="info"
          showIcon
          style={{ marginTop: 12 }}
          message={t('ui.damageNoCompensation', {
            reason: codeLabel(t, 'returnDamageNoCompensationReason', report.noCompensationReason),
          })}
        />
      )}
      {canDecide && report.status === 'PENDING' && (
        <div style={{ marginTop: 12 }}>
          <Input.TextArea
            rows={2}
            maxLength={1000}
            placeholder={t('ui.outageNotePlaceholder')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Space style={{ marginTop: 8 }}>
            <Button type="primary" loading={decide.isPending} onClick={() => void submit(true)}>
              {t('ui.damageApprove')}
            </Button>
            <Button
              danger
              loading={decide.isPending}
              disabled={!note.trim()}
              onClick={() => void submit(false)}
            >
              {t('ui.outageReject')}
            </Button>
          </Space>
        </div>
      )}
    </Card>
  );
}

function ReportForm({
  returnId,
  bottles,
  until,
}: {
  returnId: string;
  bottles: BottleReturn['bottles'];
  until: string;
}) {
  const { t } = useI18n();
  const [form] = Form.useForm<DamageReportCreate>();
  const create = useCreateDamageReport();

  const submit = async (body: DamageReportCreate) => {
    try {
      await create.mutateAsync({ returnId, body });
      form.resetFields();
      message.success(t('ui.damageReportSent'));
    } catch (error) {
      message.error(errorMessage(error, t));
    }
  };

  return (
    <Card size="small" style={{ marginTop: 12 }} title={t('ui.damageReportNew')}>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message={t('ui.damageReportHint', { until: formatDateTime(until) })}
      />
      <Form form={form} layout="vertical" onFinish={(values) => void submit(values)}>
        <Form.Item
          name="bottleId"
          label={t('ui.compensationBottle')}
          rules={[{ required: true, message: t('validation.required') }]}
        >
          <Select options={bottles.map((b) => ({ value: b.id, label: b.identifier }))} />
        </Form.Item>
        <Form.Item
          name="description"
          label={t('ui.damageDescription')}
          rules={[{ required: true, whitespace: true, message: t('validation.required') }]}
        >
          <Input.TextArea rows={3} maxLength={2000} />
        </Form.Item>
        <Form.Item
          name="evidenceUrl"
          label={t('ui.damageEvidence')}
          rules={[
            { required: true, message: t('validation.required') },
            { pattern: /^\s*https:\/\//i, message: t('exp.damageEvidenceUrlInvalid') },
          ]}
        >
          <Input maxLength={2048} placeholder="https://" />
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={create.isPending}>
          {t('ui.damageReportSubmit')}
        </Button>
      </Form>
    </Card>
  );
}
