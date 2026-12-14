import { USER_TYPE } from '@helper/types/user.type';
import {
  IGetAllCurrentAccountEntity,
  IGetCurrentAccountEntity,
  IUpdateCurrentAccountEntity,
} from '@helper/request/current_account.request';
import { CurrentAccountRepository } from '../repository/current-account.repository';
import { UserRepository } from '../../user/repository/user.repository';

import { parseCurrentAccount } from '../helper/parseCurrentAccount';
import {
  ICurrentAccountEntityBack,
  ICurrentAccountEntityFront,
} from '@helper/types/current_account.type';
import { ERROR_MESSAGE } from '@helper/types/errors.type';

interface INetworkSummary {
  organization_id: string;
  organization_name: string;
  total_pass: number;
  total_successes: number;
  total_claims: number;
  total_collections: number;
  total_paid: number;
  total_balance: number;
  total_leave: number;
  total_drag: number;
  cashier_count: number;
}

type AllowedManualKeys =
  | 'claims'
  | 'paid'
  | 'collections'
  | 'bills'
  | 'previous_balance'
  | 'previous_drag'
  | 'pass'
  | 'successes'
  | 'drag'
  | 'revenue'
  | 'leave';

type UpdatePayload = Partial<Pick<IUpdateCurrentAccountEntity, AllowedManualKeys>>;
export class CurrentAccountController {
  private repository = new CurrentAccountRepository();

  calculateCurrentAccountHandler = async (
    organization_id: string,
    date?: string,
    leave?: boolean,
    liquidated?: boolean,
    leaveInSubtotal?: boolean
  ) => {
    try {
      const results = await this.repository.calculateCurrentAccountHandler(
        organization_id,
        date,
        leave,
        liquidated,
        leaveInSubtotal
      );

      await this.repository.cascadeCurrentAccountFromDateHandler(organization_id, date);

      return results.map((res: ICurrentAccountEntityBack) => parseCurrentAccount(res));
    } catch (error) {
      console.error('Creation error:', error);
      throw error instanceof Error ? error : new Error('Unknown error');
    }
  };

  getAllCurrentAccountHandler = async (
    props: IGetAllCurrentAccountEntity
  ): Promise<ICurrentAccountEntityFront[]> => {
    let currentaccounts;

    try {
      if (props.user_type === USER_TYPE.CASHIER) {
        currentaccounts = await this.repository.getAllCurrentAccountHandler({
          organization_id: props.organization_id,
          user_id: props.user_id,
          date: props.date,
        });
      } else {
        currentaccounts = await this.repository.getAllCurrentAccountHandler({
          organization_id: props.organization_id,
          date: props.date,
        });
      }

      return currentaccounts.map((currentaccount) => {
        return parseCurrentAccount(currentaccount);
      });
    } catch (error) {
      console.error('getAllCurrentAccountHandler error:', error);
      throw error instanceof Error ? error : new Error('Unknown error');
    }
  };
  updateCurrentAccountHandler = async (
    current_account_id: string,
    props: IUpdateCurrentAccountEntity,
    organization_id: string,
    leave?: boolean,
    leaveInSubtotal?: boolean
  ): Promise<ICurrentAccountEntityFront> => {
    try {
      const payload: UpdatePayload = {};
      if (props.claims !== undefined) payload.claims = Number(props.claims);
      if (props.paid !== undefined) payload.paid = Number(props.paid);
      if (props.collections !== undefined) payload.collections = Number(props.collections);
      if (props.bills !== undefined) payload.bills = Number(props.bills);
      if (props.previous_drag !== undefined) payload.previous_drag = Number(props.previous_drag);
      if (props.previous_balance !== undefined)
        payload.previous_balance = Number(props.previous_balance);
      if (props.pass !== undefined) payload.pass = Number(props.pass);
      if (props.successes !== undefined) payload.successes = Number(props.successes);
      if (props.drag !== undefined) payload.drag = Number(props.drag);
      if (props.revenue !== undefined) payload.revenue = Number(props.revenue);
      if (props.leave !== undefined) payload.leave = Number(props.leave);

      const currentAccount = await this.repository.updateCurrentAccountHandler(
        current_account_id,
        organization_id,
        payload,
        leave,
        leaveInSubtotal
      );

      await this.repository.cascadeCurrentAccountFromDateHandler(
        organization_id,
        currentAccount.date,
        currentAccount.user_id
      );

      return parseCurrentAccount(currentAccount);
    } catch (error) {
      console.error('updateCurrentAccountHandler error:', error);
      throw error instanceof Error ? error : new Error('Unknown error');
    }
  };

