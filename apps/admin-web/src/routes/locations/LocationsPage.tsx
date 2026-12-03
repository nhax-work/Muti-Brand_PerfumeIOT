import { PlusOutlined } from '@ant-design/icons';
import type { components } from '@scentstation/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Space,
  Table,
  Tag,
  Typography,
  message,
  type FormRule,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import { api, errorMessage, unwrap } from '@/shared/api';
import { useI18n } from '@/shared/i18n';

type Location = components['schemas']['Location'];
type LocationCreate = components['schemas']['LocationCreate'];
type LocationUpdate = components['schemas']['LocationUpdate'];

/** Vĩ độ và kinh độ phải cùng có hoặc cùng trống; báo ở ô đang trống. */
function coordinatePair(other: 'latitude' | 'longitude', error: string): FormRule {
  return ({ getFieldValue }) => ({
    validator: (_, value: number | null | undefined) => {
      const otherValue = getFieldValue(other) as number | null | undefined;
      return value == null && otherValue != null
        ? Promise.reject(new Error(error))
        : Promise.resolve();
    },
  });
}

/** Địa điểm đặt máy của nền tảng (FR-MCH-03) — phải có trước khi đăng ký máy. */
export default function LocationsPage() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Location | null>(null);
  const [form] = Form.useForm<LocationCreate>();

  const locations = useQuery({
    queryKey: ['locations', page],
    queryFn: () => unwrap(api.GET('/locations', { params: { query: { page, pageSize: 20 } } })),
  });
  const create = useMutation({
    mutationFn: (body: LocationCreate) => unwrap(api.POST('/locations', { body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['locations'] }),
  });

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: LocationUpdate }) =>
      unwrap(api.PUT('/locations/{id}', { params: { path: { id } }, body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['locations'] }),
  });

  const close = () => {
    setCreating(false);
    setEditing(null);
  };

  const submit = async () => {
    // Form sai: antd đã hiện lỗi cạnh từng ô — không ném tiếp thành lỗi promise không ai bắt.
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    try {
      // Ô tọa độ bỏ trống là null: khi sửa thì xóa tọa độ.
      const coordinates = {
        latitude: values.latitude ?? null,
        longitude: values.longitude ?? null,
      };
      if (editing) {
        const { name, address, timezone } = values;
        await update.mutateAsync({
          id: editing.id,
          body: { name, address: address ?? '', timezone, ...coordinates },
        });
      } else {
        await create.mutateAsync({ ...values, ...coordinates });
      }
      message.success(t('ui.locationSaved'));
      close();
    } catch (error) {
      message.error(errorMessage(error, t));
    }
  };

  const columns: ColumnsType<Location> = [
    { title: t('ui.locationCode'), dataIndex: 'code', key: 'code' },
    { title: t('ui.location'), dataIndex: 'name', key: 'name' },
    { title: t('ui.brandAddress'), key: 'address', render: (_, l) => l.address ?? '—' },
    { title: t('ui.locationTimezone'), dataIndex: 'timezone', key: 'timezone' },
    {
      title: t('ui.locationCoordinates'),
      key: 'coordinates',
      render: (_, l) => (l.latitude == null ? '—' : `${l.latitude}, ${l.longitude}`),
    },
    {
      title: t('ui.pricingStatus'),
      dataIndex: 'status',
      key: 'status',
      render: (s: Location['status']) =>
        s === 'ACTIVE' ? <Tag color="green">{t('ui.active')}</Tag> : <Tag>{t('ui.inactive')}</Tag>,
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      render: (_, l) => (
        <Button
          type="link"
          size="small"
          onClick={() => {
            form.resetFields();
            form.setFieldsValue({ ...l, address: l.address ?? undefined });
            setEditing(l);
          }}
        >
          {t('ui.locationEdit')}
        </Button>
      ),
    },
  ];

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN']}>
      <div style={{ padding: 24, maxWidth: 1100, margin: '0 auto' }}>
        <Typography.Title level={3}>{t('ui.locations')}</Typography.Title>
        <Space style={{ marginBottom: 16 }}>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              form.resetFields();
              setCreating(true);
            }}
          >
            {t('ui.locationAdd')}
          </Button>
        </Space>
        <Table
          rowKey="id"
          loading={locations.isLoading}
          columns={columns}
          dataSource={locations.data?.items ?? []}
          pagination={{
            current: page,
            pageSize: 20,
            total: locations.data?.meta.total ?? 0,
            onChange: setPage,
          }}
        />
        <Modal
          open={creating || editing !== null}
          title={t(editing ? 'ui.locationEdit' : 'ui.locationAdd')}
          okText={t('ui.save')}
          cancelText={t('ui.cancel')}
          confirmLoading={create.isPending || update.isPending}
          onOk={() => void submit()}
          onCancel={close}
          destroyOnHidden
        >
          <Form form={form} layout="vertical" initialValues={{ timezone: 'Asia/Ho_Chi_Minh' }}>
            <Form.Item
              name="code"
              label={t('ui.locationCode')}
              rules={[{ required: true, message: t('validation.required') }]}
            >
              <Input maxLength={50} placeholder="VCB-DK" disabled={editing !== null} />
            </Form.Item>
            <Form.Item
              name="name"
              label={t('ui.location')}
              rules={[{ required: true, message: t('validation.required') }]}
            >
              <Input maxLength={200} />
            </Form.Item>
            <Form.Item name="address" label={t('ui.brandAddress')}>
              <Input />
            </Form.Item>
            <Form.Item name="timezone" label={t('ui.locationTimezone')}>
              <Input />
            </Form.Item>
            <Form.Item label={t('ui.locationCoordinates')} extra={t('ui.locationCoordinatesHint')}>
              <Space align="start">
                <Form.Item
                  name="latitude"
                  noStyle
                  dependencies={['longitude']}
                  rules={[coordinatePair('longitude', t('mch.coordinatesTogether'))]}
                >
                  <InputNumber
                    min={-90}
                    max={90}
                    precision={6}
                    style={{ width: 170 }}
                    aria-label={t('ui.locationLatitude')}
                    placeholder={t('ui.locationLatitude')}
                  />
                </Form.Item>
                <Form.Item
                  name="longitude"
                  noStyle
                  dependencies={['latitude']}
                  rules={[coordinatePair('latitude', t('mch.coordinatesTogether'))]}
                >
                  <InputNumber
                    min={-180}
                    max={180}
                    precision={6}
                    style={{ width: 170 }}
                    aria-label={t('ui.locationLongitude')}
                    placeholder={t('ui.locationLongitude')}
                  />
                </Form.Item>
              </Space>
            </Form.Item>
          </Form>
        </Modal>
      </div>
    </RequireRole>
  );
}
