import type { components } from '@scentstation/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/shared/api';

export type User = components['schemas']['User'];
export type UserCreate = components['schemas']['UserCreate'];
export type RoleCode = components['schemas']['RoleCode'];

/** Chỉ Platform Super Admin (FR-USR-05). */
export function useUsers(params: {
  page: number;
  pageSize: number;
  role?: RoleCode;
  brandId?: string;
}) {
  return useQuery({
    queryKey: ['users', params],
    queryFn: () => unwrap(api.GET('/users', { params: { query: params } })),
  });
}

/** Thương hiệu để chọn khi tạo Brand Admin và hiển thị tên trong bảng. */
export function useBrandOptions() {
  return useQuery({
    queryKey: ['brands', { page: 1, pageSize: 200 }],
    queryFn: () => unwrap(api.GET('/brands', { params: { query: { page: 1, pageSize: 200 } } })),
    staleTime: 5 * 60 * 1000,
  });
}

function useInvalidateUsers() {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: ['users'] });
}

/** CCCD gửi kèm khi tạo hoặc cập nhật (FR-USR-08, ADR-0066 mục 7). */
export interface IdentityInput {
  idNumber: string;
  idFullName: string;
  front: File;
  back: File;
}

/** Giá trị các ô CCCD trong biểu mẫu tạo tài khoản và cập nhật CCCD. */
export interface IdentityFormValues {
  idNumber: string;
  idFullName: string;
  front: File;
  back: File;
  consent: boolean;
}

export const toIdentityInput = (v: IdentityFormValues): IdentityInput => ({
  idNumber: v.idNumber.trim(),
  idFullName: v.idFullName.trim(),
  front: v.front,
  back: v.back,
});

function identityForm(identity: IdentityInput, extra: Record<string, string> = {}): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(extra)) form.append(key, value);
  form.append('idNumber', identity.idNumber);
  form.append('idFullName', identity.idFullName);
  // Super Admin đã tích ô xác nhận nhân viên đồng ý (Nghị định 13/2023/NĐ-CP) — biểu mẫu bắt buộc.
  form.append('consent', 'true');
  form.append('front', identity.front);
  form.append('back', identity.back);
  return form;
}

/**
 * FR-USR-01, 02 — phản hồi chứa mật khẩu tạm, chỉ một lần (ADR-0004). Nhân viên vận hành, nhân viên
 * kho tạo kèm CCCD trong cùng một yêu cầu multipart (FR-USR-08).
 */
export function useCreateUser() {
  const invalidate = useInvalidateUsers();
  return useMutation({
    mutationFn: ({ identity, ...body }: UserCreate & { identity: IdentityInput }) => {
      const form = identityForm(identity, {
        email: body.email,
        fullName: body.fullName,
        role: body.role,
      });
      return unwrap(api.POST('/users', { body: form as unknown as UserCreate }));
    },
    onSuccess: invalidate,
  });
}

/**
 * FR-USR-08: xem CCCD — chỉ Super Admin, mỗi lần mở được ghi nhật ký. Không giữ trong bộ nhớ đệm:
 * đóng hộp thoại là bỏ, mở lại là một lượt xem mới với đường dẫn ảnh mới.
 */
export function useUserIdentity(id: string | null) {
  return useQuery({
    queryKey: ['user-identity', id],
    enabled: id !== null,
    gcTime: 0,
    staleTime: 0,
    queryFn: () => unwrap(api.GET('/users/{id}/identity', { params: { path: { id: id! } } })),
  });
}

/** FR-USR-08: bổ sung hoặc thay CCCD (tài khoản cũ chưa có, hoặc cấp lại thẻ). */
export function usePutUserIdentity() {
  const invalidate = useInvalidateUsers();
  return useMutation({
    mutationFn: ({ id, identity }: { id: string; identity: IdentityInput }) =>
      unwrap(
        api.PUT('/users/{id}/identity', {
          params: { path: { id } },
          body: identityForm(identity) as unknown as components['schemas']['StaffIdentityUpload'],
        }),
      ),
    onSuccess: invalidate,
  });
}

/** FR-USR-03: vô hiệu hóa và thu hồi mọi phiên đang hoạt động. */
export function useDisableUser() {
  const invalidate = useInvalidateUsers();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.POST('/users/{id}/disable', { params: { path: { id } } })),
    onSuccess: invalidate,
  });
}

/** FR-USR-04: mật khẩu tạm mới, tài khoản về INVITED, thu hồi mọi phiên. */
export function useResetPassword() {
  const invalidate = useInvalidateUsers();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.POST('/users/{id}/reset-password', { params: { path: { id } } })),
    onSuccess: invalidate,
  });
}
