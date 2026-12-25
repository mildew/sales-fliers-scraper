import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Recipe search caches one Edamam page for 30 days via `'use cache'`.
  cacheComponents: true,
  serverExternalPackages: [
    "pdfjs-dist",
    "tesseract.js",
    "sharp",
    "@tesseract.js-data/eng",
  ],
  // Native workers/wasm used by the deal-search route are not statically
  // imported, so make sure Vercel bundles them into that function.
  outputFileTracingIncludes: {
    "/api/deals/search": [
      "./node_modules/tesseract.js/**/*",
      "./node_modules/tesseract.js-core/**/*",
      "./node_modules/@tesseract.js-data/**/*",
      "./node_modules/pdfjs-dist/**/*",
      "./node_modules/sharp/**/*",
      "./node_modules/@img/**/*",
      "./node_modules/@napi-rs/**/*",
    ],
  },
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
