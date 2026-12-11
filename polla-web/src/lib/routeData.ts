import { POLLA_EDITION_STATUS } from '@helper/polla/types/game.type';
import { POLLA_ACCOUNT_ROLES, POLLA_USER_TYPE } from '@helper/polla/types/user.type';
import { lotteriesQueryOptions, schedulesQueryOptions } from '@/hooks/fetchs/useCatalogs';
import {
  doneEditionAccountsQueryOptions,
  editionPagesQueryOptions,
  editionsQueryOptions,
  pendingEditionAccountsQueryOptions,
} from '@/hooks/fetchs/usePollaData';
import { ROUTES } from '@/types/routes.type';
import { queryClient } from './queryClient';

const noop = () => {};

/** Ediciones que muestra el selector de Jugadas (`useBetsEdition({ limit: 5 })`). */
const BETS_EDITION_LIMIT = 5;

/**
 * Queries que cada ruta pinta primero, con las mismas claves que sus hooks.
 * `org` es la organización del usuario de la sesión y `role` su rol (hay rutas
 * que pintan otra cosa según el rol). Módulo aparte, cargado con
 * import dinámico desde `startAuthBoot`: los hooks no entran al bundle inicial
 * (el login no los usa).
 */
const ROUTE_DATA: Partial<Record<string, (org: string, role: POLLA_USER_TYPE) => void>> = {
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
  // Dueño, capitalista y superadmin abren en la cuenta por edición; el pasador y el
  // admin ven otra pantalla. El título de la primera "Polla a liquidar" es el LCP.
  [ROUTES.CURRENT_ACCOUNT]: (org, role) => {
    if (!POLLA_ACCOUNT_ROLES.includes(role)) return;
    const params = { polla_organization_id: org };
    queryClient.query(pendingEditionAccountsQueryOptions(org)).catch(noop);
    queryClient.infiniteQuery(doneEditionAccountsQueryOptions(org)).catch(noop);
    queryClient.query(lotteriesQueryOptions(params)).catch(noop);
    queryClient.query(schedulesQueryOptions(params)).catch(noop);
  },
};

export function prefetchRouteData(route: string, org: string, role: POLLA_USER_TYPE): void {
  ROUTE_DATA[route]?.(org, role);
}
