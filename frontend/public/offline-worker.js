const CACHE = "optibud-offline-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("message", event => {
  if (event.data?.type !== "cache-shell" || !Array.isArray(event.data.assets)) return;
  const assets = event.data.assets.filter(value => typeof value === "string" && value.startsWith("/_next/static/"));
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(["/offline", ...assets])).then(
    () => event.ports[0]?.postMessage(true), () => event.ports[0]?.postMessage(false)
  ));
});
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin ||
      (url.pathname !== "/offline" && !url.pathname.startsWith("/_next/static/"))) return;
  event.respondWith(fetch(event.request).catch(async () => (await caches.match(event.request, {ignoreSearch: true})) || Response.error()));
});
