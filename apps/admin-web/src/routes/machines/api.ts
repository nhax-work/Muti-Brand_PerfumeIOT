import type {
  components,
  MachineConnectionStatus,
  MachineOperatingMode,
} from '@scentstation/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/shared/api';
import { useReauth } from '@/shared/auth';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';

const MACHINE_STATUS_POLL_MS = SPEC_CONSTRAINTS.MACHINE_STATUS_POLL_SEC * 1000;

export type Machine = components['schemas']['Machine'];
export type MachineUpdate = components['schemas']['MachineUpdate'];
export type MachineSlot = components['schemas']['MachineSlot'];
export type Location = components['schemas']['Location'];
export type SlotRental = components['schemas']['SlotRental'];
export type Brand = components['schemas']['Brand'];
export type Product = components['schemas']['Product'];
export type SensorReading = components['schemas']['SensorReading'];
export type DeviceEvent = components['schemas']['DeviceEvent'];
export type MachineMqttMonitor = components['schemas']['MachineMqttMonitor'];
export type DeviceTestSession = components['schemas']['DeviceTestSession'];
export type DeviceTestAction = components['schemas']['DeviceTestAction'];
export type DeviceTestOpen = components['schemas']['DeviceTestOpen'];

export function useDeviceTestSession(machineId: string | null, open: boolean) {
  return useQuery({
    queryKey: ['device-test-session', machineId],
    enabled: !!machineId && open,
    refetchInterval: open ? 2000 : false,
    queryFn: () =>
      unwrap(api.GET('/machines/{id}/test-session', { params: { path: { id: machineId! } } })),
  });
}
export function useOpenDeviceTest(machineId: string) {
  const reauth = useReauth();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: DeviceTestOpen) =>
      unwrap(
        api.POST('/machines/{id}/test-session', {
          params: { path: { id: machineId }, header: { 'X-Reauth-Token': await reauth() } },
          body,
        }),
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['device-test-session', machineId] });
      void client.invalidateQueries({ queryKey: ['machine', machineId] });
      void client.invalidateQueries({ queryKey: ['machines'] });
    },
  });
}
export function useDeviceTestAction(machineId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, ...body }: DeviceTestAction & { sessionId: string }) =>
      unwrap(
        api.POST('/machines/{id}/test-session/{sessionId}/commands', {
          params: { path: { id: machineId, sessionId } },
          body,
        }),
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['device-test-session', machineId] });
    },
  });
}
export function useRenewDeviceTest(machineId: string) {
  return useMutation({
    mutationFn: (sessionId: string) =>
      unwrap(
        api.POST('/machines/{id}/test-session/{sessionId}/keepalive', {
          params: { path: { id: machineId, sessionId } },
        }),
      ),
  });
}
export function useStopDeviceTest(machineId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) =>
      unwrap(
        api.POST('/machines/{id}/test-session/{sessionId}/stop', {
          params: { path: { id: machineId, sessionId } },
        }),
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['device-test-session', machineId] });
      void client.invalidateQueries({ queryKey: ['machine', machineId] });
      void client.invalidateQueries({ queryKey: ['machines'] });
    },
  });
}

export function useMqttMonitor(machineId: string, live = true) {
  return useQuery({
    queryKey: ['mqtt-monitor', machineId],
    refetchInterval: live ? MACHINE_STATUS_POLL_MS : false,
    refetchIntervalInBackground: false,
    queryFn: () =>
      unwrap(api.GET('/machines/{id}/mqtt-monitor', { params: { path: { id: machineId } } })),
  });
}

export type SlotReconciliation = components['schemas']['SlotReconciliation'];

/** FR-IOT-16: đối chiếu chai hệ thống ghi với công tắc bình, làm mới theo nhịp telemetry. */
export function useSlotReconciliation(machineId: string) {
  return useQuery({
    queryKey: ['slot-reconciliation', machineId],
    refetchInterval: 15000,
    refetchIntervalInBackground: false,
    queryFn: () =>
      unwrap(
        api.GET('/machines/{id}/slot-reconciliation', { params: { path: { id: machineId } } }),
      ),
  });
}

