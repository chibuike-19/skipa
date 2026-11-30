// Shopper service worker (brief §10, AD §8.3). The app shell is precached (versioned by Workbox)
// so Skipa opens offline to Skipa home (D-15); a new version applies on next launch. The barcode
// reader's WebAssembly (about 1 MB, needed only on phones without BarcodeDetector) is not
// precached: it is kept the first time it loads, at check-in, so scanning then works offline
// (brief §11.2). The catalogue lives in IndexedDB, not here. Never intercepted: the API (incl.
// /v1/stream) and Paystack, which are other origins anyway.
/// <reference lib="webworker" />
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: (string | { url: string; revision: string | null })[];
};

precacheAndRoute(self.__WB_MANIFEST);

const WASM_CACHE = 'skipa-wasm';

// Cache first: the file name carries a content hash, so a cached copy never goes stale. Older
// versions are removed when a new one is stored.
registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.endsWith('.wasm'),
  async ({ request }) => {
    const cache = await caches.open(WASM_CACHE);
    const hit = await cache.match(request);
    if (hit !== undefined) return hit;
    const response = await fetch(request);
    if (response.ok) {
      for (const old of await cache.keys()) await cache.delete(old);
      await cache.put(request, response.clone());
    }
    return response;
  },
);
cleanupOutdatedCaches();
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/open-in-chrome/, /^\/v1\//],
  }),
);
