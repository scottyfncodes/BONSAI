/*
 * Offline support. The build replaces the two placeholders below with this
 * build's id and the files the game needs to start.
 *
 * Pages come from the network first, so a new release shows up on the next
 * visit; without a connection the last one opens instead. Hashed assets never
 * change, so they are served from the cache.
 */
const CACHE = 'bonsai-__BUILD__';
const FILES = __FILES__;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      // Keep the previous release too: a tab still running it may ask for its files.
      const ours = (await caches.keys()).filter((k) => k.startsWith('bonsai-') && k !== CACHE);
      await Promise.all(ours.slice(0, -1).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    e.respondWith(page(req));
    return;
  }
  e.respondWith(asset(req, url));
});

async function page(req) {
  const cache = await caches.open(CACHE);
  try {
    const fresh = await fetch(req, { signal: AbortSignal.timeout(4000) });
    if (fresh.ok) await cache.put('/', fresh.clone());
    return fresh;
  } catch {
    return (await cache.match('/')) ?? Response.error();
  }
}

async function asset(req, url) {
  const hit = await caches.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && url.pathname.startsWith('/assets/')) {
    const cache = await caches.open(CACHE);
    await cache.put(req, res.clone());
  }
  return res;
}
