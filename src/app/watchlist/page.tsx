import type { Metadata } from "next";
import { ROUTES } from "@/lib/routes";
import { WatchPage } from "@/components/watch/WatchPage";

// Private, per-browser page: not for search engines.
export const metadata: Metadata = { title: "Hlídač letenek", alternates: { canonical: ROUTES.watchlist }, robots: { index: false, follow: true } };

export default function Page() {
  return <WatchPage />;
}
