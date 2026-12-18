import { DatePicker, Select, Statistic, Typography } from 'antd';
import { useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import { type CsvColumn, ExportCsvButton } from '@/shared/csv';
import { formatDate, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { Page, PageCard, PageHead } from '@/shared/ui';
import { useMachineOptions, useRevenueSplit } from './api';

/**
 * Doanh thu tách hai nguồn (FR-REV-04): phần thuộc thương hiệu và phần thuộc nền tảng (hàng đã thanh
 * lý, FR-REV-02). Chỉ Super Admin — Brand Admin không bao giờ thấy phần PLATFORM (FR-REV-06).
 */
export default function RevenuePage() {
  const { t } = useI18n();
  const [range, setRange] = useState<[string, string] | undefined>();
  const [machineId, setMachineId] = useState<string | undefined>();

  const split = useRevenueSplit({ from: range?.[0], to: range?.[1], machineId });
  const machines = useMachineOptions();
  const data = split.data;

  // FR-RPT-14: hai dòng doanh thu đang hiện — thuộc thương hiệu và thuộc nền tảng.
  interface RevenueRow {
    readonly source: string;
    readonly revenue: string | undefined;
    readonly orders: number | undefined;
  }
  const csvRows: RevenueRow[] | undefined = data && [
    { source: t('ui.revenueBrand'), revenue: data.brandRevenue, orders: data.orderCountBrand },
    {
      source: t('ui.revenuePlatform'),
      revenue: data.platformRevenue,
      orders: data.orderCountPlatform,
    },
  ];
  const csvColumns: CsvColumn<RevenueRow>[] = [
    { header: t('ui.revenueSource'), value: (r) => r.source },
    {
      header: t('ui.revenueAmount'),
      value: (r) => (r.revenue === undefined ? null : Number(r.revenue)),
    },
    { header: t('ui.revenueOrders'), value: (r) => r.orders ?? 0 },
    { header: t('ui.revenueFromCsv'), value: () => data?.periodStart ?? null },
    { header: t('ui.revenueToCsv'), value: () => data?.periodEnd ?? null },
  ];

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN']}>
      <Page>
        <PageHead title={t('ui.revenueSplit')} />
        <PageCard
          lead={t('ui.revenueSplitHint')}
          actions={
            <ExportCsvButton fileName={t('ui.revenueSplit')} columns={csvColumns} rows={csvRows} />
          }
          filters={
            <>
              {' '}
              <DatePicker.RangePicker
                onChange={(dates) =>
                  setRange(
                    dates?.[0] && dates[1]
                      ? [
                          dates[0].startOf('day').toISOString(),
                          dates[1].add(1, 'day').startOf('day').toISOString(),
                        ]
                      : undefined,
                  )
                }
              />{' '}
              <Select<string>
                style={{ width: 260 }}
                value={machineId ?? 'ALL'}
                showSearch
                optionFilterProp="label"
                onChange={(v) => setMachineId(v === 'ALL' ? undefined : v)}
                options={[
                  { value: 'ALL', label: t('ui.allMachines') },
                  ...(machines.data?.items ?? []).map((m) => ({
                    value: m.id,
                    label: `${m.displayName} (${m.serialNumber})`,
                  })),
                ]}
              />
            </>
          }
        >
          {data && (
            <Typography.Paragraph type="secondary" className="page-note">
              {t('ui.revenuePeriod', {
                from: formatDate(data.periodStart),
                to: formatDate(data.periodEnd),
              })}
            </Typography.Paragraph>
          )}
          <div className="dash-metrics">
            <div>
              <Statistic
                title={t('ui.revenueBrand')}
                value={formatVnd(data?.brandRevenue)}
                loading={split.isLoading}
              />
              <Typography.Text type="secondary">
                {t('ui.revenueOrderCount', { count: data?.orderCountBrand ?? 0 })}
              </Typography.Text>
            </div>
            <div>
              <Statistic
                title={t('ui.revenuePlatform')}
                value={formatVnd(data?.platformRevenue)}
                loading={split.isLoading}
              />
              <Typography.Text type="secondary">
                {t('ui.revenueOrderCount', { count: data?.orderCountPlatform ?? 0 })}
              </Typography.Text>
            </div>
          </div>
        </PageCard>
      </Page>
    </RequireRole>
  );
}
