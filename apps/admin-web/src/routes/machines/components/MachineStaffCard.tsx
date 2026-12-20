import { Button, Col, Descriptions, Row, Select, Typography, message } from 'antd';
import { useState } from 'react';
import { errorMessage } from '@/shared/api';
import { useI18n } from '@/shared/i18n';
import { usePlatformStaffOptions } from '@/shared/lookups';
import { PageCard } from '@/shared/ui';
import { type Machine, useSetMachineStaff } from '../api';

/**
 * Người phụ trách máy (FR-MCH-22, ADR-0066 mục 1): một nhân viên vận hành và một nhân viên kho. Việc của
 * máy tự giao cho họ — phiếu bảo trì, cảnh báo, khiếu nại, yêu cầu trích camera cho người vận hành; cảnh
 * báo hàng (sắp hết, hết chai) cho người kho. Chỉ Super Admin đổi người; người chưa có CCCD không chọn
 * được. Đổi người thì việc chưa làm chuyển sang người mới (máy chủ làm).
 */
export function MachineStaffCard({ machine, canEdit }: { machine: Machine; canEdit: boolean }) {
  const { t } = useI18n();
  const save = useSetMachineStaff();
  const operations = usePlatformStaffOptions('OPERATIONS_STAFF', canEdit);
  const inventory = usePlatformStaffOptions('INVENTORY_STAFF', canEdit);
  const [operationsStaffId, setOperationsStaffId] = useState<string | null>(
    machine.operationsStaffId ?? null,
  );
  const [inventoryStaffId, setInventoryStaffId] = useState<string | null>(
    machine.inventoryStaffId ?? null,
  );
  const dirty =
    operationsStaffId !== (machine.operationsStaffId ?? null) ||
    inventoryStaffId !== (machine.inventoryStaffId ?? null);

  const withHint = (options: { value: string; label: string; disabled: boolean }[]) =>
    options.map((o) => ({
      ...o,
      label: o.disabled ? `${o.label} — ${t('ui.machineStaffNoIdentity')}` : o.label,
    }));

  const submit = () =>
    save.mutate(
      { id: machine.id, operationsStaffId, inventoryStaffId },
      {
        onSuccess: () => void message.success(t('ui.machineStaffSaved')),
        onError: (e) => void message.error(errorMessage(e, t)),
      },
    );

  const unassigned = <Typography.Text type="secondary">{t('ui.machineStaffNone')}</Typography.Text>;

  return (
    <PageCard
      padded
      title={t('ui.machineStaffTitle')}
      lead={t('ui.machineStaffLead')}
      extra={
        canEdit && (
          <Button type="primary" disabled={!dirty} loading={save.isPending} onClick={submit}>
            {t('ui.save')}
          </Button>
        )
      }
    >
      {canEdit ? (
        <Row gutter={[16, 12]}>
          <Col xs={24} md={12}>
            <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
              {t('ui.machineStaffOperations')}
            </Typography.Text>
            <Select
              allowClear
              showSearch
              style={{ width: '100%' }}
              optionFilterProp="label"
              loading={operations.loading}
              options={withHint(operations.options)}
              value={operationsStaffId ?? undefined}
              placeholder={t('ui.machineStaffNone')}
              aria-label={t('ui.machineStaffOperations')}
              onChange={(v?: string) => setOperationsStaffId(v ?? null)}
            />
          </Col>
          <Col xs={24} md={12}>
            <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
              {t('ui.machineStaffInventory')}
            </Typography.Text>
            <Select
              allowClear
              showSearch
              style={{ width: '100%' }}
              optionFilterProp="label"
              loading={inventory.loading}
              options={withHint(inventory.options)}
              value={inventoryStaffId ?? undefined}
              placeholder={t('ui.machineStaffNone')}
              aria-label={t('ui.machineStaffInventory')}
              onChange={(v?: string) => setInventoryStaffId(v ?? null)}
            />
          </Col>
        </Row>
      ) : (
        <Descriptions column={{ xs: 1, md: 2 }} size="small">
          <Descriptions.Item label={t('ui.machineStaffOperations')}>
            {machine.operationsStaffName ?? unassigned}
          </Descriptions.Item>
          <Descriptions.Item label={t('ui.machineStaffInventory')}>
            {machine.inventoryStaffName ?? unassigned}
          </Descriptions.Item>
        </Descriptions>
      )}
    </PageCard>
  );
}
