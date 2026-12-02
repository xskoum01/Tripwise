/**
 * Destination photography — client-safe types and the local photo set.
 *
 * Local photos come from the approved Claude Design export (see
 * docs/ASSETS.md). Other destinations get a Wikimedia Commons photo resolved
 * on the server (`photoService.ts`) with author and licence attribution, or a
 * designed placeholder when no suitable photo exists.
 */

export type PhotoCredit = {
  author: string;
  license: string;
  licenseUrl?: string;
  sourceUrl: string;
};

export type DestinationPhoto = {
  src: string;
  alt: string;
  kind: "local" | "wikimedia";
  credit?: PhotoCredit;
};

export type PhotoMap = Record<string, DestinationPhoto>;

const LOCAL_PHOTOS: Record<string, Omit<DestinationPhoto, "kind">> = {
  LIS: { src: "/images/destinations/lisabon-tramvaj.jpg", alt: "Žlutá tramvaj v historické ulici Lisabonu" },
  SVQ: { src: "/images/destinations/sevilla-giralda.jpg", alt: "Katedrála a věž Giralda v Seville za soumraku" },
  FCO: { src: "/images/destinations/rim-koloseum.jpg", alt: "Koloseum v Římě v podvečer" },
  CIA: { src: "/images/destinations/rim-koloseum.jpg", alt: "Koloseum v Římě v podvečer" },
  JTR: { src: "/images/destinations/santorini-oia.jpg", alt: "Bílé domy a modré kopule v Oia na Santorini" },
};

export const HERO_PHOTO: DestinationPhoto = {
  src: "/images/destinations/vernazza-cinque-terre.jpg",
  alt: "Barevné domy Vernazzy nad mořem při západu slunce",
  kind: "local",
};

export function localPhotoFor(code: string): DestinationPhoto | undefined {
  const photo = LOCAL_PHOTOS[code];
  return photo ? { ...photo, kind: "local" } : undefined;
}

export function hasLocalPhoto(code: string): boolean {
  return code in LOCAL_PHOTOS;
}
