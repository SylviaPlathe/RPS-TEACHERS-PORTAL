// Ramanujan Teacher Portal — service worker.
//
// Goals: installable app + never serve an outdated version.
//  * Page loads (index.html) are NETWORK-FIRST, so a new deploy is picked up immediately;
//    the cached copy is only used when the device is offline.
//  * /assets/* files have content-hashed names (a new build = new file names), so they are
//    safe to cache-first.
//  * Everything else — Supabase API calls, Google Fonts, manifest, this file — is left to the
//    browser and is never cached or intercepted (so data is always live and POSTs never break).
//  * The cache name includes the build id the page registered us with (?v=...), and old
//    caches are deleted on activation.

const BUILD = new URL(self.location.href).searchParams.get("v") || "dev";
const CACHE = `rps-portal-${BUILD}`;
const MAX_ASSETS = 80;

self.addEventListener("install", () => {
  self.skipWaiting(); // activate the new version right away
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith("rps-") && n !== CACHE).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ASSETS; i++) await cache.delete(keys[i]);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, fonts, etc.

  // Page navigations: network first, cached shell only when offline.
  if (req.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) {
          const cache = await caches.open(CACHE);
          cache.put("/index.html", res.clone());
        }
        return res;
      } catch {
        const cached = await caches.match("/index.html");
        return cached || new Response("You are offline.", { status: 503, headers: { "Content-Type": "text/plain" } });
      }
    })());
    return;
  }

  // Hashed build output and icons: cache first.
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/")) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) {
        cache.put(req, res.clone());
        trim(cache);
      }
      return res;
    })());
  }
});
