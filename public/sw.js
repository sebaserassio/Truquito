// Service worker mínimo: permite instalar la app y acelera la carga de recursos pesados (fuentes, cartas).
// Nunca toca la API, los eventos en vivo (SSE) ni el HTML/JS/CSS de la app (siempre de la red, para ver cambios al instante).
const CACHE = 'truquito-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (!/^\/(vendor|img)\//.test(u.pathname) && !/^\/icon.*\.png$/.test(u.pathname)) return; // solo recursos estáticos pesados
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(r);
    if (hit) return hit;
    const res = await fetch(r);
    if (res.ok) c.put(r, res.clone());
    return res;
  }));
});
