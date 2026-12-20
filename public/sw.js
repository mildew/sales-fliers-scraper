const CACHE = "grocery-deals-shell-v1";
const SHELL = [
  "/",
  "/deals",
  "/recipes",
  "/manifest.webmanifest",
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/pdf.worker.mjs",
];

async function precache() {
  const cache = await caches.open(CACHE);
  await Promise.all(SHELL.map((url) => cache.add(url).catch(() => {})));
  // Cache the hashed JS/CSS/font chunks referenced by the shell HTML too, so
  // the first offline reload after a visit still boots.
  for (const page of ["/deals", "/"]) {
    try {
      const response = await fetch(page, { cache: "no-store" });
      if (!response.ok) continue;
      const html = await response.clone().text();
      await cache.put(page, response);
      const assets = [...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map(
        (match) => match[1],
      );
      await Promise.all(assets.map((asset) => cache.add(asset).catch(() => {})));
    } catch {
      // Offline during install: the next online navigation will re-cache.
    }
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE && key.startsWith("grocery-deals-"))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            void caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached =
            (await caches.match(request)) ||
            (await caches.match("/deals")) ||
            (await caches.match("/"));
          return cached || Response.error();
        }),
    );
    return;
  }

  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icon") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/pdf.worker.mjs"
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request)
            .then((response) => {
              if (response && response.ok) {
                const copy = response.clone();
                void caches.open(CACHE).then((cache) => cache.put(request, copy));
              }
              return response;
            })
            .catch(() => cached || Response.error()),
      ),
    );
  }
});
