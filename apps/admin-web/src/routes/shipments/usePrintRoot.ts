import { useCallback, useRef } from 'react';

/** Khớp với CSS in trong styles/global.css (mục tem brand tự chiết). */
const PRINTING_CLASS = 'print-seal-sheet';
const ACTIVE_ROOT_CLASS = 'is-printing';

/** In đúng một gốc in: đánh dấu gốc đó, in, rồi gỡ dấu khi hộp thoại in đóng. */
export function usePrintRoot() {
  const ref = useRef<HTMLDivElement | null>(null);
  const print = useCallback(() => {
    const root = ref.current;
    if (!root) return;
    const cleanup = () => {
      document.body.classList.remove(PRINTING_CLASS);
      root.classList.remove(ACTIVE_ROOT_CLASS);
      window.removeEventListener('afterprint', cleanup);
    };
    document.body.classList.add(PRINTING_CLASS);
    root.classList.add(ACTIVE_ROOT_CLASS);
    window.addEventListener('afterprint', cleanup);
    window.print();
  }, []);
  return { ref, print };
}
