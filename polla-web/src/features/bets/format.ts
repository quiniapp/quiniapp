import dayjs from 'dayjs';
import {
  IPollaBetListItem,
  IPollaDrawCatalogs,
  IPollaEditionEntityFront,
  pollaEditionTitle,
} from '@helper/polla/types/game.type';
import { pollaCashierCode } from '@helper/polla/types/user.type';

export const fmtDate = (value?: string | null) => (value ? dayjs(value).format('DD-MM-YYYY') : '-');

/** Fecha y hora de carga: "05/11 08:22". */
export const fmtDateTime = (value?: string | null) =>
  value ? dayjs(value).format('DD/MM HH:mm') : '-';

// Un solo formateador: crear un Intl.NumberFormat por celda pesaba en listas largas.
const moneyFormat = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2 });

export const fmtMoney = (value: number) => moneyFormat.format(Number(value));

/** Nombre, sorteos y fechas: "Nacional · Nocturna (02-11-2026 al 07-11-2026)". */
export const editionLabel = (edition: IPollaEditionEntityFront, catalogs: IPollaDrawCatalogs) =>
  `${pollaEditionTitle(edition, catalogs)} (${fmtDate(edition.start_date)} al ${fmtDate(
    edition.end_date
  )})`;

/** `2-5 · Pedro`: el número de pasador se repite entre grupos. */
export const cashierLabel = (row: IPollaBetListItem) => {
  const code = pollaCashierCode(row.group_number, row.cashier_number);
  return `${code ? `${code} · ` : ''}${row.cashier_name}`;
};

/** Jugador y/o identificador del ticket ("Ana · chicho"); vacío si no tiene ninguno. */
export const clientLabel = (row: IPollaBetListItem) =>
  [row.client_name, row.identifier].filter(Boolean).join(' · ');
