import type { Metadata } from "next";
import { ROUTES } from "@/lib/routes";
import { FavouritesPage } from "@/components/favourites/FavouritesPage";

// Private, per-browser page: not for search engines.
export const metadata: Metadata = { title: "Oblíbené výlety", alternates: { canonical: ROUTES.favorites }, robots: { index: false, follow: true } };

export default function Page() {
  return <FavouritesPage />;
}
