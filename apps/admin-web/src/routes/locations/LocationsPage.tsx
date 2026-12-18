import { PlusOutlined } from '@ant-design/icons';
import type { components } from '@scentstation/contracts';
import { useQuery } from '@tanstack/react-query';
import { Button, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import { api, unwrap } from '@/shared/api';
import { useI18n } from '@/shared/i18n';
import { Page, PageCard, PageHead } from '@/shared/ui';
import { LocationEditorModal } from './LocationEditorModal';

type Location = components['schemas']['Location'];

/** Địa điểm đặt máy (FR-MCH-03). */
export default function LocationsPage() {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Location | null>(null);
  const locations = useQuery({
    queryKey: ['locations', page],
    queryFn: () => unwrap(api.GET('/locations', { params: { query: { page, pageSize: 20 } } })),
  });
  const columns: ColumnsType<Location> = [
    { title: t('ui.locationCode'), dataIndex: 'code', key: 'code' },
    { title: t('ui.location'), dataIndex: 'name', key: 'name' },
    { title: t('ui.brandAddress'), key: 'address', render: (_, l) => l.address ?? '—' },
    { title: t('ui.locationTimezone'), dataIndex: 'timezone', key: 'timezone' },
    {
      title: t('ui.locationCoordinates'),
      key: 'coordinates',
      render: (_, l) => (l.latitude == null ? '—' : `${l.latitude}, ${l.longitude}`),
    },
    {
      title: t('ui.pricingStatus'),
      dataIndex: 'status',
      key: 'status',
      render: (s: Location['status']) =>
        s === 'ACTIVE' ? <Tag color="green">{t('ui.active')}</Tag> : <Tag>{t('ui.inactive')}</Tag>,
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      render: (_, l) => (
        <Button
          type="link"
          size="small"
          onClick={() => {
            setEditing(l);
          }}
        >
          {t('ui.locationEdit')}
        </Button>
      ),
    },
  ];

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN']}>
      <Page>
        <PageHead title={t('ui.locations')} />
        <PageCard
          actions={
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                setCreating(true);
              }}
            >
              {t('ui.locationAdd')}
            </Button>
          }
        >
          <Table
            rowKey="id"
            loading={locations.isLoading}
            columns={columns}
            dataSource={locations.data?.items ?? []}
            pagination={{
              current: page,
              pageSize: 20,
              total: locations.data?.meta.total ?? 0,
              onChange: setPage,
            }}
          />
        </PageCard>
        {(creating || editing !== null) && (
          <LocationEditorModal
            editing={editing}
            onClose={() => {
              setCreating(false);
              setEditing(null);
            }}
          />
        )}
      </Page>
    </RequireRole>
  );
}