  getCurrentAccountHandler = async (
    props: IGetCurrentAccountEntity
  ): Promise<ICurrentAccountEntityFront> => {
    try {
      const currentaccounts = await this.repository.getCurrentAccountByUserHandler(
        props.user_id,
        props.organization_id,
        props.date
      );

      if (!currentaccounts) {
        throw new Error(ERROR_MESSAGE.NOT_FOUND);
      }

      return parseCurrentAccount(currentaccounts);
    } catch (error) {
      console.error('getCurrentAccountHandler error:', error);
      throw error instanceof Error ? error : new Error('Unknown error');
    }
  };

  updateCurrentAccountByUserHandler = async (
    current_account_id: string,
    props: IUpdateCurrentAccountEntity,
    organization_id: string
  ): Promise<ICurrentAccountEntityFront> => {
    try {
      const payload: UpdatePayload = {};

      if (props.claims !== undefined) payload.claims = Number(props.claims);
      if (props.paid !== undefined) payload.paid = Number(props.paid);
      if (props.collections !== undefined) payload.collections = Number(props.collections);
      if (props.bills !== undefined) payload.bills = Number(props.bills);
      if (props.previous_drag !== undefined) payload.previous_drag = Number(props.previous_drag);
      if (props.previous_balance !== undefined)
        payload.previous_balance = Number(props.previous_balance);

      // IMPORTANTE: devolvemos la fila actualizada
      return await this.repository.updateCurrentAccountByUserHandler(
        current_account_id,
        organization_id,
        payload
      );
    } catch (error) {
      console.error('updateCurrentAccountByUserHandler error:', error);
      throw error instanceof Error ? error : new Error('Unknown error');
    }
  };

  // Network-aware methods for CAPITALIST users

  /**
   * Calculate current accounts for entire network (org + sub-orgs)
   */
  calculateCurrentAccountNetworkHandler = async (
    organization_id: string,
    date?: string,
    leave?: boolean,
    liquidated?: boolean
  ) => {
    try {
      const results = await this.repository.calculateCurrentAccountNetworkHandler(
        organization_id,
        date,
        leave,
        liquidated
      );

      const orgIds = await this.repository.getOrganizationNetworkIds(organization_id);
      await Promise.all(
        orgIds.map((orgId) => this.repository.cascadeCurrentAccountFromDateHandler(orgId, date))
      );

      return results.map((res: ICurrentAccountEntityBack) => parseCurrentAccount(res));
    } catch (error) {
      console.error('calculateCurrentAccountNetworkHandler error:', error);
      throw error instanceof Error ? error : new Error('Unknown error');
    }
  };

  /**
   * Get all current accounts for network (org + sub-orgs)
   */
  getAllCurrentAccountNetworkHandler = async (
    props: IGetAllCurrentAccountEntity & { include_network?: boolean; group_user_ids?: string[] }
  ): Promise<ICurrentAccountEntityFront[]> => {
    try {
      let currentaccounts;

      if (props.user_type === USER_TYPE.CASHIER) {
        // CASHIER solo ve su propia cuenta
        currentaccounts = await this.repository.getAllCurrentAccountHandler({
          organization_id: props.organization_id,
          user_id: props.user_id,
          date: props.date,
        });
      } else if ([USER_TYPE.CAPITALIST, USER_TYPE.OWNER].includes(props.user_type)) {
        // CAPITALIST/OWNER siempre ven toda la red
        currentaccounts = await this.repository.getAllCurrentAccountNetworkHandler({
          organization_id: props.organization_id,
          date: props.date,
        });
      } else {
        // SUPERADMIN/ADMIN: si están en org raíz, ven toda la red; si están en sub-org, solo su org
        const userRepo = new UserRepository();
        const isSubOrg = await userRepo.isSubOrganization(props.organization_id);
        if (isSubOrg) {
          currentaccounts = await this.repository.getAllCurrentAccountHandler({
            organization_id: props.organization_id,
            date: props.date,
          });
        } else {
          currentaccounts = await this.repository.getAllCurrentAccountNetworkHandler({
            organization_id: props.organization_id,
            date: props.date,
          });
        }
      }

      let results = currentaccounts.map((currentaccount) => parseCurrentAccount(currentaccount));

      // undefined = no group filter; [] = group selected but empty (return nothing)
      if (props.group_user_ids !== undefined) {
        results = results.filter((a) => props.group_user_ids!.includes(a.user_id));
      }

      return results;
    } catch (error) {
      console.error('getAllCurrentAccountNetworkHandler error:', error);
      throw error instanceof Error ? error : new Error('Unknown error');
    }
  };

