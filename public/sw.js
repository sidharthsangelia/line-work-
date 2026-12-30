// Offline play. Pages come from the network when there is one; built files have hashed names, so a cached copy is always right.
const CACHE = 'linework-v1';

self.addEventListener('install', (e) => {
  // The first page loads its files before this worker is in charge, so fetch them here too.
  const fill = async () => {
    const cache = await caches.open(CACHE);
    const page = await fetch('/', { cache: 'no-cache' });
    const files = (await page.clone().text()).match(/\/assets\/[^"']+/g) ?? [];
    await cache.addAll(files);
    await cache.put('/', page);
    await self.skipWaiting();
  };
  e.waitUntil(fill());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('linework-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const keep = async (key, res) => {
  if (res.ok || res.type === 'opaque') await (await caches.open(CACHE)).put(key, res);
};

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  const mine = url.origin === location.origin;
  const font = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (request.method !== 'GET' || (!mine && !font) || url.pathname.startsWith('/_vercel/')) return;

  if (request.mode === 'navigate') {
    // Challenge links differ only in their query, so they share one cached page.
    e.respondWith(
      fetch(request)
        .then((res) => {
          e.waitUntil(keep(url.pathname, res.clone()));
          return res;
        })
        .catch(async () => (await caches.match(url.pathname)) ?? (await caches.match('/')) ?? Response.error()),
    );
    return;
  }
  const hashed = font || url.pathname.startsWith('/assets/');
  e.respondWith(
    // Servers may answer with Vary: Origin, which would hide the stored copy from module scripts.
    caches.match(request, { ignoreVary: true }).then((hit) => {
      if (hit && hashed) return hit;
      return fetch(request)
        .then((res) => {
          e.waitUntil(keep(request, res.clone()));
          return res;
        })
        .catch(() => hit ?? Response.error());
    }),
  );
});
