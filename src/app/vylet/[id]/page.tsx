import { permanentRedirect } from "next/navigation";
import { tripPath, withQuery } from "@/lib/routes";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Legacy trip links (`/vylet/<internal id>`) — bookmarks, shared links, old
 * favourites. The public URL is derived from the internal id alone, so this
 * works even for offers that are no longer in the catalogue.
 */
export default async function LegacyTripPage({ params, searchParams }: Props) {
  const { id } = await params;
  permanentRedirect(withQuery(tripPath(decodeURIComponent(id)), await searchParams));
}
