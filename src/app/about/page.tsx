import type { Metadata } from "next";
import { ROUTES } from "@/lib/routes";
import { AboutPage } from "@/components/about/AboutPage";
import { getCatalogueSnapshot } from "@/lib/discovery/queries";

export const metadata: Metadata = {
  alternates: { canonical: ROUTES.about },
  title: "O aplikaci", description: "Co je Tripwise, odkud bere ceny letenek, fotografie a počasí a pod jakými licencemi." };
// Photo credits come from the stored catalogue (read only, never searches providers).
export const dynamic = "force-dynamic";

export default async function Page() {
  const snapshot = await getCatalogueSnapshot();
  return <AboutPage photos={snapshot.photos} />;
}
