import type { ReactNode } from "react";

/** A titled section card of the settings / administration pages. */
export function Card({ id, title, description, children }: { id?: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-h` : undefined} className="scroll-mt-6 rounded-3xl border border-line bg-white p-6 sm:p-7">
      <h2 id={id ? `${id}-h` : undefined} className="m-0 font-display text-2xl font-bold tracking-[-0.01em]">
        {title}
      </h2>
      {description && <p className="m-0 mb-5 mt-1.5 text-[15px] text-muted">{description}</p>}
      {children}
    </section>
  );
}
