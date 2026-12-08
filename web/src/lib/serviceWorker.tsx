import { toast } from 'react-hot-toast';

/**
 * Service worker (`scripts/sw/`): la visita repetida pinta desde caché, sin
 * esperar a la red. Solo en el build de producción; con `ENABLE_SW=false` el
 * build trae un sw.js de apagado y acá se desregistra lo que hubiera.
 *
 * Una versión nueva no se activa sola mientras haya pestañas abiertas
 * (mezclaría chunks): queda esperando, se ofrece con el toast "Actualizar" y
 * entra sola cuando se cierran todas. No se activa antes del primer render:
 * Chrome posterga `skipWaiting` mientras el worker viejo atiende la carga de
 * la página (de 1 s a minutos), y esperarlo demoraba el arranque.
 */
const SW_URL = '/sw.js';
const UPDATE_EVERY_MS = 15 * 60_000;

const supported = () => import.meta.env.PROD && 'serviceWorker' in navigator;

let reloading = false;
function reloadWhenActivated() {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });
}

function activate(worker: ServiceWorker) {
  // Otra pestaña ya la activó: no va a haber controllerchange, alcanza con recargar.
  if (worker.state !== 'installed') {
    window.location.reload();
    return;
  }
  reloadWhenActivated();
  worker.postMessage('SKIP_WAITING');
}

function offerUpdate(worker: ServiceWorker) {
  toast(
    (t) => (
      <span className="flex items-center gap-3">
        Nueva versión disponible
        <button
          type="button"
          className="font-semibold underline underline-offset-2"
          onClick={() => {
            toast.dismiss(t.id);
            activate(worker);
          }}
        >
          Actualizar
        </button>
      </span>
    ),
    { id: 'sw-update', duration: Infinity }
  );
}

function watchUpdates(registration: ServiceWorkerRegistration) {
  // Versión que quedó esperando de antes (otra pestaña abierta o una recarga).
  // Sin controller es la primera instalación: no hay versión vieja que cambiar.
  if (registration.waiting && navigator.serviceWorker.controller) {
    offerUpdate(registration.waiting);
  }
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(worker);
    });
  });
  const check = () => void registration.update().catch(() => {});
  window.setInterval(check, UPDATE_EVERY_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
}

async function removeServiceWorkers() {
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((r) => r.unregister()));
  for (const key of await caches.keys()) {
    if (key.startsWith('app-')) await caches.delete(key);
  }
}

/** Registra el SW después del `load`, para no competir con la primera carga. */
export function startServiceWorker(): void {
  if (!supported()) return;
  if (!__ENABLE_SW__) {
    void removeServiceWorkers().catch(() => {});
    return;
  }
  const register = () =>
    navigator.serviceWorker
      .register(SW_URL, { scope: '/', updateViaCache: 'none' })
      .then(watchUpdates)
      .catch(() => {});
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
