/**
 * Service worker: caches the app shell so the app starts instantly and can be
 * installed. Only same-origin app files are handled; requests to Spotify
 * (API and accounts) never touch the cache.
 *
 * Strategy: network first, cache as fallback. Updates arrive on the next load
 * without a manual version bump; the cache only matters when offline.
 */

const CACHE = 'music-scanner-v10';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './src/styles.css',
  './src/main.js',
  './src/config.js',
  './src/core/async.js',
  './src/core/card.js',
  './src/core/diagnostics.js',
  './src/core/queue.js',
  './src/core/scan-gate.js',
  './src/core/track-id.js',
  './src/game/game-controller.js',
  './src/game/round-service.js',
  './src/game/round-watcher.js',
  './src/scanner/camera.js',
  './src/scanner/qr-scanner.js',
  './src/spotify/api-client.js',
  './src/spotify/auth.js',
  './src/spotify/errors.js',
  './src/spotify/pkce.js',
  './src/spotify/player-api.js',
  './src/storage/json-store.js',
  './src/storage/settings-store.js',
  './src/ui/confetti.js',
  './src/ui/device-picker.js',
  './src/ui/dom.js',
  './src/ui/error-messages.js',
  './src/ui/game-view.js',
  './src/ui/settings-screen.js',
  './src/ui/strings.js',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
];

const SHELL_URLS = new Set(APP_SHELL.map((path) => new URL(path, self.location.href).href));

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Spotify and everything else: untouched.

  // Navigations may carry ?code=… from the login redirect; they map to the shell page.
  const cacheKey = request.mode === 'navigate' ? new URL('./', self.location.href).href : url.origin + url.pathname;
  if (!SHELL_URLS.has(cacheKey)) return;

  event.respondWith(networkFirst(request, cacheKey));
});

/**
 * @param {Request} request
 * @param {string} cacheKey
 */
async function networkFirst(request, cacheKey) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(cacheKey, response.clone());
    return response;
  } catch {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
    throw new Error(`Offline and not cached: ${cacheKey}`);
  }
}
