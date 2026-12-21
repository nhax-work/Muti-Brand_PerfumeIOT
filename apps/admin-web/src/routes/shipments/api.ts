import type { components } from '@scentstation/contracts';
import {
  type QueryClient,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api, unwrap } from '@/shared/api';
import { useReauth } from '@/shared/auth';

export type ShipmentDeclaration = components['schemas']['ShipmentDeclaration'];
export type ShipmentStatus = components['schemas']['ShipmentDeclarationStatus'];
export type ShipmentPhoto = components['schemas']['ShipmentPhoto'];
export type ShipmentPhotoKind = components['schemas']['ShipmentPhotoKind'];
export type ShipmentEvidence = components['schemas']['ShipmentDiscrepancyEvidence'];
export type EmptyBottleIssue = components['schemas']['EmptyBottleIssue'];
export type EmptyBottleIssueStatus = components['schemas']['EmptyBottleIssueStatus'];

export const EMPTY_ISSUE_STATUS_COLOR: Record<EmptyBottleIssueStatus, string> = {
  REQUESTED: 'gold',
  ISSUED: 'blue',
  RECEIVED: 'green',
  DISCREPANCY: 'orange',
  CANCELLED: 'default',
};

export function useEmptyBottleIssues() {
  return useQuery({
    queryKey: ['empty-bottle-issues'],
    queryFn: () =>
      unwrap(
        api.GET('/empty-bottle-issues', {
          params: { query: { page: 1, pageSize: LIST_PAGE_SIZE } },
        }),
      ),
  });
}

export function useCreateEmptyBottleIssue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: components['schemas']['EmptyBottleIssueCreate']) =>
      unwrap(api.POST('/empty-bottle-issues', { body })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['empty-bottle-issues'] }),
  });
}

export function usePrepareEmptyBottleBoxSeal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.POST('/empty-bottle-issues/{id}/prepare-box-seal', {
          params: { path: { id } },
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['empty-bottle-issues'] }),
  });
}

export function useIssueEmptyBottles() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: { id: string } & components['schemas']['EmptyBottleIssueConfirm']) =>
      unwrap(
        api.POST('/empty-bottle-issues/{id}/issue', {
          params: { path: { id } },
          body,
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['empty-bottle-issues'] }),
  });
}

export function useAddEmptyBottlePackingPhoto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => {
      const form = new FormData();
      form.append('file', file);
      return unwrap(
        api.POST('/empty-bottle-issues/{id}/packing-photos', {
          params: { path: { id } },
          body: form as unknown as { file: string },
        }),
      );
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['empty-bottle-issues'] }),
  });
}

export function useAddEmptyBottleUnboxingEvidence() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => {
      const form = new FormData();
      form.append('file', file);
      return unwrap(
        api.POST('/empty-bottle-issues/{id}/unboxing-evidence', {
          params: { path: { id } },
          body: form as unknown as { file: string },
        }),
      );
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['empty-bottle-issues'] }),
  });
}

export function useDeleteEmptyBottleUnboxingEvidence() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, evidenceId }: { id: string; evidenceId: string }) =>
      unwrap(
        api.DELETE('/empty-bottle-issues/{id}/unboxing-evidence/{evidenceId}', {
          params: { path: { id, evidenceId } },
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['empty-bottle-issues'] }),
  });
}

export function useConfirmEmptyBottleReceipt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: { id: string } & components['schemas']['EmptyBottleIssueReceipt']) =>
      unwrap(
        api.POST('/empty-bottle-issues/{id}/confirm-receipt', {
          params: { path: { id } },
          body,
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['empty-bottle-issues'] }),
  });
}

export function useCancelEmptyBottleIssue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.POST('/empty-bottle-issues/{id}/cancel', {
          params: { path: { id } },
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['empty-bottle-issues'] }),
  });
}

