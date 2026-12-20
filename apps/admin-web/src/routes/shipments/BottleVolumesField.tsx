import { Button, Input, InputNumber, Space, Typography } from 'antd';
import { useState } from 'react';
import { formatNumber } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { type BottleVolumes, parseVolumeList } from './bottle-volumes';

/**
 * Dung tích từng chai của một lô khai báo (ADR-0065 mục 8). Nhập nhanh hai cách: một dung tích cho mọi chai,
 * hoặc dán một danh sách số theo thứ tự chai; sau đó sửa riêng chai nào khác. `labels` là mã tem của từng chai
 * (nếu đã có) để thương hiệu đối chiếu với chai đã dán tem.
 */
export function BottleVolumesField({
  value,
  onChange,
  labels,
  max,
}: {
  value?: BottleVolumes;
  onChange?: (next: (number | null)[]) => void;
  labels: readonly string[];
  max: number;
}) {
  const { t } = useI18n();
  const volumes = value ?? [];
  const [fillAll, setFillAll] = useState<number | null>(null);
  const [pasting, setPasting] = useState(false);
  const [pasteText, setPasteText] = useState('');

  const total = volumes.reduce<number>((sum, v) => sum + (v ?? 0), 0);
  const filled = volumes.filter((v) => v !== null).length;

  const set = (index: number, v: number | null) => {
    const next = [...volumes];
    next[index] = v;
    onChange?.(next);
  };
  const applyPaste = () => {
    const numbers = parseVolumeList(pasteText);
    onChange?.(volumes.map((current, i) => (i < numbers.length ? numbers[i]! : current)));
    setPasting(false);
    setPasteText('');
  };

  if (volumes.length === 0) {
    return <Typography.Text type="secondary">{t('ui.bottleVolumesNeedQuantity')}</Typography.Text>;
  }
  return (
    <Space orientation="vertical" size={10} style={{ width: '100%' }}>
      <Space wrap size={8}>
        <InputNumber
          aria-label={t('ui.bottleVolumesFillAll')}
          placeholder={t('ui.bottleVolumesFillAll')}
          min={0.1}
          value={fillAll}
          onChange={(v) => setFillAll(typeof v === 'number' ? v : null)}
          suffix="ml"
          style={{ width: 220 }}
        />
        <Button disabled={fillAll === null} onClick={() => onChange?.(volumes.map(() => fillAll))}>
          {t('ui.bottleVolumesApplyAll')}
        </Button>
        <Button type="link" onClick={() => setPasting((p) => !p)}>
          {t('ui.bottleVolumesPaste')}
        </Button>
      </Space>
      {pasting && (
        <Space orientation="vertical" size={6} style={{ width: '100%' }}>
          <Input.TextArea
            rows={2}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={t('ui.bottleVolumesPastePlaceholder')}
            aria-label={t('ui.bottleVolumesPaste')}
          />
          <Button size="small" onClick={applyPaste} disabled={!pasteText.trim()}>
            {t('ui.bottleVolumesPasteApply')}
          </Button>
        </Space>
      )}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))',
          gap: 8,
          maxHeight: 280,
          overflowY: 'auto',
        }}
      >
        {volumes.map((v, i) => (
          <div key={i}>
            <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
              {labels[i]
                ? t('ui.bottleVolumesItemWithSeal', { n: i + 1, seal: labels[i]! })
                : t('ui.bottleVolumesItem', { n: i + 1 })}
            </Typography.Text>
            <InputNumber
              aria-label={t('ui.bottleVolumesItem', { n: i + 1 })}
              min={0.1}
              value={v}
              status={v !== null && (v <= 0 || v > max) ? 'error' : undefined}
              onChange={(next) => set(i, typeof next === 'number' ? next : null)}
              suffix="ml"
              style={{ width: '100%' }}
            />
          </div>
        ))}
      </div>
      <Typography.Text type="secondary">
        {t('ui.bottleVolumesTotal', {
          filled,
          count: volumes.length,
          total: formatNumber(total, 2),
        })}
      </Typography.Text>
    </Space>
  );
}
