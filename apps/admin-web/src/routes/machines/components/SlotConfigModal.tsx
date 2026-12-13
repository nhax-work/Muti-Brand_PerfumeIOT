import { useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  Col,
  Form,
  InputNumber,
  Modal,
  Row,
  Tag,
  Typography,
  notification,
} from 'antd';
import {
  ControlOutlined,
  ExperimentOutlined,
  SafetyCertificateOutlined,
  SaveOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { errorMessage } from '@/shared/api';
import { formatNumber } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { useUpdateSlotConfig, type MachineSlot } from '../api';

interface SlotConfigForm {
  slotIds: string[];
  /** Trống: dùng thời gian mặc định trên bo (ADR-0045). */
  actuatorRunSeconds: number | null;
  calibratedDosageMl: number;
  lowStockThresholdMl: number;
  /** Hai ô dưới chỉ để quy đổi ra ml mỗi lượt, không gửi máy chủ. */
  bottleMl: number;
  totalSprays: number;
}

/** Nhóm đo tay đã xác nhận: chai 500 ml xịt được 2933 lượt, mỗi lượt 0,1 giây. */
const MEASURED = { actuatorRunSeconds: 0.1, bottleMl: 500, totalSprays: 2933 } as const;
/** Lệch quá số lần này so với mức đo thì nhiều khả năng gõ nhầm dấu thập phân (0,017 thay vì 0,17). */
const SUSPICIOUS_RATIO = 3;
const DEFAULT_THRESHOLD_ML = 5;
const BOARD_RUN_SECONDS = SPEC_CONSTRAINTS.ACTUATOR_RUN_MS / 1000;
/** Giới hạn của API: nhỏ hơn mức ngắt cứng của bo. */
const MAX_RUN_SECONDS = (SPEC_CONSTRAINTS.ACTUATOR_MAX_MS - 1) / 1000;

/**
 * Số lượt của cả chai, làm tròn gần nhất: định lượng chỉ lưu 4 chữ số thập phân nên làm tròn xuống sẽ
 * đổi 2933 lượt đã đo thành 2932 khi mở lại form.
 */
const totalFrom = (ml: number, dosageMl: number) => Math.max(1, Math.round(ml / dosageMl));
/** Số lượt còn xịt được tới ngưỡng: chỉ tính lượt trọn vẹn; phần bù chặn sai số dấu phẩy động. */
const wholeSprays = (ml: number, dosageMl: number) =>
  dosageMl > 0 ? Math.floor(ml / dosageMl + 1e-9) : 0;
/** ml mỗi lượt, 4 chữ số thập phân như cột `calibrated_dosage_ml`. */
const dosageFrom = (ml: number, sprays: number) => Number((ml / sprays).toFixed(4));
const MEASURED_DOSAGE_ML = dosageFrom(MEASURED.bottleMl, MEASURED.totalSprays);
/**
 * Định lượng ước chừng ở thời gian bơm khác, coi lượng xịt tỷ lệ với thời gian. Chỉ để nhắc người nhập;
 * số chính xác vẫn phải đo lại (ADR-0045).
 */
const expectedDosage = (runSeconds: number) =>
  Number(((MEASURED_DOSAGE_ML * runSeconds) / MEASURED.actuatorRunSeconds).toFixed(4));

const presetStyle = (selected: boolean) => ({
  cursor: 'pointer',
  borderRadius: 4,
  fontWeight: 600,
  ...(selected && { background: 'var(--ink)', color: 'var(--on-ink)' }),
});

interface SlotConfigModalProps {
  /** Mọi slot của máy, để chọn áp dụng cho nhiều slot cùng lúc. */
  readonly slots: readonly MachineSlot[];
  /** Slot được chọn sẵn khi mở form. */
  readonly initialSlotIds: readonly string[];
  readonly onClose: () => void;
}

/** Cấu hình định lượng cho một hoặc nhiều slot. Gắn vào cây khi cần mở, gỡ ra khi đóng. */
export function SlotConfigModal({ slots, initialSlotIds, onClose }: SlotConfigModalProps) {
  const { t } = useI18n();
  const [form] = Form.useForm<SlotConfigForm>();
  const [submitting, setSubmitting] = useState(false);
  const updateSlotConfig = useUpdateSlotConfig();

  /** Ô người dùng nhập sau cùng: đổi dung tích chai thì giữ ô này, tính lại ô kia. */
  const basis = useRef<'dosage' | 'sprays'>('dosage');

  // Chỉ lấy lúc mở: danh sách slot tự tải lại không được ghi đè số đang nhập.
  const [initialValues] = useState<SlotConfigForm>(() => {
    const first = slots.find((s) => initialSlotIds.includes(s.id));
    const runSeconds = first?.actuatorRunMs == null ? null : first.actuatorRunMs / 1000;
    const current = first?.calibratedDosageMl || expectedDosage(runSeconds ?? BOARD_RUN_SECONDS);
    return {
      slotIds: [...initialSlotIds],
      actuatorRunSeconds: runSeconds,
      calibratedDosageMl: current,
      lowStockThresholdMl: first?.lowStockThresholdMl ?? DEFAULT_THRESHOLD_ML,
      bottleMl: MEASURED.bottleMl,
      totalSprays: totalFrom(MEASURED.bottleMl, current),
    };
  });

  const slotIds = Form.useWatch('slotIds', form) ?? initialValues.slotIds;
  // `undefined` là form chưa kịp gắn ô, `null` mới là ô để trống.
  const watchedSeconds = Form.useWatch('actuatorRunSeconds', form);
  const runSeconds =
    (watchedSeconds === undefined ? initialValues.actuatorRunSeconds : watchedSeconds) ??
    BOARD_RUN_SECONDS;
  const dosage = Form.useWatch('calibratedDosageMl', form) ?? initialValues.calibratedDosageMl;
  const threshold = Form.useWatch('lowStockThresholdMl', form) ?? initialValues.lowStockThresholdMl;

  const numbersOf = (ids: readonly string[]) =>
    slots
      .filter((s) => ids.includes(s.id))
      .map((s) => s.slotNumber)
      .join(', ');

  /** Giữ ml mỗi lượt và tổng số lượt khớp nhau: nhập một bên, bên kia tự tính. */
  const syncDosage = (changed: Partial<SlotConfigForm>) => {
    if ('calibratedDosageMl' in changed) basis.current = 'dosage';
    else if ('totalSprays' in changed) basis.current = 'sprays';
    else if (!('bottleMl' in changed)) return;

    const { bottleMl: bottle, totalSprays, calibratedDosageMl } = form.getFieldsValue();
    if (!(bottle > 0)) return;
    if (basis.current === 'sprays') {
      if (totalSprays > 0)
        form.setFieldValue('calibratedDosageMl', dosageFrom(bottle, totalSprays));
    } else if (calibratedDosageMl > 0) {
      form.setFieldValue('totalSprays', totalFrom(bottle, calibratedDosageMl));
    }
  };

  const applyPreset = (calibratedDosageMl: number) => {
    form.setFieldsValue({ calibratedDosageMl });
    syncDosage({ calibratedDosageMl });
  };

  const applyMeasured = () => {
    form.setFieldsValue(MEASURED);
    syncDosage({ totalSprays: MEASURED.totalSprays });
  };

  const handleOk = async () => {
    try {
      const values = await form.validateFields();
      setSubmitting(true);
      const { savedIds, failures } = await updateSlotConfig.mutateAsync({
        // Máy một slot không hiện ô chọn nên form không có `slotIds`.
        ids: values.slotIds ?? initialValues.slotIds,
        calibratedDosageMl: values.calibratedDosageMl,
        actuatorRunMs:
          values.actuatorRunSeconds == null ? null : Math.round(values.actuatorRunSeconds * 1000),
        lowStockThresholdMl: values.lowStockThresholdMl,
      });

      if (failures[0]) {
        // Giữ form mở, chỉ còn chọn slot chưa lưu để bấm lưu lại.
        const failedIds = failures.map((f) => f.id);
        form.setFieldValue('slotIds', failedIds);
        const reason = errorMessage(failures[0].error, t);
        notification.error({
          message: t('ui.configSaveFailed', { slotNumber: numbersOf(failedIds) }),
          description:
            savedIds.length > 0
              ? `${reason} ${t('ui.configSavedPart', { slotNumber: numbersOf(savedIds) })}`
              : reason,
          placement: 'topRight',
        });
        return;
      }

      notification.open({
        message: (
          <span style={{ fontWeight: 700, fontSize: 15, color: '#0f172a' }}>
            {t('ui.configSavedSuccess', { slotNumber: numbersOf(savedIds) })}
          </span>
        ),
        description: (
          <div style={{ fontSize: 13, color: '#475569', marginTop: 4 }}>
            {t('ui.configSavedDesc', {
              dosage: values.calibratedDosageMl,
              threshold: values.lowStockThresholdMl,
            })}
            <div>
              {values.actuatorRunSeconds == null
                ? t('ui.pumpRunTimeSavedDefault')
                : t('ui.pumpRunTimeSaved', { seconds: values.actuatorRunSeconds })}
            </div>
          </div>
        ),
        icon: <ControlOutlined style={{ color: 'var(--ink)', fontSize: 24 }} />,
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

  const spraysAtThreshold = wholeSprays(threshold, dosage);
  const expected = expectedDosage(runSeconds);
  const suspicious =
    dosage > 0 && (dosage * SUSPICIOUS_RATIO < expected || dosage > expected * SUSPICIOUS_RATIO);
  const allSelected = slotIds.length === slots.length;

  return (
    <Modal
      open
      onCancel={onClose}
      footer={null}
      centered
      width={540}
      styles={{
        body: {
          padding: '24px 28px',
        },
      }}
    >
      {/* HEADER GRADIENT VỚI ICON ĐO LƯỜNG */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 20 }}>
        <div
          style={{
            width: 48,
            height: 48,
            borderRadius: 14,
            background: 'var(--ink)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            fontSize: 24,
            flexShrink: 0,
          }}
        >
          <ControlOutlined />
        </div>
        <div>
          <Typography.Title
            level={4}
            style={{ margin: 0, fontWeight: 800, color: '#0f172a', fontSize: 18 }}
          >
            {slotIds.length > 0
              ? t('ui.configSlotTitle', { slotNumber: numbersOf(slotIds) })
              : t('ui.configSlotsTitle')}
          </Typography.Title>
          <Typography.Text
            type="secondary"
            style={{ fontSize: 13, marginTop: 4, display: 'block' }}
          >
            {t('ui.configSlotSubtitle')}
          </Typography.Text>
        </div>
      </div>

      <Form form={form} layout="vertical" initialValues={initialValues} onValuesChange={syncDosage}>
        {/* ÁP DỤNG CHO SLOT NÀO */}
        {slots.length > 1 && (
          <div style={{ marginBottom: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontWeight: 700, fontSize: 13 }}>{t('ui.configApplyTo')}</span>
              <Checkbox
                checked={allSelected}
                indeterminate={slotIds.length > 0 && !allSelected}
                onChange={(e) => {
                  form.setFieldValue('slotIds', e.target.checked ? slots.map((s) => s.id) : []);
                  void form.validateFields(['slotIds']).catch(() => undefined);
                }}
              >
                {t('ui.configAllSlots')}
              </Checkbox>
            </div>
            <Form.Item
              name="slotIds"
              rules={[{ required: true, type: 'array', min: 1, message: t('ui.configPickSlot') }]}
              style={{ marginBottom: 4 }}
            >
              <Checkbox.Group
                options={slots.map((s) => ({
                  value: s.id,
                  label: s.calibratedDosageMl
                    ? t('ui.configSlotOption', {
                        slotNumber: s.slotNumber,
                        dosage: formatNumber(s.calibratedDosageMl, 4),
                        seconds: formatNumber(
                          (s.actuatorRunMs ?? SPEC_CONSTRAINTS.ACTUATOR_RUN_MS) / 1000,
                          3,
                        ),
                      })
                    : t('ui.configSlotOptionEmpty', { slotNumber: s.slotNumber }),
                }))}
              />
            </Form.Item>
            {slotIds.length > 1 && (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {t('ui.configOverwriteNote')}
              </Typography.Text>
            )}
          </div>
        )}

        {/* THỜI GIAN BƠM MỖI LƯỢT (ADR-0045) */}
        <Form.Item
          name="actuatorRunSeconds"
          label={
            <span style={{ fontWeight: 700, fontSize: 13 }}>{t('ui.pumpRunTimeSeconds')}</span>
          }
          extra={<span style={{ fontSize: 12 }}>{t('ui.pumpRunTimeHelp')}</span>}
          rules={[
            {
              type: 'number',
              min: 0.001,
              max: MAX_RUN_SECONDS,
              message: t('mch.invalidPumpDuration'),
            },
          ]}
          style={{ marginBottom: 0 }}
        >
          <InputNumber
            placeholder={t('ui.pumpRunTimeBoardDefault', { seconds: BOARD_RUN_SECONDS })}
            min={0.001}
            max={MAX_RUN_SECONDS}
            step={0.01}
            precision={3}
            size="large"
            style={{ width: '100%' }}
          />
        </Form.Item>
        <Button
          type="link"
          size="small"
          onClick={() => form.setFieldValue('actuatorRunSeconds', null)}
          style={{ padding: 0, marginBottom: 14 }}
        >
          {t('ui.pumpRunTimeUseDefault')}
        </Button>

        {/* SỐ LƯỢT ĐO ĐƯỢC → ML MỖI LƯỢT */}
        <Row gutter={12}>
          <Col span={12}>
            <Form.Item
              name="bottleMl"
              label={<span style={{ fontWeight: 700, fontSize: 13 }}>{t('ui.calcBottleMl')}</span>}
              rules={[{ required: true, message: t('validation.required') }]}
              style={{ marginBottom: 6 }}
            >
              <InputNumber style={{ width: '100%' }} size="large" min={0.1} precision={1} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item
              name="totalSprays"
              label={
                <span style={{ fontWeight: 700, fontSize: 13 }}>{t('ui.calcTotalSprays')}</span>
              }
              rules={[{ required: true, message: t('validation.required') }]}
              style={{ marginBottom: 6 }}
            >
              <InputNumber style={{ width: '100%' }} size="large" min={1} precision={0} />
            </Form.Item>
          </Col>
        </Row>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 14 }}>
          {t('ui.calcHint')}
        </Typography.Paragraph>

        {/* ĐỊNH LƯỢNG MỖI LƯỢT */}
        <Form.Item
          name="calibratedDosageMl"
          label={
            <div
              style={{
                display: 'flex',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <span style={{ fontWeight: 700, fontSize: 13, color: '#334155' }}>
                {t('ui.dosageMl')}
              </span>
              <span style={{ fontSize: 11, color: '#64748b' }}>{t('ui.dosageUnit')}</span>
            </div>
          }
          rules={[
            { required: true, message: t('validation.required') },
            {
              validator: (_, value) =>
                value > 0 ? Promise.resolve() : Promise.reject(new Error(t('mch.dosagePositive'))),
            },
          ]}
          extra={
            suspicious && (
              <Typography.Text type="warning" style={{ fontSize: 12 }}>
                {t('ui.dosageSuspicious', {
                  dosage: formatNumber(dosage, 4),
                  expected: formatNumber(expected, 4),
                  seconds: formatNumber(runSeconds, 3),
                  bottle: MEASURED.bottleMl,
                  total: MEASURED.totalSprays,
                  measuredSeconds: formatNumber(MEASURED.actuatorRunSeconds, 3),
                })}
              </Typography.Text>
            )
          }
          style={{ marginBottom: 12 }}
        >
          <InputNumber
            style={{ width: '100%', borderRadius: 8, height: 42, fontSize: 15 }}
            step={0.01}
            precision={4}
            min={0.0001}
            prefix={<ExperimentOutlined style={{ color: 'var(--ink)', marginRight: 4 }} />}
          />
        </Form.Item>

        {/* CÁC MỨC GỢI Ý NHANH (PRESETS) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 18,
          }}
        >
          <span style={{ fontSize: 12, color: '#64748b' }}>{t('ui.quickPresets')}:</span>
          <Tag
            onClick={applyMeasured}
            style={presetStyle(
              dosage === MEASURED_DOSAGE_ML && runSeconds === MEASURED.actuatorRunSeconds,
            )}
          >
            {t('ui.presetMeasured', {
              dosage: formatNumber(MEASURED_DOSAGE_ML, 4),
              bottle: MEASURED.bottleMl,
              total: MEASURED.totalSprays,
              seconds: formatNumber(MEASURED.actuatorRunSeconds, 3),
            })}
          </Tag>
          <Tag onClick={() => applyPreset(0.1)} style={presetStyle(dosage === 0.1)}>
            {t('ui.presetEconomy')}
          </Tag>
          <Tag onClick={() => applyPreset(0.12)} style={presetStyle(dosage === 0.12)}>
            {t('ui.presetStandard')}
          </Tag>
          <Tag onClick={() => applyPreset(0.15)} style={presetStyle(dosage === 0.15)}>
            {t('ui.presetIntense')}
          </Tag>
        </div>

        {/* NGƯỠNG CẢNH BÁO SẮP HẾT */}
        <Form.Item
          name="lowStockThresholdMl"
          extra={`${t('ui.calcAlertSprays')} ${t('ui.calcSpraysUnit', { count: spraysAtThreshold })}`}
          label={
            <div
              style={{
                display: 'flex',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <span style={{ fontWeight: 700, fontSize: 13, color: '#334155' }}>
                {t('ui.thresholdMl')}
              </span>
              <span style={{ fontSize: 11, color: '#64748b' }}>{t('ui.thresholdUnit')}</span>
            </div>
          }
          rules={[
            { required: true, message: t('validation.required') },
            {
              validator: (_, value) =>
                value >= 0
                  ? Promise.resolve()
                  : Promise.reject(new Error(t('mch.thresholdNonNegative'))),
            },
          ]}
          style={{ marginBottom: 18 }}
        >
          <InputNumber
            style={{ width: '100%', borderRadius: 8, height: 42, fontSize: 15 }}
            step={0.5}
            precision={2}
            min={0}
            prefix={<ThunderboltOutlined style={{ color: 'var(--ink)', marginRight: 4 }} />}
          />
        </Form.Item>

        {/* CẢNH BÁO BẢO MẬT */}
        <div
          style={{
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            marginBottom: 20,
          }}
        >
          <SafetyCertificateOutlined style={{ fontSize: 18, color: 'var(--ink)', flexShrink: 0 }} />
          <Typography.Text type="secondary" style={{ fontSize: 12, lineHeight: 1.45 }}>
            {t('ui.configReauthNotice')}
          </Typography.Text>
        </div>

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
            size="large"
            onClick={handleOk}
            loading={submitting}
            icon={<SaveOutlined />}
            style={{
              borderRadius: 8,
              fontWeight: 700,
              height: 40,
              padding: '0 24px',
            }}
          >
            {t('ui.save')}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
