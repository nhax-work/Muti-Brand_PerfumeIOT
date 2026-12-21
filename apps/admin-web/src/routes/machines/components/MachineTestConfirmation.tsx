import { ExperimentOutlined } from '@ant-design/icons';
import { useState } from 'react';
import { Alert, Button, Checkbox, Modal, Steps } from 'antd';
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
        centered
        width={640}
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
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            paddingTop: 8,
            paddingBottom: 4,
          }}
        >
          <div
            style={{
              padding: '12px 16px',
              borderRadius: 10,
              background: '#fafafa',
              border: '1px solid #f0f0f0',
            }}
          >
            <Steps
              size="small"
              current={1}
              titlePlacement="horizontal"
              items={[
                { title: t('ui.serviceWorkDone') },
                { title: t('ui.serviceTestTitle') },
                { title: t('ui.serviceChecklist') },
              ]}
            />
          </div>

          <Alert type="info" showIcon title={t('ui.serviceTestHelp')} />

          {canTest && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '14px 16px',
                borderRadius: 10,
                border: '1px dashed #d9d9d9',
                background: '#fcfcfc',
              }}
            >
              <Button
                icon={<ExperimentOutlined />}
                size="large"
                aria-label={t('ui.testTitle')}
                onClick={() => {
                  setTested(false);
                  setTesting(true);
                }}
              >
                {t('ui.testTitle')}
              </Button>
            </div>
          )}

          <div
            style={{
              padding: '12px 16px',
              borderRadius: 10,
              border: tested ? '1px solid #b7eb8f' : '1px solid #f0f0f0',
              background: tested ? '#f6ffed' : '#fafafa',
              transition: 'all 0.2s ease',
            }}
          >
            <Checkbox
              checked={tested}
              disabled={testing}
              onChange={(e) => setTested(e.target.checked)}
            >
              {t('ui.serviceTestConfirmed')}
            </Checkbox>
          </div>
        </div>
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
