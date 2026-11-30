const CACHE_SCOPE = new URL(self.registration.scope).pathname.replace(/[^a-z0-9]/gi, "_");
const CACHE_PREFIX = `music-scanner-${CACHE_SCOPE}-`;
const CACHE_NAME = `${CACHE_PREFIX}v1`;
const APP_FILES = [
  "./",
  "./index.html",
  "./app.js",
  "./config.js",
  "./style.css",
  "./manifest.json",
  "./icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_FILES))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    ))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const requestUrl = new URL(request.url);
  if (request.method !== "GET" || requestUrl.origin !== self.location.origin) {
    return;
  }

  const appFileUrls = APP_FILES.map((path) => new URL(path, self.registration.scope).href);
  if (!appFileUrls.includes(requestUrl.href)) {
    return;
  }

  event.respondWith(
    caches.match(request).then((cachedResponse) => cachedResponse || fetch(request))
  );
});
