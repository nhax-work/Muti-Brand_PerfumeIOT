import { useState } from 'react';
import { Alert, Button, Modal, Select, Space, Typography, message } from 'antd';
import { errorMessage } from '@/shared/api';
import { useI18n } from '@/shared/i18n';
import { LocationEditorModal } from '@/routes/locations/LocationEditorModal';
import { useLocations, useUpdateMachine, type Location, type Machine } from '../api';

/** Chọn/tạo địa điểm rồi gán cho cùng máy, không sửa địa chỉ của địa điểm dùng chung. */
export function MachineLocationModal({
  machine,
  onClose,
}: {
  machine: Machine;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const locations = useLocations();
  const update = useUpdateMachine();
  const [locationId, setLocationId] = useState(machine.locationId);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<Location[]>([]);
  const options = new Map((locations.data?.items ?? []).map((item) => [item.id, item]));
  for (const item of created) options.set(item.id, item);
  const selected = options.get(locationId);
  const save = async () => {
    if (!selected || selected.status !== 'ACTIVE' || locationId === machine.locationId) return;
    try {
      await update.mutateAsync({ id: machine.id, body: { locationId } });
      message.success(t('ui.machineLocationSaved'));
      onClose();
    } catch (error) {
      message.error(errorMessage(error, t));
    }
  };
  return (
    <>
      <Modal
        open
        title={t('ui.machineLocationEdit')}
        okText={t('ui.save')}
        cancelText={t('ui.cancel')}
        onOk={() => void save()}
        onCancel={onClose}
        confirmLoading={update.isPending}
        okButtonProps={{
          disabled:
            creating ||
            !selected ||
            selected.status !== 'ACTIVE' ||
            locationId === machine.locationId,
        }}
        cancelButtonProps={{ disabled: update.isPending }}
        closable={!update.isPending}
        mask={{ closable: !update.isPending }}
      >
        <Space orientation="vertical" style={{ width: '100%' }}>
          <Typography.Text>
            {t('ui.machineLocationHint', { serial: machine.serialNumber })}
          </Typography.Text>
          {locations.isError && (
            <Alert
              type="error"
              message={t('ui.machineLocationsFailed')}
              action={<Button onClick={() => void locations.refetch()}>{t('ui.refresh')}</Button>}
            />
          )}
          <Typography.Text>{t('ui.location')}</Typography.Text>
          <Select
            aria-label={t('ui.location')}
            showSearch
            optionFilterProp="label"
            value={locationId}
            loading={locations.isLoading}
            disabled={update.isPending || creating}
            onChange={setLocationId}
            style={{ width: '100%' }}
            options={[...options.values()]
              .filter((item) => item.status === 'ACTIVE')
              .map((item) => ({
                value: item.id,
                label: `${item.name} (${item.code})${item.address ? ` — ${item.address}` : ''}`,
              }))}
          />
          {selected?.address && (
            <Typography.Text type="secondary">{selected.address}</Typography.Text>
          )}
          <Button disabled={update.isPending} onClick={() => setCreating(true)}>
            {t('ui.locationAdd')}
          </Button>
        </Space>
      </Modal>
      {creating && (
        <LocationEditorModal
          onClose={() => setCreating(false)}
          onSaved={(location) => {
            setCreated((items) => [...items, location]);
            setLocationId(location.id);
          }}
        />
      )}
    </>
  );
}
