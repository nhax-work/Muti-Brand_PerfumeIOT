import { MoreOutlined } from '@ant-design/icons';
import { Button, Dropdown, Modal, Tooltip } from 'antd';
import { useState, type ReactNode } from 'react';
import { useI18n } from '@/shared/i18n';

export interface RowAction {
  key: string;
  label: string;
  icon?: ReactNode;
  onClick: () => unknown;
  danger?: boolean;
  disabled?: boolean;
  /** Vì sao thao tác đang khóa — hiện khi rê chuột lên mục bị khóa. */
  disabledReason?: string;
  /** `false`: thao tác không áp dụng cho dòng này nên không hiện. */
  visible?: boolean;
  /** Hỏi lại trước khi chạy (thay cho `Popconfirm`, vốn không đặt được trong menu). */
  confirm?: { title: string; content?: ReactNode; okText?: string };
}

/**
 * Cột thao tác của bảng: tối đa một nút chữ hiện sẵn (`primary`, thường là "Chi tiết"), còn lại gom
 * vào nút ⋮. Dòng không còn thao tác nào thì cột trống, không hiện nút ⋮ rỗng.
 */
export function RowActions({
  primary,
  actions = [],
}: {
  primary?: RowAction;
  actions?: RowAction[];
}) {
  const { t } = useI18n();
  const [pending, setPending] = useState<RowAction | null>(null);
  const [running, setRunning] = useState(false);

  const shown = actions.filter((a) => a.visible !== false);
  const showPrimary = primary && primary.visible !== false;

  const run = (action: RowAction) => {
    if (action.confirm) setPending(action);
    else void action.onClick();
  };

  const confirmPending = async () => {
    if (!pending) return;
    setRunning(true);
    try {
      await pending.onClick();
      setPending(null);
    } finally {
      setRunning(false);
    }
  };

  return (
    // Bảng có dòng bấm được (mở chi tiết) thì bấm nút thao tác không được mở luôn dòng đó.
    <span className="row-actions" onClick={(e) => e.stopPropagation()}>
      {showPrimary && (
        <Button
          type="default"
          size="small"
          icon={primary.icon}
          danger={primary.danger}
          disabled={primary.disabled}
          onClick={() => run(primary)}
        >
          {primary.label}
        </Button>
      )}
      {shown.length > 0 && (
        <Dropdown
          trigger={['click']}
          placement="bottomRight"
          menu={{
            items: shown.map((a) => ({
              key: a.key,
              label:
                a.disabled && a.disabledReason ? (
                  <Tooltip title={a.disabledReason} placement="left">
                    <span>{a.label}</span>
                  </Tooltip>
                ) : (
                  a.label
                ),
              icon: a.icon,
              danger: a.danger,
              disabled: a.disabled,
            })),
            onClick: ({ key, domEvent }) => {
              domEvent.stopPropagation();
              const action = shown.find((a) => a.key === key);
              if (action) run(action);
            },
          }}
        >
          <Button
            type="text"
            size="small"
            icon={<MoreOutlined />}
            aria-label={t('ui.moreActions')}
            title={t('ui.moreActions')}
          />
        </Dropdown>
      )}
      <Modal
        open={pending !== null}
        title={pending?.confirm?.title}
        okText={pending?.confirm?.okText ?? pending?.label}
        cancelText={t('ui.cancel')}
        okButtonProps={{ danger: pending?.danger }}
        confirmLoading={running}
        onOk={() => void confirmPending()}
        onCancel={() => setPending(null)}
        destroyOnHidden
        width={420}
      >
        {pending?.confirm?.content}
      </Modal>
    </span>
  );
}