/**
 * FR-MCH-21, FR-MCH-23: nhập lại mã tem của chai đang lắp để mở khóa slot bị rút bình,
 * kèm ảnh tem chụp tại máy và ghi chú (ADR-0062 mục 1, ADR-0066 mục 4).
 */
export function useConfirmSlotBottle(machineId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      slotId,
      sealCode,
      photo,
      note,
    }: {
      slotId: string;
      sealCode: string;
      photo: File;
      note?: string;
    }) => {
      const form = new FormData();
      form.append('sealCode', sealCode);
      if (note) form.append('note', note);
      form.append('photo', photo);
      return unwrap(
        api.POST('/slots/{id}/bottle-check', {
          params: { path: { id: slotId } },
          body: form as unknown as { sealCode: string; photo: string },
        }),
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['slot-reconciliation', machineId] });
      void queryClient.invalidateQueries({ queryKey: ['machine-slots'] });
      void queryClient.invalidateQueries({ queryKey: ['bottle-events'] });
    },
  });
}

/** FR-MCH-22: Super Admin gán nhân viên vận hành và nhân viên kho phụ trách máy (ADR-0066 mục 1). */
export function useSetMachineStaff() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      operationsStaffId,
      inventoryStaffId,
    }: {
      id: string;
      operationsStaffId: string | null;
      inventoryStaffId: string | null;
    }) =>
      unwrap(
        api.PUT('/machines/{id}/staff', {
          params: { path: { id } },
          body: { operationsStaffId, inventoryStaffId },
        }),
      ),
    onSuccess: (_, { id }) => {
      void queryClient.invalidateQueries({ queryKey: ['machine', id] });
      void queryClient.invalidateQueries({ queryKey: ['machines'] });
    },
  });
}

export function useDoorAccess(machineId: string) {
  return useQuery({
    queryKey: ['door-access', machineId],
    refetchInterval: 5000,
    queryFn: () =>
      unwrap(api.GET('/machines/{id}/door-access', { params: { path: { id: machineId } } })),
  });
}

export function useSetDoorAccess(machineId: string) {
  const reauth = useReauth();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (seconds: number) => {
      const token = await reauth();
      return unwrap(
        api.POST('/machines/{id}/door-access', {
          params: {
            path: { id: machineId },
            header: { 'X-Reauth-Token': token },
          },
          body: { seconds },
        }),
      );
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['door-access', machineId] });
    },
  });
}

export interface MachineFilterParams {
  readonly page?: number;
  readonly pageSize?: number;
  readonly locationId?: string;
  readonly status?: MachineConnectionStatus;
  readonly operatingMode?: MachineOperatingMode;
}

/** Danh sách máy có phân trang và bộ lọc (FR-MCH-08..10). */
export function useMachines(params: MachineFilterParams = {}) {
  const { page = 1, pageSize = 20, locationId, status, operatingMode } = params;
  return useQuery({
    queryKey: ['machines', { page, pageSize, locationId, status, operatingMode }],
    queryFn: async () => {
      const res = await unwrap(
        api.GET('/machines', {
          params: {
            query: {
              page,
              pageSize,
              locationId: locationId || undefined,
              status: status || undefined,
              operatingMode: operatingMode || undefined,
            },
          },
        }),
      );
      return res as unknown as {
        items: Machine[];
        meta: { page: number; pageSize: number; total: number };
      };
    },
    refetchInterval: MACHINE_STATUS_POLL_MS,
  });
}

/** Danh sách địa điểm phục vụ hiển thị tên và bộ lọc (FR-MCH-03). */
export function useLocations() {
  return useQuery({
    queryKey: ['locations'],
    queryFn: async () => {
      const fetchPage = (page: number) =>
        unwrap(api.GET('/locations', { params: { query: { page, pageSize: 100 } } }));
      const first = await fetchPage(1);
      const items = [...first.items];
      for (let page = 2; items.length < first.meta.total; page++) {
        const next = await fetchPage(page);
        if (!next.items.length) break;
        items.push(...next.items);
      }
      return { ...first, items };
    },
    staleTime: 5 * 60 * 1000,
  });
}

