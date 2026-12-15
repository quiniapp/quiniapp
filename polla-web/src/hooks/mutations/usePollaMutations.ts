import {
  IPollaBetEntityFront,
  IPollaCurrentAccountEntityFront,
  IPollaEditionLiquidationResult,
  IPollaGroupEditionAccountEntity,
  IPollaGroupEditionMovement,
  IPollaProcessResult,
  IPollaRepeatResult,
  POLLA_PAYMENT_STATUS,
} from '@helper/polla/types/game.type';
import {
  IGenerateEditionLiquidationPayload,
  IPollaAccountMovementPayload,
  IPollaAccountMovementUpdatePayload,
  IPollaCurrentAccountPaymentsPayload,
  ILiquidatePollaGroupEditionPayload,
  ILiquidatePollaGroupEditionsPayload,
  IUpdatePollaGroupMovementPayload,
} from '@helper/polla/schemas/game.schema';
import { BACKEND_ROUTES } from '@/routes/backend-routes';
import { useApiMutation } from '../useApi';

// ------------------------------------------------------------- catálogos

const catalogKeys = ['polla-organizations', 'polla-groups', 'polla-lotteries', 'polla-schedules'];

export const useCreateOrganization = () =>
  useApiMutation<
    unknown,
    {
      organization: { name: string };
      capitalist: {
        name: string;
        last_name?: string | null;
        username: string;
        password: string;
        email?: string | null;
        phone?: number | null;
      };
    }
  >('post', BACKEND_ROUTES.organization.base, {
    invalidate: ['polla-organizations'],
    successMessage: 'Organización y capitalista creados',
  });

export const useResetCapitalistPassword = () =>
  useApiMutation<unknown, { id: string; password: string }>(
    'post',
    ({ id }) => BACKEND_ROUTES.organization.resetCapitalist(id),
    { successMessage: 'Contraseña del capitalista blanqueada' }
  );

export const useUpdateOrganization = () =>
  useApiMutation<unknown, { id: string; name: string }>(
    'put',
    ({ id }) => BACKEND_ROUTES.organization.id(id),
    { invalidate: ['polla-organizations'], successMessage: 'Organización actualizada' }
  );

export const useDeleteOrganization = () =>
  useApiMutation<unknown, { id: string }>(
    'delete',
    ({ id }) => BACKEND_ROUTES.organization.id(id),
    { invalidate: ['polla-organizations'], successMessage: 'Organización eliminada' }
  );

export interface NewGroupAdmin {
  name: string;
  last_name?: string | null;
  username: string;
  password: string;
  email?: string | null;
  phone?: number | null;
  /** % de ganancia al liquidar el grupo; sin valor se carga a mano. */
  admin_percentage?: number | null;
}

/** El grupo nace con su admin, como la organización con su capitalista. */
export const useCreateGroup = () =>
  useApiMutation<unknown, { group: { name: string }; admin: NewGroupAdmin }>(
    'post',
    BACKEND_ROUTES.group.base,
    {
      invalidate: ['polla-groups', 'polla-users'],
      successMessage: 'Grupo y admin creados',
    }
  );

/** A un grupo sin admin: un admin del modelo anterior (sin grupo) o uno nuevo. */
export const useAssignGroupAdmin = () =>
  useApiMutation<unknown, { id: string; polla_user_id?: string; admin?: NewGroupAdmin }>(
    'post',
    ({ id }) => BACKEND_ROUTES.group.assignAdmin(id),
    { invalidate: ['polla-groups', 'polla-users'], successMessage: 'Admin asignado al grupo' }
  );

export const useUpdateGroup = () =>
  useApiMutation<unknown, { id: string; name: string }>(
    'put',
    ({ id }) => BACKEND_ROUTES.group.id(id),
    { invalidate: ['polla-groups'], successMessage: 'Grupo actualizado' }
  );

/**
 * % de ganancia del admin de un grupo (`PUT /user/:id`, que pide el nombre).
 * Refresca Grupos y la cuenta corriente, que lo usa al liquidar.
 */
