import type { PriceInsight } from "@/lib/intelligence/priceEvidence";
import { SparkleIcon } from "@/components/ui/icons";

/**
 * Evidence-backed price label ("Pod obvyklou cenou", "Nejnižší zaznamenaná
 * cena" …). Rendered only when lib/intelligence/priceEvidence found enough
 * comparable observations; the comparison basis is always readable (tooltip
 * on cards, sentence on the detail page) — never a bare percentage.
 */
export function PriceInsightBadge({ insight, showDetail = false }: { insight: PriceInsight; showDetail?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <span title={showDetail ? undefined : insight.detail} className="inline-flex items-center gap-1.5 self-start rounded-full bg-forest-soft px-2.5 py-1 text-[13px] font-semibold text-forest-dark">
        <SparkleIcon size={14} className="flex-none" />
        {insight.title}
        {!showDetail && <span className="sr-only">: {insight.detail}</span>}
      </span>
      {showDetail && <span className="text-[13px] text-muted">{insight.detail}</span>}
    </div>
  );
}
