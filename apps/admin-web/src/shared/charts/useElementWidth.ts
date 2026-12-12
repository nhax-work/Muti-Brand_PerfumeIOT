import { useEffect, useRef, useState } from 'react';

/** Bề ngang thực của khung chứa biểu đồ, cập nhật khi khung đổi cỡ (menu thu gọn, xoay màn hình). */
export function useElementWidth<T extends HTMLElement>(fallback = 640) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setWidth(el.clientWidth);
    };
    measure();
    // Trình duyệt cũ hoặc môi trường test không có ResizeObserver: giữ bề ngang đo lần đầu.
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return [ref, width] as const;
}
