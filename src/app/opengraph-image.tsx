import { ImageResponse } from "next/og";
import { ShareCard } from "@/lib/branding/brandImage";

export const alt = "Tripwise – Objevuj svět výhodně";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(<ShareCard headline="Objevuj svět výhodně" subline="Levné lety z Česka a okolí poskládané do hotových výletů." />, size);
}
