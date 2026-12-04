/**
 * Brand artwork for generated images (Apple touch icon, Open Graph cards).
 * Same mark as `LogoMark` in components/ui/icons.tsx — the approved logo.
 */
export const BRAND = { forest: "#1E5B45", mint: "#8FD3AE", canvas: "#F6F2EA", ink: "#1B2420", muted: "#5E6A64" } as const;

const MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 34 34"><circle cx="17" cy="17" r="17" fill="${BRAND.forest}"/><path d="M9 21.5c3.5-1 6-3.6 7.6-7.7" fill="none" stroke="${BRAND.mint}" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="0.1 4"/><path d="M16 12.5l9.5-3-3 9.5-2.2-4.3z" fill="#FFFFFF"/></svg>`;

export const MARK_DATA_URL = `data:image/svg+xml;base64,${Buffer.from(MARK_SVG).toString("base64")}`;

/** 1200×630 share card: logo, headline and a short sub-line. No prices (links outlive them). */
export function ShareCard({ headline, subline }: { headline: string; subline: string }) {
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: BRAND.canvas, padding: 72 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- rendered by ImageResponse, not the DOM */}
        <img src={MARK_DATA_URL} width={72} height={72} alt="" />
        <div style={{ fontSize: 48, fontWeight: 700, color: BRAND.ink, letterSpacing: -1.5 }}>tripwise</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ fontSize: 88, fontWeight: 700, color: BRAND.ink, letterSpacing: -3, lineHeight: 1.02 }}>{headline}</div>
        <div style={{ fontSize: 36, color: BRAND.muted }}>{subline}</div>
      </div>
      <div style={{ display: "flex", height: 12, width: 160, borderRadius: 6, background: BRAND.forest }} />
    </div>
  );
}
