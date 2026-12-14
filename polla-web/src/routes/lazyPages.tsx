import { lazy } from 'react';
import {
  loadBets,
  loadCatalogs,
  loadChangePassword,
  loadCheckTicket,
  loadCurrentAccount,
  loadEditions,
  loadGroups,
  loadMakeBet,
  loadManageBets,
  loadOrganizations,
  loadPrizes,
  loadResults,
  loadSales,
  loadSettings,
  loadUsers,
} from '@/routes/chunks';

/**
 * Pantallas lazy del router. Viven aparte de `route.tsx` para que ese archivo
 * no mezcle componentes con la tabla de rutas (fast refresh). Los loaders son
 * los de `chunks.ts`, que también usa el arranque para precargar el chunk de
 * la ruta actual.
 */
export const BetsPage = lazy(loadBets);
export const MakeBetPage = lazy(loadMakeBet);
export const ManageBetsPage = lazy(loadManageBets);
export const EditionsPage = lazy(loadEditions);
export const ResultsPage = lazy(loadResults);
export const UsersPage = lazy(loadUsers);
export const CatalogsPage = lazy(loadCatalogs);
export const OrganizationsPage = lazy(loadOrganizations);
export const GroupsPage = lazy(loadGroups);
export const CheckTicketPage = lazy(loadCheckTicket);
export const CurrentAccountPage = lazy(loadCurrentAccount);
export const ChangePasswordPage = lazy(loadChangePassword);
export const SettingsPage = lazy(loadSettings);
export const SalesPage = lazy(loadSales);
export const PrizesPage = lazy(loadPrizes);
