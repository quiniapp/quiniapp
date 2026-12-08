import { ROUTES } from '@/types/routes.type';

/**
 * El import de cada pantalla, compartido entre `lazyPages.tsx` (React.lazy) y la
 * precarga del arranque (`lib/startAuthBoot.ts`), que pide el chunk de la ruta
 * actual en paralelo con la llamada de auth.
 */
export const loadBets = () => import('@/features/bets');
export const loadMakeBet = () => import('@/features/make-bet');
export const loadManageBets = () => import('@/features/manage-bets');
export const loadEditions = () => import('@/features/editions');
export const loadResults = () => import('@/features/results');
export const loadUsers = () => import('@/features/users');
export const loadCatalogs = () => import('@/features/catalogs');
export const loadOrganizations = () => import('@/features/organizations');
export const loadGroups = () => import('@/features/groups');
export const loadCheckTicket = () => import('@/features/check-ticket');
export const loadCurrentAccount = () => import('@/features/current-account');
export const loadChangePassword = () => import('@/features/change-password');
export const loadSettings = () => import('@/features/settings');
export const loadSales = () => import('@/features/sales');
export const loadPrizes = () => import('@/features/prizes');

export const ROUTE_CHUNKS: Partial<Record<string, () => Promise<unknown>>> = {
  [ROUTES.BETS]: loadBets,
  [ROUTES.MAKE_BET]: loadMakeBet,
  [ROUTES.MANAGE_BETS]: loadManageBets,
  [ROUTES.EDITIONS]: loadEditions,
  [ROUTES.RESULTS]: loadResults,
  [ROUTES.USERS]: loadUsers,
  [ROUTES.CATALOGS]: loadCatalogs,
  [ROUTES.ORGANIZATIONS]: loadOrganizations,
  [ROUTES.GROUPS]: loadGroups,
  [ROUTES.CHECK_TICKET]: loadCheckTicket,
  [ROUTES.CURRENT_ACCOUNT]: loadCurrentAccount,
  [ROUTES.CHANGE_PASSWORD]: loadChangePassword,
  [ROUTES.SETTINGS]: loadSettings,
  [ROUTES.SALES]: loadSales,
  [ROUTES.PRIZES]: loadPrizes,
};
