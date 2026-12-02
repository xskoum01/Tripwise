import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Destination photos resolved from Wikimedia Commons (with attribution).
    remotePatterns: [
      { protocol: "https", hostname: "upload.wikimedia.org", pathname: "/wikipedia/commons/**" },
      { protocol: "https", hostname: "thumb.wikimedia.org", pathname: "/wikipedia/commons/**" },
    ],
  },
};

export default nextConfig;
