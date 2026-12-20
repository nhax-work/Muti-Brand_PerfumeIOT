import {
  Alert,
  Checkbox,
  Col,
  Descriptions,
  Form,
  Image,
  Input,
  Modal,
  Row,
  Skeleton,
  message,
} from 'antd';
import { errorMessage } from '@/shared/api';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { evidenceSrc } from '@/shared/evidence';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { PhotoField } from '@/shared/PhotoField';
import {
  type IdentityFormValues,
  toIdentityInput,
  type User,
  usePutUserIdentity,
  useUserIdentity,
} from './api';

/**
 * Các ô CCCD (FR-USR-08, ADR-0066 mục 7): số 12 chữ số, họ tên đúng như trên thẻ, ảnh hai mặt và xác
 * nhận nhân viên đã đồng ý cho lưu (Nghị định 13/2023/NĐ-CP). Dùng trong một `Form` của trang cha.
 */
export function IdentityFields() {
  const { t } = useI18n();
  const maxBytes = SPEC_CONSTRAINTS.STAFF_IDENTITY_IMAGE_MAX_BYTES;
  return (
    <>
      <Alert type="info" showIcon message={t('ui.identityHint')} style={{ marginBottom: 16 }} />
      <Row gutter={12}>
        <Col xs={24} sm={10}>
          <Form.Item
            name="idNumber"
            label={t('ui.identityNumber')}
            rules={[
              { required: true, message: t('validation.required') },
              { pattern: /^[0-9]{12}$/, message: t('ui.identityNumberInvalid') },
            ]}
          >
            <Input inputMode="numeric" maxLength={12} autoComplete="off" />
          </Form.Item>
        </Col>
        <Col xs={24} sm={14}>
          <Form.Item
            name="idFullName"
            label={t('ui.identityFullName')}
            rules={[{ required: true, whitespace: true, message: t('validation.required') }]}
          >
            <Input maxLength={200} autoComplete="off" />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item
            name="front"
            label={t('ui.identityFront')}
            rules={[{ required: true, message: t('ui.identityImageRequired') }]}
          >
            <PhotoField maxBytes={maxBytes} label={t('ui.identityChooseImage')} />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item
            name="back"
            label={t('ui.identityBack')}
            rules={[{ required: true, message: t('ui.identityImageRequired') }]}
          >
            <PhotoField maxBytes={maxBytes} label={t('ui.identityChooseImage')} />
          </Form.Item>
        </Col>
      </Row>
      <Form.Item
        name="consent"
        valuePropName="checked"
        rules={[
          {
            validator: (_, v) =>
              v ? Promise.resolve() : Promise.reject(new Error(t('ui.identityConsentRequired'))),
          },
        ]}
      >
        <Checkbox>{t('ui.identityConsent')}</Checkbox>
      </Form.Item>
    </>
  );
}

/**
 * Xem CCCD (FR-USR-08): chỉ Super Admin; mở hộp thoại là một lượt xem được ghi nhật ký. Ảnh tải qua
 * đường dẫn ký hạn ngắn, không lưu lại ở trình duyệt.
 */
export function IdentityViewModal({ user, onClose }: { user: User | null; onClose: () => void }) {
  const { t } = useI18n();
  const { data, isLoading, error } = useUserIdentity(user?.id ?? null);
  return (
    <Modal
      open={user !== null}
      title={t('ui.identityViewTitle', { name: user?.fullName ?? '' })}
      footer={null}
      width={720}
      onCancel={onClose}
      destroyOnHidden
    >
      <Alert
        type="warning"
        showIcon
        message={t('ui.identityViewAudited')}
        style={{ marginBottom: 16 }}
      />
      {error && <Alert type="error" showIcon message={errorMessage(error, t)} />}
      {isLoading && <Skeleton active />}
      {data && (
        <>
          <Descriptions column={1} size="small" bordered style={{ marginBottom: 16 }}>
            <Descriptions.Item label={t('ui.identityNumber')}>{data.idNumber}</Descriptions.Item>
            <Descriptions.Item label={t('ui.identityFullName')}>{data.fullName}</Descriptions.Item>
            <Descriptions.Item label={t('ui.identityConsentedAt')}>
              {formatDateTime(data.consentedAt)}
            </Descriptions.Item>
          </Descriptions>
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Image src={evidenceSrc(data.frontUrl)} alt={t('ui.identityFront')} />
            </Col>
            <Col xs={24} sm={12}>
              <Image src={evidenceSrc(data.backUrl)} alt={t('ui.identityBack')} />
            </Col>
          </Row>
        </>
      )}
    </Modal>
  );
}

/** Bổ sung hoặc thay CCCD cho một tài khoản (FR-USR-08). */
export function IdentityUpdateModal({ user, onClose }: { user: User | null; onClose: () => void }) {
  const { t } = useI18n();
  const [form] = Form.useForm<IdentityFormValues>();
  const save = usePutUserIdentity();
  const submit = async () => {
    const values = await form.validateFields().catch(() => null);
    if (!values || !user) return;
    save.mutate(
      { id: user.id, identity: toIdentityInput(values) },
      {
        onSuccess: () => {
          void message.success(t('ui.identitySaved'));
          onClose();
        },
        onError: (e) => void message.error(errorMessage(e, t)),
      },
    );
  };
  return (
    <Modal
      open={user !== null}
      title={t('ui.identityUpdateTitle', { name: user?.fullName ?? '' })}
      okText={t('ui.save')}
      cancelText={t('ui.cancel')}
      confirmLoading={save.isPending}
      onOk={() => void submit()}
      onCancel={onClose}
      width={640}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" preserve={false}>
        <IdentityFields />
      </Form>
    </Modal>
  );
}