/** Đổi địa điểm/tên trên cùng máy; serial và cấu hình ESP giữ nguyên. */
export function useUpdateMachine() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: MachineUpdate }) =>
      unwrap(api.PUT('/machines/{id}', { params: { path: { id } }, body })),
    onSuccess: (_, { id }) => {
      void client.invalidateQueries({ queryKey: ['machine', id] });
      void client.invalidateQueries({ queryKey: ['machines'] });
      void client.invalidateQueries({ queryKey: ['machine-map'] });
    },
  });
}

/** Chi tiết một máy (FR-MCH-08..10). */
export function useMachine(id: string | undefined) {
  return useQuery({
    queryKey: ['machine', id],
    queryFn: async () => {
      const res = await unwrap(
        api.GET('/machines/{id}', {
          params: { path: { id: id! } },
        }),
      );
      return res as Machine;
    },
    enabled: Boolean(id),
    refetchInterval: MACHINE_STATUS_POLL_MS,
  });
}

/** Danh sách slot của máy (FR-MCH-15..17). */
export function useMachineSlots(machineId: string | undefined) {
  return useQuery({
    queryKey: ['machine-slots', machineId],
    queryFn: () =>
      unwrap(
        api.GET('/machines/{id}/slots', {
          params: { path: { id: machineId! } },
        }),
      ),
    enabled: Boolean(machineId),
  });
}

/** Hợp đồng thuê trên các slot của máy (FR-SLT-15). */
export function useMachineRentals(machineId: string | undefined) {
  return useQuery({
    queryKey: ['slot-rentals', machineId],
    queryFn: async () => {
      try {
        return await unwrap(
          api.GET('/slot-rentals', {
            params: {
              query: {
                machineId: machineId!,
                page: 1,
                pageSize: 50,
              },
            },
          }),
        );
      } catch {
        // Fallback an toàn nếu backend chưa triển khai module SLT
        return { items: [] as SlotRental[], meta: { page: 1, pageSize: 50, total: 0 } };
      }
    },
    enabled: Boolean(machineId),
  });
}

/**
 * Danh sách thương hiệu để tra cứu tên thương hiệu đang thuê slot (FR-BND-07). Chỉ nhân sự nền tảng
 * đọc được; màn hình dùng chung với Brand Admin truyền `enabled = false` cho họ.
 */
export function useBrands(enabled = true) {
  return useQuery({
    queryKey: ['brands'],
    enabled,
    queryFn: async () => {
      try {
        return await unwrap(
          api.GET('/brands', {
            params: { query: { page: 1, pageSize: 100 } },
          }),
        );
      } catch {
        return { items: [] as Brand[], meta: { page: 1, pageSize: 100, total: 0 } };
      }
    },
    staleTime: 5 * 60 * 1000,
  });
}

/** Danh sách sản phẩm nước hoa để tra cứu tên loại nước hoa đang lắp (FR-PRD-03). */
export function useProducts() {
  return useQuery({
    queryKey: ['products'],
    queryFn: async () => {
      try {
        return await unwrap(
          api.GET('/products', {
            params: { query: { page: 1, pageSize: 100 } },
          }),
        );
      } catch {
        return { items: [] as Product[], meta: { page: 1, pageSize: 100, total: 0 } };
      }
    },
    staleTime: 5 * 60 * 1000,
  });
}

/** Nhãn camera an ninh của máy (FR-MCH-20, ADR-0032) — Super Admin. */
export function useSetCameraLabel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, cameraLabel }: { id: string; cameraLabel: string | null }) =>
      unwrap(
        api.PUT('/machines/{id}/camera-label', {
          params: { path: { id } },
          body: { cameraLabel },
        }),
      ),
    onSuccess: (_, { id }) => {
      void queryClient.invalidateQueries({ queryKey: ['machine', id] });
    },
  });
}

