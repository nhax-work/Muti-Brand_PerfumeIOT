import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Descriptions,
  Divider,
  Drawer,
  Input,
  InputNumber,
  Popconfirm,
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import { ReauthCancelled } from '@/shared/auth';
import { errorMessage } from '@/shared/api';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import {
  useDeviceTestAction,
  useDeviceTestSession,
  useMachineSlots,
  useOpenDeviceTest,
  useRenewDeviceTest,
  useStopDeviceTest,
  type DeviceTestAction,
  type DeviceTestOpen,
  type DeviceTestSession,
} from '../api';

const LIVE = new Set(['PREPARING', 'STARTING', 'ACTIVE', 'STOPPING']);
// Dài hơn một lượt, ngắn hơn khoảng nghỉ 500 ms của ESP: không tới lượt thứ hai.
const SINGLE_SPRAY_MARGIN_MS = 250;
const parseSeconds = (value: string | undefined) => {
  const text = value?.replace(',', '.') ?? '';
  return /^\d*(?:\.\d*)?$/.test(text) ? text.replace(/(\.\d)\d+$/, '$1') : '';
};
const formatSeconds = (
  value: number | string | undefined,
  info: { userTyping: boolean; input: string },
) => (info.userTyping ? parseSeconds(info.input) : String(Number(value ?? 0)));
const STAGE = {
  PREPARING: 'ui.testPreparing',
  STARTING: 'ui.testStarting',
  ACTIVE: 'ui.testActive',
  STOPPING: 'ui.testStopping',
  ENDED: 'ui.testEnded',
  FAILED: 'ui.testFailed',
} as const;
const COMMAND = {
  QUEUED: 'ui.testQueued',
  SENT: 'ui.testSent',
  ACCEPTED: 'ui.testAccepted',
  REJECTED: 'ui.testRejected',
  EXPIRED: 'ui.testExpired',
  FAILED: 'ui.testCommandFailed',
} as const;
export interface DeviceTestDrawerProps {
  machineId: string;
  contextKind?: DeviceTestOpen['contextKind'];
  contextId?: string;
  initialSlot?: number;
  onClose: () => void;
}

