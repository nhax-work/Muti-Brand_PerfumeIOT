import { useState, useEffect } from 'react';
import { Alert, Button, Checkbox, Form, Input, Modal, Tag, Typography, notification } from 'antd';
import {
  ThunderboltFilled,
  CheckCircleFilled,
  ToolFilled,
  StopFilled,
  SafetyCertificateOutlined,
  ArrowRightOutlined,
  CheckOutlined,
} from '@ant-design/icons';
import type { MachineOperatingMode } from '@scentstation/contracts';
import { errorMessage } from '@/shared/api';
import { useI18n } from '@/shared/i18n';
import { useSetMachineMode, type Machine } from '../api';

interface MachineModeModalProps {
  readonly machine: Machine | null;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly initialForce?: boolean;
  readonly testOnly?: boolean;
  readonly onTestRequested?: () => void;
}

interface ModeCardOption {
  value: MachineOperatingMode;
  title: string;
  badge: string;
  description: string;
  icon: React.ReactNode;
  themeColor: string;
  activeBg: string;
  activeBorder: string;
}

/** Chế độ chọn sẵn khi mở: máy đang DRAINING thì việc còn lại chỉ có thể là Bảo trì. */
function initialModeOf(
  mode: MachineOperatingMode,
  initialForce: boolean,
  testOnly: boolean,
): MachineOperatingMode {
  if (testOnly) return 'TEST';
  if (initialForce || mode === 'DRAINING') return 'MAINTENANCE';
  return mode;
}

