"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType } from "react";
import { useWatchBadge } from "@/lib/watch/store";
import { BellIcon, CompassIcon, GearIcon, HeartIcon, LogoMark, RouteIcon, SearchIcon } from "@/components/ui/icons";
import { ROUTES } from "@/lib/routes";
import { pluralCz } from "@/lib/format/czech";

type NavLink = { href: string; label: string; short: string; icon: ComponentType<{ size?: number }>; match: (p: string) => boolean; badge?: "watch" };

const LINKS: NavLink[] = [
  { href: ROUTES.home, label: "Objevuj", short: "Objevuj", icon: CompassIcon, match: (p) => p === ROUTES.home || p.startsWith(ROUTES.trips) },
  { href: ROUTES.search, label: "Vyhledávač", short: "Hledat", icon: SearchIcon, match: (p) => p.startsWith(ROUTES.search) },
  { href: ROUTES.eurotrip, label: "Eurotrip", short: "Eurotrip", icon: RouteIcon, match: (p) => p.startsWith(ROUTES.eurotrip) },
  { href: ROUTES.watchlist, label: "Hlídač letenek", short: "Hlídač", icon: BellIcon, match: (p) => p.startsWith(ROUTES.watchlist), badge: "watch" },
  { href: ROUTES.favorites, label: "Oblíbené", short: "Oblíbené", icon: HeartIcon, match: (p) => p.startsWith(ROUTES.favorites) },
  { href: ROUTES.settings, label: "Nastavení", short: "Nastavení", icon: GearIcon, match: (p) => p.startsWith(ROUTES.settings) },
];

export function SiteHeader() {
  const pathname = usePathname() ?? "/";
  // Unread watch alerts, or the number of active watch rules when there are none.
  const { count: watched, kind: badgeKind } = useWatchBadge();

  return (
    <>
      <a href="#obsah" className="sr-only z-50 rounded-lg bg-white px-4 py-2 font-semibold text-forest focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Přeskočit na obsah
      </a>
      <header className="bg-canvas text-ink">
        <div className="bg-ink px-4 py-2 text-center text-[13px] leading-snug text-[#EDE9E1]">
          <span className="sm:hidden">Tripwise nic neprodává · ceny ověř u aerolinky</span>
          <span className="hidden sm:inline">Tripwise nic neprodává · ceny jsou orientační, letenku i ubytování vždy ověř u aerolinky a na Booking.com</span>
        </div>
        <nav aria-label="Hlavní navigace" className="mx-auto flex max-w-site flex-wrap items-center justify-between gap-x-6 gap-y-2.5 px-4 py-3.5 sm:px-6">
          <Link href="/" aria-label="Tripwise — domů" className="inline-flex items-center gap-2.5 text-ink no-underline">
            <LogoMark />
            <span className="font-display text-[25px] font-bold tracking-[-0.03em]">tripwise</span>
          </Link>
          {/* Desktop / tablet navigation */}
          <div className="hidden gap-0.5 sm:flex">
            {LINKS.map((link) => {
              const active = link.match(pathname);
              const badge = link.badge === "watch" && watched > 0 ? watched : 0;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex flex-none items-center gap-2 whitespace-nowrap rounded-full px-3 py-[11px] lg:px-4 text-[15px] no-underline transition-colors ${
                    active ? "bg-forest-soft font-semibold text-forest" : "font-medium text-body hover:bg-sand"
                  }`}
                >
                  {/* Short labels between sm and lg so six sections fit on a tablet. */}
                  <span className="lg:hidden">{link.short}</span>
                  <span className="hidden lg:inline">{link.label}</span>
                  {badge > 0 && (
                    <span className="inline-grid h-5 min-w-5 place-items-center rounded-full bg-forest px-1.5 text-xs font-bold text-white" aria-label={badgeKind === "unread" ? `${badge} ${pluralCz(badge, "nová příležitost", "nové příležitosti", "nových příležitostí")}` : `${badge} ${pluralCz(badge, "aktivní hlídač", "aktivní hlídači", "aktivních hlídačů")}`}>
                      {badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </nav>
      </header>
      {/* Mobile: all sections always visible in a bottom tab bar */}
      <nav aria-label="Hlavní navigace (mobil)" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden">
        <ul className="m-0 grid list-none grid-cols-6 p-0">
          {LINKS.map((link) => {
            const active = link.match(pathname);
            const Icon = link.icon;
            const badge = link.badge === "watch" && watched > 0 ? watched : 0;
            return (
              <li key={link.href}>
                <Link
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex min-h-[58px] flex-col items-center justify-center gap-1 text-[11px] font-semibold no-underline ${active ? "text-forest" : "text-muted"}`}
                >
                  <Icon size={22} />
                  {link.short}
                  {badge > 0 && <span className="absolute right-[22%] top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-forest px-1 text-[10px] font-bold text-white">{badge}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
