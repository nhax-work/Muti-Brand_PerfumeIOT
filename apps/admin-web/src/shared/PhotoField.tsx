import { CameraOutlined } from '@ant-design/icons';
import { Button, Upload, message, type UploadFile } from 'antd';
import { useI18n } from '@/shared/i18n';
import { ACCEPTED_IMAGE_TYPES, bytesToMb, validateImageFile } from '@/shared/image-upload';

/**
 * Một ảnh bắt buộc trong biểu mẫu (Form.Item điều khiển `value`/`onChange`): ảnh tem khi mở khóa slot
 * (ADR-0066 mục 4), hai mặt CCCD (mục 7). Kiểm loại và dung lượng ở trình duyệt để báo sớm; máy chủ
 * vẫn kiểm lại và chuẩn hóa ảnh. Trên điện thoại `capture` mở thẳng camera sau.
 */
export function PhotoField({
  value,
  onChange,
  maxBytes,
  label,
}: {
  value?: File | null;
  onChange?: (file: File | null) => void;
  maxBytes: number;
  label: string;
}) {
  const { t } = useI18n();
  const fileList: UploadFile[] = value
    ? [
        {
          uid: '-1',
          name: value.name,
          status: 'done',
          originFileObj: value as UploadFile['originFileObj'],
        },
      ]
    : [];
  return (
    <Upload
      listType="picture"
      accept={ACCEPTED_IMAGE_TYPES.join(',')}
      capture="environment"
      maxCount={1}
      fileList={fileList}
      beforeUpload={(file) => {
        const error = validateImageFile(file, maxBytes);
        if (error === 'type') void message.error(t('ui.productImageInvalidType'));
        if (error === 'size') {
          void message.error(t('ui.productImageTooLarge', { maxMb: bytesToMb(maxBytes) }));
        }
        if (!error) onChange?.(file);
        return Upload.LIST_IGNORE;
      }}
      onRemove={() => {
        onChange?.(null);
        return true;
      }}
    >
      <Button icon={<CameraOutlined />} aria-label={label}>
        {label}
      </Button>
    </Upload>
  );
}