export function MachineModeModal({
  machine,
  open,
  onClose,
  initialForce = false,
  testOnly = false,
  onTestRequested,
}: MachineModeModalProps) {
  const { t } = useI18n();
  // Form chỉ giữ lý do. Chế độ và ô "ép" là state riêng: trước đây cả ba nằm trong form và một effect
  // phụ thuộc object `machine` đặt lại form mỗi lần danh sách máy tải lại (vài giây một lần), nên ô "ép"
  // tự mất tick và lý do tự mất trong lúc người dùng đang nhập.
  const [form] = Form.useForm<{ reason?: string }>();
  const [submitting, setSubmitting] = useState(false);
  const setMachineMode = useSetMachineMode();

  const currentMode = machine?.operatingMode ?? 'NORMAL';
  const [selectedMode, setSelectedMode] = useState<MachineOperatingMode>(() =>
    initialModeOf(currentMode, initialForce, testOnly),
  );
  const [isForce, setIsForce] = useState(initialForce);

  // Chỉ đặt lại khi mở modal, đổi máy hay máy đổi chế độ — không đặt lại khi cùng máy được tải lại.
  const resetKey =
    open && machine
      ? `${machine.id}-${machine.operatingMode}-${Boolean(initialForce)}-${testOnly}`
      : null;
  const [prevResetKey, setPrevResetKey] = useState<string | null>(null);
  if (resetKey !== prevResetKey) {
    setPrevResetKey(resetKey);
    if (machine && resetKey) {
      setSelectedMode(initialModeOf(machine.operatingMode, initialForce, testOnly));
      setIsForce(Boolean(initialForce));
    }
  }
  useEffect(() => {
    if (resetKey) form.resetFields();
  }, [resetKey, form]);

  // Máy đã MAINTENANCE thì "ép" không còn ý nghĩa.
  const canForce = selectedMode === 'MAINTENANCE' && currentMode !== 'MAINTENANCE';
  const isForceEffective = canForce && isForce;
  // Ép bảo trì và vô hiệu hóa đều cắt ngang việc bán của mọi thương hiệu trên máy nên phải ghi lý do.
  const reasonRequired = isForceEffective || selectedMode === 'DISABLED';
  // Gửi cùng chế độ hiện tại là không làm gì: máy DRAINING chọn Bảo trì thường cũng vậy (đã đang chờ).
  const unchanged =
    selectedMode !== 'TEST' &&
    !isForceEffective &&
    (selectedMode === currentMode ||
      (selectedMode === 'MAINTENANCE' && currentMode === 'DRAINING'));
  // Máy chủ từ chối đổi chế độ khi máy đang trong phiên thử thiết bị (mch.testExitFirst).
  const blockedByTest = currentMode === 'TEST' && !testOnly;

  const chooseMode = (mode: MachineOperatingMode) => {
    setSelectedMode(mode);
    if (mode !== 'MAINTENANCE') setIsForce(false);
  };

  const allModeOptions: ModeCardOption[] = [
    {
      value: 'NORMAL',
      title: t('ui.modeNormalTitle'),
      badge: t('ui.modeNormalBadge'),
      description: t('ui.modeNormalDesc'),
      icon: <CheckCircleFilled style={{ fontSize: 22, color: '#10b981' }} />,
      themeColor: '#10b981',
      activeBg: '#f0fdf4',
      activeBorder: '#10b981',
    },
    {
      value: 'MAINTENANCE',
      title: t('ui.modeMaintTitle'),
      badge: t('ui.modeMaintBadge'),
      description: t('ui.modeMaintDescSoft'),
      icon: <ToolFilled style={{ fontSize: 22, color: '#f59e0b' }} />,
      themeColor: '#f59e0b',
      activeBg: '#fffbeb',
      activeBorder: '#f59e0b',
    },
    {
      value: 'DISABLED',
      title: t('ui.modeDisabledTitle'),
      badge: t('ui.modeDisabledBadge'),
      description: t('ui.modeDisabledDesc'),
      icon: <StopFilled style={{ fontSize: 22, color: '#ef4444' }} />,
      themeColor: '#ef4444',
      activeBg: '#fef2f2',
      activeBorder: '#ef4444',
    },
  ];

  if (onTestRequested)
    allModeOptions.push({
      value: 'TEST',
      title: t('ui.testModeTitle'),
      badge: t('ui.testModeBadge'),
      description: t('ui.testModeDesc'),
      icon: <ToolFilled style={{ fontSize: 22, color: '#7c3aed' }} />,
      themeColor: '#7c3aed',
      activeBg: '#f5f3ff',
      activeBorder: '#7c3aed',
    });
  const modeOptions = testOnly
    ? allModeOptions.filter((option) => option.value === 'TEST')
    : allModeOptions;
  const currentOption: ModeCardOption =
    allModeOptions.find((opt) => opt.value === selectedMode) ?? allModeOptions[0]!;

  const handleOk = async () => {
    if (!machine || unchanged || blockedByTest) return;
    // Thiếu lý do thì ô nhập tự báo lỗi; không đi tiếp vào nhánh báo "thao tác thất bại".
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    try {
      if (selectedMode === 'TEST') {
        onClose();
        onTestRequested?.();
        return;
      }
      setSubmitting(true);
      await setMachineMode.mutateAsync({
        id: machine.id,
        operatingMode: selectedMode,
        reason: values.reason?.trim() ? values.reason.trim() : undefined,
        force: isForceEffective ? true : undefined,
      });

      notification.open({
        message: (
          <span style={{ fontWeight: 700, fontSize: 15, color: '#0f172a' }}>
            {t('ui.modeChangeSuccess')}
          </span>
        ),
        description: (
          <div style={{ fontSize: 13, color: '#475569', marginTop: 4 }}>
            {t('ui.modeChangeSuccessDesc', {
              displayName: machine.displayName,
              modeTitle: currentOption.title,
            })}
          </div>
        ),
        icon: currentOption.icon,
        placement: 'topRight',
        duration: 4,
        style: {
          borderRadius: 14,
          border: '1px solid #e2e8f0',
          boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.15)',
        },
      });

      onClose();
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'ReauthCancelled') {
        // Người dùng chủ động hủy hộp thoại nhập mật khẩu xác thực lại
        return;
      }
      notification.error({
        message: t('ui.actionFailed'),
        description: errorMessage(err, t),
        placement: 'topRight',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      centered
      width={740}
      destroyOnHidden
      styles={{
        body: {
          padding: '22px 26px',
        },
      }}
    >
      {/* HEADER SANG TRỌNG VỚI ICON GRADIENT */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 14 }}>
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            background: 'var(--ink)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            fontSize: 22,
            flexShrink: 0,
          }}
        >
          <ThunderboltFilled />
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <Typography.Title
              level={4}
              style={{ margin: 0, fontWeight: 800, color: '#0f172a', fontSize: 17 }}
            >
              {t('ui.changeModeTitle')}
            </Typography.Title>
            <Tag
              color={
                currentMode === 'NORMAL'
                  ? 'success'
                  : currentMode === 'DRAINING'
                    ? 'gold'
                    : currentMode === 'MAINTENANCE'
                      ? 'warning'
                      : currentMode === 'TEST'
                        ? 'purple'
                        : 'error'
              }
              style={{
                margin: 0,
                fontSize: 11,
                fontWeight: 600,
                borderRadius: 20,
                padding: '2px 10px',
              }}
            >
              {t('ui.currentModeLabel')}:{' '}
              {currentMode === 'DRAINING'
                ? `${t('ui.modeDrainingTitle')} ${machine?.drainingOrdersCount !== undefined ? `(${machine.drainingOrdersCount})` : ''}`
                : (allModeOptions.find((m) => m.value === currentMode)?.title ??
                  t('ui.testModeTitle'))}
            </Tag>
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              marginTop: 2,
              flexWrap: 'wrap',
            }}
          >
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {machine?.displayName}
            </Typography.Text>
            <span style={{ color: '#cbd5e1' }}>•</span>
            <Tag
              color="cyan"
              style={{ margin: 0, fontSize: 11, fontFamily: 'monospace', fontWeight: 600 }}
            >
              S/N: {machine?.serialNumber}
            </Tag>
          </div>
        </div>
      </div>

      <Form form={form} layout="vertical" initialValues={{ reason: '' }}>
        {blockedByTest && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 12, borderRadius: 8, padding: '8px 12px', fontSize: 12.5 }}
            message={t('mch.testExitFirst')}
          />
        )}
        {/* THÔNG BÁO NẾU MÁY ĐANG Ở DRAINING */}
        {machine?.operatingMode === 'DRAINING' && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 12, borderRadius: 8, padding: '8px 12px', fontSize: 12.5 }}
            message={t('ui.drainingStatusBanner', { count: machine.drainingOrdersCount ?? 0 })}
          />
        )}

        {/* DANH SÁCH 3 CHẾ ĐỘ THIẾT KẾ GRID 3 CỘT NGANG RỘNG RÃI */}
        <div style={{ marginBottom: 12 }}>
          <div
            role="radiogroup"
            aria-label={t('ui.selectNewMode')}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: 10,
            }}
          >
            {modeOptions.map((opt) => {
              const isSelected = selectedMode === opt.value;
              const isCurrent = currentMode === opt.value;

              return (
                <div
                  key={opt.value}
                  role="radio"
                  aria-checked={isSelected}
                  tabIndex={0}
                  onClick={() => chooseMode(opt.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      chooseMode(opt.value);
                    }
                  }}
                  style={{
                    border: `1.5px solid ${isSelected ? opt.activeBorder : '#e2e8f0'}`,
                    background: isSelected ? opt.activeBg : '#ffffff',
                    borderRadius: 10,
                    padding: '12px 14px',
                    cursor: 'pointer',
                    transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    minHeight: 120,
                    boxShadow: isSelected
                      ? `0 4px 12px ${opt.themeColor}20`
                      : '0 1px 2px rgba(0, 0, 0, 0.02)',
                  }}
                >
                  {/* TOP: ICON + CHECKMARK */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 8,
                    }}
                  >
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 8,
                        background: '#ffffff',
                        border: `1px solid ${isSelected ? opt.activeBorder : '#e2e8f0'}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxShadow: '0 2px 4px rgba(0, 0, 0, 0.03)',
                      }}
                    >
                      {opt.icon}
                    </div>

                    <div
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: '50%',
                        border: `2px solid ${isSelected ? opt.themeColor : '#cbd5e1'}`,
                        background: isSelected ? opt.themeColor : 'transparent',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#ffffff',
                        fontSize: 10,
                        transition: 'all 0.2s ease',
                      }}
                    >
                      {isSelected && <CheckOutlined />}
                    </div>
                  </div>

                  {/* TITLE + BADGE */}
                  <div>
                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
                    >
                      <Typography.Text strong style={{ fontSize: 13.5, color: '#0f172a' }}>
                        {opt.title}
                      </Typography.Text>
                      {isCurrent && (
                        <Typography.Text type="secondary" italic>
                          ({t('ui.modeCurrentTag')})
                        </Typography.Text>
                      )}
                    </div>
                    <Typography.Text
                      type="secondary"
                      style={{ fontSize: 11.5, display: 'block', marginTop: 4, lineHeight: 1.35 }}
                    >
                      {opt.description}
                    </Typography.Text>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* TÙY CHỌN ÉP BẢO TRÌ KHẨN CẤP KHI CHỌN MAINTENANCE (FR-MNT-17) */}
        {canForce && (
          <div
            style={{
              background: isForce ? '#fef2f2' : '#fffbeb',
              border: `1.5px solid ${isForce ? '#fca5a5' : '#fde68a'}`,
              borderRadius: 12,
              padding: '12px 16px',
              marginBottom: 16,
              transition: 'all 0.2s ease',
            }}
          >
            <Checkbox
              data-testid="force-maintenance-checkbox"
              checked={isForce}
              onChange={(e) => setIsForce(e.target.checked)}
              style={{
                fontWeight: 700,
                color: isForce ? '#dc2626' : '#b45309',
                fontSize: 13,
                marginBottom: 6,
              }}
            >
              {t('ui.forceMaintenanceCheckbox')}
            </Checkbox>
            <Typography.Text
              type={isForce ? 'danger' : 'secondary'}
              style={{ fontSize: 12, display: 'block', lineHeight: 1.45 }}
            >
              {isForce
                ? t('ui.forceMaintenanceWarning')
                : currentMode === 'DRAINING'
                  ? t('ui.modeDrainingAlreadyHint')
                  : t('ui.modeMaintDescSoft')}
            </Typography.Text>
          </div>
        )}

        {/* CẢNH BÁO BẢO MẬT & THAO TÁC NHẠY CẢM */}
        <div
          style={{
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            marginBottom: 16,
          }}
        >
          <SafetyCertificateOutlined style={{ fontSize: 18, color: 'var(--ink)', flexShrink: 0 }} />
          <Typography.Text type="secondary" style={{ fontSize: 12, lineHeight: 1.45 }}>
            {t('ui.modeReauthNotice')}
          </Typography.Text>
        </div>

        {/* Ô NHẬP LÝ DO THAY ĐỔI */}
        <Form.Item
          name="reason"
          required={reasonRequired}
          rules={
            reasonRequired
              ? [
                  {
                    required: true,
                    whitespace: true,
                    message: t(
                      isForceEffective ? 'ui.forceReasonRequired' : 'ui.disableReasonRequired',
                    ),
                  },
                ]
              : []
          }
          label={
            <span style={{ fontWeight: 700, fontSize: 13, color: '#334155' }}>
              {t('ui.reasonLabel')}
            </span>
          }
          style={{ marginBottom: 20 }}
        >
          <Input.TextArea
            rows={2}
            placeholder={
              isForceEffective
                ? t('ui.forceReasonRequired')
                : selectedMode === 'DISABLED'
                  ? t('ui.disableReasonRequired')
                  : t('ui.reasonPlaceholderFull')
            }
            maxLength={255}
            showCount
            style={{ borderRadius: 8, padding: '8px 12px', fontSize: 13 }}
          />
        </Form.Item>

        {/* FOOTER ACTIONS */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            alignItems: 'center',
            gap: 12,
            paddingTop: 12,
            borderTop: '1px solid #f1f5f9',
          }}
        >
          <Button
            size="large"
            onClick={onClose}
            style={{
              borderRadius: 8,
              fontWeight: 600,
              padding: '0 20px',
              height: 40,
            }}
          >
            {t('ui.cancel')}
          </Button>

          <Button
            type="primary"
            // Chỉ ép bảo trì mới đỏ: cắt ngang đơn đã trả tiền, không hoàn tác được.
            danger={isForceEffective}
            size="large"
            onClick={() => void handleOk()}
            loading={submitting}
            disabled={unchanged || blockedByTest}
            icon={<ArrowRightOutlined />}
            style={{
              borderRadius: 8,
              fontWeight: 700,
              height: 40,
              padding: '0 24px',
            }}
          >
            {selectedMode === 'TEST'
              ? t('ui.testOpenPanel')
              : isForceEffective
                ? t('ui.btnForceMaintenance')
                : selectedMode === 'NORMAL'
                  ? t('ui.btnActivateNormal')
                  : selectedMode === 'MAINTENANCE'
                    ? t('ui.btnSwitchMaintenance')
                    : t('ui.btnConfirmDisabled')}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
