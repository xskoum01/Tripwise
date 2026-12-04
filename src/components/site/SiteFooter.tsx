import Link from "next/link";
import { ROUTES } from "@/lib/routes";

export function SiteFooter() {
  return (
    <footer className="mx-auto flex max-w-site flex-wrap justify-between gap-6 px-4 pb-12 text-sm text-muted sm:px-6" style={{ paddingTop: 72 }}>
      <p className="m-0 max-w-[620px] leading-relaxed">
        Tripwise není cestovní kancelář ani prodejce letenek. Ceny letenek jsou orientační (zdroj a čas kontroly uvádíme u každé nabídky) a odhady celkové ceny jsou
        hrubé. Aktuální cenu vždy ověř u aerolinky a na Booking.com. Fotografie destinací:{" "}
        <Link href={`${ROUTES.about}#fotografie`} className="text-forest">
          zdroje a licence
        </Link>
        .
      </p>
      <p className="m-0">© 2026 Tripwise · Ceny v CZK</p>
    </footer>
  );
}
