"use client";

import Link from "next/link";
import { collapseVariants } from "@/lib/discovery/browse";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { formatCzk, formatRelative, formatShortRange, nightsLabel, originName } from "@/lib/format/czech";
import { tripPath } from "@/lib/routes";
import { comparablePrice } from "@/lib/watch/criteria";
import { priceFreshnessText } from "@/lib/watch/describe";
import { MIN_HISTORY_OBSERVATIONS, type RuleMatch } from "@/lib/watch/matching";
import type { OfferObservation, PricePoint, WatchRule } from "@/lib/watch/model";
import type { PriceInsight } from "@/lib/intelligence/priceEvidence";
import { WatchSheet } from "./WatchSheet";

/**
 * "Zobrazit nabídky" — everything a watch currently matches in the catalogue,
 * with how fresh each price is. Prices are never called a deal without
 * enough history; uncertain offers (missing data) are listed apart.
 */

function Row({ offer, price, passengers, now, note, insight }: { offer: CatalogueOffer; price?: number; passengers: number; now: Date; note?: string; insight?: PriceInsight }) {
  const p = price ?? offer.priceCzk;
  return (
    <li className="border-b border-line-soft last:border-b-0">
      <Link href={tripPath(offer.id)} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 text-ink no-underline hover:bg-paper">
        <span className="min-w-0 flex-[1_1_260px]">
          <b className="text-[15px]">
            {originName(offer.origin)} → {offer.city}
          </b>
          <span className="text-[15px] text-muted">
            {" "}
            · {formatShortRange(offer.departDate, offer.returnDate)} · {nightsLabel(offer.nights)}
            {offer.flight.direct ? " · přímý" : ""}
          </span>
          <span className="block text-[13px] text-muted">
            {note ? `${note} · ` : ""}
            {priceFreshnessText(offer.lastCheckedAt, now)}
          </span>
          {insight && (
            <span className="block text-[13px] font-semibold text-forest-dark" title={insight.detail}>
              {insight.title} (letenka)<span className="sr-only">: {insight.detail}</span>
            </span>
          )}
        </span>
        <span className="text-right">
          <b className="text-[16px]">{formatCzk(p)}</b> <span className="text-[13px] text-muted">/ os.</span>
          {passengers > 1 && <span className="block text-[13px] text-muted">{formatCzk(p * passengers)} za {passengers} os.</span>}
        </span>
      </Link>
    </li>
  );
}

export function RuleOffersSheet({
  rule,
  match,
  history,
  observations,
  now,
  onClose,
  priceInsights = {},
}: {
  rule: WatchRule | null;
  match?: RuleMatch;
  history?: PricePoint[];
  observations?: Record<string, OfferObservation>;
  now: Date;
  onClose: () => void;
  /** Evidence-backed fare labels from the catalogue snapshot (route-level, never the watch's own history). */
  priceInsights?: Record<string, PriceInsight[]>;
}) {
  const passengers = rule?.criteria.passengers ?? 1;
  return (
    <WatchSheet open={rule !== null} title={rule ? rule.title : ""} description="Nabídky z katalogu, které teď odpovídají hlídači" wide onClose={onClose}>
      {rule && (
        <div className="flex flex-col gap-5 pb-6">
          <p className="m-0 rounded-[14px] bg-paper px-4 py-3 text-[13px] leading-relaxed text-body">
            Porovnáváme s nabídkami, které už jsou v katalogu Tripwise (zjištěné při skenování nebo při hledání). Ceny jsou orientační a nejsou čerstvě ověřené u aerolinky — u každé vidíš, kdy byla naposledy zjištěna.
          </p>

          {!match && <p className="m-0 text-muted">Čekáme na data katalogu…</p>}

          {match?.kind === "flexible" && (
            <>
              {(() => {
                const shown = collapseVariants(match.matches);
                const count = Object.keys(observations ?? {}).length;
                return (
                  <section>
                    <h3 className="m-0 mb-1 text-[17px] font-bold">Odpovídající nabídky ({shown.length})</h3>
                    <p className="m-0 mb-2 text-[13px] text-muted">
                      {count < MIN_HISTORY_OBSERVATIONS
                        ? `Historie hlídače: ${count} pozorování — na hodnocení výhodnosti je to zatím málo, ceny jen ukazujeme.`
                        : `Historie hlídače: ${count} pozorovaných nabídek. Zlevnění hlásíme jen u stejného letu.`}
                    </p>
                    {shown.length === 0 ? (
                      <p className="m-0 rounded-[14px] border border-dashed border-line-dashed px-4 py-5 text-center text-muted">Teď nic neodpovídá.</p>
                    ) : (
                      <ul className="m-0 list-none overflow-hidden rounded-[18px] border border-line p-0">
                        {shown.slice(0, 40).map((offer) => (
                          <Row key={offer.id} offer={offer} price={comparablePrice(offer, rule.criteria.budgetKind)} passengers={passengers} now={now} insight={priceInsights[offer.id]?.[0]} />
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })()}
              {match.uncertain.length > 0 && (
                <details>
                  <summary className="cursor-pointer py-1 text-[15px] font-semibold text-muted">Nejisté ({match.uncertain.length}) — chybí údaje, neupozorňujeme</summary>
                  <ul className="m-0 mt-2 list-none overflow-hidden rounded-[18px] border border-line p-0 opacity-90">
                    {match.uncertain.slice(0, 20).map(({ offer, reasons }) => (
                      <Row key={offer.id} offer={offer} passengers={passengers} now={now} note={reasons.join(", ")} />
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}

          {match?.kind === "exact" && (
            <>
              <section>
                <h3 className="m-0 mb-2 text-[17px] font-bold">Hlídaný let</h3>
                {match.current && match.availability === "available" ? (
                  <ul className="m-0 list-none overflow-hidden rounded-[18px] border border-line p-0">
                    <Row offer={match.current} passengers={passengers} now={now} />
                  </ul>
                ) : (
                  <p className="m-0 text-[15px] font-semibold text-sun-fg">{match.availability === "changed" ? "Pod stejným odkazem jsou teď jiné lety — nesrovnáváme." : "Let teď v katalogu není."}</p>
                )}
              </section>
              {(history ?? []).length > 0 && (
                <section>
                  <h3 className="m-0 mb-2 text-[17px] font-bold">Historie ceny tohoto letu</h3>
                  <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                    {(history ?? []).map((point) => (
                      <li key={point.at} className="rounded-full bg-canvas px-3 py-1.5 text-[13px]">
                        {formatCzk(point.priceCzk)} · {formatRelative(point.at, now)}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {(match.betterDates.length > 0 || match.betterConnections.length > 0) && (
                <section>
                  <h3 className="m-0 mb-2 text-[17px] font-bold">Alternativy (jiné lety, nenahrazují hlídaný)</h3>
                  <ul className="m-0 list-none overflow-hidden rounded-[18px] border border-line p-0">
                    {match.betterDates.slice(0, 5).map((offer) => (
                      <Row key={offer.id} offer={offer} passengers={passengers} now={now} note="levnější termín" />
                    ))}
                    {match.betterConnections.slice(0, 5).map((offer) => (
                      <Row key={offer.id} offer={offer} passengers={passengers} now={now} note="lepší spojení" />
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}

          {match?.kind === "eurotrip" && <p className="m-0 text-[15px]">{match.snapshot ? `Uložená cena: ${formatCzk(match.snapshot.priceCzk)} / os.` : "Zatím žádná uložená cena."}</p>}
        </div>
      )}
    </WatchSheet>
  );
}
