import type { CostBreakdown } from "@/lib/discovery/costBreakdown";
import { formatCzk, nightsLabel, pluralCz } from "@/lib/format/czech";

export function CostAside({
  breakdown,
  nights,
  styleName,
  onGuests,
  flightUrl,
  flightLabel,
  bookingUrl,
}: {
  breakdown: CostBreakdown;
  nights: number;
  styleName: string;
  onGuests: (guests: number) => void;
  flightUrl: string;
  flightLabel: string;
  bookingUrl: string;
}) {
  const g = breakdown.guests;
  return (
    <aside
      aria-labelledby="cost-h"
      className="flex flex-[1_1_340px] flex-col gap-[18px] self-start rounded-3xl border border-line bg-white p-6 shadow-aside lg:sticky lg:top-6"
    >
      <div>
        <h2 id="cost-h" className="m-0 font-display text-2xl font-bold">
          Odhad nákladů
        </h2>
        <p className="m-0 mt-1 text-sm text-muted">
          Na osobu, {nightsLabel(nights)} · ubytování: {styleName}
        </p>
      </div>
      <div className="flex items-center justify-between gap-3 rounded-[14px] bg-canvas px-3.5 py-3">
        <span className="text-[15px] font-semibold">Cestující</span>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => onGuests(Math.max(1, g - 1))} disabled={g <= 1} aria-label="Ubrat cestujícího" className="h-11 w-11 rounded-xl border border-line-strong bg-white text-xl font-semibold text-ink disabled:opacity-40">
            −
          </button>
          <span aria-live="polite" className="min-w-7 text-center text-lg font-bold">
            {g}
          </span>
          <button type="button" onClick={() => onGuests(Math.min(8, g + 1))} disabled={g >= 8} aria-label="Přidat cestujícího" className="h-11 w-11 rounded-xl border border-line-strong bg-white text-xl font-semibold text-ink disabled:opacity-40">
            +
          </button>
        </div>
      </div>
      <dl className="m-0 flex flex-col gap-2.5">
        {breakdown.lines.map((line) => (
          <div key={line.label} className="flex justify-between gap-3 text-[15px]">
            <dt className="text-body">
              {line.label}
              {line.note && <span className="block text-xs text-muted">{line.note}</span>}
            </dt>
            <dd className="m-0 whitespace-nowrap font-semibold">{formatCzk(line.valueCzk)}</dd>
          </div>
        ))}
      </dl>
      <div className="flex items-baseline justify-between border-t border-line pt-3.5">
        <span className="font-bold">Celkem / os.</span>
        <span className="font-display text-[30px] font-bold text-forest">≈ {formatCzk(breakdown.perPersonCzk)}</span>
      </div>
      <p className="-mt-2 m-0 text-right text-sm text-muted">{g > 1 ? `pro ${g} ${pluralCz(g, "osobu", "osoby", "osob")} ≈ ${formatCzk(breakdown.groupCzk)}` : "pro 1 osobu"}</p>
      <a href={flightUrl} target="_blank" rel="noopener noreferrer" className="tw-btn rounded-[14px] bg-forest px-[18px] py-[15px] text-center text-base font-semibold text-white no-underline hover:text-white">
        {flightLabel}
      </a>
      <a href={bookingUrl} target="_blank" rel="noopener noreferrer" className="tw-btn rounded-[14px] border-[1.5px] border-ink bg-white px-[18px] py-3.5 text-center text-base font-semibold text-ink no-underline">
        Najít ubytování na Booking.com
      </a>
      <p className="m-0 text-[13px] leading-normal text-muted">
        Tripwise nic neprodává. Odhad zahrnuje letenku, cestu na letiště, transfer a ubytování podle průměrných cen v destinaci — jídlo, vstupy a zavazadla navíc
        započítané nejsou.
      </p>
    </aside>
  );
}