export function useAddShipmentEvidence() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => {
      const body = new FormData();
      body.append('file', file);
      return unwrap(
        api.POST('/shipment-declarations/{id}/discrepancy-evidence', {
          params: { path: { id } },
          body: body as unknown as { file: string },
        }),
      );
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['shipments'] }),
  });
}

export function useDeleteShipmentEvidence() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, evidenceId }: { id: string; evidenceId: string }) =>
      unwrap(
        api.DELETE('/shipment-declarations/{id}/discrepancy-evidence/{evidenceId}', {
          params: { path: { id, evidenceId } },
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['shipments'] }),
  });
}
export type InventoryBatch = components['schemas']['InventoryBatch'];
export type InventoryBatchCreate = components['schemas']['InventoryBatchCreate'];
export type AuthenticityStatus = components['schemas']['BatchAuthenticityStatus'];
export type Bottle = components['schemas']['Bottle'];
export type BottleStatus = components['schemas']['BottleStatus'];
export type BottleCreate = components['schemas']['BottleCreate'];
export type InventoryAdjustment = components['schemas']['InventoryAdjustment'];
export type InventoryAdjustmentCreate = components['schemas']['InventoryAdjustmentCreate'];
export type AuditLogEntry = components['schemas']['AuditLogEntry'];
export type RefillSession = components['schemas']['RefillSession'];
export type RefillWorkItem = components['schemas']['RefillWorkItem'];
export type RefillStatus = components['schemas']['RefillStatus'];
export type Brand = components['schemas']['Brand'];
export type Product = components['schemas']['Product'];
export type Machine = components['schemas']['Machine'];
export type MachineSlot = components['schemas']['MachineSlot'];
export type BottleKind = components['schemas']['BottleKind'];
export type DecantSession = components['schemas']['DecantSession'];
export type DecantSessionCreate = components['schemas']['DecantSessionCreate'];
export type DecantSealLabel = components['schemas']['DecantSealLabel'];

/** Màu trạng thái chai theo bảng màu chuẩn (QUY_TAC_GIAO_DIEN §2.4). */
export const BOTTLE_STATUS_COLOR: Record<BottleStatus, string> = {
  IN_STOCK: 'blue',
  INSTALLED: 'green',
  LOW: 'gold',
  EMPTY: 'orange',
  DAMAGED: 'red',
  EXPIRED: 'red',
  LIQUIDATED: 'purple',
  RETURNED_TO_BRAND: 'default',
  DECANTED: 'cyan',
};

/** Trang đầu đủ lớn cho bảng có phân trang phía client. */
const LIST_PAGE_SIZE = 200;

/**
 * Làm mới mọi màn đọc tồn kho chai: danh sách chai (kể cả ô chọn chai khi đóng phiếu nạp), việc cần
 * nạp (lý do "kho chưa có chai" / "chưa duyệt giấy tờ") và báo cáo tồn kho. Các tab trong trang kho
 * giữ nguyên khi chuyển tab nên không tự tải lại — mutation nào đổi kho chai phải gọi hàm này.
 */
function invalidateBottleStock(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: ['bottles'] });
  void queryClient.invalidateQueries({ queryKey: ['refill-worklist'] });
  void queryClient.invalidateQueries({ queryKey: ['inventory-report'] });
}

/** FR-INV-27: Brand Admin thấy khai báo của mình, nhân sự kho thấy tất cả. */
export function useShipmentDeclarations() {
  return useQuery({
    queryKey: ['shipments'],
    queryFn: () =>
      unwrap(
        api.GET('/shipment-declarations', {
          params: { query: { page: 1, pageSize: LIST_PAGE_SIZE } },
        }),
      ),
  });
}

/** FR-INV-22 */
export function useCreateShipmentDeclaration() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: components['schemas']['ShipmentDeclarationCreate']) =>
      unwrap(api.POST('/shipment-declarations', { body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['shipments'] }),
  });
}

/**
 * Thêm ảnh lô hàng / kiện hàng cho khai báo (FR-INV-22, ADR-0024). Gửi FormData nguyên trạng —
 * openapi-fetch để trình duyệt tự đặt Content-Type kèm boundary.
 */
