import dayjs from 'dayjs';
import { betPlaceDictionary } from '@helper/functions/betPlaceDictionary';
import type { IBetEntityFront } from '@helper/types/bet.type';
import type { ICurrentAccountEntityFront } from '@helper/types/current_account.type';
import type { LiquidationFormat } from '@/lib/liquidationZip';

/** Montos de la hoja del pasador: sin decimales ni signo `$`. */
export const slipMoney = (n?: number | null) =>
  Number(n ?? 0).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 0 });

/** `D/M/YYYY` de la hoja: la fecha pedida, la de la cuenta o la de hoy. */
export const slipDate = (date?: string | null, accountDate?: string | null) =>
  dayjs(date || accountDate || undefined).format('D/M/YYYY');

export type SlipAmount = { label: string; value: string };

/**
 * Los renglones de montos de la hoja, los mismos en el PDF y en la imagen:
 * `top` son las filas de 3 columnas (`null` = celda vacía) y `bottom` la fila
 * final, que termina en Debe o Cobra.
 */
export const slipAmountRows = (account: ICurrentAccountEntityFront) => {
  const cell = (label: string, n?: number | null): SlipAmount => ({ label, value: slipMoney(n) });
  return {
    top: [
      [
        cell('Pase', account.pass),
        cell('Aciertos', account.successes),
        cell('Reclamos', account.claims),
      ],
      [
        cell('Subtotal', account.subtotal),
        cell('Saldo', account.previous_balance),
        cell('Cobre', account.collections),
      ],
      [
        cell('Pague', account.paid),
        account.leave ? { label: 'Deje', value: String(account.leave) } : null,
        null,
      ],
      [
        cell('Comision', account.cashier_commission),
        cell('Deja', account.revenue),
        cell('Gastos', account.bills),
      ],
    ],
    bottom: [
      cell('Deja', account.revenue),
      cell('Subtotal', account.subtotal),
      cell(account.total > 0 ? 'Debe' : 'Cobra', Math.abs(account.total)),
    ],
  };
};

/** Las columnas de la tabla de aciertos: Jugada, Tipo, Monto, Quiniela, Turno, Aciertos y Premio. */
export const slipBetCells = (b: IBetEntityFront) =>
  [
    String(b.number ?? ''),
    String(betPlaceDictionary[b.place] ?? ''),
    slipMoney(b.amount),
    String(b.lottery?.name ?? ''),
    String(b.schedule?.name ?? ''),
    String(b.hits ?? 0),
    slipMoney(b.prize),
  ] as const;

/** Texto del botón de exportar: la cantidad es de pasadores, o el avance mientras arma. */
export const exportButtonLabel = (
  format: LiquidationFormat,
  count: number,
  progress: { done: number; total: number } | null
) => {
  if (progress) return `Preparando ${progress.done} de ${progress.total}…`;
  const [one, many] = format === 'image' ? ['imagen', 'imágenes'] : ['PDF', 'PDFs'];
  return `Exportar ${count} ${count === 1 ? one : many}`;
};

/**
 * Los montos que imprime la hoja de liquidación de un pasador
 * (`buildUserSlipPDF`): Pase, Aciertos, Reclamos, Subtotal, Saldo, Cobre,
 * Pague, Deje, Comisión, Deja, Gastos y Debe/Cobra.
 */
const SLIP_AMOUNT_KEYS = [
  'pass',
  'successes',
  'claims',
  'subtotal',
  'previous_balance',
  'collections',
  'paid',
  'total',
  'leave',
  'cashier_commission',
  'revenue',
  'bills',
] as const satisfies readonly (keyof ICurrentAccountEntityFront)[];

/**
 * Con movimiento: algún monto de la hoja distinto de 0. Los que tienen la hoja
 * toda en 0 vienen sin tildar al exportar (se pueden sumar a mano). Sin
 * aciertos (`successes` en 0) tampoco hay premios en la tabla de la hoja.
 */
export const hasAccountMovement = (
  account: Pick<ICurrentAccountEntityFront, (typeof SLIP_AMOUNT_KEYS)[number]>
) => SLIP_AMOUNT_KEYS.some((key) => Number(account[key] ?? 0) !== 0);
