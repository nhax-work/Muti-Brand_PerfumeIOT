export type BottleLevel = 'ok' | 'low' | 'off' | 'free';

/**
 * Hình chai cho biết lượng nước hoa còn lại của một slot. `free` là slot chưa có chai, `off` là máy mất
 * kết nối nên số chỉ là lần cuối biết được. Chỉ để nhìn nhanh: con số luôn có ở `label` hoặc cạnh hình.
 */
export function BottleGauge({
  ratio,
  level,
  label,
  size = 'small',
}: {
  /** 0..1 so với dung tích chai. */
  ratio: number;
  level: BottleLevel;
  label: string;
  size?: 'small' | 'medium' | 'large';
}) {
  const filled = Math.min(1, Math.max(0, ratio));
  return (
    <span
      className={`bottle-gauge is-${level} is-${size}`}
      role="img"
      aria-label={label}
      title={label}
    >
      <i className="bottle-gauge-cap" />
      <i className="bottle-gauge-neck" />
      <i className="bottle-gauge-body">
        {level !== 'free' && filled > 0 && (
          <i className="bottle-gauge-fill" style={{ height: `${Math.max(6, filled * 100)}%` }} />
        )}
      </i>
    </span>
  );
}
