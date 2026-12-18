import { useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button, Segmented, Table, Tag } from 'antd';
import { AppstoreOutlined, PlusOutlined, UnorderedListOutlined } from '@ant-design/icons';
import type { MachineConnectionStatus, MachineOperatingMode } from '@scentstation/contracts';
import { RequireRole } from '@/app/guards/RequireRole';
import { useAuth } from '@/shared/auth';
import { useMachineSalesStops } from '@/app/layouts/status-api';
import { useI18n } from '@/shared/i18n';
import { Page, PageCard, PageHead, StatusLabel, TwoLine } from '@/shared/ui';
import { useLocations, useMachines, type Location, type Machine } from './api';
import { getMachineColumns } from './columns';
import { MachineFilterBar } from './components/MachineFilterBar';
import { RegisterMachineModal } from './components/RegisterMachineModal';
import {
  MACHINE_CONNECTION_COLOR as STATUS_COLOR_MAP,
  MACHINE_MODE_COLOR as MODE_COLOR_MAP,
} from '@/shared/status-colors';

export default function MachinesPage() {
  const { t } = useI18n();
  const navigate = useNavigate();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchTerm, setSearchTerm] = useState('');
  const [locationId, setLocationId] = useState<string | undefined>(undefined);
  const [status, setStatus] = useState<MachineConnectionStatus | undefined>(undefined);
  const [operatingMode, setOperatingMode] = useState<MachineOperatingMode | undefined>(undefined);
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [registerOpen, setRegisterOpen] = useState(false);
  const { user } = useAuth();
  const isSuperAdmin = user?.roles.includes('PLATFORM_SUPER_ADMIN') ?? false;

  const { data: locationsData, isLoading: loadingLocations } = useLocations();
  const { data: machinesData, isLoading: loadingMachines } = useMachines({
    page,
    pageSize,
    locationId,
    status,
    operatingMode,
  });

  const locationsMap = useMemo(() => {
    const map = new Map<string, Location>();
    if (locationsData?.items) {
      for (const loc of locationsData.items) {
        map.set(loc.id, loc);
      }
    }
    return map;
  }, [locationsData]);

  const filteredItems = useMemo(() => {
    if (!machinesData?.items) return [];
    if (!searchTerm.trim()) return machinesData.items;

    const term = searchTerm.toLowerCase().trim();
    return machinesData.items.filter(
      (m) =>
        m.displayName.toLowerCase().includes(term) || m.serialNumber.toLowerCase().includes(term),
    );
  }, [machinesData, searchTerm]);

  const { data: salesStopsRes } = useMachineSalesStops(true);
  const refillMachineIds = useMemo(
    () =>
      new Set(
        (salesStopsRes?.items ?? [])
          .filter((s) => s.reason === 'REFILL_SESSION')
          .map((s) => s.machineId),
      ),
    [salesStopsRes],
  );

  // Thống kê nhanh tổng quan
  const stats = useMemo(() => {
    const items = machinesData?.items ?? [];
    const total = machinesData?.meta?.total ?? items.length;
    const online = items.filter((m) => m.status === 'ONLINE').length;
    const totalSlots = items.reduce((acc, m) => acc + (m.slotCount ?? 0), 0);
    return { total, online, totalSlots };
  }, [machinesData]);

  const columns = useMemo(
    () =>
      getMachineColumns({
        t,
        locationsMap,
        refillMachineIds,
        onViewDetail: (machine: Machine) => {
          void navigate(`/machines/${machine.id}`);
        },
      }),
    [t, locationsMap, refillMachineIds, navigate],
  );

  const handleResetFilters = () => {
    setSearchTerm('');
    setLocationId(undefined);
    setStatus(undefined);
    setOperatingMode(undefined);
    setPage(1);
  };

  const modeTag = (m: Machine) => (
    <span className="status-label">
      <Tag color={MODE_COLOR_MAP[m.operatingMode]}>
        {t(`machineOperatingMode.${m.operatingMode}`)}
      </Tag>
      {m.operatingMode === 'DRAINING' && Boolean(m.drainingOrdersCount) && (
        <Tag color="gold">
          {t('ui.drainingOrdersCountBadge', { count: m.drainingOrdersCount ?? 0 })}
        </Tag>
      )}
    </span>
  );

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF', 'INVENTORY_STAFF']}>
      <Page>
        <PageHead title={t('ui.machineList')} />
        <RegisterMachineModal
          open={registerOpen}
          locations={locationsData?.items ?? []}
          onClose={() => setRegisterOpen(false)}
        />
        <PageCard
          lead={t('ui.machineListLead', {
            total: stats.total,
            online: stats.online,
            slots: stats.totalSlots,
          })}
          actions={
            <>
              <Segmented<'table' | 'grid'>
                aria-label={t('ui.chartViewMode')}
                value={viewMode}
                onChange={setViewMode}
                options={[
                  { value: 'table', icon: <UnorderedListOutlined />, label: t('ui.tableView') },
                  { value: 'grid', icon: <AppstoreOutlined />, label: t('ui.gridView') },
                ]}
              />
              {isSuperAdmin && (
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => setRegisterOpen(true)}
                >
                  {t('ui.machineRegister')}
                </Button>
              )}
            </>
          }
          filters={
            <MachineFilterBar
              searchTerm={searchTerm}
              onSearchChange={setSearchTerm}
              locationId={locationId}
              onLocationChange={(loc) => {
                setLocationId(loc);
                setPage(1);
              }}
              status={status}
              onStatusChange={(st) => {
                setStatus(st);
                setPage(1);
              }}
              operatingMode={operatingMode}
              onOperatingModeChange={(op) => {
                setOperatingMode(op);
                setPage(1);
              }}
              onReset={handleResetFilters}
              locations={locationsData?.items ?? []}
              loadingLocations={loadingLocations}
            />
          }
        >
          {viewMode === 'table' ? (
            <Table<Machine>
              rowKey="id"
              columns={columns}
              dataSource={filteredItems}
              loading={loadingMachines}
              scroll={{ x: 900 }}
              onRow={(record) => ({
                onDoubleClick: () => void navigate(`/machines/${record.id}`),
              })}
              pagination={{
                current: page,
                pageSize,
                total: machinesData?.meta?.total ?? filteredItems.length,
                showSizeChanger: true,
                onChange: (p, ps) => {
                  setPage(p);
                  setPageSize(ps);
                },
              }}
            />
          ) : (
            <ul className="machine-grid">
              {filteredItems.map((m) => (
                <li key={m.id}>
                  <Link to={`/machines/${m.id}`} className="machine-tile">
                    <span className="detail-top">
                      <StatusLabel color={STATUS_COLOR_MAP[m.status]}>
                        {t(`machineStatus.${m.status}`)}
                      </StatusLabel>
                      {modeTag(m)}
                    </span>
                    <TwoLine
                      main={m.displayName}
                      sub={
                        <>
                          {m.serialNumber} · {locationsMap.get(m.locationId)?.name ?? '—'}
                        </>
                      }
                    />
                    <span className="detail-top two-line-sub">
                      <span>{t('ui.machineSlotCount', { count: m.slotCount ?? 0 })}</span>
                      {m.firmwareVersion && <span>v{m.firmwareVersion}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </PageCard>
      </Page>
    </RequireRole>
  );
}
