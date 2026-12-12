import type { MachineConnectionStatus, MachineOperatingMode } from '@scentstation/contracts';

/**
 * Màu `Tag` theo nghĩa của trạng thái (docs/QUY_TAC_GIAO_DIEN.md mục 2.4): cùng một nghĩa thì cùng
 * một màu ở mọi màn. Màn hình lấy màu ở đây, không tự khai báo bảng màu riêng.
 */
export const MACHINE_CONNECTION_COLOR: Record<MachineConnectionStatus, string> = {
  ONLINE: 'green',
  UNSTABLE: 'gold',
  OFFLINE: 'default',
};

export const MACHINE_MODE_COLOR: Record<MachineOperatingMode, string> = {
  TEST: 'purple',
  NORMAL: 'blue',
  DRAINING: 'gold',
  MAINTENANCE: 'orange',
  DISABLED: 'red',
};