export const useUpdateAdminPercentage = () =>
  useApiMutation<unknown, { id: string; name: string; admin_percentage: number | null }>(
    'put',
    ({ id }) => BACKEND_ROUTES.user.id(id),
    {
      invalidate: ['polla-groups', 'polla-users', 'polla-user'],
      successMessage: 'Porcentaje del admin actualizado',
    }
  );

export const useDeleteGroup = () =>
  useApiMutation<unknown, { id: string }>('delete', ({ id }) => BACKEND_ROUTES.group.id(id), {
    invalidate: ['polla-groups', 'polla-users', 'polla-user-search'],
    successMessage: 'Grupo eliminado con su admin, pasadores y jugadores',
  });

export const useCreateLottery = () =>
  useApiMutation('post', BACKEND_ROUTES.lottery.base, {
    invalidate: ['polla-lotteries'],
    successMessage: 'Quiniela creada',
  });

export const useDeleteLottery = () =>
  useApiMutation<unknown, { id: string }>('delete', ({ id }) => BACKEND_ROUTES.lottery.id(id), {
    invalidate: ['polla-lotteries'],
    successMessage: 'Quiniela eliminada',
  });

/** R28: guarda el orden de las quinielas de la organización (todas, en el orden nuevo). */
export const useReorderLotteries = () =>
  useApiMutation<unknown, { polla_lottery_ids: string[]; polla_organization_id?: string }>(
    'put',
    BACKEND_ROUTES.lottery.order,
    { invalidate: ['polla-lotteries', 'polla-editions'], successMessage: 'Orden guardado' }
  );

export const useCreateSchedule = () =>
  useApiMutation('post', BACKEND_ROUTES.schedule.base, {
    invalidate: ['polla-schedules'],
    successMessage: 'Turno creado',
  });

export const useDeleteSchedule = () =>
  useApiMutation<unknown, { id: string }>('delete', ({ id }) => BACKEND_ROUTES.schedule.id(id), {
    invalidate: ['polla-schedules'],
    successMessage: 'Turno eliminado',
  });

// -------------------------------------------------------------- usuarios

export const useCreateUser = () =>
  useApiMutation('post', BACKEND_ROUTES.user.base, {
    invalidate: ['polla-users', 'polla-user-search', 'polla-user-next-number'],
    successMessage: 'Usuario creado',
  });

export const useUpdateUser = () =>
  useApiMutation<unknown, { id: string } & Record<string, unknown>>(
    'put',
    ({ id }) => BACKEND_ROUTES.user.id(id),
    {
      invalidate: ['polla-users', 'polla-user', 'polla-user-search'],
      successMessage: 'Usuario actualizado',
    }
  );

/** Habilitar o deshabilitar desde la lista (al deshabilitar se cierran sus sesiones). */
export const useSetUserDisabled = () =>
  useApiMutation<unknown, { id: string; disabled: boolean }>(
    'put',
    ({ id }) => BACKEND_ROUTES.user.disabled(id),
    { invalidate: ['polla-users', 'polla-user', 'polla-user-search'] }
  );

export const useDeleteUser = () =>
  useApiMutation<unknown, { id: string }>('delete', ({ id }) => BACKEND_ROUTES.user.id(id), {
    invalidate: ['polla-users', 'polla-user-search'],
    successMessage: 'Usuario eliminado',
  });

export const useResetUserPassword = () =>
  useApiMutation<unknown, { id: string; password: string }>(
    'post',
    ({ id }) => BACKEND_ROUTES.user.resetPassword(id),
    { successMessage: 'Contraseña blanqueada' }
  );

// -------------------------------------------------------------- ediciones

export const useCreateEdition = () =>
  useApiMutation('post', BACKEND_ROUTES.edition.base, {
    invalidate: ['polla-editions'],
    successMessage: 'Edición creada',
  });

export const useUpdateEdition = () =>
  useApiMutation<unknown, { id: string } & Record<string, unknown>>(
    'put',
    ({ id }) => BACKEND_ROUTES.edition.id(id),
    // Cambiar el mínimo de aciertos puede recalcular ganadores y premios.
    {
      invalidate: ['polla-editions', 'polla-bets', 'polla-prizes'],
      successMessage: 'Edición actualizada',
    }
  );

