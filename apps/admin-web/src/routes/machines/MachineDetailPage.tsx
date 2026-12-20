import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router';
import { useBottles } from '../shipments/api';
import { Alert, Button, Descriptions, Empty, Space, Spin, Tag, Typography, message } from 'antd';
import {
  CloudUploadOutlined,
  ControlOutlined,
  EditOutlined,
  EnvironmentOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';

import { RequireRole } from '@/app/guards/RequireRole';
import { errorMessage } from '@/shared/api';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { ReauthCancelled, useAuth } from '@/shared/auth';
import { codeLabel } from '@/shared/codes';
import { formatDate, formatDateTime, formatMl, formatNumber } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import {
  useBrands,
  useLocations,
  useMachine,
  useMachineRentals,
  useMachineSlots,
  useProducts,
  usePushMachineConfig,
  type Brand,
  type Location,
  type MachineSlot,
  type Product,
  type SlotRental,
} from './api';
import { DiagnosticDispenseModal } from './components/DiagnosticDispenseModal';
import { CameraLabelCard } from './components/CameraLabelCard';
import { DoorAccessCard } from './components/DoorAccessCard';
import { DecommissionModal } from './components/DecommissionModal';
import { MachineCredentialsCard } from './components/MachineCredentialsCard';
import { MachineModeModal } from './components/MachineModeModal';
import { MachineLocationModal } from './components/MachineLocationModal';
import { BottleEventsCard } from '@/shared/bottle-events';
import { MachineStaffCard } from './components/MachineStaffCard';
import { PeriodicMaintenanceCard } from './components/PeriodicMaintenanceCard';
import { SlotCard } from './components/SlotCard';
import { SlotReconciliationCard } from './components/SlotReconciliationCard';
import { SlotConfigModal } from './components/SlotConfigModal';
import { StatusHistoryCard } from './components/StatusHistoryCard';
import { TelemetryCard } from './components/TelemetryCard';
import { MqttMonitorCard } from './components/MqttMonitorCard';
import { MachineWifiStatus } from './components/MachineWifiStatus';
import { DeviceTestDrawer } from './components/DeviceTestDrawer';
import { Page, PageCard, PageHead, PageSwitch, StatusLabel } from '@/shared/ui';
import {
  MACHINE_CONNECTION_COLOR as STATUS_COLOR_MAP,
  MACHINE_MODE_COLOR as MODE_COLOR_MAP,
} from '@/shared/status-colors';

type Section = 'slots' | 'connection' | 'info' | 'service' | 'history';

export default function MachineDetailPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { id: machineId } = useParams<{ id: string }>();

  const [section, setSection] = useState<Section>('slots');
  const [modeModalOpen, setModeModalOpen] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [decommissionOpen, setDecommissionOpen] = useState(false);
  const [modeModalInitialForce, setModeModalInitialForce] = useState(false);
  const { user } = useAuth();

  // Khóa MQTT cần quyền machine.manage + xác thực lại — chỉ Super Admin (FR-MCH-02).
  const isSuperAdmin = user?.roles.includes('PLATFORM_SUPER_ADMIN') ?? false;
  // FR-IOT-06: đẩy lại cấu hình cần `machine.operate` + xác thực lại (Super Admin, Operations Staff).
  const canPushConfig = user?.permissions?.includes('machine.operate') ?? false;
  const canTest = user?.permissions?.includes('machine.test') ?? false;
  const canNotifyRestock = user?.permissions?.includes('inventory.manage') ?? false;
  const canManageMachine = user?.permissions?.includes('machine.manage') ?? false;
  const { data: inStockBottles } = useBottles({
    page: 1,
    pageSize: 200,
    status: 'IN_STOCK',
  });
  const warehouseStockByProductId = useMemo(() => {
    const map = new Map<string, { original: number; platform: number }>();
    for (const b of inStockBottles?.items ?? []) {
      if (b.currentEstimatedMl <= 0 || !b.fragranceProductId) continue;
      const cur = map.get(b.fragranceProductId) ?? { original: 0, platform: 0 };
      if (b.kind === 'ORIGINAL') cur.original += 1;
      else if (b.kind === 'PLATFORM') cur.platform += 1;
      map.set(b.fragranceProductId, cur);
    }
    return map;
  }, [inStockBottles?.items]);
  const pushConfig = usePushMachineConfig();
  /** Slot chọn sẵn khi mở form cấu hình; null là đang đóng. */
  const [configSlotIds, setConfigSlotIds] = useState<readonly string[] | null>(null);
  // Màn này chỉ Super Admin và Operations Staff vào được — cả hai có quyền xịt chẩn đoán (FR-MNT-09).
  const [selectedSlotForDiagnostic, setSelectedSlotForDiagnostic] = useState<MachineSlot | null>(
    null,
  );

  const { data: machine, isLoading: loadingMachine, error: machineError } = useMachine(machineId);
  const outletContext = useOutletContext<{
    setDetailCrumb?: (label: string | null) => void;
  } | null>();

  useEffect(() => {
    outletContext?.setDetailCrumb?.(machine?.displayName ?? null);
    return () => outletContext?.setDetailCrumb?.(null);
  }, [machine?.displayName, outletContext]);
  const { data: slots, isLoading: loadingSlots } = useMachineSlots(machineId);
  const { data: locationsData } = useLocations();
  const { data: rentalsData } = useMachineRentals(machineId);
  const { data: brandsData } = useBrands();
  const { data: productsData } = useProducts();

  const locationsMap = useMemo(() => {
    const map = new Map<string, Location>();
    if (locationsData?.items) {
      for (const loc of locationsData.items) {
        map.set(loc.id, loc);
      }
    }
    return map;
  }, [locationsData]);

  const brandsMap = useMemo(() => {
    const map = new Map<string, Brand>();
    if (brandsData?.items) {
      for (const b of brandsData.items) {
        map.set(b.id, b);
      }
    }
    return map;
  }, [brandsData]);

  const productsMap = useMemo(() => {
    const map = new Map<string, Product>();
    if (productsData?.items) {
      for (const p of productsData.items) {
        map.set(p.id, p);
      }
    }
    return map;
  }, [productsData]);

  const rentalsById = useMemo(() => {
    const map = new Map<string, SlotRental>();
    if (rentalsData?.items) {
      for (const r of rentalsData.items) {
        if (r.id) {
          map.set(r.id, r);
        }
      }
    }
    return map;
  }, [rentalsData]);

  // Thống kê nhanh mức máy
  const machineSlotStats = useMemo(() => {
    if (!slots) return { rented: 0, vacant: 0, totalMl: formatMl(0), totalSprays: 0 };
    let rented = 0;
    let totalMl = 0;
    let totalSprays = 0;

    for (const s of slots) {
      if (s.currentRentalId) {
        rented++;
      }
      totalMl += s.estimatedRemainingMl ?? 0;
      totalSprays += s.estimatedRemainingSprays ?? 0;
    }

    return {
      rented,
      vacant: slots.length - rented,
      totalMl: formatMl(totalMl),
      totalSprays,
    };
  }, [slots]);

  // Ghép nối slot với thông tin thương hiệu thuê và loại nước hoa đang lắp
  const slotsWithRentals = useMemo(() => {
    if (!slots) return [];
    return slots.map((slot) => {
      // Chỉ hiển thị dữ liệu thật: slot không có hóa đơn đang giữ là slot trống, không lấy lại
      // đơn đã hủy hoặc đã kết thúc theo slotId.
      const rental = slot.currentRentalId ? rentalsById.get(slot.currentRentalId) : undefined;
      const brand = rental ? brandsMap.get(rental.brandId) : undefined;
      const assigned = rental?.fragranceProductId
        ? productsMap.get(rental.fragranceProductId)
        : undefined;
      const product = assigned
        ? {
            id: assigned.id,
            name: assigned.name,
            sku: assigned.sku,
            fullBottleMl: assigned.fullBottleVolumeMl,
          }
        : undefined;

      return { slot, rental, brand, product };
    });
  }, [slots, brandsMap, rentalsById, productsMap]);

  if (loadingMachine) {
    return (
      <div style={{ textAlign: 'center', padding: '80px 0' }}>
        <Spin size="large" />
      </div>
    );
  }

  if (machineError || !machine) {
    return (
      <Alert
        title={t('common.notFound')}
        description={t('mch.machineNotFound')}
        type="error"
        showIcon
        action={
          <Button onClick={() => void navigate('/machines')}>{t('ui.backToMachines')}</Button>
        }
      />
    );
  }

  const location = locationsMap.get(machine.locationId);

  const handlePushConfig = () =>
    pushConfig
      .mutateAsync(machine.id)
      .then((updated) =>
        message.success(t('ui.configPushed', { version: updated.configurationVersion ?? '' })),
      )
      .catch((error: unknown) => {
        if (!(error instanceof ReauthCancelled)) message.error(errorMessage(error, t));
      });

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF', 'INVENTORY_STAFF']}>
      <Page>
        <PageHead
          title={machine.displayName}
          onBack={() => void navigate('/machines')}
          meta={
            <>
              <StatusLabel color={STATUS_COLOR_MAP[machine.status]}>
                {t(`machineStatus.${machine.status}`)}
              </StatusLabel>
              <StatusLabel color={MODE_COLOR_MAP[machine.operatingMode]}>
                {t(`machineOperatingMode.${machine.operatingMode}`)}
              </StatusLabel>
              {machine.operatingMode === 'DRAINING' && (
                <Tag color="gold">
                  {t('ui.drainingOrdersCountBadge', { count: machine.drainingOrdersCount ?? 0 })}
                </Tag>
              )}
            </>
          }
        />

        {machine.decommissionedAt && (
          <Alert
            type="error"
            showIcon
            title={t('ui.decommissionedBanner', {
              at: formatDateTime(machine.decommissionedAt),
              reason: codeLabel(t, 'machineDecommissionReason', machine.decommissionReason),
            })}
          />
        )}
        {decommissionOpen && (
          <DecommissionModal
            machineId={machine.id}
            machineName={machine.displayName}
            onClose={() => setDecommissionOpen(false)}
          />
        )}

        {machine.operatingMode === 'DRAINING' && (
          <Alert
            type="warning"
            showIcon
            title={t('ui.drainingStatusBanner', { count: machine.drainingOrdersCount ?? 0 })}
            action={
              <Button
                danger
                type="primary"
                size="small"
                onClick={() => {
                  setModeModalInitialForce(true);
                  setModeModalOpen(true);
                }}
              >
                {t('ui.forceMaintenanceNow')}
              </Button>
            }
          />
        )}

        <PageCard
          lead={
            <>
              <span>{machine.serialNumber}</span>
              {location && ` · ${location.name}`}
              {location?.address && `, ${location.address}`}
            </>
          }
          actions={
            <>
              {isSuperAdmin && !machine.decommissionedAt && (
                <Button danger onClick={() => setDecommissionOpen(true)}>
                  {t('ui.decommission')}
                </Button>
              )}
              <Button
                type="primary"
                disabled={!canPushConfig && !canTest}
                icon={<EditOutlined />}
                onClick={() => {
                  setModeModalInitialForce(false);
                  setModeModalOpen(true);
                }}
              >
                {t('ui.changeMode')}
              </Button>
            </>
          }
        >
          <Descriptions
            layout="vertical"
            colon={false}
            className="machine-facts"
            column={{ xs: 2, sm: 2, md: 3, lg: 5 }}
            items={[
              {
                key: 'rented',
                label: t('ui.rentedSlots'),
                children: `${machineSlotStats.rented} / ${machine.slotCount}`,
              },
              {
                key: 'volume',
                label: t('ui.fragranceVolume'),
                children: machineSlotStats.totalMl,
              },
              {
                key: 'sprays',
                label: t('ui.availableSprays'),
                children: `${formatNumber(machineSlotStats.totalSprays)} ${t('ui.sprays')}`,
              },
              {
                key: 'seen',
                label: t('ui.lastSeenAt'),
                children: machine.lastSeenAt ? formatDateTime(machine.lastSeenAt) : t('ui.never'),
              },
              ...(machine.nextPeriodicMaintenanceAt
                ? [
                    {
                      key: 'maintenance',
                      label: t('ui.periodicNext'),
                      children: formatDate(machine.nextPeriodicMaintenanceAt),
                    },
                  ]
                : []),
            ]}
          />
        </PageCard>

        <PageSwitch<Section>
          label={t('ui.machineSections')}
          value={section}
          onChange={setSection}
          options={[
            { value: 'slots', label: t('ui.machineSectionSlots') },
            { value: 'connection', label: t('ui.machineSectionConnection') },
            { value: 'info', label: t('ui.machineInfo') },
            { value: 'service', label: t('ui.machineSectionService') },
            { value: 'history', label: t('ui.machineSectionHistory') },
          ]}
        />

        {section === 'slots' && (
          <PageCard
            lead={t('ui.slotsSubtitle')}
            actions={
              <>
                <Button
                  icon={<ThunderboltOutlined />}
                  onClick={() => void navigate(`/dispense-commands?machineId=${machine.id}`)}
                >
                  {t('ui.viewDispenseCommands')}
                </Button>
                {isSuperAdmin && !machine.decommissionedAt && slots && slots.length > 1 && (
                  <Button
                    icon={<ControlOutlined />}
                    onClick={() => setConfigSlotIds(slots.map((s) => s.id))}
                  >
                    {t('ui.configSlotsTitle')}
                  </Button>
                )}
              </>
            }
          >
            {loadingSlots ? (
              <div className="page-loading">
                <Spin size="large" />
              </div>
            ) : !slots || slots.length === 0 ? (
              <div className="page-loading">
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={t('ui.noSlotsConfigured')}
                />
              </div>
            ) : (
              <div className="slot-rack">
                {slotsWithRentals.map(({ slot, rental, brand, product }) => (
                  <SlotCard
                    key={slot.id}
                    slot={slot}
                    rental={rental}
                    brand={brand}
                    product={product}
                    warehouseStock={
                      product?.id
                        ? (warehouseStockByProductId.get(product.id) ?? {
                            original: 0,
                            platform: 0,
                          })
                        : undefined
                    }
                    canNotifyRestock={canNotifyRestock}
                    onOpenConfig={
                      isSuperAdmin ? (targetSlot) => setConfigSlotIds([targetSlot.id]) : undefined
                    }
                    onDiagnosticDispense={
                      user?.permissions.includes('dispense.diagnostic')
                        ? (targetSlot) => setSelectedSlotForDiagnostic(targetSlot)
                        : undefined
                    }
                    canOperate={canPushConfig}
                  />
                ))}
              </div>
            )}
          </PageCard>
        )}
        {section === 'slots' && slots && slots.length > 0 && (
          <>
            <SlotReconciliationCard machineId={machine.id} canOperate={canPushConfig} />
            <BottleEventsCard
              source={{ kind: 'machine', id: machine.id }}
              canOperate={canPushConfig}
              isBrand={false}
              currentUserId={user?.id ?? null}
            />
          </>
        )}

        {section === 'connection' && (
          <>
            <MqttMonitorCard machineId={machine.id} status={machine.status} />
            {isSuperAdmin && <MachineCredentialsCard machineId={machine.id} />}
          </>
        )}

        {section === 'info' && (
          <>
            <PageCard
              padded
              className="machine-info"
              lead={t('ui.machineInfoLead')}
              actions={
                <Space wrap>
                  {canManageMachine && (
                    <Button
                      icon={<EnvironmentOutlined />}
                      onClick={() => setLocationModalOpen(true)}
                    >
                      {t('ui.machineLocationEdit')}
                    </Button>
                  )}
                  {canPushConfig && (
                    <Button
                      icon={<CloudUploadOutlined />}
                      loading={pushConfig.isPending}
                      onClick={() => void handlePushConfig()}
                    >
                      {t('ui.pushConfig')}
                    </Button>
                  )}
                </Space>
              }
            >
              <Descriptions bordered size="small" column={{ xs: 1, sm: 1, md: 2 }}>
                <Descriptions.Item label={t('ui.serialNumber')}>
                  <Typography.Text strong copyable>
                    {machine.serialNumber}
                  </Typography.Text>
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.displayName')}>
                  {machine.displayName}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.location')}>
                  {location ? location.name : '—'}
                  {location?.address ? ` — ${location.address}` : ''}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.firmwareVersion')}>
                  {machine.firmwareVersion ? `v${machine.firmwareVersion}` : '—'}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.configVersion')}>
                  v{machine.configurationVersion}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.machineWifi')}>
                  <MachineWifiStatus machineId={machine.id} status={machine.status} />
                </Descriptions.Item>
              </Descriptions>
            </PageCard>
            {isSuperAdmin && (
              <CameraLabelCard
                key={machine.cameraLabel ?? ''}
                machineId={machine.id}
                cameraLabel={machine.cameraLabel ?? null}
              />
            )}
          </>
        )}

        {section === 'service' && (
          <>
            <MachineStaffCard
              key={`${machine.operationsStaffId ?? ''}-${machine.inventoryStaffId ?? ''}`}
              machine={machine}
              canEdit={isSuperAdmin && !machine.decommissionedAt}
            />
            <DoorAccessCard machineId={machine.id} canOperate={canPushConfig} />
            {isSuperAdmin && machine.nextPeriodicMaintenanceAt && (
              <PeriodicMaintenanceCard
                key={`${machine.periodicMaintenanceIntervalDays ?? ''}-${machine.nextPeriodicMaintenanceAt}`}
                machineId={machine.id}
                intervalDays={
                  machine.periodicMaintenanceIntervalDays ??
                  SPEC_CONSTRAINTS.PERIODIC_MAINTENANCE_DEFAULT_DAYS
                }
                nextDueAt={machine.nextPeriodicMaintenanceAt}
                lastDoneAt={machine.lastPeriodicMaintenanceAt ?? null}
              />
            )}
          </>
        )}

        {section === 'history' && (
          <>
            <StatusHistoryCard machineId={machine.id} />
            <TelemetryCard machineId={machine.id} slots={slots ?? []} />
          </>
        )}

        {locationModalOpen && canManageMachine && (
          <MachineLocationModal
            key={machine.id}
            machine={machine}
            onClose={() => setLocationModalOpen(false)}
          />
        )}
        <MachineModeModal
          machine={machine}
          open={modeModalOpen}
          initialForce={modeModalInitialForce}
          onClose={() => setModeModalOpen(false)}
          testOnly={canTest && !canPushConfig}
          onTestRequested={canTest ? () => setTestOpen(true) : undefined}
        />
        {testOpen && <DeviceTestDrawer machineId={machine.id} onClose={() => setTestOpen(false)} />}

        <DiagnosticDispenseModal
          machineId={machine.id}
          slot={selectedSlotForDiagnostic}
          onClose={() => setSelectedSlotForDiagnostic(null)}
        />

        {configSlotIds && slots && (
          <SlotConfigModal
            slots={slots}
            initialSlotIds={configSlotIds}
            onClose={() => setConfigSlotIds(null)}
          />
        )}
      </Page>
    </RequireRole>
  );
}
