import type { IBetEntityFront } from '@helper/types/bet.type';
import type { ICurrentAccountEntityFront } from '@helper/types/current_account.type';
import { slipAmountRows, slipBetCells, slipDate, type SlipAmount } from '@/lib/liquidationSlip';

/**
 * Contenido de la liquidación en imagen, como renglones que dibuja
 * `renderLiquidationImage`. Funciones puras (sin canvas): salen de los mismos
 * renglones que la hoja PDF (`buildUserSlipPDF`).
 */

export type ImageLine =
  | { kind: 'title'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'row'; label: string; value: string; strong?: boolean }
  | { kind: 'divider' };

/** Con más aciertos la hoja sigue en otra imagen: un canvas muy alto no se puede dibujar. */
export const BETS_PER_IMAGE = 20;

const DIVIDER: ImageLine = { kind: 'divider' };

const row = (cell: SlipAmount, strong = false): ImageLine => ({
  kind: 'row',
  ...cell,
  ...(strong && { strong }),
});

/** Lo que entra de título (negrita de 20px) en el ancho de la imagen. */
const TITLE_CHARS = 28;

/** Parte un título largo entre palabras: en un solo renglón se dibuja achicado. */
const titleLines = (text: string): ImageLine[] => {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + 1 + word.length <= TITLE_CHARS) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else lines.push(word);
  }
  return lines.map((line) => ({ kind: 'title', text: line }));
};

const joined = (...parts: string[]) => parts.filter(Boolean).join(' · ');

/** Un acierto en tres renglones, con los siete datos de la tabla del PDF. */
const betLines = (bet: IBetEntityFront): ImageLine[] => {
  const [number, place, amount, lottery, schedule, hits, prize] = slipBetCells(bet);
  return [
    { kind: 'row', label: joined(number, place), value: `Premio ${prize}`, strong: true },
    { kind: 'row', label: `Monto ${amount}`, value: `Aciertos ${hits}` },
    { kind: 'text', text: joined(lottery, schedule) },
  ];
};

/**
 * Las imágenes de un pasador: la primera con los montos y los primeros
 * aciertos; las siguientes, con el resto. Cada una empieza con número y nombre.
 */
export const cashierSlipImagePages = ({
  account,
  bets,
}: {
  account: ICurrentAccountEntityFront;
  bets: IBetEntityFront[];
}): ImageLine[][] => {
  const { top, bottom } = slipAmountRows(account);
  const header: ImageLine[] = [
    ...titleLines(`Nro ${account.user_number ?? ''} · ${account.user_name ?? ''}`),
    { kind: 'text', text: `Fecha ${slipDate(null, account.date)}` },
    DIVIDER,
  ];
  const amounts: ImageLine[] = [
    ...top.flat().flatMap((cell) => (cell ? [row(cell)] : [])),
    DIVIDER,
    // Deja y el total final (Debe o Cobra) en negrita.
    ...bottom.map((cell) => row(cell, cell.label !== 'Subtotal')),
  ];

  const total = Math.max(1, Math.ceil(bets.length / BETS_PER_IMAGE));
  return Array.from({ length: total }, (_, page) => {
    const chunk = bets.slice(page * BETS_PER_IMAGE, (page + 1) * BETS_PER_IMAGE);
    const lines = [...header, ...(page === 0 ? amounts : [])];
    if (chunk.length) {
      if (page === 0) lines.push(DIVIDER);
      lines.push({ kind: 'text', text: 'Aciertos' }, ...chunk.flatMap(betLines));
    }
    if (total > 1) lines.push({ kind: 'text', text: `Página ${page + 1} de ${total}` });
    return lines;
  });
};
