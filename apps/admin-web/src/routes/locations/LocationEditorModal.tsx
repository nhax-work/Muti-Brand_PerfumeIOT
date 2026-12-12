import { EnvironmentOutlined } from '@ant-design/icons';
import type { components } from '@scentstation/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Space,
  Typography,
  message,
  type FormRule,
} from 'antd';
import { useState } from 'react';
import { api, errorMessage, unwrap } from '@/shared/api';
import { useI18n } from '@/shared/i18n';
import { geocodeAddress, type GeocodeResult } from './geocode';
import { LocationPicker } from './LocationPicker';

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

/** Form địa điểm dùng chung ở danh sách địa điểm và khi chuyển vị trí máy. Mount mỗi lần mở. */
export function LocationEditorModal({
  editing = null,
  onClose,
  onSaved,
}: {
  editing?: Location | null;
  onClose: () => void;
  onSaved?: (location: Location) => void;
}) {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<LocationCreate>();
  const pickedLatitude = Form.useWatch('latitude', form);
  const pickedLongitude = Form.useWatch('longitude', form);

  const create = useMutation({
    mutationFn: (body: LocationCreate) => unwrap(api.POST('/locations', { body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['locations'] }),
  });

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: LocationUpdate }) =>
      unwrap(api.PUT('/locations/{id}', { params: { path: { id } }, body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['locations'] }),
  });

  /** Chọn trên bản đồ thì điền cả hai ô rồi kiểm lại, để lỗi "nhập cả hai" cũ biến mất. */
  const pickOnMap = (latitude: number, longitude: number) => {
    form.setFieldsValue({ latitude, longitude });
    void form.validateFields(['latitude', 'longitude']).catch(() => undefined);
  };

  // Tìm địa chỉ trên bản đồ: kết quả đầu được chọn ngay, các kết quả còn lại để đổi nếu sai chỗ.
  const [finding, setFinding] = useState(false);
  const [otherPlaces, setOtherPlaces] = useState<GeocodeResult[]>([]);

  const findOnMap = async () => {
    const { address, name } = form.getFieldsValue(['address', 'name']) as LocationCreate;
    const query = address?.trim() || name?.trim();
    if (!query) {
      message.info(t('ui.locationFindEmpty'));
      return;
    }
    setFinding(true);
    setOtherPlaces([]);
    try {
      const [first, ...rest] = await geocodeAddress(query, locale);
      if (!first) {
        message.warning(t('ui.locationFindNone'));
        return;
      }
      pickOnMap(first.latitude, first.longitude);
      setOtherPlaces(rest);
    } catch {
      message.error(t('ui.locationFindFailed'));
    } finally {
      setFinding(false);
    }
  };

  const submit = async () => {
    // Form sai: antd đã hiện lỗi cạnh từng ô — không ném tiếp thành lỗi promise không ai bắt.
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    try {
      let saved: Location;
      // Ô tọa độ bỏ trống là null: khi sửa thì xóa tọa độ.
      const coordinates = {
        latitude: values.latitude ?? null,
        longitude: values.longitude ?? null,
      };
      if (editing) {
        const { name, address, timezone } = values;
        saved = await update.mutateAsync({
          id: editing.id,
          body: { name, address: address ?? '', timezone, ...coordinates },
        });
      } else {
        saved = await create.mutateAsync({ ...values, ...coordinates });
      }
      message.success(t('ui.locationSaved'));
      onSaved?.(saved);
      onClose();
    } catch (error) {
      message.error(errorMessage(error, t));
    }
  };

  return (
    <Modal
      open
      title={t(editing ? 'ui.locationEdit' : 'ui.locationAdd')}
      okText={t('ui.save')}
      cancelText={t('ui.cancel')}
      confirmLoading={create.isPending || update.isPending}
      onOk={() => void submit()}
      onCancel={onClose}
      destroyOnHidden
      width={640}
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          timezone: 'Asia/Ho_Chi_Minh',
          ...editing,
          address: editing?.address ?? '',
        }}
      >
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
        <Form.Item label={t('ui.brandAddress')}>
          <Space.Compact style={{ width: '100%' }}>
            <Form.Item name="address" noStyle>
              <Input
                aria-label={t('ui.brandAddress')}
                onPressEnter={(event) => {
                  event.preventDefault();
                  void findOnMap();
                }}
              />
            </Form.Item>
            <Button
              icon={<EnvironmentOutlined />}
              loading={finding}
              onClick={() => void findOnMap()}
            >
              {t('ui.locationFindOnMap')}
            </Button>
          </Space.Compact>
          {otherPlaces.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <Typography.Text type="secondary">{t('ui.locationFindOthers')}</Typography.Text>
              {otherPlaces.map((place) => (
                <Button
                  key={`${place.latitude},${place.longitude}`}
                  type="link"
                  size="small"
                  style={{
                    display: 'block',
                    height: 'auto',
                    padding: '2px 0',
                    textAlign: 'left',
                    whiteSpace: 'normal',
                  }}
                  onClick={() => {
                    pickOnMap(place.latitude, place.longitude);
                    setOtherPlaces([]);
                  }}
                >
                  {place.label}
                </Button>
              ))}
            </div>
          )}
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
          <div style={{ marginTop: 12 }}>
            <LocationPicker
              latitude={pickedLatitude}
              longitude={pickedLongitude}
              onPick={pickOnMap}
            />
          </div>
        </Form.Item>
      </Form>
    </Modal>
  );
}
