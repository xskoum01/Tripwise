import type { PhotoMap } from "@/lib/destinations/photos";
import type { DestinationGroup } from "@/lib/discovery/browse";
import type { PriceInsight } from "@/lib/intelligence/priceEvidence";
import { DestinationCard } from "@/components/trips/DestinationCard";

/**
 * "Za hranice Evropy" — real long-haul offers from the catalogue, one card per
 * destination. Rendered only when such offers exist (never demo data).
 */
export function LongHaulSection({ groups, photos, now, priceInsights = {} }: { groups: DestinationGroup[]; photos: PhotoMap; now: string; priceInsights?: Record<string, PriceInsight[]> }) {
  if (groups.length === 0) return null;
  return (
    <section aria-labelledby="longhaul-h" className="mx-auto max-w-site px-4 pt-16 sm:px-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 mb-1.5 text-sm font-semibold uppercase tracking-[0.08em] text-forest">Za hranice Evropy</p>
          <h2 id="longhaul-h" className="m-0 font-display text-[clamp(30px,3.4vw,44px)] font-bold tracking-[-0.02em]">
            Dálky, které dávají smysl
          </h2>
          <p className="m-0 mt-2 max-w-2xl text-[15px] text-muted">
            Skutečné ceny dálkových letů na pobyty od týdne výš. Jeden přestup je u dálkových letů běžný; celkovou cenu výletu odhadujeme podle regionu.
          </p>
        </div>
        <a href="#katalog" className="inline-block py-2.5 text-[15px] font-semibold text-forest">
          Všechny výlety →
        </a>
      </div>
      <div className="grid items-start gap-x-6 gap-y-7" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))" }}>
        {groups.map((group) => (
          <div key={group.key} className="min-w-0">
            <DestinationCard offer={group.primary} otherDates={group.others} photo={photos[group.primary.destinationCode]} now={now} insight={priceInsights[group.primary.id]?.[0]} />
          </div>
        ))}
      </div>
    </section>
  );
}
