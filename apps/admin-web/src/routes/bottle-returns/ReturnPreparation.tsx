import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Descriptions,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Typography,
  message,
} from 'antd';
import { useState } from 'react';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { PageCard } from '@/shared/ui';
import {
  type BottleReturnCandidate,
  useBottleReturnCandidates,
  useCreateBottleReturn,
} from './api';

/** Kho chọn dữ liệu thật thay vì phải xin mã hợp đồng và tự gõ UUID chai. */
export function ReturnPreparation() {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [modalSearch, setModalSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<BottleReturnCandidate>();
  const [form] = Form.useForm<{ bottleIds: string[] }>();
  const candidates = useBottleReturnCandidates({ page, pageSize: 10, q: search || undefined });
  const selection = useBottleReturnCandidates(
    { page: 1, pageSize: 50, q: modalSearch || undefined },
    open,
  );
  const create = useCreateBottleReturn();
  const reason = (item: BottleReturnCandidate) =>
    item.blockedReason === 'AWAITING_RELOCATION'
      ? t('ui.returnAwaitingRelocation')
      : t('ui.returnNonRenewalRequired');
  const label = (item: BottleReturnCandidate) =>
    `${item.invoiceNumber ?? item.slotRentalId} · ${item.brandName} · ${item.machineSerial} / Slot ${item.slotNumber}`;
  const choose = (item?: BottleReturnCandidate) => {
    setModalSearch('');
    setSelected(item);
    form.resetFields();
    setOpen(true);
  };
  const submit = async ({ bottleIds }: { bottleIds: string[] }) => {
    if (!selected?.canCreate) return;
    try {
      await create.mutateAsync({
        slotRentalId: selected.slotRentalId,
        bottles: bottleIds.map((bottleId) => ({ bottleId })),
      });
      message.success(t('ui.createReturnSuccess'));
      setOpen(false);
      setSelected(undefined);
      form.resetFields();
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common.internalError'));
      void candidates.refetch();
    }
  };
  const options = [...(selection.data?.items ?? [])];
  if (selected && !options.some((item) => item.slotRentalId === selected.slotRentalId))
    options.push(selected);
  return (
    <>
      <PageCard
        title={t('ui.returnCandidatesTitle')}
        lead={t('ui.returnCandidatesHelp')}
        actions={
          <>
            {' '}
            <Button icon={<ReloadOutlined />} onClick={() => void candidates.refetch()}>
              {t('ui.refresh')}
            </Button>{' '}
            <Button type="primary" icon={<PlusOutlined />} onClick={() => choose()}>
              {t('ui.createBottleReturn')}
            </Button>
          </>
        }
        filters={
          <Input.Search
            aria-label={t('ui.returnCandidateSearch')}
            placeholder={t('ui.returnCandidateSearch')}
            allowClear
            onSearch={(value) => {
              setSearch(value.trim());
              setPage(1);
            }}
            style={{ maxWidth: 440 }}
          />
        }
      >
        {candidates.isError && (
          <Alert type="error" showIcon message={t('ui.returnCandidatesError')} />
        )}
        <Table<BottleReturnCandidate>
          rowKey="slotRentalId"
          loading={candidates.isFetching}
          dataSource={candidates.data?.items ?? []}
          scroll={{ x: 1000 }}
          pagination={{
            current: page,
            pageSize: 10,
            total: candidates.data?.meta.total ?? 0,
            showSizeChanger: false,
            onChange: setPage,
          }}
          locale={{ emptyText: t('ui.returnCandidatesEmpty') }}
          columns={[
            {
              title: t('ui.slotRentalId'),
              key: 'contract',
              render: (_, item) => (
                <Space direction="vertical" size={0}>
                  <Typography.Text copyable>
                    {item.invoiceNumber ?? item.slotRentalId}
                  </Typography.Text>
                  <Typography.Text type="secondary">{item.brandName}</Typography.Text>
                </Space>
              ),
            },
            {
              title: t('ui.returnCandidateMachine'),
              key: 'machine',
              render: (_, item) =>
                `${item.machineName} (${item.machineSerial}) · Slot ${item.slotNumber}`,
            },
            {
              title: t('ui.returnCandidateEndsAt'),
              dataIndex: 'endsAt',
              render: (value: string) => formatDateTime(value),
            },
            {
              title: t('ui.returnWarehouseBottles'),
              key: 'stock',
              render: (_, item) => item.bottles.filter((b) => b.location === 'WAREHOUSE').length,
            },
            {
              title: t('ui.returnInstalledBottles'),
              key: 'installed',
              render: (_, item) => item.bottles.filter((b) => b.location === 'SLOT').length,
            },
            {
              title: t('ui.actions'),
              key: 'actions',
              render: (_, item) =>
                item.canCreate ? (
                  <Button onClick={() => choose(item)}>{t('ui.createBottleReturn')}</Button>
                ) : (
                  <Typography.Text type="warning">{reason(item)}</Typography.Text>
                ),
            },
          ]}
        />
      </PageCard>
      <Modal
        title={t('ui.createBottleReturnTitle')}
        open={open}
        onCancel={() => setOpen(false)}
        footer={null}
        width={720}
        destroyOnClose
      >
        <Alert
          type="info"
          showIcon
          message={t('ui.returnCreateNoteTitle')}
          description={t('ui.returnCreateNoteDesc')}
          style={{ marginBottom: 16 }}
        />
        <Form form={form} layout="vertical" onFinish={(values) => void submit(values)}>
          {selection.isError && (
            <Alert type="error" showIcon message={t('ui.returnCandidatesError')} />
          )}
          <Form.Item label={t('ui.slotRentalId')} required>
            <Select
              aria-label={t('ui.slotRentalId')}
              showSearch
              filterOption={false}
              value={selected?.slotRentalId}
              loading={selection.isFetching}
              placeholder={t('ui.returnSelectContract')}
              onSearch={(value) => {
                setModalSearch(value);
              }}
              options={options.map((item) => ({
                value: item.slotRentalId,
                label: label(item),
                disabled: !item.canCreate,
              }))}
              onChange={(id) => {
                setSelected(options.find((item) => item.slotRentalId === id));
                form.resetFields();
              }}
            />
          </Form.Item>
          {selected && (
            <Descriptions size="small" column={1} style={{ marginBottom: 16 }}>
              <Descriptions.Item label={t('ui.returnCandidateEndsAt')}>
                {formatDateTime(selected.endsAt)}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.returnCandidateMachine')}>
                {selected.machineName} ({selected.machineSerial}) · Slot {selected.slotNumber}
              </Descriptions.Item>
            </Descriptions>
          )}
          <Alert type="info" message={t('ui.returnSharedStockNote')} style={{ marginBottom: 16 }} />
          <Form.Item
            name="bottleIds"
            label={t('ui.bottlesToReturn')}
            rules={[
              { required: true, type: 'array', min: 1, message: t('ui.returnBottleIdRequired') },
            ]}
          >
            <Select
              mode="multiple"
              aria-label={t('ui.bottlesToReturn')}
              disabled={!selected?.canCreate}
              optionFilterProp="label"
              placeholder={t('ui.returnSelectBottles')}
              options={
                selected?.bottles.map((b) => ({
                  value: b.id,
                  label: `${b.identifier} · ${b.currentEstimatedMl} ml · ${b.location === 'WAREHOUSE' ? t('ui.returnWarehouse') : t('ui.returnOnMachine')}`,
                })) ?? []
              }
            />
          </Form.Item>
          <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button onClick={() => setOpen(false)}>{t('ui.cancel')}</Button>
            <Button
              type="primary"
              htmlType="submit"
              disabled={!selected?.canCreate || selection.isError}
              loading={create.isPending}
            >
              {t('ui.confirm')}
            </Button>
          </Space>
        </Form>
      </Modal>
    </>
  );
}
