/* Apagado del service worker (build con ENABLE_SW=false): borra las cachés, se
 * desregistra y recarga las pestañas para que vuelvan a la red. Las que tenían
 * el SW anterior lo reciben en su próximo chequeo de actualización. */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('app-')) await caches.delete(key);
      }
      // client.navigate() solo sirve con pestañas que este SW controla.
      await self.clients.claim();
      const clients = await self.clients.matchAll({ type: 'window' });
      await self.registration.unregister();
      for (const client of clients) client.navigate(client.url);
    })()
  );
});
