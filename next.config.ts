import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Former Czech route names (bookmarks, shared links). Query strings are kept;
  // trip links (/vylet/<id>) are resolved by src/app/vylet/[id]/page.tsx.
  async redirects() {
    return [
      { source: "/hledat", destination: "/search", permanent: true },
      { source: "/hlidac", destination: "/watchlist", permanent: true },
      { source: "/oblibene", destination: "/favorites", permanent: true },
      { source: "/nastaveni", destination: "/settings", permanent: true },
    ];
  },
  images: {
    // Destination photos resolved from Wikimedia Commons (with attribution).
    remotePatterns: [
      { protocol: "https", hostname: "upload.wikimedia.org", pathname: "/wikipedia/commons/**" },
      { protocol: "https", hostname: "thumb.wikimedia.org", pathname: "/wikipedia/commons/**" },
    ],
  },
};

export default nextConfig;