export function DeviceTestDrawer({
  machineId,
  contextKind = 'MACHINE',
  contextId,
  initialSlot = 1,
  onClose,
}: DeviceTestDrawerProps) {
  const { t } = useI18n();
  const query = useDeviceTestSession(machineId, true);
  const slots = useMachineSlots(machineId);
  const begin = useOpenDeviceTest(machineId);
  const command = useDeviceTestAction(machineId);
  const renew = useRenewDeviceTest(machineId);
  const finish = useStopDeviceTest(machineId);
  const [slot, setSlot] = useState(initialSlot);
  const [spraySeconds, setSpraySeconds] = useState(0);
  const [primeSeconds, setPrimeSeconds] = useState(0);
  const [repeatSeconds, setRepeatSeconds] = useState<number | null>(0);
  const [repeatPulseSeconds, setRepeatPulseSeconds] = useState<number | null>(0);
  const [repeatForever, setRepeatForever] = useState(false);
  const [reason, setReason] = useState('');
  const [closeRequested, setClosing] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const session = query.data?.session;
  const closing = closeRequested && session?.status !== 'FAILED';
  const device = session?.device;
  const report = useCallback(
    (error: unknown) => {
      if (!(error instanceof ReauthCancelled)) void message.error(errorMessage(error, t));
    },
    [t],
  );
  const renewSession = renew.mutate;
  const endSession = finish.mutate;
  const latest = useRef<{
    session: DeviceTestSession | null | undefined;
    stop: typeof command.mutate;
  }>({
    session,
    stop: command.mutate,
  });
  useEffect(() => {
    latest.current = { session, stop: command.mutate };
  }, [session, command.mutate]);
  useEffect(
    () => () => {
      const current = latest.current;
      if (current.session?.isOwner && LIVE.has(current.session.status))
        current.stop({ sessionId: current.session.id, action: 'STOP' });
    },
    [],
  );
  useEffect(() => {
    if (!session?.isOwner || !LIVE.has(session.status) || session.status === 'STOPPING' || closing)
      return;
    const id = session.id;
    const timer = window.setInterval(() => {
      if (!document.hidden) renewSession(id, { onError: report });
    }, 10000);
    return () => window.clearInterval(timer);
  }, [session?.id, session?.isOwner, session?.status, closing, renewSession, report]);
  useEffect(() => {
    if (closing && session?.status === 'ENDED') onClose();
  }, [closing, session?.status, onClose]);

  const restrictedSlot = session?.restrictedSlot ?? (contextKind === 'REFILL' ? initialSlot : null);
  const selectedSlot = restrictedSlot ?? slot;
  const selected = slots.data?.find((item) => item.slotNumber === selectedSlot);
  const pending = session?.commands.some(
    (item) => item.status === 'QUEUED' || item.status === 'SENT',
  );
  const busy =
    device?.pumpRunning ||
    device?.repeatActive ||
    device?.cycleState === 'WAITING' ||
    device?.cycleState === 'RUNNING';
  const disabled =
    !session?.isOwner ||
    session.status !== 'ACTIVE' ||
    Date.parse(session.leaseUntil) <= now ||
    device?.testMode !== true ||
    !selected ||
    selected.status === 'DISABLED' ||
    device?.driverHealthy === false ||
    busy ||
    pending ||
    closing ||
    query.isError ||
    query.isLoading ||
    command.isPending;
  const repeatPulseInvalid =
    repeatPulseSeconds === null ||
    !Number.isFinite(repeatPulseSeconds) ||
    repeatPulseSeconds < 0.1 ||
    repeatPulseSeconds > 3.4;
  const primeInvalid = !Number.isFinite(primeSeconds) || primeSeconds < 0.1 || primeSeconds > 60;
  const sprayInvalid = !Number.isFinite(spraySeconds) || spraySeconds < 0.1 || spraySeconds > 3.4;
  const repeatTotalInvalid =
    !repeatForever &&
    (repeatSeconds === null ||
      !Number.isFinite(repeatSeconds) ||
      repeatSeconds < 0.1 ||
      repeatSeconds > 3600);
  const run = (body: DeviceTestAction) => {
    if (session) command.mutate({ sessionId: session.id, ...body }, { onError: report });
  };
  const requestClose = () => {
    if (session?.isOwner && LIVE.has(session.status)) {
      setClosing(true);
      endSession(session.id, { onError: report });
    } else onClose();
  };

  return (
    <Drawer
      open
      title={t('ui.testTitle')}
      width={760}
      onClose={requestClose}
      footer={
        <Space wrap>
          <Button
            danger
            type="primary"
            size="large"
            disabled={!query.data?.canStop}
            onClick={() => {
              if (session?.status === 'ACTIVE') run({ action: 'STOP' });
              else if (session) endSession(session.id, { onError: report });
            }}
          >
            {t('ui.testStop')}
          </Button>
          <Button onClick={requestClose} loading={closing || finish.isPending}>
            {t('ui.testExit')}
          </Button>
        </Space>
      }
    >
      <Alert type="info" showIcon message={t('ui.testHint')} style={{ marginBottom: 16 }} />
      {session?.isOwner && session.status === 'ACTIVE' && Date.parse(session.leaseUntil) <= now && (
        <Alert
          type="warning"
          showIcon
          message={t('ui.testControlPaused')}
          action={
            <Button
              loading={renew.isPending}
              onClick={() => renewSession(session.id, { onError: report })}
            >
              {t('ui.testResume')}
            </Button>
          }
        />
      )}
      {query.isError && <Alert type="error" message={errorMessage(query.error, t)} />}
      {session && (
        <Tag
          color={
            session.status === 'ACTIVE' ? 'purple' : session.status === 'FAILED' ? 'red' : 'default'
          }
        >
          {t(STAGE[session.status])}
        </Tag>
      )}
      {session?.failureReason && (
        <Alert
          type="warning"
          showIcon
          message={
            session.failureReason === 'FIRMWARE_REQUIRED'
              ? t('ui.testFirmwareRequired')
              : t('ui.testFailure', { reason: session.failureReason })
          }
          style={{ marginTop: 12 }}
        />
      )}
      {session && LIVE.has(session.status) && !session.isOwner && (
        <Alert type="warning" message={t('ui.testOwnerOnly')} style={{ marginTop: 12 }} />
      )}
      {query.data?.canStart && (
        <Space direction="vertical" style={{ width: '100%', marginTop: 16 }}>
          <Input.TextArea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={255}
            placeholder={t('ui.reasonPlaceholderFull')}
          />
          <Button
            type="primary"
            loading={begin.isPending}
            onClick={() => {
              setClosing(false);
              begin.mutate(
                {
                  contextKind,
                  ...(contextId ? { contextId } : {}),
                  ...(reason.trim() ? { reason: reason.trim() } : {}),
                },
                { onError: report },
              );
            }}
          >
            {t('ui.testStart')}
          </Button>
        </Space>
      )}
      {!query.isLoading && !query.data?.canStart && (!session || !LIVE.has(session.status)) && (
        <Alert type="warning" message={t('ui.testNoStart')} style={{ marginTop: 12 }} />
      )}
      <Divider />
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <Select
          aria-label={t('ui.testSlot')}
          value={selectedSlot}
          onChange={setSlot}
          style={{ minWidth: 220 }}
          disabled={!!busy || !!pending || restrictedSlot !== null}
          options={(slots.data ?? [])
            .filter((item) => restrictedSlot === null || item.slotNumber === restrictedSlot)
            .map((item) => ({
              label: `Slot ${item.slotNumber}`,
              value: item.slotNumber,
              disabled: item.status === 'DISABLED',
            }))}
        />
        <Typography.Text>
          {t('ui.testButtonSlotDuration', { seconds: (selected?.actuatorRunMs ?? 100) / 1000 })}
        </Typography.Text>
        <Space wrap>
          <InputNumber<number | string>
            aria-label={t('ui.testSpraySeconds')}
            min={0}
            max={3.4}
            precision={1}
            step={0.1}
            parser={parseSeconds}
            formatter={formatSeconds}
            value={spraySeconds}
            disabled={!!disabled}
            onChange={(value) => setSpraySeconds(value === null ? 0 : Number(value))}
          />
          <Typography.Text>{t('ui.testSpraySeconds')}</Typography.Text>
        </Space>
        <Typography.Text type="secondary">{t('ui.testSprayHelp')}</Typography.Text>
        <Space wrap>
          <Button
            type="primary"
            disabled={!!disabled || sprayInvalid}
            onClick={() => {
              const durationMs = Math.round(spraySeconds * 1000);
              run({
                action: 'REPEAT',
                slot: selectedSlot,
                durationMs,
                runForMs: durationMs + SINGLE_SPRAY_MARGIN_MS,
              });
            }}
          >
            {t('ui.testOneSpray')}
          </Button>
          <Button
            disabled={!!disabled}
            onClick={() => run({ action: 'LIGHT', slot: selectedSlot, durationMs: 1000 })}
          >
            {t('ui.testLight')}
          </Button>
        </Space>
        <Alert
          type="info"
          showIcon
          message={t('ui.testButton')}
          description={
            <Space direction="vertical">
              <Typography.Text>{t('ui.testButtonFlowHelp')}</Typography.Text>
              <Button
                disabled={!!disabled}
                onClick={() => run({ action: 'BUTTON', slot: selectedSlot })}
              >
                {t('ui.testButton')}
              </Button>
            </Space>
          }
        />
        <Space wrap>
          <InputNumber<number | string>
            aria-label={t('ui.testRepeatPulseSeconds')}
            min={0}
            max={3.4}
            precision={1}
            step={0.1}
            parser={parseSeconds}
            formatter={formatSeconds}
            value={repeatPulseSeconds}
            disabled={!!disabled}
            onChange={(value) => setRepeatPulseSeconds(value === null ? null : Number(value))}
            style={{ minWidth: 180 }}
          />
          <Typography.Text>{t('ui.testRepeatPulseSeconds')}</Typography.Text>
        </Space>
        <Typography.Text type="secondary">{t('ui.testRepeatPulseHelp')}</Typography.Text>
        <Space wrap>
          <InputNumber<number | string>
            aria-label={t('ui.testRepeatSeconds')}
            min={0}
            max={3600}
            precision={1}
            step={0.1}
            parser={parseSeconds}
            formatter={formatSeconds}
            value={repeatSeconds}
            disabled={repeatForever || !!disabled}
            onChange={(value) => setRepeatSeconds(value === null ? null : Number(value))}
          />
          <Typography.Text>{t('ui.testRepeatSeconds')}</Typography.Text>
          <Checkbox
            checked={repeatForever}
            onChange={(event) => setRepeatForever(event.target.checked)}
            disabled={!!disabled}
          >
            {t('ui.testRepeatForever')}
          </Checkbox>
          <Button
            disabled={!!disabled || repeatPulseInvalid || repeatTotalInvalid}
            onClick={() =>
              run({
                action: 'REPEAT',
                slot: selectedSlot,
                durationMs: Math.round(repeatPulseSeconds! * 1000),
                runForMs: repeatForever ? 0 : Math.round(repeatSeconds! * 1000),
              })
            }
          >
            {t('ui.testRepeat')}
          </Button>
        </Space>
        <Space wrap>
          <InputNumber<number | string>
            aria-label={t('ui.testPrimeSeconds')}
            min={0}
            max={60}
            precision={1}
            step={0.1}
            parser={parseSeconds}
            formatter={formatSeconds}
            value={primeSeconds}
            onChange={(value) => setPrimeSeconds(value === null ? 0 : Number(value))}
            disabled={!!disabled}
          />
          <Typography.Text>{t('ui.testPrimeSeconds')}</Typography.Text>
          <Button
            disabled={!!disabled || primeInvalid}
            onClick={() =>
              run({
                action: 'PRIME',
                slot: selectedSlot,
                durationMs: Math.round(primeSeconds * 1000),
              })
            }
          >
            {t('ui.testPrime')}
          </Button>
        </Space>
        <Popconfirm
          title={t('ui.testContinuous')}
          description={t('ui.testContinuousConfirm')}
          onConfirm={() => run({ action: 'CONTINUOUS', slot: selectedSlot })}
          okText={t('ui.confirm')}
          cancelText={t('ui.cancel')}
          disabled={!!disabled}
        >
          <Button danger disabled={!!disabled}>
            {t('ui.testContinuous')}
          </Button>
        </Popconfirm>
        <Statistic title={t('ui.testCounter')} value={device?.repeatCompleted ?? '—'} />
        <Tag color={device?.pumpRunning ? 'orange' : 'default'}>
          {!device
            ? t('ui.mqttUnknown')
            : device.pumpRunning
              ? t('ui.testLoadOn')
              : t('ui.testLoadOff')}
        </Tag>
        {device?.cycleState === 'WAITING' && (
          <Alert type="info" message={t('ui.testWaitingButton', { slot: device.cycleSlot })} />
        )}
        {device?.cycleState === 'RUNNING' && (
          <Alert type="info" message={t('ui.testButtonRunning', { slot: device.cycleSlot })} />
        )}
        {device?.cycleState === 'FINISHED' && (
          <Alert type="info" message={t('ui.testButtonFinished')} />
        )}
        {device?.doorOpen && <Alert type="info" message={t('ui.testDoorOpenHint')} />}
        {device?.driverHealthy === false && (
          <Alert
            type="error"
            message={`${t('ui.mqttDriver')}: ${device.faultCode ?? 'ACTUATOR_FAULT'}`}
          />
        )}
        <Descriptions column={2} size="small">
          <Descriptions.Item label={t('ui.testSlot')}>{device?.slot ?? '—'}</Descriptions.Item>
          <Descriptions.Item label={t('ui.testRemainingSeconds')}>
            {device?.continuousRunning && device.targetMs === 0
              ? t('ui.testUntilStop')
              : device
                ? device.remainingMs / 1000
                : '—'}
          </Descriptions.Item>
        </Descriptions>
        <Typography.Text type="secondary">
          {t('ui.testDeviceAt', { at: formatDateTime(session?.lastDeviceAt) })}
        </Typography.Text>
      </Space>
      <Divider />
      <Table
        rowKey="id"
        size="small"
        dataSource={session?.commands ?? []}
        pagination={{ pageSize: 5, showSizeChanger: false }}
        columns={[
          {
            title: t('ui.telemetryAt'),
            dataIndex: 'createdAt',
            render: (at: string) => formatDateTime(at),
          },
          { title: t('ui.actions'), dataIndex: 'action' },
          {
            title: t('ui.pricingStatus'),
            dataIndex: 'status',
            render: (status: DeviceTestSession['commands'][number]['status']) => (
              <Tag
                color={
                  status === 'ACCEPTED'
                    ? 'green'
                    : status === 'REJECTED' || status === 'FAILED'
                      ? 'red'
                      : 'default'
                }
              >
                {t(COMMAND[status])}
              </Tag>
            ),
          },
        ]}
      />
    </Drawer>
  );
}
