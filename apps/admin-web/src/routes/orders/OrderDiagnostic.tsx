import { WarningOutlined } from '@ant-design/icons';
import { Alert, Tag, Typography } from 'antd';
import { ApiRequestError } from '@/shared/api';
import { codeLabel } from '@/shared/codes';
import { useI18n } from '@/shared/i18n';
import { ORDER_STATUS_LABEL } from '@/shared/order-status';
import {
  type Order,
  type OrderTrace,
  useOrderDispenseCommand,
  useOrderHistory,
  useOrderTraceNetwork,
} from './api';
import { diagnoseOrder, needsOrderDiagnosis, type OrderDiagnosis } from './order-diagnosis';

function useOrderDiagnostic(order: Order) {
  const needed = needsOrderDiagnosis(order);
  const history = useOrderHistory(needed ? order.id : undefined);
  const command = useOrderDispenseCommand(needed ? order.id : undefined);
  const context = needed && history.data ? { order, statusHistory: history.data } : undefined;
  const network = useOrderTraceNetwork(context);
  const absent =
    command.data === undefined &&
    command.error instanceof ApiRequestError &&
    command.error.code === 'NOT_FOUND';
  const unavailable =
    (!network.data && !!network.error) ||
    (!history.data && !!history.error) ||
    (!command.data && !!command.error && !absent);
  const refreshFailed = Boolean(
    (network.data && network.error) ||
    (history.data && history.error) ||
    (command.data && command.error),
  );
  return {
    refreshFailed,
    diagnosis: diagnoseOrder(
      {
        order,
        statusHistory: history.data ?? [],
        dispenseCommands: command.data ? [command.data] : [],
      },
      network.data,
      unavailable,
      absent,
    ),
  };
}

export function OrderStatus({ order, color }: { order: Order; color?: string | undefined }) {
  const { t } = useI18n();
  const { diagnosis, refreshFailed } = useOrderDiagnostic(order);
  const needed = needsOrderDiagnosis(order);
  const showDiagnosis = needed && diagnosis.title !== 'ui.orderBackendOutcome';
  return (
    <span className="status-reason">
      <Tag
        color={
          showDiagnosis
            ? diagnosis.confirmed
              ? diagnosis.title === 'ui.orderResultConfirmed'
                ? 'green'
                : 'red'
              : 'orange'
            : color
        }
      >
        {t(showDiagnosis ? diagnosis.title : ORDER_STATUS_LABEL[order.status])}
      </Tag>
      {needed && (
        <Typography.Text
          type="secondary"
          className="two-line-sub"
          title={refreshFailed ? t('ui.orderRefreshFailed') : undefined}
        >
          <WarningOutlined /> {t(diagnosis.network)}
        </Typography.Text>
      )}
    </span>
  );
}

function DiagnosticAlert({
  order,
  diagnosis,
  refreshFailed,
}: {
  order: Order;
  diagnosis: OrderDiagnosis;
  refreshFailed: boolean;
}) {
  const { t } = useI18n();
  return (
    <Alert
      type="warning"
      showIcon
      style={{ marginTop: 14 }}
      title={t(diagnosis.title)}
      description={
        <>
          <div>{t(diagnosis.network)}</div>
          {refreshFailed && (
            <Typography.Text type="warning">{t('ui.orderRefreshFailed')}</Typography.Text>
          )}
          <div>{t('ui.orderRecordedStatus', { status: t(ORDER_STATUS_LABEL[order.status]) })}</div>
          {order.failureCode && (
            <div>
              {t('ui.orderRecordedCode', {
                code: diagnosis.confirmed
                  ? codeLabel(t, 'orderCode', order.failureCode)
                  : order.failureCode,
              })}
            </div>
          )}
        </>
      }
    />
  );
}

export function OrderDiagnosticAlert({ order }: { order: Order }) {
  const { diagnosis, refreshFailed } = useOrderDiagnostic(order);
  return needsOrderDiagnosis(order) ? (
    <DiagnosticAlert order={order} diagnosis={diagnosis} refreshFailed={refreshFailed} />
  ) : null;
}

export function TraceDiagnosticAlert({ trace }: { trace: OrderTrace }) {
  const network = useOrderTraceNetwork(trace);
  const diagnosis = diagnoseOrder(
    trace,
    network.data,
    !network.data && !!network.error,
    trace.dispenseCommands.length === 0,
  );
  return needsOrderDiagnosis(trace.order) ? (
    <DiagnosticAlert
      order={trace.order}
      diagnosis={diagnosis}
      refreshFailed={Boolean(network.data && network.error)}
    />
  ) : null;
}
