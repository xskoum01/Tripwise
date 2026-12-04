import type { Metadata } from "next";
import { ROUTES } from "@/lib/routes";
import { Suspense } from "react";
import { SmartSearch } from "@/components/search/SmartSearch";

export const metadata: Metadata = {
  title: "Vyhledávač letenek",
  description: "Popiš výlet vlastními slovy — kam, kdy a za kolik. Tripwise najde zpáteční lety z Česka a okolí a spočítá odhad celé cesty.",
  alternates: { canonical: ROUTES.search },
};

export default function SearchPage() {
  return (
    <Suspense fallback={<main className="mx-auto min-h-[60vh] max-w-site px-4 py-16 sm:px-6" aria-busy="true" />}>
      <SmartSearch />
    </Suspense>
  );
}