/** Cấu hình nhân viên bảo trì định kỳ cố định & lịch bảo trì theo máy. */
export function useSetPeriodicMaintenance() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      intervalDays,
      nextDueAt,
    }: {
      id: string;
      intervalDays: number;
      nextDueAt?: string | null;
    }) =>
      unwrap(
        api.PUT('/machines/{id}/periodic-maintenance', {
          params: { path: { id } },
          body: { intervalDays, nextDueAt },
        }),
      ),
    onSuccess: (_, { id }) => {
      void queryClient.invalidateQueries({ queryKey: ['machine', id] });
      void queryClient.invalidateQueries({ queryKey: ['machines'] });
    },
  });
}

/** Đổi chế độ hoạt động của máy — thao tác nhạy cảm yêu cầu xác thực lại (FR-MCH-11, FR-AUTH-09). */
export function useSetMachineMode() {
  const queryClient = useQueryClient();
  const requestReauth = useReauth();

  return useMutation({
    mutationFn: async ({
      id,
      operatingMode,
      reason,
      force,
    }: {
      id: string;
      operatingMode: components['schemas']['MachineModeUpdate']['operatingMode'];
      reason?: string;
      force?: boolean;
    }) => {
      const reauthToken = await requestReauth();
      return unwrap(
        api.PUT('/machines/{id}/mode', {
          params: {
            path: { id },
            header: { 'X-Reauth-Token': reauthToken },
          },
          body: { operatingMode, reason, force },
        }),
      );
    },
    onSuccess: (_, { id }) => {
      void queryClient.invalidateQueries({ queryKey: ['machine', id] });
      void queryClient.invalidateQueries({ queryKey: ['machines'] });
      // Chuyển bảo trì có thể tự tạo phiếu, rút yêu cầu có thể đóng phiếu (ADR-0050).
      void queryClient.invalidateQueries({ queryKey: ['maintenance-tickets'] });
    },
  });
}

/**
 * Lượt xịt chẩn đoán (FR-MNT-09) — cần xác thực lại. Máy chủ trả 202 khi đã ghi lệnh; kết quả từ
 * thiết bị về sau, xem ở màn Lệnh xịt.
 */
export function useDiagnosticDispense() {
  const requestReauth = useReauth();
  return useMutation({
    mutationFn: async (input: { machineId: string; slotId: string; note?: string }) => {
      const reauthToken = await requestReauth();
      return unwrap(
        api.POST('/machines/{id}/diagnostic-dispense', {
          params: { path: { id: input.machineId }, header: { 'X-Reauth-Token': reauthToken } },
          body: { slotId: input.slotId, ...(input.note ? { note: input.note } : {}) },
        }),
      );
    },
  });
}

export type DispenseCommand = components['schemas']['DispenseCommand'];
export const DIAGNOSTIC_TERMINAL_STATUSES = new Set([
  'SUCCEEDED',
  'FAILED',
  'REJECTED',
  'EXPIRED',
  'UNKNOWN',
]);

/** Poll the one command the operator submitted; never submit a replacement on timeout/error. */
export function useDiagnosticCommand(machineId: string, commandId: string | undefined) {
  return useQuery({
    queryKey: ['diagnostic-command', machineId, commandId],
    enabled: Boolean(machineId && commandId),
    queryFn: () =>
      unwrap(
        api.GET('/machines/{id}/diagnostic-dispense/{commandId}', {
          params: { path: { id: machineId, commandId: commandId! } },
        }),
      ),
    refetchInterval: (query) =>
      query.state.data && DIAGNOSTIC_TERMINAL_STATUSES.has(query.state.data.status) ? false : 2000,
  });
}

/** Thủ công nhắc Brand Admin gửi thêm nước hoa về kho cho một slot. */
export function useNotifySlotRestock() {
  return useMutation({
    mutationFn: async (slotId: string) => {
      return unwrap(
        api.POST(
          '/slots/{id}/notify-restock' as never,
          {
            params: { path: { id: slotId } },
          } as never,
        ),
      );
    },
  });
}

