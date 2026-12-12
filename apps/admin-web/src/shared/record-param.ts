import { useSearchParams } from 'react-router';

/**
 * Bản ghi đang mở chi tiết, giữ ở `?id=` trên URL: thông báo, nút ở trang khác dẫn thẳng tới đúng bản
 * ghi, và tải lại trang không mất chỗ đang xem.
 */
export function useRecordParam(): readonly [string | null, (id: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const select = (id: string | null) => setParams(id === null ? {} : { id }, { replace: true });
  return [params.get('id'), select];
}
