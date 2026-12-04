import type { ReactNode } from "react";

/** Large selectable tile (multi-select uses aria-pressed, single-select role="radio"). */
export function ChoiceButton({ pressed, onClick, role, children }: { pressed: boolean; onClick: () => void; role?: "radio"; children: ReactNode }) {
  const state = role === "radio" ? { role, "aria-checked": pressed } : { "aria-pressed": pressed };
  return (
    <button
      type="button"
      {...state}
      onClick={onClick}
      className={`min-h-12 rounded-2xl border px-4 py-3 text-left text-[15px] font-semibold ${pressed ? "border-forest bg-forest-soft text-forest-dark" : "border-line-strong bg-white text-ink hover:border-forest"}`}
    >
      {children}
    </button>
  );
}

/** On/off preference with a short explanation; a native checkbox styled as a switch. */
export function SwitchRow({ id, checked, onChange, label, hint }: { id: string; checked: boolean; onChange: (checked: boolean) => void; label: string; hint: string }) {
  return (
    <div className="flex items-start justify-between gap-4 py-4">
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block font-semibold">{label}</span>
        <span className="block text-sm text-muted">{hint}</span>
      </label>
      <span className="relative mt-1 inline-flex flex-none">
        <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0" />
        <span aria-hidden className="h-7 w-12 rounded-full bg-line-strong transition-colors peer-checked:bg-forest peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-forest" />
        <span aria-hidden className="pointer-events-none absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
      </span>
    </div>
  );
}
