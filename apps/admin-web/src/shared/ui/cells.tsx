import { Tag } from 'antd';
import type { ReactNode } from 'react';
import { formatDateTime, relativeTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';

/** Ô hai dòng: dòng trên là thứ người đọc tìm, dòng dưới là mã hoặc thông tin phụ. */
export function TwoLine({ main, sub }: { main: ReactNode; sub?: ReactNode }) {
  return (
    <span className="two-line">
      <span className="two-line-main">{main}</span>
      {sub !== undefined && sub !== null && <span className="two-line-sub">{sub}</span>}
    </span>
  );
}

/** Thời điểm: "5 phút trước" ở trên, ngày giờ chính xác ở dưới. */
export function When({ value }: { value: string | null | undefined }) {
  const { t } = useI18n();
  if (!value) return <>—</>;
  const rel = relativeTime(value);
  return <TwoLine main={t(rel.key, { count: rel.count })} sub={formatDateTime(value)} />;
}

/**
 * Trạng thái. Bình thường hoặc đã kết thúc (`green`, `default`) là chấm màu kèm chữ; trạng thái cần
 * người xử lý mới có nền màu, để mắt dừng ở đúng chỗ. Trong ô bảng, mọi `Tag` hai màu đó tự theo kiểu
 * này nhờ `styles/global.css`; dùng component này khi trạng thái đứng ngoài bảng.
 */
export function StatusLabel({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="status-label">
      <Tag color={color}>{children}</Tag>
    </span>
  );
}
