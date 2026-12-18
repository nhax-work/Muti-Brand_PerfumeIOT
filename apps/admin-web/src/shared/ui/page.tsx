import { ArrowLeftOutlined } from '@ant-design/icons';
import { Button, Card, Segmented, Typography } from 'antd';
import { type ReactNode, useEffect, useRef } from 'react';
import { useI18n } from '@/shared/i18n';

/**
 * Khung một trang quản trị: tiêu đề đứng trên nền xám, switch chuyển phần ở dưới tiêu đề, nội dung nằm
 * trong thẻ trắng. Mô tả trang là dòng đầu của thẻ (`PageCard` `lead`), không đứng trên nền xám.
 */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={className ? `page ${className}` : 'page'}>{children}</div>;
}

/** Hàng tiêu đề trang. `extra` chỉ dành cho bộ chọn kỳ và nút làm mới; nút chính đặt ở `PageCard`. */
export function PageHead({
  title,
  meta,
  extra,
  onBack,
}: {
  title: ReactNode;
  /** Nhãn trạng thái đứng cạnh tiêu đề (trang chi tiết). */
  meta?: ReactNode;
  extra?: ReactNode;
  onBack?: (() => void) | undefined;
}) {
  const { t } = useI18n();
  return (
    <div className="page-head">
      <div className="page-head-main">
        {onBack && (
          <Button
            type="text"
            icon={<ArrowLeftOutlined />}
            aria-label={t('ui.back')}
            onClick={onBack}
          />
        )}
        <Typography.Title level={3}>{title}</Typography.Title>
        {meta}
      </div>
      {extra && <div className="page-head-extra">{extra}</div>}
    </div>
  );
}

/** Switch chuyển phần của trang, thay cho tab gạch chân. Nằm trên nền xám, phía trên thẻ nội dung. */
export function PageSwitch<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: ReactNode }[];
  /** Tên nhóm cho trình đọc màn hình. */
  label: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  // Màn hẹp: hàng switch cuộn ngang, phần đang mở phải nằm trong khung nhìn.
  useEffect(() => {
    const box = track.current;
    const item = box?.querySelector<HTMLElement>('.ant-segmented-item-selected');
    if (box && item) box.scrollLeft = item.offsetLeft - (box.clientWidth - item.offsetWidth) / 2;
  }, [value]);
  return (
    <div className="page-switch" ref={track}>
      <Segmented<T>
        shape="round"
        size="large"
        aria-label={label}
        value={value}
        onChange={onChange}
        options={[...options]}
      />
    </div>
  );
}

/**
 * Thẻ nội dung. `lead` là mô tả trang, `actions` là nút chính, `filters` là hàng lọc; phần thân sát mép
 * thẻ để bảng trải hết bề ngang. Nội dung không phải bảng thì đặt `padded`.
 */
export function PageCard({
  lead,
  actions,
  filters,
  title,
  extra,
  padded = false,
  className,
  children,
}: {
  lead?: ReactNode;
  actions?: ReactNode;
  filters?: ReactNode;
  title?: ReactNode;
  extra?: ReactNode;
  padded?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Card
      variant="borderless"
      title={title}
      extra={extra}
      className={['page-card', padded && 'is-padded', className].filter(Boolean).join(' ')}
    >
      {lead && (
        <div className="page-lead">
          <Typography.Text type="secondary">{lead}</Typography.Text>
          {actions && <div className="page-lead-actions">{actions}</div>}
        </div>
      )}
      {(filters || (actions && !lead)) && (
        <div className="page-filters">
          {filters}
          {/* Không có dòng mô tả thì nút chính đứng cuối hàng lọc, khỏi để trống một hàng. */}
          {actions && !lead && <div className="page-lead-actions">{actions}</div>}
        </div>
      )}
      {children && <div className="page-card-main">{children}</div>}
    </Card>
  );
}
