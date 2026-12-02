import type { Metadata } from "next";
import { FavouritesPage } from "@/components/favourites/FavouritesPage";

export const metadata: Metadata = { title: "Oblíbené výlety" };

export default function Page() {
  return <FavouritesPage />;
}
