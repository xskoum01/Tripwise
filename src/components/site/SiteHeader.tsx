"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useFavourites } from "@/lib/favourites/favourites";
import { LogoMark } from "@/components/ui/icons";

const LINKS = [
  { href: "/", label: "Objevuj", match: (p: string) => p === "/" || p.startsWith("/vylet") },
  { href: "/hledat", label: "Vyhledávač", match: (p: string) => p.startsWith("/hledat") },
  { href: "/hlidac", label: "Hlídač letenek", match: (p: string) => p.startsWith("/hlidac"), badge: "watch" as const },
  { href: "/oblibene", label: "Oblíbené", match: (p: string) => p.startsWith("/oblibene") },
  { href: "/nastaveni", label: "Nastavení", match: (p: string) => p.startsWith("/nastaveni") },
];

export function SiteHeader() {
  const pathname = usePathname() ?? "/";
  const { items } = useFavourites();
  const watched = items.filter((item) => item.watch).length;

  return (
    <header className="bg-canvas text-ink">
      <div className="bg-ink px-4 py-2 text-center text-[13px] leading-snug text-[#EDE9E1]">
        Tripwise nic neprodává · ceny jsou orientační, letenku i ubytování vždy ověř u aerolinky a na Booking.com
      </div>
      <nav aria-label="Hlavní navigace" className="mx-auto flex max-w-site flex-wrap items-center justify-between gap-x-6 gap-y-2.5 px-4 py-3.5 sm:px-6">
        <Link href="/" aria-label="Tripwise — domů" className="inline-flex items-center gap-2.5 text-ink no-underline">
          <LogoMark />
          <span className="font-display text-[25px] font-bold tracking-[-0.03em]">tripwise</span>
        </Link>
        <div className="no-scrollbar -mx-1 flex max-w-full gap-0.5 overflow-x-auto px-1">
          {LINKS.map((link) => {
            const active = link.match(pathname);
            const badge = link.badge === "watch" && watched > 0 ? watched : 0;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex flex-none items-center gap-2 whitespace-nowrap rounded-full px-4 py-[11px] text-[15px] no-underline transition-colors ${
                  active ? "bg-forest-soft font-semibold text-forest" : "font-medium text-body hover:bg-sand"
                }`}
              >
                {link.label}
                {badge > 0 && (
                  <span className="inline-grid h-5 min-w-5 place-items-center rounded-full bg-forest px-1.5 text-xs font-bold text-white" aria-label={`${badge} hlídaných letů`}>
                    {badge}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      </nav>
    </header>
  );
}
