import type { Metadata } from "next";
import { WatchPage } from "@/components/watch/WatchPage";

export const metadata: Metadata = { title: "Hlídač letenek" };

export default function Page() {
  return <WatchPage />;
}
