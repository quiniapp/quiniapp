import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openPDFPrintDialog } from '@/functions/current-account/pdf-shared';
import { isMobileDevice } from '@/functions/printPdf';
import { downloadFiles, shareFiles } from '@/functions/shareFiles';

vi.mock('@/functions/printPdf', () => ({ isMobileDevice: vi.fn() }));
vi.mock('@/functions/shareFiles', () => ({ shareFiles: vi.fn(), downloadFiles: vi.fn() }));

const doc = { output: () => new Blob(['%PDF'], { type: 'application/pdf' }) } as never;
const sharedFile = () => vi.mocked(shareFiles).mock.calls[0][0][0];

beforeEach(() => vi.resetAllMocks());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('openPDFPrintDialog en el celular', () => {
  beforeEach(() => {
    vi.mocked(isMobileDevice).mockReturnValue(true);
    vi.mocked(shareFiles).mockResolvedValue('shared');
  });

  it('comparte el PDF como archivo', async () => {
    await expect(openPDFPrintDialog(doc, 'polla_Resumen_01-12-2026')).resolves.toBe(true);

    expect(shareFiles).toHaveBeenCalledTimes(1);
    expect(sharedFile()).toBeInstanceOf(File);
    expect(sharedFile().type).toBe('application/pdf');
    expect(sharedFile().name).toBe('polla_Resumen_01-12-2026.pdf');
    expect(downloadFiles).not.toHaveBeenCalled();
  });

  it('no repite la extensión', async () => {
    await openPDFPrintDialog(doc, 'Polla parte diario.pdf');

    expect(sharedFile().name).toBe('Polla parte diario.pdf');
  });

  it('descarga el mismo archivo si el navegador bloquea el compartir', async () => {
    vi.mocked(shareFiles).mockResolvedValue('blocked');

    await expect(openPDFPrintDialog(doc, 'Resumen')).resolves.toBe(true);

    expect(downloadFiles).toHaveBeenCalledWith([sharedFile()]);
  });

  it('da por entregado el PDF que shareFiles ya descargó, sin repetir la descarga', async () => {
    vi.mocked(shareFiles).mockResolvedValue('downloaded');

    await expect(openPDFPrintDialog(doc, 'Resumen')).resolves.toBe(true);

    expect(downloadFiles).not.toHaveBeenCalled();
  });

  it('devuelve false y no descarga nada si se cancela', async () => {
    vi.mocked(shareFiles).mockResolvedValue('cancelled');

    await expect(openPDFPrintDialog(doc, 'Resumen')).resolves.toBe(false);

    expect(downloadFiles).not.toHaveBeenCalled();
  });

  it('rechaza si falla la entrega', async () => {
    vi.mocked(shareFiles).mockRejectedValue(new Error('sin entrega'));

    await expect(openPDFPrintDialog(doc, 'Resumen')).rejects.toThrow('sin entrega');
  });
});

describe('openPDFPrintDialog en la computadora', () => {
  it('imprime desde un iframe oculto y no espera a que se cierre el diálogo', async () => {
    vi.mocked(isMobileDevice).mockReturnValue(false);
    const iframe = { style: {} };
    const appendChild = vi.fn();
    vi.stubGlobal('document', { createElement: () => iframe, body: { appendChild } });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:pdf');

    await expect(openPDFPrintDialog(doc, 'Resumen')).resolves.toBe(true);

    expect(appendChild).toHaveBeenCalledWith(iframe);
    expect(shareFiles).not.toHaveBeenCalled();
  });
});
