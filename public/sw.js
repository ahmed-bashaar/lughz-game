// Keeps every file the game fetches, so repeat visits start instantly and offline games work.
// Pages: network first, so a new version is picked up at once; the copy kept is the offline fallback.
// Built code under assets/ has a hash in its name and never changes: cache first.
// Art, models, surfaces and audio: served from the copy kept, refreshed in the background for next time.
const CACHE = 'lugz-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (req.mode === 'navigate') e.respondWith(networkFirst(req));
  else if (url.pathname.includes('/assets/')) e.respondWith(cacheFirst(req));
  else if (/\/(art|models|tex|audio)\//.test(url.pathname)) e.respondWith(staleWhileRevalidate(req));
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    return (await cache.match(req)) ?? (await cache.match('./')) ?? Response.error();
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE);
  const key = new Request(req.url); // one entry per file, whatever headers asked for it
  const hit = await cache.match(key);
  const fresh = fetch(key)
    .then((res) => {
      if (res.status === 200) cache.put(key, res.clone());
      return res;
    })
    .catch(() => undefined);
  const range = req.headers.get('range');
  if (hit) return range ? slice(hit, range) : hit;
  if (range) return fetch(req); // audio asks in pieces; the full file is kept by the refresh above
  return (await fresh) ?? Response.error();
}

/** Answer a byte-range request (audio seeking, Safari) from a whole file kept in the cache. */
async function slice(res, range) {
  const blob = await res.blob();
  const [, a, b] = /bytes=(\d*)-(\d*)/.exec(range) ?? [];
  const start = a ? Number(a) : Math.max(0, blob.size - Number(b));
  const end = a && b ? Math.min(Number(b), blob.size - 1) : blob.size - 1;
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers: { 'Content-Type': res.headers.get('Content-Type') ?? '', 'Content-Range': `bytes ${start}-${end}/${blob.size}`, 'Content-Length': String(end - start + 1) },
  });
}
