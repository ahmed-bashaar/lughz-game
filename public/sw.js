// Keeps every file the game fetches, so repeat visits start instantly and offline games work.
// Pages: network first, so a new version is picked up at once; the copy kept is the offline fallback.
// Built code under assets/ has a hash in its name and never changes: cache first.
// Art, models, surfaces and audio asked for with a content hash (?v=...) never change at that address: cache first,
// and older versions of the same file are dropped. Without a hash: the copy kept, refreshed in the background.
const CACHE = 'lughz-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (req.mode === 'navigate') e.respondWith(networkFirst(req));
  else if (url.pathname.includes('/assets/')) e.respondWith(cacheFirst(req));
  else if (/\/(art|models|tex|audio|icons)\//.test(url.pathname)) e.respondWith(url.searchParams.has('v') ? versioned(req) : staleWhileRevalidate(req));
});

async function versioned(req) {
  const cache = await caches.open(CACHE);
  const key = new Request(req.url);
  const range = req.headers.get('range');
  const hit = await cache.match(key);
  if (hit) return range ? slice(hit, range) : hit;
  if (range) {
    // Audio asks in pieces: keep the whole file for next time, answer this piece from the network.
    keep(cache, key);
    return fetch(req);
  }
  return (await keep(cache, key)) ?? Response.error();
}

/** Fetch and store a versioned file, dropping any other version of it. */
async function keep(cache, key) {
  const res = await fetch(key).catch(() => undefined);
  if (res?.status !== 200) return res;
  await cache.put(key, res.clone());
  const path = new URL(key.url).pathname;
  for (const old of await cache.keys()) if (old.url !== key.url && new URL(old.url).pathname === path) cache.delete(old);
  return res;
}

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
