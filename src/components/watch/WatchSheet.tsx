"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { CloseIcon } from "@/components/ui/icons";

/**
 * Modal sheet built on the native <dialog> (focus trap, Esc, backdrop).
 * Bottom sheet on phones, centred panel on larger screens; `wide` for the
 * two-column watch form.
 */
export function WatchSheet({ open, title, description, wide = false, onClose, children }: { open: boolean; title: string; description?: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-desc` : undefined}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className={`m-0 mt-auto max-h-[94dvh] w-full max-w-none overflow-hidden rounded-t-[26px] border-0 bg-white p-0 text-ink shadow-lift backdrop:bg-ink/40 sm:m-auto sm:rounded-[26px] ${wide ? "sm:max-w-[min(1040px,calc(100vw-48px))]" : "sm:max-w-[640px]"}`}
    >
      {open && (
        <div className="flex max-h-[94dvh] flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-line-soft px-5 py-4 sm:px-6">
            <div className="min-w-0">
              <h2 id={`${id}-title`} className="m-0 font-display text-[22px] font-bold leading-tight tracking-[-0.01em]">
                {title}
              </h2>
              {description && (
                <p id={`${id}-desc`} className="m-0 mt-0.5 text-[15px] text-muted">
                  {description}
                </p>
              )}
            </div>
            <button type="button" onClick={onClose} aria-label="Zavřít" className="grid h-11 w-11 flex-none place-items-center rounded-full border-0 bg-sand text-ink">
              <CloseIcon size={16} />
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-5 pt-5 sm:px-6">{children}</div>
        </div>
      )}
    </dialog>
  );
}