/** Bật / tắt slot từ xa (FR-MCH-12). */
export function useSetSlotEnabled() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      enabled,
      reason,
    }: {
      id: string;
      enabled: boolean;
      reason?: string;
    }) => {
      return unwrap(
        api.PUT('/slots/{id}/enabled', {
          params: { path: { id } },
          body: { enabled, reason },
        }),
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['machine-slots'] });
      void queryClient.invalidateQueries({ queryKey: ['available-slots'] });
      void queryClient.invalidateQueries({ queryKey: ['machine-map'] });
    },
  });
}

/** Kết quả lưu cấu hình nhiều slot: slot nào lỗi thì giữ lại lỗi để báo và cho lưu lại. */
export interface SlotConfigResult {
  readonly savedIds: readonly string[];
  readonly failures: readonly { readonly id: string; readonly error: unknown }[];
}

/**
 * Cấu hình thời gian bơm, liều lượng và ngưỡng cảnh báo cho một hoặc nhiều slot — thao tác nhạy cảm (FR-MCH-06,
 * FR-AUTH-09). Nhập mật khẩu một lần, dùng chung token cho cả lượt; lưu lần lượt từng slot vì mỗi lần
 * lưu đều tăng phiên bản cấu hình của cùng một máy.
 */
export function useUpdateSlotConfig() {
  const queryClient = useQueryClient();
  const requestReauth = useReauth();

  return useMutation({
    mutationFn: async ({
      ids,
      calibratedDosageMl,
      actuatorRunMs,
      lowStockThresholdMl,
    }: {
      ids: readonly string[];
      calibratedDosageMl: number;
      /** `null`: dùng thời gian mặc định trên bo (ADR-0045). */
      actuatorRunMs: number | null;
      lowStockThresholdMl: number;
    }): Promise<SlotConfigResult> => {
      const reauthToken = await requestReauth();
      const savedIds: string[] = [];
      const failures: { id: string; error: unknown }[] = [];
      for (const id of ids) {
        try {
          await unwrap(
            api.PUT('/slots/{id}/config', {
              params: { path: { id }, header: { 'X-Reauth-Token': reauthToken } },
              body: { calibratedDosageMl, actuatorRunMs, lowStockThresholdMl },
            }),
          );
          savedIds.push(id);
        } catch (error) {
          failures.push({ id, error });
        }
      }
      return { savedIds, failures };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['machine-slots'] });
    },
  });
}

// ---------------------------------------------------------------------------------------
// Đăng ký máy, khóa MQTT, lịch sử trạng thái (FR-MCH-01, 02, 13)
// ---------------------------------------------------------------------------------------

export type MachineCreate = components['schemas']['MachineCreate'];
export type DeviceCredential = components['schemas']['DeviceCredential'];
export type MachineStatusHistoryEntry = components['schemas']['MachineStatusHistoryEntry'];

/** FR-MCH-01, 04, 05: số sê-ri duy nhất, địa điểm, số slot. Máy mới chưa có khóa MQTT. */
export function useRegisterMachine() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: MachineCreate) => unwrap(api.POST('/machines', { body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['machines'] }),
  });
}

/**
 * Metadata khóa MQTT hiện tại (FR-MCH-02) — không bao giờ có bí mật gốc. Máy chưa từng được cấp
 * khóa trả 404: hiển thị "chưa cấp", không coi là lỗi, nên không thử lại.
 */
export function useMachineCredential(machineId: string | undefined) {
  return useQuery({
    queryKey: ['machine-credential', machineId],
    queryFn: () =>
      unwrap(api.GET('/machines/{id}/credentials', { params: { path: { id: machineId! } } })),
    enabled: Boolean(machineId),
    retry: false,
  });
}

/**
 * Cấp khóa mới và thu hồi khóa cũ (FR-MCH-02, NFR-SEC-07) — cần xác thực lại. Bí mật gốc chỉ có
 * trong phản hồi này; người gọi hiển thị một lần rồi bỏ.
 */
