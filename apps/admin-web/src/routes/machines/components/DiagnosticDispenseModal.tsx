import { Alert, Button, Input, Modal, Space, Tag, Typography, message } from 'antd';
import { useRef, useState } from 'react';
import { errorMessage } from '@/shared/api';
import { ReauthCancelled } from '@/shared/auth';
import { useI18n } from '@/shared/i18n';
import {
  useDiagnosticCommand,
  useDiagnosticDispense,
  type DispenseCommand,
  type MachineSlot,
} from '../api';

/**
 * Lượt xịt chẩn đoán trên một slot (FR-MNT-09, FR-DSP-27). Máy xịt ngay, không chờ bấm nút; không
 * tạo đơn, không tính doanh thu (FR-DSP-20). Xác nhận ở đây rồi mới hỏi mật khẩu (FR-AUTH-09).
 */
export function DiagnosticDispenseModal({
  machineId,
  slot,
  onClose,
}: {
  machineId: string;
  slot: MachineSlot | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const diagnose = useDiagnosticDispense();
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState<DispenseCommand | null>(null);
  const submitting = useRef(false);
  const result = useDiagnosticCommand(machineId, slot ? submitted?.id : undefined);
  const command = result.data ?? submitted;
  const succeeded = command?.status === 'SUCCEEDED' && command.result?.success === true;
  const failed = command && ['FAILED', 'REJECTED', 'EXPIRED'].includes(command.status);
  const uncertain =
    command && (command.status === 'UNKNOWN' || (command.status === 'SUCCEEDED' && !succeeded));

  const close = () => {
    if (submitting.current) return;
    setNote('');
    setSubmitted(null);
    onClose();
  };

  const onConfirm = async () => {
    if (!slot || submitted || submitting.current) return;
    submitting.current = true;
    try {
      const command = await diagnose.mutateAsync({
        machineId,
        slotId: slot.id,
        note: note.trim() || undefined,
      });
      setSubmitted(command);
    } catch (error) {
      if (!(error instanceof ReauthCancelled)) message.error(errorMessage(error, t));
    } finally {
      submitting.current = false;
    }
  };

  return (
    <Modal
      open={slot !== null}
      title={slot ? t('ui.diagnosticTitle', { slotNumber: slot.slotNumber }) : undefined}
      okText={t('ui.diagnosticDispense')}
      cancelText={t('ui.cancel')}
      confirmLoading={diagnose.isPending}
      onOk={() => void onConfirm()}
      onCancel={close}
      cancelButtonProps={{ disabled: diagnose.isPending }}
      closable={!diagnose.isPending}
      mask={{ closable: !diagnose.isPending }}
      footer={submitted ? <Button onClick={close}>{t('ui.close')}</Button> : undefined}
      destroyOnHidden
    >
      {command ? (
        <Space orientation="vertical" style={{ width: '100%' }}>
          <Typography.Text code copyable>
            {command.commandToken}
          </Typography.Text>
          <Tag color={succeeded ? 'green' : failed ? 'red' : 'blue'}>
            {t(`commandStatus.${command.status}`)}
          </Tag>
          <Alert
            showIcon
            type={succeeded ? 'success' : failed ? 'error' : uncertain ? 'warning' : 'info'}
            title={t(
              succeeded
                ? 'ui.diagnosticCompleted'
                : failed
                  ? 'ui.diagnosticFailed'
                  : uncertain
                    ? 'ui.diagnosticUnknown'
                    : 'ui.diagnosticWaiting',
            )}
            description={
              command.result?.failureCode ?? (succeeded ? t('ui.diagnosticObserve') : undefined)
            }
          />
          {result.isError && <Alert type="warning" showIcon title={t('ui.diagnosticReadError')} />}
        </Space>
      ) : (
        <>
          <Alert type="info" showIcon style={{ marginBottom: 16 }} title={t('ui.diagnosticHint')} />
          <Input.TextArea
            rows={3}
            maxLength={1000}
            placeholder={t('ui.diagnosticNote')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </>
      )}
    </Modal>
  );
}
