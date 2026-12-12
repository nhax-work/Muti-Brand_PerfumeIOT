import { useState } from 'react';
import { Alert, Button, Checkbox, Modal, Space, Steps } from 'antd';
import { useI18n } from '@/shared/i18n';
import { DeviceTestDrawer } from './DeviceTestDrawer';

/** Xác nhận thủ công trước checklist; không coi ACK của ESP là kết quả kiểm tra thực tế. */
export function MachineTestConfirmation({
  machineId,
  contextKind,
  contextId,
  initialSlot,
  canTest = true,
  onContinue,
  onCancel,
}: {
  machineId: string;
  contextKind: 'MAINTENANCE' | 'REFILL';
  contextId: string;
  initialSlot?: number;
  canTest?: boolean;
  onContinue: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [tested, setTested] = useState(false);
  const [testing, setTesting] = useState(false);
  return (
    <>
      <Modal
        open
        title={t('ui.serviceTestTitle')}
        okText={t('ui.serviceTestContinue')}
        cancelText={t('ui.cancel')}
        okButtonProps={{ disabled: !tested || testing }}
        onOk={onContinue}
        onCancel={onCancel}
        closable={!testing}
        cancelButtonProps={{ disabled: testing }}
        mask={{ closable: !testing }}
      >
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
          <Steps
            size="small"
            current={1}
            items={[
              { title: t('ui.serviceWorkDone') },
              { title: t('ui.serviceTestTitle') },
              { title: t('ui.serviceChecklist') },
            ]}
          />
          <Alert type="info" showIcon message={t('ui.serviceTestHelp')} />
          {canTest && (
            <Button
              onClick={() => {
                setTested(false);
                setTesting(true);
              }}
            >
              {t('ui.testTitle')}
            </Button>
          )}
          <Checkbox
            checked={tested}
            disabled={testing}
            onChange={(e) => setTested(e.target.checked)}
          >
            {t('ui.serviceTestConfirmed')}
          </Checkbox>
        </Space>
      </Modal>
      {testing && (
        <DeviceTestDrawer
          machineId={machineId}
          contextKind={contextKind}
          contextId={contextId}
          initialSlot={initialSlot}
          onClose={() => setTesting(false)}
        />
      )}
    </>
  );
}
