import { createContext, useContext, type Context } from 'react';

import { IScheduleEntityFront } from '@helper/types/schedule.type';
import { ILotteryEntityFront } from '@helper/types/lottery.type';
import { IUserEntityFront } from '@helper/types/user.type';
import { IBetTable } from '@helper/request/ticket.request';
import { PrintableTicket } from '@/functions/makeTicket';

/*
 * El estado de /make-plays va en contextos separados por lo que cambia junto. Con uno solo,
 * tildar una lotería re-renderizaba la tabla de jugadas, el encabezado y los totales
 * (INP mobile 248–392 ms en los desplegables de loterías y turnos). Cada componente lee solo
 * los contextos que usa; las acciones tienen identidad estable y no re-renderizan a nadie.
 */

/** Turnos y loterías tildados. */
export type MakePlaysSelection = {
  lotteries: Map<string, ILotteryEntityFront>;
  schedules: Map<string, IScheduleEntityFront>;
};

/** Pasador elegido por número (roles no-cajero). */
export type MakePlaysCashier = {
  cashier?: IUserEntityFront;
  userNumber?: number;
};

/** Jugadas cargadas, selección en la tabla y montos. */
export type MakePlaysTicket = {
  ticketId?: string;
  bets: IBetTable[];
  selectedIndexes: number[];
  totalAmount: number;
  partialAmount: number;
};

/** Si se puede cargar y cerrar el ticket. */
export type MakePlaysGate = {
  isEnabledCreateBet: boolean;
  /** Un no-cajero necesita un pasador elegido; el cajero juega para sí mismo. */
  isEnabledCreateBetByAdmin: boolean;
  isPendingCreate: boolean;
  isPendingEdit: boolean;
};

export type MakePlaysModals = {
  openDeleteModal: boolean;
  openClosedSchedulesModal: boolean;
  closedSchedules: IScheduleEntityFront[];
  /** Ticket cuyo comprobante se ofrece compartir/imprimir (abre ShareTicketModal) */
  ticketToShare: PrintableTicket | null;
};

/** Setters y acciones. Misma identidad durante toda la vida de la página. */
export type MakePlaysActions = {
  setBets: React.Dispatch<React.SetStateAction<IBetTable[]>>;
  setTotalAmount: React.Dispatch<React.SetStateAction<number>>;
  setPartialAmount: React.Dispatch<React.SetStateAction<number>>;
  setOpenDeleteModal: React.Dispatch<React.SetStateAction<boolean>>;
  setOpenClosedSchedulesModal: React.Dispatch<React.SetStateAction<boolean>>;
  setClosedSchedules: React.Dispatch<React.SetStateAction<IScheduleEntityFront[]>>;
  setTicketToShare: React.Dispatch<React.SetStateAction<PrintableTicket | null>>;
  setUserNumber: (n?: number) => void;
  setSelectedIndexes: React.Dispatch<React.SetStateAction<number[]>>;
  setLotteries: React.Dispatch<React.SetStateAction<Map<string, ILotteryEntityFront>>>;
  setSchedules: React.Dispatch<React.SetStateAction<Map<string, IScheduleEntityFront>>>;
  setIsEnabledCreateBet: (v: boolean) => void;

  handleRecreateBet: (values: IBetTable[]) => void;
  handleCreateBet: () => void;
  handleEditTicket: (ticket_id: string) => void;
  handleResetBets: () => void;
  handleDeleteSelectedBets: () => void;
  handleConfirmClosedSchedules: () => void;
};

export const MakePlaysSelectionContext = createContext<MakePlaysSelection | null>(null);
export const MakePlaysCashierContext = createContext<MakePlaysCashier | null>(null);
export const MakePlaysTicketContext = createContext<MakePlaysTicket | null>(null);
export const MakePlaysGateContext = createContext<MakePlaysGate | null>(null);
export const MakePlaysModalsContext = createContext<MakePlaysModals | null>(null);
export const MakePlaysActionsContext = createContext<MakePlaysActions | null>(null);

function useRequired<T>(context: Context<T | null>, name: string): T {
  const value = useContext(context);
  if (!value) throw new Error(`${name} debe utilizarse dentro de <MakePlaysProvider>`);
  return value;
}

export const useMakePlaysSelection = () =>
  useRequired(MakePlaysSelectionContext, 'useMakePlaysSelection');
export const useMakePlaysCashier = () =>
  useRequired(MakePlaysCashierContext, 'useMakePlaysCashier');
export const useMakePlaysTicket = () => useRequired(MakePlaysTicketContext, 'useMakePlaysTicket');
export const useMakePlaysGate = () => useRequired(MakePlaysGateContext, 'useMakePlaysGate');
export const useMakePlaysModals = () => useRequired(MakePlaysModalsContext, 'useMakePlaysModals');
export const useMakePlaysActions = () =>
  useRequired(MakePlaysActionsContext, 'useMakePlaysActions');
