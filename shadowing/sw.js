/* somedaytalks 쉐도잉 — Service Worker (offline app shell, scope ./shadowing/)
 *
 * Every path is relative to this file (`./`), so the app lives entirely under
 * /vocab-quiz/shadowing/ and never touches the vocab-quiz app at the repo root.
 *
 * Bump CACHE_VERSION after deploying new files so phones pick up the update.
 */
const CACHE_VERSION = "v1.0.0";
const CACHE_PREFIX = "someday-shadowing-";
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./articles.js",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // only our own files
  if (!url.pathname.startsWith(new URL("./", self.location.href).pathname)) return; // only under our scope

  // Page navigations: cached shell first (cache-first), then network.
  if (req.mode === "navigate") {
    event.respondWith(
      caches.match("./index.html").then(cached => {
        if (cached) return cached;
        return fetch(req).then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put("./index.html", copy));
          }
          return res;
        });
      }).catch(() => caches.match("./index.html"))
    );
    return;
  }

  // Everything else: cache-first, fill the cache on a miss.
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(cached => {
      if (cached) return cached;
      return fetch(req).then(res => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
        }
        return res;
      }).catch(() => Response.error());
    })
  );
});
