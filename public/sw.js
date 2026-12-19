// Cache del gioco: carte, voce, font e immagini si scaricano una volta sola e poi partono subito
// (anche con la rete del salotto che zoppica). Il codice dell'app va sempre in rete per primo,
// così un aggiornamento arriva subito; senza rete si usa l'ultima copia.
const STATIC = 'lupus-static-v1';
const CODE = 'lupus-code-v1';

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CODE).then((c) => c.addAll(['/']).catch(() => {}))); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (![STATIC, CODE].includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

const isStatic = (p) => /^\/(carte|img|voice|vendor\/fonts)\//.test(p) || /\.(webp|png|jpg|svg|mp3|woff2)$/.test(p);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws/')) return;
  if (url.pathname === '/voice/voci.json') return; // elenco delle voci: sempre aggiornato
  if (req.mode === 'navigate') {
    // pagine (anche /ABCD e /ABCD/tv): rete, altrimenti la copia dell'app
    e.respondWith(fetch(req).then((r) => { if (r.ok) { const c = r.clone(); caches.open(CODE).then((k) => k.put('/', c)); } return r; })
      .catch(() => caches.match('/', { cacheName: CODE })));
    return;
  }
  if (isStatic(url.pathname)) {
    // prima la copia in cache, intanto si aggiorna in sottofondo
    e.respondWith(caches.open(STATIC).then(async (c) => {
      const hit = await c.match(req);
      const net = fetch(req).then((r) => { if (r.ok && r.status === 200) c.put(req, r.clone()); return r; }).catch(() => null);
      if (hit) { e.waitUntil(net); return hit; }
      return (await net) || Response.error();
    }));
    return;
  }
  // codice (js, css, json): rete per prima, la cache solo senza rete
  e.respondWith(fetch(req).then((r) => { if (r.ok && r.status === 200) { const c = r.clone(); caches.open(CODE).then((k) => k.put(req, c)); } return r; })
    .catch(() => caches.match(req, { cacheName: CODE }).then((r) => r || Response.error())));
});