export const useDeleteEdition = () =>
  useApiMutation<unknown, { id: string }>('delete', ({ id }) => BACKEND_ROUTES.edition.id(id), {
    // Sus jugadas se anulan y la cuenta corriente se recalcula.
    invalidate: ['polla-editions', 'polla-bets', 'polla-sales', 'polla-current-accounts'],
    successMessage: 'Edición eliminada y sus jugadas anuladas',
  });

// ---------------------------------------------------------------- jugadas

export const useCreateBet = () =>
  useApiMutation<
    IPollaBetEntityFront,
    {
      polla_edition_id: string;
      numbers: string[];
      polla_user_id?: string;
      date?: string;
      identifier?: string;
      /** Efectivo o Debe (el jugador no manda: queda en Debe). */
      payment_status?: POLLA_PAYMENT_STATUS;
    }
  >('post', BACKEND_ROUTES.bet.base, {
    invalidate: ['polla-bets', 'polla-editions', 'polla-sales', 'polla-current-accounts'],
    // El aviso (con el número de ticket) y la impresión no esperan a que se
    // recarguen las listas. El aviso lo da Cargar jugada.
    awaitInvalidate: false,
  });

export const useUpdateBet = () =>
  useApiMutation<IPollaBetEntityFront, { id: string; numbers: string[] }>(
    'put',
    ({ id }) => BACKEND_ROUTES.bet.id(id),
    { invalidate: ['polla-bets'], successMessage: 'Jugada actualizada' }
  );

/**
 * Marcar como pagados (R13): esos tickets o todos los impagos de un jugador en
 * la edición. Solo Debe → Pagado. El aviso lo da la pantalla (dice cuántos).
 */
export const useMarkBetsPaid = () =>
  useApiMutation<
    { updated: number; amount: number },
    { polla_bet_ids?: string[]; polla_edition_id?: string; polla_user_id?: string }
  >('patch', BACKEND_ROUTES.bet.payment, { invalidate: ['polla-bets'] });

/** Tildar un premio como pagado (R20, superadmin+). No se destilda. */
export const useMarkPrizePaid = () =>
  useApiMutation<unknown, { betId: string }>(
    'post',
    ({ betId }) => BACKEND_ROUTES.prize.paid(betId),
    {
      invalidate: ['polla-prizes'],
      successMessage: 'Premio marcado como pagado',
    }
  );

/**
 * Edición, pasador y jugador de "Eliminar impagos". El pasador borra lo suyo;
 * admin+ tiene que elegir pasador o jugador.
 */
type UnpaidTarget = {
  polla_edition_id: string;
  polla_user_id?: string;
  cashier_polla_user_id?: string;
};

export const unpaidQuery = ({
  polla_edition_id,
  polla_user_id,
  cashier_polla_user_id,
}: UnpaidTarget) =>
  new URLSearchParams({
    polla_edition_id,
    ...(polla_user_id ? { polla_user_id } : {}),
    ...(cashier_polla_user_id ? { cashier_polla_user_id } : {}),
  }).toString();

/** "Eliminar impagos" (R14: el pasador y admin+). El aviso lo da la pantalla. */
export const useDeleteUnpaidBets = () =>
  useApiMutation<{ deleted: number; amount: number; deducted_on: string }, UnpaidTarget>(
    'delete',
    (target) => `${BACKEND_ROUTES.bet.unpaid}?${unpaidQuery(target)}`,
    {
      invalidate: ['polla-bets', 'polla-editions', 'polla-sales', 'polla-current-accounts'],
    }
  );

export const useDeleteBet = () =>
  useApiMutation<unknown, { id: string }>('delete', ({ id }) => BACKEND_ROUTES.bet.id(id), {
    invalidate: ['polla-bets', 'polla-editions', 'polla-sales', 'polla-current-accounts'],
    successMessage: 'Jugada eliminada',
  });

