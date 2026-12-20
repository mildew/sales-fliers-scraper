"use client";

import dynamic from "next/dynamic";

// Deep-linkable alias for the deals/list home page.
const HomeContent = dynamic(
  () => import("../HomeContent").then((mod) => mod.default),
  {
    ssr: false,
  },
);

export default function DealsPage() {
  return <HomeContent />;
}