export function useIssueCredential() {
  const queryClient = useQueryClient();
  const requestReauth = useReauth();
  return useMutation({
    mutationFn: async (machineId: string) => {
      const reauthToken = await requestReauth();
      return unwrap(
        api.POST('/machines/{id}/credentials', {
          params: { path: { id: machineId }, header: { 'X-Reauth-Token': reauthToken } },
        }),
      );
    },
    onSuccess: (_, machineId) =>
      void queryClient.invalidateQueries({ queryKey: ['machine-credential', machineId] }),
  });
}

/** Thu hồi khóa: broker từ chối thiết bị ngay sau đó (FR-AUTH-11, FR-IOT-08) — cần xác thực lại. */
export function useRevokeCredential() {
  const queryClient = useQueryClient();
  const requestReauth = useReauth();
  return useMutation({
    mutationFn: async (machineId: string) => {
      const reauthToken = await requestReauth();
      return unwrap(
        api.POST('/machines/{id}/credentials/revoke', {
          params: { path: { id: machineId }, header: { 'X-Reauth-Token': reauthToken } },
        }),
      );
    },
    onSuccess: (_, machineId) =>
      void queryClient.invalidateQueries({ queryKey: ['machine-credential', machineId] }),
  });
}

/** FR-MCH-13: mỗi lần đổi kết nối hoặc chế độ một hàng, mới nhất trước. */
export function useMachineStatusHistory(machineId: string | undefined, page: number) {
  return useQuery({
    queryKey: ['machine-status-history', machineId, page],
    queryFn: () =>
      unwrap(
        api.GET('/machines/{id}/status-history', {
          params: { path: { id: machineId! }, query: { page, pageSize: 10 } },
        }),
      ),
    enabled: Boolean(machineId),
  });
}

/** FR-IOT-04: số đo cảm biến của máy, mới nhất trước. */
export function useMachineWifi(machineId: string) {
  return useQuery({
    queryKey: ['machine-wifi', machineId],
    queryFn: () =>
      unwrap(
        api.GET('/machines/{id}/sensor-readings', {
          params: {
            path: { id: machineId },
            query: { readingType: 'WIFI_STATUS', page: 1, pageSize: 1 },
          },
        }),
      ),
    refetchInterval: MACHINE_STATUS_POLL_MS,
  });
}

/** FR-IOT-04: số đo cảm biến của máy, mới nhất trước. */
export function useSensorReadings(
  machineId: string | undefined,
  params: { page: number; slotId?: string; readingType?: string },
) {
  return useQuery({
    queryKey: ['machine-sensor-readings', machineId, params],
    queryFn: () =>
      unwrap(
        api.GET('/machines/{id}/sensor-readings', {
          params: { path: { id: machineId! }, query: { ...params, pageSize: 20 } },
        }),
      ),
    enabled: Boolean(machineId),
  });
}

/** FR-IOT-05: sự kiện thiết bị (khởi động, kết nối lại, lỗi…), mới nhất trước. */
export function useDeviceEvents(machineId: string | undefined, page: number, live = true) {
  return useQuery({
    queryKey: ['machine-device-events', machineId, page],
    queryFn: () =>
      unwrap(
        api.GET('/machines/{id}/device-events', {
          params: { path: { id: machineId! }, query: { page, pageSize: 20 } },
        }),
      ),
    enabled: Boolean(machineId),
    refetchInterval: live ? MACHINE_STATUS_POLL_MS : false,
  });
}

/** FR-IOT-06: đẩy lại cấu hình xuống thiết bị — đổi cấu hình máy nên cần xác thực lại. */
export function usePushMachineConfig() {
  const queryClient = useQueryClient();
  const requestReauth = useReauth();
  return useMutation({
    mutationFn: async (machineId: string) => {
      const reauthToken = await requestReauth();
      return unwrap(
        api.POST('/machines/{id}/config/push', {
          params: { path: { id: machineId }, header: { 'X-Reauth-Token': reauthToken } },
        }),
      );
    },
    onSuccess: (machine) => {
      queryClient.setQueryData(['machine', machine.id], machine);
    },
  });
}
