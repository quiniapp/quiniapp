/* Service worker de QuiniApp y Polla. Lo genera scripts/sw/vite-plugin-sw.ts en
 * cada build: reemplaza los dos strings '__SW_…__' por la versión y la lista
 * de precache (el build falla si no los encuentra). */
const VERSION = '__SW_VERSION__';
const PRECACHE = '__SW_PRECACHE__';
const CACHE = `app-${VERSION}`;

// Nunca pasan por el SW: la API (con su sesión y sus errores), Vercel y el SW.
const BYPASS = [/^\/api\//, /^\/api-backup\//, /^\/_vercel\//, /^\/sw\.js$/];
// Con hash en el nombre (inmutables): lo que no esté en el precache, como los
// chunks de PDF, se guarda al pedirlo por primera vez.
const IMMUTABLE = /^\/(?:js|css|images|fonts|assets)\//;
const SHELL = '/index.html';

self.addEventListener('install', (event) => {
  // Sin skipWaiting: la versión nueva espera al toast "Actualizar" o a que se
  // cierren todas las pestañas, así una pestaña abierta no mezcla chunks.
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(
        // Lo que no tiene hash se pide salteando la caché HTTP; los chunks con
        // hash salen de ella si el navegador ya los bajó.
        PRECACHE.map((url) => new Request(url, IMMUTABLE.test(url) ? {} : { cache: 'reload' }))
      )
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('app-') && key !== CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || BYPASS.some((re) => re.test(url.pathname))) return;

  // Navegación de la SPA (rutas sin extensión): el index.html de esta versión,
  // sin esperar a la red.
  if (request.mode === 'navigate' && !url.pathname.includes('.')) {
    event.respondWith(
      caches.match(SHELL, { cacheName: CACHE }).then((cached) => cached || fetch(request))
    );
    return;
  }

  // Assets: caché primero. Si no está y la red da 404 (chunk de un deploy
  // anterior), la respuesta pasa tal cual y `vite:preloadError` recarga.
  event.respondWith(
    (async () => {
      const cached = await caches.match(request, { cacheName: CACHE });
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && IMMUTABLE.test(url.pathname)) {
        const cache = await caches.open(CACHE);
        await cache.put(request, response.clone());
      }
      return response;
    })()
  );
});
