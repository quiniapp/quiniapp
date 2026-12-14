import { dayParseToString } from '@helper/functions/dayDictionary';
import { lotteriesQueryOptions } from '@/hooks/fetchs/lottery/useLotteries';
import { scheduleLotteryQueryOptions } from '@/hooks/fetchs/schedule-lottery/useScheduleLottery';
import { schedulesQueryOptions } from '@/hooks/fetchs/schedule/useSchedules';
import { prefetchRouteChunk } from '@/hooks/usePrefetchRoute';
import { ROUTES } from '@/types/routes.type';
import { apiClient } from './apiClient';
import { classifyStatus, getAuthBoot } from './authBoot';
import { queryClient } from './queryClient';
import { calibrateClockSkew, clearHint } from './sessionHint';

const noop = () => {};

/** Queries que la ruta pinta primero. Mismas claves que sus hooks (queryOptions). */
const ROUTE_DATA: Partial<Record<string, () => void>> = {
  [ROUTES.MAKE_PLAYS]: () => {
    const day = dayParseToString[new Date().getDay()];
    queryClient.query(scheduleLotteryQueryOptions()).catch(noop);
    queryClient.query(schedulesQueryOptions({ day })).catch(noop);
    queryClient.query(lotteriesQueryOptions({ day })).catch(noop);
    queryClient.query(lotteriesQueryOptions()).catch(noop);
  },
};

/**
 * Engancha la llamada de auth que el script de `index.html` disparó antes de
 * cargar el JS, y precarga en paralelo lo que la primera pantalla va a pedir:
 * - refresh en curso → los requests esperan a que termine (si no, cada uno
 *   recibiría 401 y pediría su propio refresh);
 * - Layout y chunk de la ruta actual, ya mismo (el del login, si no hay sesión);
 * - datos de la ruta, apenas la sesión responde ok.
 * Corre una vez, antes del primer render.
 */
export function startAuthBoot(): void {
  const boot = getAuthBoot();
  if (boot.kind === 'none') {
    void import('@/features/login');
    return;
  }

  if (boot.kind === 'refresh' && boot.promise) apiClient.setBootGate(boot.promise);

  const route = location.pathname === ROUTES.HOME ? ROUTES.MAKE_PLAYS : location.pathname;
  // Sin pista lo más probable es un visitante que termina en el login: no se
  // bajan chunks de la app para él.
  if (boot.hasHint) {
    void import('@/components/layout');
    prefetchRouteChunk(route);
  }

  boot.promise
    ?.then(({ kind, status }) => {
      const outcome = classifyStatus(status);
      if (kind === 'refresh') {
        if (outcome === 'ok') calibrateClockSkew(boot.hint);
        if (outcome === 'denied') clearHint();
      }
      if (outcome === 'denied') void import('@/features/login');
      if (outcome === 'ok') ROUTE_DATA[route]?.();
    })
    .catch(noop);
}
