import { beforeEach, describe, expect, it, vi } from 'vitest';
import { shareGroupLiquidationPDF } from '@/functions/current-account/groupLiquidationPDF';
import { shareFile } from '@/functions/printPdf';
import { createSingleFlight } from '@/functions/singleFlight';
import type { GroupLiquidationSheet } from '@/lib/groupLiquidation';

vi.mock('@/functions/printPdf', () => ({
  shareFile: vi.fn(),
  downloadPdfBlob: vi.fn(),
  isMobileDevice: vi.fn(),
}));

const sheet: GroupLiquidationSheet = {
  account: {
    group_name: 'Leo',
    cashiers_subtotal: 120000,
    expenses: 5000,
    base: 115000,
    admin_percentage: 20,
    admin_commission: 23000,
    edited_at: '2026-11-15T21:30:00.000000+00:00',
    collections: 50000,
  } as GroupLiquidationSheet['account'],
  group: { number: 1, name: 'Leo' },
  orgName: 'Sistema',
  editionTitle: 'Semana 46',
  date: '2026-11-15',
};

describe('Imprimir la liquidación de un grupo', () => {
  beforeEach(() => vi.resetAllMocks());

  it('entrega el PDF con shareFile, sin texto', async () => {
    await shareGroupLiquidationPDF(sheet);

    expect(shareFile).toHaveBeenCalledWith(
      expect.any(Blob),
      'polla_Grupo 1 - Leo 15-11-2026.pdf',
      undefined,
      'application/pdf'
    );
  });
});

describe('createSingleFlight', () => {
  it('ignora el segundo toque mientras el primero trabaja', async () => {
    const busy: boolean[] = [];
    const run = createSingleFlight((value) => busy.push(value));
    let finish = () => {};
    const task = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));

    const first = run(task);
    await run(task);
    expect(task).toHaveBeenCalledTimes(1);
    finish();
    await first;

    expect(busy).toEqual([true, false]);
  });

  it('se libera aunque la tarea falle', async () => {
    const busy: boolean[] = [];
    const run = createSingleFlight((value) => busy.push(value));

    await expect(run(() => Promise.reject(new Error('falló')))).rejects.toThrow('falló');
    const task = vi.fn(async () => {});
    await run(task);

    expect(task).toHaveBeenCalledTimes(1);
    expect(busy).toEqual([true, false, true, false]);
  });
});