type RepeatVariables = {
  polla_edition_id: string;
  polla_bet_ids: string[];
  /** Pago de todo el lote (solo al repetir con cargo). */
  payment_status?: POLLA_PAYMENT_STATUS;
};

/** Repetir tickets (pagos) a nombre de su dueño original. Avisa la pantalla. */
export const useRepeatBets = () =>
  useApiMutation<IPollaRepeatResult, RepeatVariables>('post', BACKEND_ROUTES.bet.repeat, {
    invalidate: ['polla-bets', 'polla-editions', 'polla-sales', 'polla-current-accounts'],
  });

/** Repetir sin cargo (admin+) tickets de una edición finalizada. Avisa la pantalla. */
export const useFreeRepeatBets = () =>
  useApiMutation<IPollaRepeatResult, RepeatVariables>('post', BACKEND_ROUTES.bet.freeRepeat, {
    invalidate: ['polla-bets', 'polla-editions'],
  });

// ------------------------------------------------------------- resultados

export const useCreateResult = () =>
  useApiMutation('post', BACKEND_ROUTES.result.base, {
    invalidate: ['polla-results'],
    successMessage: 'Resultados cargados',
  });

export const useUpdateResult = () =>
  useApiMutation<unknown, { id: string; results: string[] }>(
    'put',
    ({ id }) => BACKEND_ROUTES.result.id(id),
    { invalidate: ['polla-results'], successMessage: 'Resultados actualizados' }
  );

export const useDeleteResult = () =>
  useApiMutation<unknown, { id: string }>('delete', ({ id }) => BACKEND_ROUTES.result.id(id), {
    invalidate: ['polla-results'],
    successMessage: 'Resultados eliminados',
  });

export const useProcessResults = () =>
  useApiMutation<
    IPollaProcessResult,
    { polla_schedule_id: string; date: string; polla_organization_id?: string }
  >('post', BACKEND_ROUTES.result.process, {
    invalidate: ['polla-bets', 'polla-editions', 'polla-winners', 'polla-current-accounts'],
    successMessage: 'Ganadores generados y cuenta corriente actualizada',
  });

/** "Definir con lo cargado": el día de la edición define con los sorteos que tiene. */
export const useDefineEditionDay = () =>
  useApiMutation<IPollaProcessResult, { polla_edition_id: string; date: string }>(
    'post',
    BACKEND_ROUTES.result.define,
    {
      invalidate: ['polla-bets', 'polla-editions', 'polla-winners', 'polla-current-accounts'],
      successMessage: 'Día definido con los sorteos cargados',
    }
  );

// ------------------------------------------------------------------ gastos

export const useCreateExpense = () =>
  useApiMutation<
    unknown,
    {
      polla_edition_id: string;
      name: string;
      amount: number;
      polla_group_id?: string | null;
      polla_organization_id?: string;
    }
  >('post', BACKEND_ROUTES.expense.base, { invalidate: ['polla-expenses', 'edition-account'] });

export const useDeleteExpense = () =>
  useApiMutation<unknown, { id: string; polla_organization_id?: string }>(
    'delete',
    ({ id, polla_organization_id: org }) =>
      `${BACKEND_ROUTES.expense.id(id)}${org ? `?polla_organization_id=${org}` : ''}`,
    { invalidate: ['polla-expenses', 'edition-account'] }
  );

export { catalogKeys };

// ------------------------------------------------ cuenta por edición

const EDITION_ACCOUNT_KEYS = ['edition-account'];

/**
 * "Generar liquidación": carga lo que se suma hoy, liquida a los tildados y
 * marca la edición. Sin `ticket_source` avisa las diferencias (sin escribir
 * nada); con `NEW` u `OLD` genera igual.
 */
export const useGenerateEditionLiquidation = () =>
  useApiMutation<
    IPollaEditionLiquidationResult,
    { editionId: string } & IGenerateEditionLiquidationPayload
  >('post', ({ editionId }) => BACKEND_ROUTES.editionAccount.generate(editionId), {
    invalidate: EDITION_ACCOUNT_KEYS,
  });

