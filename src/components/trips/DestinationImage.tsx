import Image from "next/image";
import type { DestinationPhoto } from "@/lib/destinations/photos";

const PLACEHOLDER_GRADIENTS = [
  "linear-gradient(135deg, #1E5B45 0%, #2F7A5E 55%, #8FD3AE 100%)",
  "linear-gradient(135deg, #2B3A33 0%, #4A6357 60%, #C9C1B1 100%)",
  "linear-gradient(135deg, #7A3B23 0%, #B8452A 55%, #E9B48A 100%)",
  "linear-gradient(135deg, #1D3F5C 0%, #2E6A8E 55%, #9FCBE0 100%)",
  "linear-gradient(135deg, #5B4A1E 0%, #A07E2C 55%, #F0D589 100%)",
];

function hash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i += 1) h = (h * 31 + value.charCodeAt(i)) >>> 0;
  return h;
}

/**
 * Destination photo with a designed fallback (gradient + city name) for
 * destinations without a licensed photo. Never shows a photo of a different place.
 */
export function DestinationImage({
  photo,
  city,
  code,
  sizes,
  priority,
  className = "",
  showLabel = true,
}: {
  photo?: DestinationPhoto;
  city: string;
  code: string;
  sizes: string;
  priority?: boolean;
  className?: string;
  showLabel?: boolean;
}) {
  if (photo) {
    return (
      <Image
        src={photo.src}
        alt={photo.alt}
        fill
        sizes={sizes}
        priority={priority}
        // Remote Commons thumbnails are already sized; load them directly from Wikimedia
        // instead of re-fetching through the optimizer (Wikimedia throttles bulk refetches).
        unoptimized={photo.kind === "wikimedia"}
        className={`object-cover ${className}`}
        title={photo.credit ? `Foto: ${photo.credit.author} (${photo.credit.license}), Wikimedia Commons` : undefined}
      />
    );
  }

  return (
    <div
      role="img"
      aria-label={`${city} — fotografie zatím není k dispozici`}
      className={`absolute inset-0 flex items-center justify-center overflow-hidden ${className}`}
      style={{ background: PLACEHOLDER_GRADIENTS[hash(code) % PLACEHOLDER_GRADIENTS.length] }}
    >
      <svg aria-hidden="true" className="absolute inset-0 h-full w-full opacity-[0.12]" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice">
        <path d="M-20 220 C 60 180, 120 260, 200 220 S 340 180, 420 220" stroke="#fff" strokeWidth="2" fill="none" />
        <path d="M-20 250 C 60 210, 120 290, 200 250 S 340 210, 420 250" stroke="#fff" strokeWidth="2" fill="none" />
        <circle cx="320" cy="70" r="36" fill="#fff" />
      </svg>
      {showLabel && <span className="relative px-4 text-center font-display text-[clamp(28px,4vw,44px)] font-bold tracking-[-0.02em] text-white/90">{city}</span>}
    </div>
  );
}
