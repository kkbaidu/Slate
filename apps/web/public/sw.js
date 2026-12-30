// Lets the diary open without a connection. It keeps the app's own files only; the shop's data is
// saved by the diary itself, and nothing from /api is ever stored here.
const CACHE = 'slate-shell-v1';

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n)))));
});

async function fromNetworkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const kept = await cache.match(request, { ignoreSearch: true });
    if (kept) return kept;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/_next/static/') || url.pathname === '/diary') event.respondWith(fromNetworkFirst(event.request));
});

// The first visit loaded before this worker did, so the page hands over its file list.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'keep') event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(event.data.urls)));
});
