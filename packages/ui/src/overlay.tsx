'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './basic.tsx';

/** The browser's own modal dialog: it keeps focus inside, closes on Escape and returns focus. */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    // A tap on the backdrop lands on the dialog element itself.
    <dialog ref={ref} className="sheet" aria-label={title} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <h2>{title}</h2>
      {children}
      <Button block onClick={() => ref.current?.close()}>Close</Button>
    </dialog>
  );
}

export interface Notice {
  message: string;
  undo?: () => void;
  /** One other thing to offer, such as doing it anyway. */
  action?: { label: string; run: () => void };
}

/** Undo instead of "are you sure". */
export function useToast() {
  const [notice, setNotice] = useState<Notice | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((next: Notice) => {
    clearTimeout(timer.current);
    setNotice(next);
    timer.current = setTimeout(() => setNotice(null), next.undo || next.action ? 6000 : 3000);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const element = (
    <div className="toast" role="status" aria-live="polite">
      {notice && <span>{notice.message}</span>}
      {notice?.action && <button type="button" onClick={() => { setNotice(null); notice.action!.run(); }}>{notice.action.label}</button>}
      {notice?.undo && <button type="button" onClick={() => { setNotice(null); notice.undo!(); }}>Undo</button>}
    </div>
  );
  return [element, show] as const;
}
