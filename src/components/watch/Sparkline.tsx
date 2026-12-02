import { formatCzk } from "@/lib/format/czech";

/** Price sparkline from the approved design (150×44). Needs ≥ 2 observations. */
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) {
    return (
      <span className="inline-flex h-11 w-[150px] flex-none items-center text-xs text-muted" aria-label={label}>
        {values.length === 1 ? "zatím 1 pozorování ceny" : "bez historie ceny"}
      </span>
    );
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const ys = values.map((v) => 6 + (1 - (v - min) / span) * 32);
  const points = ys.map((y, i) => `${(4 + i * (142 / (values.length - 1))).toFixed(1)},${y.toFixed(1)}`).join(" ");
  const down = values[values.length - 1] <= values[0];
  const color = down ? "#1E5B45" : "#B8452A";
  return (
    <svg role="img" aria-label={`${label}: z ${formatCzk(values[0])} na ${formatCzk(values[values.length - 1])}`} width="150" height="44" viewBox="0 0 150 44" className="flex-none">
      <polyline points={points} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="146" cy={ys[ys.length - 1].toFixed(1)} r="4" fill={color} />
    </svg>
  );
}
