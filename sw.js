// Reconstructed local service worker; not the original Sites file.
const CACHE = "meterwise-local-v10";
const FILES = [
  "./",
  "./index.html",
  "./style.css",
  "./engine.js",
  "./history.js",
  "./settings.js",
  "./app.js",
  "./backup-worker.js",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable.png",
];
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) =>
        c.addAll(FILES.map((file) => new Request(file, { cache: "reload" }))),
      ),
  ),
);
self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
});
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("meterwise-local-") && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (e) => {
  if (
    e.request.method !== "GET" ||
    new URL(e.request.url).origin !== self.location.origin
  )
    return;
  // Serve a coherent installed shell, including navigations while an update waits.
  const url = new URL(e.request.url);
  const file = FILES.find(
    (f) => new URL(f, self.registration.scope).pathname === url.pathname,
  );
  if (!file) return;
  e.respondWith(
    caches
      .open(CACHE)
      .then(async (cache) => (await cache.match(file)) || fetch(e.request)),
  );
});
