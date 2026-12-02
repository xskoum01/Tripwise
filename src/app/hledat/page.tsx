import type { Metadata } from "next";
import { Suspense } from "react";
import { SmartSearch } from "@/components/search/SmartSearch";

export const metadata: Metadata = { title: "Vyhledávač výletů" };

export default function SearchPage() {
  return (
    <Suspense fallback={<main className="mx-auto min-h-[60vh] max-w-site px-4 py-16 sm:px-6" aria-busy="true" />}>
      <SmartSearch />
    </Suspense>
  );
}
