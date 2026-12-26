import { describe, expect, it } from 'vitest';
import { PLACE_TYPE, type IBetEntityFront } from '@helper/types/bet.type';
import type { ICurrentAccountEntityFront } from '@helper/types/current_account.type';
import { buildUserSlipPDF } from '@/functions/printLiquidationCashier';
import { cashierSlipImagePages, type ImageLine } from '@/lib/liquidationImageLines';
import { exportButtonLabel } from '@/lib/liquidationSlip';
import { liquidationPagePaths } from '@/lib/liquidationZip';

const account = (extra: Partial<ICurrentAccountEntityFront> = {}) =>
  ({
    user_name: 'Laura',
    user_number: 6,
    date: '2026-11-15',
    pass: 80000,
    successes: 7000,
    claims: 1000,
    subtotal: 72000,
    previous_balance: 30000,
    collections: 40000,
    paid: 15000,
    leave: 2500,
    cashier_commission: 12000,
    revenue: 60000,
    bills: 5000,
    total: 100,
    ...extra,
  }) as unknown as ICurrentAccountEntityFront;

const bet = (i: number) =>
  ({
    number: `N${String(i).padStart(3, '0')}`,
    place: PLACE_TYPE.HEAD,
    amount: 1000 + i,
    lottery: { name: 'Nacional' },
    schedule: { name: 'Matutina' },
    hits: 1,
    prize: 70000 + i,
  }) as unknown as IBetEntityFront;

const bets = (n: number) => Array.from({ length: n }, (_, i) => bet(i + 1));

/** Los textos escritos en el PDF (jsPDF sale sin comprimir). */
const pdfTexts = async (p: {
  account: ICurrentAccountEntityFront;
  bets: IBetEntityFront[];
}): Promise<string[]> => {
  const { doc } = await buildUserSlipPDF({ ...p, date: p.account.date });
  return [...doc.output().matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1]);
};

const rows = (lines: ImageLine[]) => lines.flatMap((l) => (l.kind === 'row' ? [l] : []));
const amounts = (lines: ImageLine[]) => rows(lines).map((r) => `${r.label}: ${r.value}`);
const words = (lines: ImageLine[]) =>
  lines.flatMap((l) => (l.kind === 'row' ? [l.label, l.value] : 'text' in l ? [l.text] : []));

const AMOUNTS = [
  'Pase: 80.000',
  'Aciertos: 7.000',
  'Reclamos: 1.000',
  'Subtotal: 72.000',
  'Saldo: 30.000',
  'Cobre: 40.000',
  'Pague: 15.000',
  'Deje: 2500',
  'Comision: 12.000',
  'Deja: 60.000',
  'Gastos: 5.000',
  'Deja: 60.000',
  'Subtotal: 72.000',
  'Debe: 100',
];

