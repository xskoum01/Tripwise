import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Inter } from "next/font/google";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import "./globals.css";

// Both families are licensed under the SIL Open Font License 1.1.
const inter = Inter({ subsets: ["latin", "latin-ext"], weight: ["400", "500", "600", "700"], variable: "--font-inter", display: "swap" });
const bricolage = Bricolage_Grotesque({ subsets: ["latin", "latin-ext"], weight: ["500", "600", "700", "800"], variable: "--font-bricolage", display: "swap" });

const DESCRIPTION = "Levné lety z Prahy, Vídně, Bratislavy, Brna, Ostravy, Pardubic i Katovic poskládané do hotových výletů — s počasím, odhadem rozpočtu a ubytováním.";

export const metadata: Metadata = {
  // Absolute URLs for canonical links and Open Graph; set NEXT_PUBLIC_SITE_URL in production.
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: { default: "Tripwise – Objevuj svět výhodně", template: "%s | Tripwise" },
  description: DESCRIPTION,
  applicationName: "Tripwise",
  openGraph: { type: "website", siteName: "Tripwise", locale: "cs_CZ", title: "Tripwise – Objevuj svět výhodně", description: DESCRIPTION },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#F6F2EA",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="cs" className={`${inter.variable} ${bricolage.variable}`}>
      <body className="min-h-screen bg-canvas font-sans text-ink">
        <SiteHeader />
        {/* Bottom padding keeps content clear of the mobile tab bar. */}
        <div id="obsah" tabIndex={-1} className="pb-[calc(64px+env(safe-area-inset-bottom))] outline-none sm:pb-0">
          {children}
          <SiteFooter />
        </div>
      </body>
    </html>
  );
}