export function useAddShipmentPhoto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, kind, file }: { id: string; kind: ShipmentPhotoKind; file: File }) => {
      const form = new FormData();
      form.append('file', file);
      return unwrap(
        api.POST('/shipment-declarations/{id}/photos', {
          params: { path: { id }, query: { kind } },
          body: form as unknown as { file: string },
        }),
      );
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['shipments'] }),
  });
}

/** Xóa một ảnh khi khai báo còn DECLARED (ADR-0024). */
export function useDeleteShipmentPhoto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, photoId }: { id: string; photoId: string }) =>
      unwrap(
        api.DELETE('/shipment-declarations/{id}/photos/{photoId}', {
          params: { path: { id, photoId } },
        }),
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['shipments'] }),
  });
}

/**
 * FR-INV-24, 25, 26: tiếp nhận; nhận được chai thì máy chủ tạo lô và đăng ký từng chai ngay
 * (ADR-0025) — nên kho chai và việc cần nạp cũng phải tải lại.
 */
export function useReceiveShipment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & components['schemas']['ShipmentReceive']) =>
      unwrap(api.POST('/shipment-declarations/{id}/receive', { params: { path: { id } }, body })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['shipments'] });
      void queryClient.invalidateQueries({ queryKey: ['batches'] });
      invalidateBottleStock(queryClient);
    },
  });
}

/** Nhân sự kho từ chối khai báo gửi hàng kèm lý do bắt buộc. */
export function useRejectShipment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      unwrap(
        api.POST(
          '/shipment-declarations/{id}/reject' as never,
          {
            params: { path: { id } },
            body: { reason },
          } as never,
        ) as Promise<{
          data?: ShipmentDeclaration;
          error?: unknown;
          response: Response;
        }>,
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['shipments'] }),
  });
}

/** FR-INV-01, 34: lọc theo trạng thái giấy tờ để Super Admin xem hàng chờ duyệt. */
export function useInventoryBatches(authenticityStatus?: AuthenticityStatus) {
  return useQuery({
    queryKey: ['batches', { authenticityStatus }],
    queryFn: () =>
      unwrap(
        api.GET('/inventory-batches', {
          params: { query: { page: 1, pageSize: LIST_PAGE_SIZE, authenticityStatus } },
        }),
      ),
  });
}

/** FR-INV-33 */
export function useSubmitAuthenticity() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      batchId,
      ...body
    }: { batchId: string } & components['schemas']['AuthenticityDocumentSubmit']) =>
      unwrap(
        api.POST('/inventory-batches/{id}/authenticity-documents', {
          params: { path: { id: batchId } },
          body,
        }),
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['batches'] }),
  });
}

/** FR-INV-34 AC1 */
export function useApproveAuthenticity() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (batchId: string) =>
      unwrap(
        api.POST('/inventory-batches/{id}/approve-authenticity', {
          params: { path: { id: batchId } },
        }),
      ),
    // Duyệt giấy tờ làm chai của lô lắp được (FR-INV-35) — việc cần nạp đổi lý do.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['batches'] });
      invalidateBottleStock(queryClient);
    },
  });
}

/** FR-INV-34 AC2 */
export function useRejectAuthenticity() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ batchId, reason }: { batchId: string; reason: string }) =>
      unwrap(
        api.POST('/inventory-batches/{id}/reject-authenticity', {
          params: { path: { id: batchId } },
          body: { reason },
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['batches'] });
      invalidateBottleStock(queryClient);
    },
  });
}

/** FR-INV-13 */
export function useRefillSessions() {
  return useQuery({
    queryKey: ['refill-sessions'],
    queryFn: () =>
      unwrap(
        api.GET('/refill-sessions', { params: { query: { page: 1, pageSize: LIST_PAGE_SIZE } } }),
      ),
  });
}