describe('liquidación de un pasador en imagen', () => {
  it('tiene las mismas filas y montos que la hoja PDF', async () => {
    const p = { account: account(), bets: bets(1) };
    const pdf = await pdfTexts(p);
    expect(pdf.filter((text) => text.includes(': ') && !text.startsWith('N'))).toEqual(AMOUNTS);
    const [page] = cashierSlipImagePages(p);
    expect(amounts(page!).slice(0, AMOUNTS.length)).toEqual(AMOUNTS);
    expect(page!.slice(0, 2)).toEqual([
      { kind: 'title', text: 'Nro 6 · Laura' },
      { kind: 'text', text: 'Fecha 15/11/2026' },
    ]);
  });

  it('cada acierto lleva los siete datos de la tabla del PDF', async () => {
    const p = { account: account(), bets: bets(1) };
    const data = ['N001', 'CABEZA', '1.001', 'Nacional', 'Matutina', '1', '70.001'];
    const pdf = await pdfTexts(p);
    for (const value of data) expect(pdf).toContain(value);
    const image = words(cashierSlipImagePages(p)[0]!).join('\n');
    for (const value of data) expect(image).toContain(value);
  });

  it('total positivo dice Debe y negativo Cobra, con el monto en absoluto', () => {
    const last = (total: number) =>
      rows(cashierSlipImagePages({ account: account({ total }), bets: [] })[0]!).at(-1);
    expect(last(100)).toEqual({ kind: 'row', label: 'Debe', value: '100', strong: true });
    expect(last(-100)).toEqual({ kind: 'row', label: 'Cobra', value: '100', strong: true });
    expect(last(0)).toEqual({ kind: 'row', label: 'Cobra', value: '0', strong: true });
  });

  it('sin Deje no está la fila', () => {
    const [page] = cashierSlipImagePages({ account: account({ leave: 0 }), bets: [] });
    expect(rows(page!).map((r) => r.label)).not.toContain('Deje');
  });

  it('sin aciertos: una página sin sección Aciertos', () => {
    const pages = cashierSlipImagePages({ account: account(), bets: [] });
    expect(pages).toHaveLength(1);
    // Queda la fila del monto "Aciertos", no el título de la sección.
    expect(pages[0]!.some((l) => 'text' in l && l.text.startsWith('Aciertos'))).toBe(false);
  });

  it('un nombre largo sigue en otro renglón en vez de achicarse', () => {
    const user_name = 'Maximiliano Alejandro Fernández de la Fuente y Rodríguez Peña';
    const [page] = cashierSlipImagePages({ account: account({ user_name }), bets: [] });
    const titles = page!.flatMap((l) => (l.kind === 'title' ? [l.text] : []));
    expect(titles.length).toBeGreaterThan(1);
    expect(titles.every((t) => t.length <= 28)).toBe(true);
    expect(titles.join(' ')).toBe(`Nro 6 · ${user_name}`);
  });

  it('si falta un dato del acierto no queda el separador colgando', () => {
    const incomplete = { number: '12', amount: 1, hits: 1, prize: 2 } as unknown as IBetEntityFront;
    const [page] = cashierSlipImagePages({ account: account(), bets: [incomplete] });
    expect(words(page!).filter((w) => w.includes('·') && !w.startsWith('Nro'))).toEqual([]);
  });

  it('con 45 aciertos: 3 páginas de 20, 20 y 5, cada una con número y nombre', () => {
    const pages = cashierSlipImagePages({ account: account(), bets: bets(45) });
    expect(pages).toHaveLength(3);
    const numbers = pages.map(
      (page) =>
        words(page)
          .join(' ')
          .match(/N\d{3}/g) ?? []
    );
    expect(numbers.map((n) => n.length)).toEqual([20, 20, 5]);
    expect(numbers.flat()).toEqual(bets(45).map((b) => String(b.number)));
    pages.forEach((page, i) => {
      expect(page[0]).toEqual({ kind: 'title', text: 'Nro 6 · Laura' });
      expect(page.at(-1)).toEqual({ kind: 'text', text: `Página ${i + 1} de 3` });
    });
    expect(amounts(pages[1]!)).not.toContain('Debe: 100');
  });
});

describe('archivos y botón del exporte', () => {
  it('desde la segunda página el nombre lleva (2), (3)…', () => {
    expect(liquidationPagePaths('z/a.png', 3, new Set(['z/a.png']))).toEqual([
      'z/a.png',
      'z/a (2).png',
      'z/a (3).png',
    ]);
  });

  it('no pisa el archivo de otro pasador con el mismo nombre', () => {
    const taken = new Set(['z/a.png', 'z/a (2).png']);
    const first = liquidationPagePaths('z/a.png', 2, taken);
    const second = liquidationPagePaths('z/a (2).png', 2, taken);
    expect(first).toEqual(['z/a.png', 'z/a (3).png']);
    expect(second).toEqual(['z/a (2).png', 'z/a (2) (2).png']);
    expect(new Set([...first, ...second]).size).toBe(4);
  });

  it('el botón cuenta pasadores, en singular con uno, y muestra el avance', () => {
    expect(exportButtonLabel('pdf', 1, null)).toBe('Exportar 1 PDF');
    expect(exportButtonLabel('pdf', 3, null)).toBe('Exportar 3 PDFs');
    expect(exportButtonLabel('image', 1, null)).toBe('Exportar 1 imagen');
    expect(exportButtonLabel('image', 3, null)).toBe('Exportar 3 imágenes');
    expect(exportButtonLabel('image', 23, { done: 3, total: 23 })).toBe('Preparando 3 de 23…');
  });
});
