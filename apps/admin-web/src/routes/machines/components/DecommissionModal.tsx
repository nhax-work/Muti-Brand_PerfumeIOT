import { Alert, Checkbox, Form, Input, Modal, Radio, Spin, message } from 'antd';
import { useState } from 'react';
import {
  useDecommissionMachine,
  useOngoingOutage,
  type MachineDecommission,
} from '@/routes/rental-relocations/api';
import { errorMessage } from '@/shared/api';
import { ReauthCancelled } from '@/shared/auth';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';

/**
 * Báo gỡ máy (FR-SLT-59). Không hủy được, nên phải tích xác nhận rồi mới gửi. Máy đang ngừng bán quá 24
 * giờ thì hiện trước số ngày bù từng hóa đơn và bắt chọn đồng ý hay từ chối.
 */
export function DecommissionModal({
  machineId,
  machineName,
  onClose,
}: {
  machineId: string;
  machineName: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const outage = useOngoingOutage(machineId);
  const decommission = useDecommissionMachine();
  const [reason, setReason] = useState<MachineDecommission['reason']>('MACHINE_REMOVED');
  const [note, setNote] = useState('');
  const [approve, setApprove] = useState<boolean | undefined>();
  const [confirmed, setConfirmed] = useState(false);

  const ready =
    outage.isSuccess && note.trim() !== '' && confirmed && (!outage.data || approve !== undefined);

  const submit = async () => {
    try {
      await decommission.mutateAsync({
        id: machineId,
        body: {
          reason,
          note: note.trim(),
          ...(outage.data ? { approveOngoingOutage: approve } : {}),
        },
      });
      message.success(t('ui.decommissionDone'));
      onClose();
    } catch (error) {
      if (error instanceof ReauthCancelled) return;
      message.error(errorMessage(error, t));
      // Lần ngừng bán có thể vừa bắt đầu hoặc vừa kết thúc.
      void outage.refetch();
    }
  };

  return (
    <Modal
      open
      title={t('ui.decommissionTitle', { machine: machineName })}
      okText={t('ui.decommission')}
      okButtonProps={{ danger: true, disabled: !ready, loading: decommission.isPending }}
      cancelText={t('ui.cancel')}
      onOk={() => void submit()}
      onCancel={onClose}
      destroyOnHidden
    >
      <Alert
        type="warning"
        showIcon
        style={{ marginBottom: 16 }}
        message={t('ui.decommissionWarning', { days: SPEC_CONSTRAINTS.RELOCATION_RESPONSE_DAYS })}
      />
      {outage.error ? (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          message={errorMessage(outage.error, t)}
        />
      ) : (
        outage.isLoading && <Spin />
      )}
      <Form layout="vertical">
        <Form.Item label={t('ui.relocationReason')}>
          <Radio.Group value={reason} onChange={(e) => setReason(e.target.value)}>
            <Radio value="MACHINE_REMOVED">{t('machineDecommissionReason.MACHINE_REMOVED')}</Radio>
            <Radio value="LOCATION_CLOSED">{t('machineDecommissionReason.LOCATION_CLOSED')}</Radio>
          </Radio.Group>
        </Form.Item>
        <Form.Item label={t('ui.outageNote')} required>
          <Input.TextArea
            rows={3}
            maxLength={1000}
            placeholder={t('ui.decommissionNotePlaceholder')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Form.Item>
        {outage.data && (
          <Form.Item
            label={t('ui.decommissionOutage', { startedAt: formatDateTime(outage.data.startedAt) })}
            required
          >
            <ul style={{ paddingLeft: 20, marginTop: 0 }}>
              {outage.data.rentals.map((r) => (
                <li key={r.rentalId}>
                  {t('ui.decommissionOutageLine', {
                    brand: r.brandName,
                    slot: r.slotNumber,
                    days: r.days,
                  })}
                </li>
              ))}
            </ul>
            {outage.data.rentals.length === 0 && <p>{t('ui.outageNoRentals')}</p>}
            <Radio.Group value={approve} onChange={(e) => setApprove(e.target.value)}>
              <Radio value={true}>{t('ui.decommissionOutageApprove')}</Radio>
              <Radio value={false}>{t('ui.decommissionOutageReject')}</Radio>
            </Radio.Group>
          </Form.Item>
        )}
        <Checkbox checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)}>
          {t('ui.decommissionConfirm')}
        </Checkbox>
      </Form>
    </Modal>
  );
}
