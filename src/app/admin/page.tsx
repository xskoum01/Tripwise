import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminPage } from "@/components/admin/AdminPage";
import { isAdminAvailable } from "@/lib/admin/access";

export const metadata: Metadata = { title: "Administrace", robots: { index: false, follow: false } };

export default function Page() {
  // Server-side gate: outside a development build the page does not exist.
  if (!isAdminAvailable()) notFound();
  return <AdminPage />;
}