/** ADR-0026: việc cần nạp — máy chủ tính, chỉ người có `inventory.manage` gọi được. */
export function useRefillWorklist(enabled: boolean) {
  return useQuery({
    queryKey: ['refill-worklist'],
    enabled,
    queryFn: () => unwrap(api.GET('/refill-worklist')),
  });
}

/** FR-INV-29: máy suy từ slot. */
export function useOpenRefillSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: components['schemas']['RefillSessionOpen']) =>
      unwrap(api.POST('/refill-sessions', { body })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['refill-sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['refill-worklist'] });
      void queryClient.invalidateQueries({ queryKey: ['machine-sales-stops'] });
      void queryClient.invalidateQueries({ queryKey: ['bottles'] });
    },
  });
}

/** FR-INV-31, 35 */
export function useCloseRefillSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      photos,
      ...payload
    }: { id: string; photos: File[] } & components['schemas']['RefillSessionClose']) => {
      const form = new FormData();
      form.append('payload', JSON.stringify(payload));
      for (const photo of photos) form.append('photos', photo);
      return unwrap(
        api.POST('/refill-sessions/{id}/close', {
          params: { path: { id } },
          body: form as unknown as { payload: string; photos: string[] },
        }),
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['refill-sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['refill-worklist'] });
      void queryClient.invalidateQueries({ queryKey: ['machine-sales-stops'] });
      void queryClient.invalidateQueries({ queryKey: ['bottles'] });
    },
  });
}

/** ADR-0028: hủy phiếu mở mà không lắp chai — máy bán lại ngay. */
export function useCancelRefillSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      unwrap(
        api.POST('/refill-sessions/{id}/cancel', { params: { path: { id } }, body: { reason } }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['refill-sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['refill-worklist'] });
      void queryClient.invalidateQueries({ queryKey: ['machine-sales-stops'] });
    },
  });
}

/**
 * Chai trong kho của đúng sản phẩm cần lắp — để chọn khi đóng phiếu nạp. Lọc ở máy chủ (ADR-0026):
 * mỗi lô tự sinh hàng trăm chai, lấy cả kho rồi lọc ở trình duyệt thì trang đầu có thể thiếu chai cần.
 */
export function useStockBottles(fragranceProductId: string | null | undefined) {
  return useQuery({
    queryKey: ['bottles', 'IN_STOCK', fragranceProductId],
    enabled: Boolean(fragranceProductId),
    queryFn: () =>
      unwrap(
        api.GET('/bottles', {
          params: {
            query: {
              page: 1,
              pageSize: LIST_PAGE_SIZE,
              status: 'IN_STOCK',
              fragranceProductId: fragranceProductId!,
              // ADR-0038 mục 5.4: chỉ chai nền tảng có tem lắp được vào máy.
              kind: 'PLATFORM',
            },
          },
        }),
      ),
  });
}

/** Chai còn trong kho (cả chai gốc lẫn chai nền tảng) của một sản phẩm — để cảnh báo gửi dư. */
export function useProductInStockBottles(fragranceProductId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['bottles', 'in-stock-product', fragranceProductId],
    enabled: enabled && Boolean(fragranceProductId),
    queryFn: () =>
      unwrap(
        api.GET('/bottles', {
          params: {
            query: {
              page: 1,
              pageSize: LIST_PAGE_SIZE,
              status: 'IN_STOCK',
              fragranceProductId: fragranceProductId!,
            },
          },
        }),
      ),
  });
}

/** Sản phẩm của thương hiệu — để chọn khi khai báo gửi hàng. */
export function useBrandProducts(enabled: boolean) {
  return useQuery({
    queryKey: ['products', 'shipment-select'],
    enabled,
    queryFn: () =>
      unwrap(api.GET('/products', { params: { query: { page: 1, pageSize: LIST_PAGE_SIZE } } })),
  });
}

