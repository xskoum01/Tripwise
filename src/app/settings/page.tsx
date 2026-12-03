import type { Metadata } from "next";
import { ROUTES } from "@/lib/routes";
import { SettingsPage } from "@/components/settings/SettingsPage";

export const metadata: Metadata = { title: "Nastavení", alternates: { canonical: ROUTES.settings }, robots: { index: false, follow: true } };

export default function Page() {
  return <SettingsPage />;
}
