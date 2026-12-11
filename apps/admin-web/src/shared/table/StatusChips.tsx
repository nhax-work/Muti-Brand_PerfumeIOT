import { Button } from 'antd';
import type { ReactNode } from 'react';
import { useI18n } from '@/shared/i18n';

export interface StatusChipOption<T extends string> {
  value: T;
  label: string;
  /** Số bản ghi của trạng thái, hiện nhỏ sau nhãn. */
  count?: ReactNode;
}

/**
 * Lọc theo trạng thái bằng một hàng nút chip thay cho ô chọn: thấy hết lựa chọn, một lần bấm là lọc.
 * Chip "Tất cả" (giá trị `undefined`) đứng đầu, trừ khi màn hình bắt buộc phải chọn một trạng thái.
 * Dùng khi có tối đa 6 trạng thái; nhiều hơn thì giữ ô chọn để hàng chip không dài quá một dòng.
 */
export function StatusChips<T extends string>({
  value,
  onChange,
  options,
  label,
  showAll = true,
  allCount,
  disabled,
}: {
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  options: readonly StatusChipOption<T>[];
  /** Tên nhóm cho trình đọc màn hình; mặc định "Lọc theo trạng thái". */
  label?: string;
  showAll?: boolean;
  /** Số bản ghi của chip "Tất cả". */
  allCount?: ReactNode;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const chips: { value: T | undefined; label: string; count?: ReactNode }[] = showAll
    ? [{ value: undefined, label: t('ui.all'), count: allCount }, ...options]
    : [...options];

  return (
    <div className="status-chips" role="group" aria-label={label ?? t('ui.statusFilter')}>
      {chips.map((chip) => {
        const active = chip.value === value;
        return (
          <Button
            key={chip.value ?? '__all'}
            size="small"
            shape="round"
            type={active ? 'primary' : 'default'}
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(chip.value)}
          >
            {chip.label}
            {chip.count !== undefined && <span className="status-chip-count">{chip.count}</span>}
          </Button>
        );
      })}
    </div>
  );
}
