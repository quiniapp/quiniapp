import { useSyncExternalStore } from 'react';

/**
 * Patrón de la ruta actual para la dimensión Route de Speed Insights
 * (`/make-plays`; `/[*]` para una URL que no existe).
 *
 * Lo escribe `RouteReporter`, dentro del router, y lo lee `<SpeedInsights>`,
 * que se monta fuera de él: si se remontara junto con el router, el paquete no
 * volvería a enganchar `setRoute` y el route quedaría fijo en el primero.
 *
 * Arranca con el pathname de la carga para que la primera medición ya lleve
 * route. Nunca vale `null`: con `route={null}` el paquete no inyecta el script.
 */
let currentRoute: string | undefined =
  typeof window === 'undefined' ? undefined : window.location.pathname;

const listeners = new Set<() => void>();

export function setSpeedInsightsRoute(route: string): void {
  if (route === currentRoute) return;
  currentRoute = route;
  listeners.forEach((listener) => listener());
}

export function getSpeedInsightsRoute(): string | undefined {
  return currentRoute;
}

export function subscribeSpeedInsightsRoute(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSpeedInsightsRoute(): string | undefined {
  return useSyncExternalStore(subscribeSpeedInsightsRoute, getSpeedInsightsRoute);
}
