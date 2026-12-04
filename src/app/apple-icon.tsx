import { ImageResponse } from "next/og";
import { BRAND, MARK_DATA_URL } from "@/lib/branding/brandImage";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Apple touch icon: the brand mark on the brand green (iOS adds its own rounded corners). */
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: BRAND.forest }}>
        <img src={MARK_DATA_URL} width={180} height={180} alt="" />
      </div>
    ),
    size,
  );
}
