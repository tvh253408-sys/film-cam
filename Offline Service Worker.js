/**
 * Film Cam — Offline Service Worker (sw.js)
 * --------------------------------------------------------------------------
 * Caches the app shell (index.html, manifest.json, icon.svg) and read-only
 * CDN assets (Tailwind, Google Fonts, Tone.js) so the camera app can launch
 * even without an internet connection after the first visit.
 *
 * Privacy note: This service worker NEVER intercepts, records, or sends
 * your photos, camera feed, or local Film Roll to any server.
 */

const CACHE_NAME = 'film-cam-pwa-v1';

// Core files that make up the local app shell
const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon.svg'
];

// Trusted read-only CDN hosts used strictly for styling, fonts, and shutter audio
const ALLOWED_EXTERNAL_HOSTS = [
  'cdn.tailwindcss.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdnjs.cloudflare.com'
];

/**
 * Determine if a cross-origin request is from an allowed read-only CDN host.
 */
function isAllowedExternalAsset(url) {
  try {
    return ALLOWED_EXTERNAL_HOSTS.includes(url.hostname);
  } catch (err) {
    return false;
  }
}

/**
 * Install Event: Pre-cache the core app shell files for fast offline launch.
 */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => {
        // Cache each asset individually so one missing optional file won't abort installation
        return Promise.allSettled(
          APP_SHELL_ASSETS.map((assetUrl) => cache.add(assetUrl))
        );
      })
      .then(() => self.skipWaiting())
      .catch(() => {
        // Fail silently if cache storage is unavailable in private browsing modes
      })
  );
});

/**
 * Activate Event: Remove outdated caches from previous versions of the app.
 */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheKeys) =>
        Promise.all(
          cacheKeys
            .filter((key) => key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
      .catch(() => {
        // Continue activation safely
      })
  );
});

/**
 * Fetch Event:
 * - HTML navigation requests use Network-First (gets updates when online,
 *   falls back to cached index.html when offline).
 * - Local app files & allowed CDN assets use Stale-While-Revalidate so they
 *   load instantly offline and stay up to date when online.
 */
self.addEventListener('fetch', (event) => {
  const request = event.request;

  // Only cache standard HTTP/HTTPS GET requests
  if (request.method !== 'GET') return;

  let requestUrl;
  try {
    requestUrl = new URL(request.url);
  } catch (err) {
    return;
  }

  if (requestUrl.protocol !== 'http:' && requestUrl.protocol !== 'https:') {
    return;
  }

  const isSameOrigin = requestUrl.origin === self.location.origin;
  const isExternalAllowed = !isSameOrigin && isAllowedExternalAsset(requestUrl);

  if (!isSameOrigin && !isExternalAllowed) {
    return;
  }

  // Strategy 1: Network-first for HTML page navigations
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put('./index.html', responseClone).catch(() => {});
            });
          }
          return networkResponse;
        })
        .catch(() => {
          return caches.match('./index.html').then((cachedPage) => {
            return cachedPage || caches.match('./');
          });
        })
    );
    return;
  }

  // Strategy 2: Cache-first / stale-while-revalidate for static assets & CDNs
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      const networkFetch = fetch(request)
        .then((networkResponse) => {
          // Cache valid standard (200) or opaque cross-origin (type === 'opaque') responses
          if (
            networkResponse &&
            (networkResponse.status === 200 || networkResponse.type === 'opaque')
          ) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, responseClone).catch(() => {});
            });
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || networkFetch;
    })
  );
});