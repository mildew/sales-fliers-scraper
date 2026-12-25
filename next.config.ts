import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Recipe search caches one Edamam page for 30 days via `'use cache'`.
  cacheComponents: true,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "www.google.com",
        pathname: "/s2/favicons",
      },
      {
        protocol: "https",
        hostname: "edamam-product-images.s3.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "*.edamam.com",
      },
    ],
  },
};

export default nextConfig;
