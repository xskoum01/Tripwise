"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { CloseIcon } from "@/components/ui/icons";

/**
 * Modal sheet built on the native <dialog> (focus trap, Esc, backdrop).
 * Bottom sheet on phones, centred panel on larger screens.
 */
export function WatchSheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="watch-sheet-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-hidden rounded-t-[26px] border-0 bg-white p-0 text-ink shadow-lift backdrop:bg-ink/40 sm:m-auto sm:max-w-[640px] sm:rounded-[26px]"
    >
      {open && (
        <div className="flex max-h-[92dvh] flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-line-soft px-5 py-4">
            <h2 id="watch-sheet-title" className="m-0 font-display text-[22px] font-bold tracking-[-0.01em]">
              {title}
            </h2>
            <button type="button" onClick={onClose} aria-label="Zavřít" className="grid h-11 w-11 flex-none place-items-center rounded-full border-0 bg-sand text-ink">
              <CloseIcon size={16} />
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pt-4">{children}</div>
        </div>
      )}
    </dialog>
  );
}
