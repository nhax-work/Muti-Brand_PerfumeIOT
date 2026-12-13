import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Image, Popconfirm, Space, Typography, Upload, message } from 'antd';
import { useRef } from 'react';
import { errorMessage } from '@/shared/api';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { useI18n } from '@/shared/i18n';
import {
  type ShipmentDeclaration,
  type ShipmentEvidence,
  useAddShipmentEvidence,
  useDeleteShipmentEvidence,
} from './api';

export function ShipmentEvidenceGallery({
  evidence,
  onRemove,
}: {
  evidence: readonly ShipmentEvidence[];
  onRemove?: (id: string) => void;
}) {
  const { t } = useI18n();
  if (!evidence.length) return null;
  return (
    <Space orientation="vertical" style={{ width: '100%' }}>
      <Typography.Text strong>{t('ui.shipmentEvidenceTitle')}</Typography.Text>
      <Image.PreviewGroup>
        <Space wrap align="start">
          {evidence.map((item) => (
            <div key={item.id}>
              {item.mediaType === 'VIDEO' ? (
                <video
                  controls
                  preload="metadata"
                  width={240}
                  style={{ maxWidth: '100%' }}
                  aria-label={t('ui.shipmentEvidenceTitle')}
                >
                  <source src={item.url} type={item.contentType} />
                  <a href={item.url} target="_blank" rel="noreferrer">
                    {t('ui.shipmentEvidenceView')}
                  </a>
                </video>
              ) : (
                <Image
                  src={item.url}
                  width={96}
                  height={96}
                  style={{ objectFit: 'cover' }}
                  alt={t('ui.shipmentEvidenceTitle')}
                />
              )}
              {onRemove && (
                <Popconfirm
                  title={t('ui.shipmentEvidenceRemove')}
                  onConfirm={() => onRemove(item.id)}
                >
                  <Button
                    type="text"
                    danger
                    icon={<DeleteOutlined />}
                    aria-label={t('ui.shipmentEvidenceRemove')}
                  />
                </Popconfirm>
              )}
            </div>
          ))}
        </Space>
      </Image.PreviewGroup>
    </Space>
  );
}

export function ShipmentEvidenceEditor({
  declaration,
  onChange,
  onBusyChange,
}: {
  declaration: ShipmentDeclaration;
  onChange: (value: ShipmentDeclaration) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const { t } = useI18n();
  const add = useAddShipmentEvidence();
  const remove = useDeleteShipmentEvidence();
  const evidence = declaration.discrepancyEvidence ?? [];
  const busy = useRef(false);
  const upload = async (file: File) => {
    if (busy.current) return;
    const isVideo =
      ['video/mp4', 'video/quicktime'].includes(file.type) || /\.(mp4|mov)$/i.test(file.name);
    const isImage = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
    if (!isVideo && !isImage) {
      message.error(t('inv.shipmentEvidenceUnsupported'));
      return;
    }
    const maxBytes = isVideo
      ? SPEC_CONSTRAINTS.SHIPMENT_EVIDENCE_VIDEO_MAX_BYTES
      : SPEC_CONSTRAINTS.SHIPMENT_PHOTO_MAX_BYTES;
    if (file.size > maxBytes) {
      message.error(
        t(isVideo ? 'inv.shipmentEvidenceTooLarge' : 'inv.shipmentPhotoTooLarge', {
          maxMb: maxBytes / 1024 / 1024,
        }),
      );
      return;
    }
    busy.current = true;
    onBusyChange(true);
    try {
      onChange(await add.mutateAsync({ id: declaration.id, file }));
    } catch (error) {
      message.error(errorMessage(error, t));
    } finally {
      busy.current = false;
      onBusyChange(false);
    }
  };
  const deleting = async (evidenceId: string) => {
    if (busy.current) return;
    busy.current = true;
    onBusyChange(true);
    try {
      onChange(await remove.mutateAsync({ id: declaration.id, evidenceId }));
    } catch (error) {
      message.error(errorMessage(error, t));
    } finally {
      busy.current = false;
      onBusyChange(false);
    }
  };
  return (
    <Space orientation="vertical" style={{ width: '100%' }}>
      <ShipmentEvidenceGallery
        evidence={evidence}
        onRemove={add.isPending || remove.isPending ? undefined : (id) => void deleting(id)}
      />
      <Upload
        accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,.mp4,.mov"
        showUploadList={false}
        disabled={
          add.isPending ||
          remove.isPending ||
          evidence.length >= SPEC_CONSTRAINTS.SHIPMENT_EVIDENCE_MAX_FILES
        }
        beforeUpload={(file) => {
          void upload(file);
          return false;
        }}
      >
        <Button
          icon={<PlusOutlined />}
          loading={add.isPending}
          disabled={
            remove.isPending || evidence.length >= SPEC_CONSTRAINTS.SHIPMENT_EVIDENCE_MAX_FILES
          }
        >
          {t('ui.shipmentEvidenceAdd')}
        </Button>
      </Upload>
    </Space>
  );
}