/** Máy và slot — để chọn slot khi mở phiếu nạp. */
export function useMachinesForRefill(enabled: boolean) {
  return useQuery({
    queryKey: ['machines', 'refill-select'],
    enabled,
    queryFn: () =>
      unwrap(api.GET('/machines', { params: { query: { page: 1, pageSize: LIST_PAGE_SIZE } } })),
  });
}

export function useMachineSlots(machineId: string | undefined) {
  return useQuery({
    queryKey: ['machine-slots', machineId],
    enabled: Boolean(machineId),
    queryFn: () =>
      unwrap(api.GET('/machines/{id}/slots', { params: { path: { id: machineId! } } })),
  });
}

export type InventoryReportItem = components['schemas']['InventoryReportItem'];

export function useInventoryReport(
  params?: {
    lowStockOnly?: boolean;
    machineId?: string;
    fragranceProductId?: string;
  },
  enabled = true,
) {
  return useQuery({
    queryKey: ['inventory-report', params],
    enabled,
    queryFn: () =>
      unwrap(
        api.GET('/reports/inventory', {
          params: { query: params },
        }),
      ),
  });
}

/** FR-INV-01: Inventory Staff tạo lô nước hoa thủ công. */
export function useCreateInventoryBatch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: InventoryBatchCreate) => unwrap(api.POST('/inventory-batches', { body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['batches'] }),
  });
}

/** Thương hiệu để nhân sự kho chọn khi tạo lô thủ công (`machine.view` / `brand.manage`). */
export function useAllBrands(enabled: boolean) {
  return useQuery({
    queryKey: ['brands', 'batch-create'],
    enabled,
    queryFn: () =>
      unwrap(api.GET('/brands', { params: { query: { page: 1, pageSize: LIST_PAGE_SIZE } } })),
  });
}

export interface BottlesFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly status?: BottleStatus;
  readonly batchId?: string;
  readonly kind?: BottleKind;
  readonly fragranceProductId?: string;
}

export type BottleScopeFilter = Omit<BottlesFilter, 'page' | 'pageSize' | 'status'>;

/**
 * Số chai theo từng trạng thái, cùng các bộ lọc còn lại, để hiện trên nút lọc trạng thái. API chỉ lọc
 * một trạng thái mỗi lần nên mỗi trạng thái một yêu cầu `pageSize: 1` — chỉ đọc `meta.total`.
 */
export function useBottleStatusCounts(
  statuses: readonly BottleStatus[],
  scope: BottleScopeFilter,
): Partial<Record<BottleStatus, number>> {
  const results = useQueries({
    queries: statuses.map((status) => ({
      queryKey: ['bottles', 'count', status, scope],
      queryFn: () =>
        unwrap(
          api.GET('/bottles', { params: { query: { ...scope, status, page: 1, pageSize: 1 } } }),
        ),
    })),
  });
  const counts: Partial<Record<BottleStatus, number>> = {};
  statuses.forEach((status, index) => {
    const total = results[index]?.data?.meta.total;
    if (total !== undefined) counts[status] = total;
  });
  return counts;
}

/** FR-INV-04, 21: Danh sách chai nước hoa phân trang và lọc theo trạng thái / lô. */
export function useBottles(filter: BottlesFilter, enabled = true) {
  return useQuery({
    queryKey: ['bottles', 'list', filter],
    enabled,
    queryFn: () => unwrap(api.GET('/bottles', { params: { query: filter } })),
  });
}

/** FR-INV-02: Đăng ký chai nước hoa từ một lô đã có. */
export function useRegisterBottle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: BottleCreate) => unwrap(api.POST('/bottles', { body })),
    onSuccess: () => invalidateBottleStock(queryClient),
  });
}

/** FR-INV-15: Tháo chai khỏi slot về kho (giữ nguyên ước tính ml, slot chuyển UNAVAILABLE). */
export function useRemoveBottleFromSlot() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ slotId, notes }: { slotId: string; notes?: string }) =>
      unwrap(
        api.DELETE('/slots/{id}/bottle', {
          params: { path: { id: slotId } },
          ...(notes ? { body: { notes } } : {}),
        }),
      ),
    onSuccess: () => {
      invalidateBottleStock(queryClient);
      void queryClient.invalidateQueries({ queryKey: ['bottle-history'] });
      void queryClient.invalidateQueries({ queryKey: ['machine-slots'] });
    },
  });
}

