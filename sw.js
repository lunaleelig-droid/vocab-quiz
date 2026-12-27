/* 우리집 단어 퀴즈 — Service Worker (offline, cache-first)
 *
 * Every path is relative to this file (`./`), so the app works unchanged from:
 *   · a GitHub Pages project site under /<repo>/
 *   · Netlify Drop (zip dropped at the site root)
 *   · Cloudflare Pages (zip uploaded at the project root)
 *
 * After you deploy new files, bump CACHE_VERSION below so phones pick up the update.
 */
const CACHE_VERSION = "v1.0.0";
const CACHE_PREFIX = "vocab-quiz-";
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

const APP_SHELL = [
  "./",
  "./index.html",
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

  // Page navigations: serve the cached app shell first (cache-first), then network.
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

  // Everything else (icons, manifest, etc.): cache-first, fill the cache on a miss.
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