  /**
   * Fecha más reciente con cuenta corriente según el alcance del rol (misma lógica que getAll...).
   */
  getLatestCurrentAccountDateHandler = async (props: {
    user_type: USER_TYPE;
    user_id: string;
    organization_id: string;
  }): Promise<string | null> => {
    const { user_type, user_id, organization_id } = props;
    if (user_type === USER_TYPE.CASHIER) {
      // Misma fila que devuelve /:id sin fecha para el pasador: su última cuenta liquidada
      return this.repository.getLatestCurrentAccountDate({
        organization_id,
        network: false,
        user_id,
        liquidatedOnly: true,
      });
    }
    const network = [USER_TYPE.CAPITALIST, USER_TYPE.OWNER].includes(user_type)
      ? true
      : !(await new UserRepository().isSubOrganization(organization_id));
    return this.repository.getLatestCurrentAccountDate({ organization_id, network });
  };

  /**
   * Cuentas de la fecha más reciente (la misma que devuelve getLatestCurrentAccountDateHandler)
   * en una sola llamada: el front ya no espera /latest-date para pedir las cuentas.
   * Sin cuentas corrientes en el alcance: `{ date: null, currentAccount: [] }`.
   */
  getLatestCurrentAccountsHandler = async (
    props: IGetAllCurrentAccountEntity & { include_network?: boolean; group_user_ids?: string[] }
  ): Promise<{ date: string | null; currentAccount: ICurrentAccountEntityFront[] }> => {
    const date = await this.getLatestCurrentAccountDateHandler(props);
    if (!date) return { date: null, currentAccount: [] };
    const currentAccount = await this.getAllCurrentAccountNetworkHandler({ ...props, date });
    return { date, currentAccount };
  };

  /**
   * Get totals grouped by date within a date range
   */
  getTotalsByDateRangeHandler = async (
    organization_id: string,
    date_from: string,
    date_to: string,
    user_ids?: string[]
  ) => {
    try {
      return await this.repository.getTotalsByDateRangeHandler(
        organization_id,
        date_from,
        date_to,
        user_ids
      );
    } catch (error) {
      console.error('getTotalsByDateRangeHandler error:', error);
      throw error instanceof Error ? error : new Error('Unknown error');
    }
  };

  getDailySummaryByDateRangeHandler = async (
    organization_id: string,
    date_from: string,
    date_to: string,
    user_ids?: string[]
  ) => {
    try {
      return await this.repository.getDailySummaryByDateRange(
        organization_id,
        date_from,
        date_to,
        user_ids
      );
    } catch (error) {
      console.error('getDailySummaryByDateRangeHandler error:', error);
      throw error instanceof Error ? error : new Error('Unknown error');
    }
  };

  /**
   * Get network summary (aggregated totals per organization)
   */
  getNetworkSummaryHandler = async (
    organization_id: string,
    date?: string
  ): Promise<INetworkSummary[]> => {
    try {
      return await this.repository.getNetworkSummaryHandler(organization_id, date);
    } catch (error) {
      console.error('getNetworkSummaryHandler error:', error);
      throw error instanceof Error ? error : new Error('Unknown error');
    }
  };
}