export const useCreateAccountMovement = () =>
  useApiMutation<unknown, { editionId: string } & IPollaAccountMovementPayload>(
    'post',
    ({ editionId }) => BACKEND_ROUTES.editionAccount.movements(editionId),
    { invalidate: EDITION_ACCOUNT_KEYS, successMessage: 'Movimiento cargado' }
  );

export const useUpdateAccountMovement = () =>
  useApiMutation<unknown, { id: string } & IPollaAccountMovementUpdatePayload>(
    'put',
    ({ id }) => BACKEND_ROUTES.editionAccount.movement(id),
    { invalidate: EDITION_ACCOUNT_KEYS, successMessage: 'Movimiento actualizado' }
  );

export const useDeleteAccountMovement = () =>
  useApiMutation<unknown, { id: string }>(
    'delete',
    ({ id }) => BACKEND_ROUTES.editionAccount.movement(id),
    { invalidate: EDITION_ACCOUNT_KEYS, successMessage: 'Movimiento eliminado' }
  );

/** Liquidar un grupo: con `collection` (> 0) carga además su cobro. */
export const useLiquidateGroupEdition = () =>
  useApiMutation<
    IPollaGroupEditionAccountEntity,
    { editionId: string } & ILiquidatePollaGroupEditionPayload
  >('post', ({ editionId }) => BACKEND_ROUTES.editionAccount.groupLiquidate(editionId), {
    invalidate: EDITION_ACCOUNT_KEYS,
    successMessage: 'Grupo liquidado',
  });

/**
 * "Liquidar seleccionados": varios grupos juntos, todo o nada. Cada grupo
 * lleva su cobro (> 0), como al liquidar de a uno.
 */
export const useLiquidateGroupEditions = () =>
  useApiMutation<
    IPollaGroupEditionAccountEntity[],
    { editionId: string } & ILiquidatePollaGroupEditionsPayload
  >('post', ({ editionId }) => BACKEND_ROUTES.editionAccount.groupLiquidateMany(editionId), {
    invalidate: EDITION_ACCOUNT_KEYS,
    successMessage: 'Grupos liquidados',
  });

/** `?polla_organization_id=…` para las rutas de un movimiento de grupo (va en la query). */
const orgQuery = (organizationId?: string | null) =>
  organizationId ? `?polla_organization_id=${organizationId}` : '';

/** Corregir el monto de un cobro o pago de grupo (> 0; el tipo no cambia). */
export const useUpdateGroupMovement = () =>
  useApiMutation<
    IPollaGroupEditionMovement,
    { id: string; organizationId?: string | null } & IUpdatePollaGroupMovementPayload
  >(
    'put',
    ({ id, organizationId }) =>
      `${BACKEND_ROUTES.editionAccount.groupMovement(id)}${orgQuery(organizationId)}`,
    { invalidate: EDITION_ACCOUNT_KEYS, successMessage: 'Movimiento actualizado' }
  );

/** Borrar (lógico) un cobro o pago de grupo: el Debe se recalcula sin él. */
export const useDeleteGroupMovement = () =>
  useApiMutation<unknown, { id: string; organizationId?: string | null }>(
    'delete',
    ({ id, organizationId }) =>
      `${BACKEND_ROUTES.editionAccount.groupMovement(id)}${orgQuery(organizationId)}`,
    { invalidate: EDITION_ACCOUNT_KEYS, successMessage: 'Movimiento eliminado' }
  );

// ------------------------------------------------- historial por fecha

/**
 * Cobros y pagos de un día del historial: la API suma la diferencia al saldo
 * de ese día y de los siguientes del pasador.
 */
export const useEditCurrentAccountPayments = () =>
  useApiMutation<
    IPollaCurrentAccountEntityFront,
    { id: string } & IPollaCurrentAccountPaymentsPayload
  >('put', ({ id }) => BACKEND_ROUTES.currentAccount.byId(id), {
    invalidate: ['polla-current-accounts'],
    successMessage: 'Cobros y pagos actualizados',
  });
