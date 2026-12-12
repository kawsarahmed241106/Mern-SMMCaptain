import { useEffect, useRef } from 'react';

/** Native <dialog> shown as a modal while `open` is true. Escape or backdrop close calls onClose. */
export function Dialog({ open, onClose, className, labelledBy, children }) {
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // showModal() focuses the first field; React's autoFocus can't override it, so use a marker.
      dialog.querySelector('[data-autofocus]')?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} className={className} aria-labelledby={labelledBy} onClose={() => { if (open) onClose(); }}>
      {open && children}
    </dialog>
  );
}
