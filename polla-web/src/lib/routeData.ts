import { POLLA_EDITION_STATUS } from '@helper/polla/types/game.type';
import { lotteriesQueryOptions, schedulesQueryOptions } from '@/hooks/fetchs/useCatalogs';
import { editionPagesQueryOptions, editionsQueryOptions } from '@/hooks/fetchs/usePollaData';
import { ROUTES } from '@/types/routes.type';
import { queryClient } from './queryClient';

const noop = () => {};

/** Ediciones que muestra el selector de Jugadas (`useBetsEdition({ limit: 5 })`). */
const BETS_EDITION_LIMIT = 5;

/**
 * Queries que cada ruta pinta primero, con las mismas claves que sus hooks.
 * `org` es la organización del usuario de la sesión. Módulo aparte, cargado con
 * import dinámico desde `startAuthBoot`: los hooks no entran al bundle inicial
 * (el login no los usa).
 */
const ROUTE_DATA: Partial<Record<string, (org: string) => void>> = {
  [ROUTES.BETS]: (org) => {
    const params = { polla_organization_id: org };
    queryClient.infiniteQuery(editionPagesQueryOptions(params, BETS_EDITION_LIMIT)).catch(noop);
    queryClient.query(lotteriesQueryOptions(params)).catch(noop);
    queryClient.query(schedulesQueryOptions(params)).catch(noop);
  },
  [ROUTES.MAKE_BET]: (org) => {
    const params = { polla_organization_id: org };
    const active = { status: POLLA_EDITION_STATUS.ACTIVE, polla_organization_id: org };
    queryClient.query(editionsQueryOptions({ ...active, loadable: true })).catch(noop);
    queryClient.query(editionsQueryOptions(active)).catch(noop);
    queryClient.query(lotteriesQueryOptions(params)).catch(noop);
    queryClient.query(schedulesQueryOptions(params)).catch(noop);
  },
};

export function prefetchRouteData(route: string, org: string): void {
  ROUTE_DATA[route]?.(org);
}
