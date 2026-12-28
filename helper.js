/* Lets the album open without internet: it keeps the page itself. The photos are kept by the page (door.js), and what is scrambled is never kept here. */
const NAME = 'page-1', PAGE = ['./', 'door.js', 'lock.js', 'words.js', 'album.js', 'streets.js', 'album.css', 'maplibre-gl.css', 'maplibre-gl.js', 'maplibre-gl-worker.js', 'album.webmanifest', 'icon.svg', 'icon-180.png', 'icon-512.png'];

addEventListener('install', e => e.waitUntil((async () => { await (await caches.open(NAME)).addAll(PAGE.map(f => new Request(f, { cache: 'reload' }))); await skipWaiting(); })()));
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('fetch', e => {
  const { request } = e, url = new URL(request.url), base = new URL('./', location.href);
  if (request.method !== 'GET' || !url.href.startsWith(base.href) || url.pathname.startsWith(`${base.pathname}a/`)) return;
  e.respondWith(answer(request, e));
});

/** The kept page at once, and a newer one for the next time. */
async function answer(request, e) {
  const store = await caches.open(NAME), key = request.mode === 'navigate' ? new URL('./', location.href).href : request.url, old = await store.match(key, { ignoreSearch: true });
  const fresh = fetch(request.mode === 'navigate' ? key : request).then(r => { if (r.ok && old) e.waitUntil(store.put(key, r.clone())); return r; });
  if (!old) return fresh;
  e.waitUntil(fresh.catch(() => {}));
  return old;
}
