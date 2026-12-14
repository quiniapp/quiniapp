import { useCallback } from 'react';
import { ROUTES } from '@/types/routes.type';

/**
 * Mapa de rutas a sus módulos lazy para prefetch
 *
 * Cada ruta apunta a la función de import() que carga su chunk
 * Esto permite pre-cargar módulos antes del click
 *
 * IMPORTANTE: Usa el enum ROUTES para type-safety y mantenibilidad
 * Si cambias una ruta en routes.type.ts, se actualiza automáticamente aquí
 */
const ROUTE_PREFETCH_MAP: Partial<Record<ROUTES, () => Promise<any>>> = {
  [ROUTES.MAKE_PLAYS]: () => import('@/pages/MakePlays'),
  [ROUTES.PLAYS_AND_HITS]: () => import('@/pages/plays-and-hits'),
  [ROUTES.TERMINAL_TICKET]: () => import('@/pages/terminal-ticket'),
  [ROUTES.RESULTS]: () => import('@/pages/results'),
  [ROUTES.CURRENT_ACCOUNT]: () => import('@/pages/current-account'),
  [ROUTES.SCHEDULES]: () => import('@/pages/shifts'),
  [ROUTES.USERS]: () => import('@/pages/users'),
  [ROUTES.USERS_LIST]: () => import('@/pages/user-list'),
  [ROUTES.REPORTS]: () => import('@/pages/reports'),
  [ROUTES.SETTINGS]: () => import('@/pages/settings'),
  [ROUTES.UPCOMING_LOTTERIES]: () => import('@/pages/upcoming-lotteries'),
  [ROUTES.LOTTERIES]: () => import('@/pages/Lotteries'),
  [ROUTES.ORGANIZATIONS]: () => import('@/pages/organizations'),
  [ROUTES.GROUPS]: () => import('@/pages/groups'),
  [ROUTES.NEW_USER]: () => import('@/pages/new-user.tsx'),
  [ROUTES.RESET_PASSWORD]: () => import('@/pages/ResetPassword'),
};

/** Rutas ya pedidas en esta carga de la página (un import por ruta). */
const prefetchedRoutes = new Set<string>();

/**
 * Pide el chunk de una ruta en segundo plano. Lo usan el sidebar (hover) y el
 * arranque, que precarga la ruta actual en paralelo con la llamada de auth.
 */
export function prefetchRouteChunk(route: string | ROUTES): void {
  const routePath = route.toString();
  if (prefetchedRoutes.has(routePath)) return;

  const importFn = ROUTE_PREFETCH_MAP[routePath as ROUTES];
  if (!importFn) return; // ruta sin lazy load (login) o fuera del mapa

  // Marcar antes de pedir: evita imports duplicados
  prefetchedRoutes.add(routePath);
  importFn().catch((error) => {
    // Error al cargar: se saca del set para reintentar en el próximo hover
    prefetchedRoutes.delete(routePath);
    console.warn(`[Prefetch] ✗ Error pre-cargando ${routePath}:`, error);
  });
}

/**
 * Hook para prefetch de rutas lazy
 *
 * Optimización de performance que pre-carga chunks de rutas cuando
 * el usuario hace hover sobre links del sidebar.
 *
 * Beneficios:
 * - Ganancia de 200-500ms en tiempo de respuesta al hacer click
 * - Navegación instantánea si el chunk ya está cargado
 * - Solo carga una vez por ruta (cachea en memoria)
 * - No afecta performance si el usuario no hace hover
 * - Type-safe: usa enum ROUTES para validación de tipos
 *
 * @example
 * ```tsx
 * const prefetch = usePrefetchRoute();
 *
 * // Usando enum (recomendado - type-safe)
 * <a
 *   onMouseEnter={() => prefetch(ROUTES.MAKE_PLAYS)}
 *   onClick={() => navigate(ROUTES.MAKE_PLAYS)}
 * >
 *   Hacer Jugadas
 * </a>
 *
 * // Usando string (también soportado)
 * <a
 *   onMouseEnter={() => prefetch('/make-plays')}
 *   onClick={() => navigate('/make-plays')}
 * >
 *   Hacer Jugadas
 * </a>
 * ```
 */
export function usePrefetchRoute() {
  return useCallback((route: string | ROUTES) => prefetchRouteChunk(route), []);
}