/** FR-INV-16: Điều chỉnh tồn kho kèm lý do bắt buộc — cần xác thực lại (FR-AUTH-09). */
export function useCreateInventoryAdjustment() {
  const requestReauth = useReauth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: InventoryAdjustmentCreate) => {
      const reauthToken = await requestReauth();
      return unwrap(
        api.POST('/inventory-adjustments', {
          params: { header: { 'X-Reauth-Token': reauthToken } },
          body,
        }),
      );
    },
    onSuccess: () => {
      invalidateBottleStock(queryClient);
      void queryClient.invalidateQueries({ queryKey: ['bottle-history'] });
      void queryClient.invalidateQueries({ queryKey: ['machine-slots'] });
    },
  });
}

/** FR-INV-17: Lịch sử vòng đời của một chai nước hoa. */
export function useBottleHistory(bottleId: string | undefined, page: number, pageSize = 20) {
  return useQuery({
    queryKey: ['bottle-history', bottleId, { page, pageSize }],
    enabled: Boolean(bottleId),
    queryFn: () =>
      unwrap(
        api.GET('/bottles/{id}/history', {
          params: { path: { id: bottleId! }, query: { page, pageSize } },
        }),
      ),
  });
}

/** FR-INV-40: phiếu chiết — Brand Admin chỉ nhận phiếu của mình, không kèm mã tem. */
export function useDecantSessions(batchId?: string) {
  return useQuery({
    queryKey: ['decant-sessions', batchId ?? null],
    queryFn: () =>
      unwrap(
        api.GET('/decant-sessions', {
          params: { query: { page: 1, pageSize: LIST_PAGE_SIZE, ...(batchId ? { batchId } : {}) } },
        }),
      ),
  });
}

/**
 * FR-INV-40, ADR-0038 mục 5.2: tạo phiếu chiết — multipart gồm `payload` (JSON) và ảnh chai gốc còn
 * niêm phong ở `photos`. Chai gốc thành DECANTED, chai nền tảng vào kho: tải lại kho chai và lô.
 */
export function useCreateDecantSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ photos, ...payload }: DecantSessionCreate & { photos: File[] }) => {
      const form = new FormData();
      form.append('payload', JSON.stringify(payload));
      for (const photo of photos) form.append('photos', photo);
      return unwrap(
        api.POST('/decant-sessions', {
          body: form as unknown as { payload: string; photos: string[] },
        }),
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['decant-sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['batches'] });
      invalidateBottleStock(queryClient);
    },
  });
}

/**
 * FR-INV-40 AC8, ADR-0041: hủy phiếu chiết nhập sai — cần xác thực lại. Chai gốc về kho, chai nền tảng của
 * phiếu bị xóa: tải lại kho chai và lô.
 */
export function useCancelDecantSession() {
  const queryClient = useQueryClient();
  const requestReauth = useReauth();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const reauthToken = await requestReauth();
      return unwrap(
        api.POST('/decant-sessions/{id}/cancel', {
          params: { path: { id }, header: { 'X-Reauth-Token': reauthToken } },
          body: { reason },
        }),
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['decant-sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['batches'] });
      invalidateBottleStock(queryClient);
    },
  });
}

/** ADR-0038 mục 5.3: dữ liệu in (lại) tem niêm phong — chỉ nhân sự kho. */
export function useSealLabels(decantSessionId: string | null) {
  return useQuery({
    queryKey: ['decant-seal-labels', decantSessionId],
    enabled: decantSessionId !== null,
    queryFn: () =>
      unwrap(
        api.GET('/decant-sessions/{id}/seal-labels', {
          params: { path: { id: decantSessionId! } },
        }),
      ),
  });
}
