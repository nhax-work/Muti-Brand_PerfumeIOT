import { SearchOutlined } from '@ant-design/icons';
import { Button, Input, Select } from 'antd';
import type { MachineConnectionStatus, MachineOperatingMode } from '@scentstation/contracts';
import { useI18n } from '@/shared/i18n';
import { StatusChips } from '@/shared/table';
import type { Location } from '../api';

/** Nhãn trạng thái trong i18n viết thường để ghép vào câu; đứng riêng thì viết hoa chữ đầu. */
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

interface MachineFilterBarProps {
  readonly searchTerm: string;
  readonly onSearchChange: (value: string) => void;
  readonly locationId: string | undefined;
  readonly onLocationChange: (value: string | undefined) => void;
  readonly status: MachineConnectionStatus | undefined;
  readonly onStatusChange: (value: MachineConnectionStatus | undefined) => void;
  readonly operatingMode: MachineOperatingMode | undefined;
  readonly onOperatingModeChange: (value: MachineOperatingMode | undefined) => void;
  readonly onReset: () => void;
  readonly locations: readonly Location[];
  readonly loadingLocations: boolean;
}

export function MachineFilterBar({
  searchTerm,
  onSearchChange,
  locationId,
  onLocationChange,
  status,
  onStatusChange,
  operatingMode,
  onOperatingModeChange,
  onReset,
  locations,
  loadingLocations,
}: MachineFilterBarProps) {
  const { t } = useI18n();

  const locationOptions = [
    { value: '', label: t('ui.allLocations') },
    ...locations.map((loc) => ({ value: loc.id, label: loc.name })),
  ];

  const modeOptions = [
    { value: '', label: t('ui.allModes') },
    { value: 'NORMAL', label: t('machineOperatingMode.NORMAL') },
    { value: 'TEST', label: t('machineOperatingMode.TEST') },
    { value: 'MAINTENANCE', label: t('machineOperatingMode.MAINTENANCE') },
    { value: 'DISABLED', label: t('machineOperatingMode.DISABLED') },
  ];

  return (
    <>
      <StatusChips<MachineConnectionStatus>
        label={t('ui.connectionStatus')}
        value={status}
        onChange={onStatusChange}
        options={(['ONLINE', 'UNSTABLE', 'OFFLINE'] as const).map((value) => ({
          value,
          label: capitalize(t(`machineStatus.${value}`)),
        }))}
      />
      <span className="filter-gap" />
      <Input
        style={{ width: 240 }}
        prefix={<SearchOutlined />}
        placeholder={t('ui.searchPlaceholder')}
        value={searchTerm}
        onChange={(e) => onSearchChange(e.target.value)}
        allowClear
      />
      <Select
        style={{ width: 180 }}
        aria-label={t('ui.location')}
        value={locationId ?? ''}
        onChange={(val) => onLocationChange(val || undefined)}
        options={locationOptions}
        loading={loadingLocations}
      />
      <Select
        style={{ width: 160 }}
        aria-label={t('ui.operatingMode')}
        value={operatingMode ?? ''}
        onChange={(val) => onOperatingModeChange((val as MachineOperatingMode) || undefined)}
        options={modeOptions}
      />
      <Button onClick={onReset}>{t('ui.reset')}</Button>
    </>
  );
}
