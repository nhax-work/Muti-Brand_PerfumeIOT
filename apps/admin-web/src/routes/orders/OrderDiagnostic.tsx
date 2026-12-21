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
  const absent = command.error instanceof ApiRequestError && command.error.code === 'NOT_FOUND';
  return diagnoseOrder(
    {
      order,
      statusHistory: history.data ?? [],
      dispenseCommands: command.data ? [command.data] : [],
    },
    network.data,
    !!network.error || !!history.error || (!!command.error && !absent),
    absent,
  );
}

export function OrderStatus({ order, color }: { order: Order; color?: string | undefined }) {
  const { t } = useI18n();
  const diagnosis = useOrderDiagnostic(order);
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
        <Typography.Text type="secondary" className="two-line-sub">
          <WarningOutlined /> {t(diagnosis.network)}
        </Typography.Text>
      )}
    </span>
  );
}

function DiagnosticAlert({ order, diagnosis }: { order: Order; diagnosis: OrderDiagnosis }) {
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
  const diagnosis = useOrderDiagnostic(order);
  return needsOrderDiagnosis(order) ? (
    <DiagnosticAlert order={order} diagnosis={diagnosis} />
  ) : null;
}

export function TraceDiagnosticAlert({ trace }: { trace: OrderTrace }) {
  const network = useOrderTraceNetwork(trace);
  const diagnosis = diagnoseOrder(
    trace,
    network.data,
    !!network.error,
    trace.dispenseCommands.length === 0,
  );
  return needsOrderDiagnosis(trace.order) ? (
    <DiagnosticAlert order={trace.order} diagnosis={diagnosis} />
  ) : null;
}
