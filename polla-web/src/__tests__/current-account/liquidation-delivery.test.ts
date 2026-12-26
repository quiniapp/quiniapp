import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDeliveryGuard } from '@/functions/current-account/deliveryGuard';
import { prepareGroupLiquidations } from '@/functions/current-account/groupLiquidationPDF';
import {
  type PreparedLiquidation,
  deliverLiquidation,
  deliveryMessage,
  preparingLabel,
} from '@/functions/current-account/liquidationDelivery';
import { renderLiquidationImage } from '@/functions/current-account/liquidationImage';
import { prepareLiquidationSlips } from '@/functions/current-account/liquidationSlipPDF';
import { sharePdf } from '@/functions/printPdf';

vi.mock('@/functions/current-account/liquidationImage', () => ({
  renderLiquidationImage: vi.fn(),
}));
vi.mock('@/lib/liquidationImageLines', () => ({
  cashierLiquidationImageLines: vi.fn(() => []),
  groupLiquidationImageLines: vi.fn(() => []),
}));

const share = vi.fn();
const canShare = vi.fn();
const click = vi.fn();
let downloads: string[] = [];

const stubDevice = (mobile: boolean) =>
  vi.stubGlobal('navigator', {
    userAgent: mobile ? 'Mozilla/5.0 (iPhone)' : 'Mozilla/5.0 (Windows NT 10.0)',
    share,
    canShare,
  });

beforeEach(() => {
  vi.resetAllMocks();
  downloads = [];
  share.mockResolvedValue(undefined);
  canShare.mockReturnValue(true);
  stubDevice(true);
  const link = {
    href: '',
    download: '',
    click: () => {
      click();
      downloads.push(link.download);
    },
    remove: () => {},
  };
  vi.stubGlobal('document', {
    createElement: () => link,
    body: { appendChild: () => {}, removeChild: () => {} },
  });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:zip');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const prepared = (format: 'pdf' | 'image', count: number): PreparedLiquidation => ({
  zipName: 'liquidaciones.zip',
  format,
  files: Array.from({ length: count }, (_, i) => ({
    path: `raiz/hoja-${i}.${format === 'image' ? 'png' : 'pdf'}`,
    blob: new Blob([`hoja ${i}`]),
  })),
});
const shared = (): { files: File[]; title?: string; text?: string } => share.mock.calls[0][0];
const domError = (name: string) => new DOMException(name, name);

describe('deliverLiquidation', () => {
  it('ZIP compartido: devuelve shared, sin text (WhatsApp en iOS descarta los archivos)', async () => {
    await expect(deliverLiquidation(prepared('pdf', 3))).resolves.toBe('shared');

    expect(shared().files.map((f) => f.name)).toEqual(['liquidaciones.zip']);
    // WebKit pasa el título como texto si no hay `text`
    expect(shared()).not.toHaveProperty('title');
    expect(shared()).not.toHaveProperty('text');
    expect(downloads).toEqual([]);
  });

  it('ZIP cancelado: devuelve cancelled y no descarga', async () => {
    share.mockRejectedValue(domError('AbortError'));

    await expect(deliverLiquidation(prepared('pdf', 3))).resolves.toBe('cancelled');

    expect(downloads).toEqual([]);
  });

  it('ZIP que no se puede compartir: se descarga y devuelve downloaded', async () => {
    canShare.mockReturnValue(false);

    await expect(deliverLiquidation(prepared('pdf', 3))).resolves.toBe('downloaded');

    expect(share).not.toHaveBeenCalled();
    expect(downloads).toEqual(['liquidaciones.zip']);
  });

  it('ZIP bloqueado por el navegador: se descarga y devuelve downloaded', async () => {
    share.mockRejectedValue(domError('NotAllowedError'));

    await expect(deliverLiquidation(prepared('pdf', 3))).resolves.toBe('downloaded');

    expect(downloads).toEqual(['liquidaciones.zip']);
  });

  it('en la computadora descarga el ZIP', async () => {
    stubDevice(false);

    await expect(deliverLiquidation(prepared('image', 3))).resolves.toBe('downloaded');

    expect(share).not.toHaveBeenCalled();
    expect(downloads).toEqual(['liquidaciones.zip']);
  });

  it('10 imágenes en el celular van sueltas', async () => {
    await expect(deliverLiquidation(prepared('image', 10))).resolves.toBe('shared');

    expect(shared().files).toHaveLength(10);
    expect(shared().files.every((f) => f.type === 'image/png')).toBe(true);
    expect(shared()).not.toHaveProperty('text');
  });

  it('11 imágenes en el celular van en ZIP', async () => {
    await expect(deliverLiquidation(prepared('image', 11))).resolves.toBe('shared');

    expect(shared().files.map((f) => f.name)).toEqual(['liquidaciones.zip']);
  });

  it('imágenes sueltas bloqueadas: blocked, y en el reintento el ZIP', async () => {
    share.mockRejectedValue(domError('NotAllowedError'));

    await expect(deliverLiquidation(prepared('image', 3))).resolves.toBe('blocked');
    expect(downloads).toEqual([]);

    await expect(deliverLiquidation(prepared('image', 3), { retry: true })).resolves.toBe(
      'downloaded'
    );
    expect(downloads).toEqual(['liquidaciones.zip']);
  });

  it('imágenes sueltas canceladas: cancelled y no arma el ZIP', async () => {
    share.mockRejectedValue(domError('AbortError'));

    await expect(deliverLiquidation(prepared('image', 3))).resolves.toBe('cancelled');

    expect(share).toHaveBeenCalledTimes(1);
    expect(downloads).toEqual([]);
  });
});

describe('sharePdf (los otros llamadores de shareFile)', () => {
  it('sigue mandando el título y el texto', async () => {
    await expect(sharePdf(new Blob(['%PDF']), 'tickets.pdf', 'Tickets')).resolves.toBe('shared');

    expect(shared()).toMatchObject({ title: 'tickets.pdf', text: 'Tickets' });
  });
});

describe('createDeliveryGuard: lo preparado sigue vigente', () => {
  const files = prepared('pdf', 1);

  it('cancelar deja lo preparado para tocar Compartir', () => {
    const ticket = createDeliveryGuard().start()!;

    expect(ticket.settle('cancelled', files)).toEqual({
      delivered: false,
      message: null,
      pending: files,
    });
  });

  it('si cambió lo que se exporta mientras preparaba, cancelar no deja nada', () => {
    const guard = createDeliveryGuard();
    const ticket = guard.start()!;
    guard.invalidate();

    expect(ticket.settle('cancelled', files).pending).toBeNull();
    expect(ticket.settle('blocked', files).pending).toBeNull();
  });

  it('un cambio anterior no afecta a la exportación que sigue', () => {
    const guard = createDeliveryGuard();
    guard.invalidate();

    expect(guard.start()!.settle('blocked', files).pending).toBe(files);
  });

  it('lo entregado se avisa y no queda pendiente', () => {
    expect(createDeliveryGuard().start()!.settle('shared', files)).toEqual({
      delivered: true,
      message: 'Liquidaciones compartidas',
      pending: null,
    });
  });

  it('no arranca otra mientras hay una en curso', () => {
    const guard = createDeliveryGuard();
    guard.start();

    expect(guard.start()).toBeNull();
    guard.finish();
    expect(guard.start()).not.toBeNull();
  });

  it('cerrado a mitad: no avisa, no deja nada y no arranca otra', () => {
    const guard = createDeliveryGuard();
    const ticket = guard.start()!;
    guard.setMounted(false);

    expect(ticket.isAbandoned()).toBe(true);
    expect(ticket.settle('shared', files)).toEqual({
      delivered: false,
      message: null,
      pending: null,
    });
    guard.finish();
    expect(guard.start()).toBeNull();
  });

  it('abandonado antes de compartir: ni hoja ni descarga', async () => {
    for (const format of ['pdf', 'image'] as const) {
      await expect(
        deliverLiquidation(prepared(format, 3), { isAbandoned: () => true })
      ).resolves.toBe('cancelled');
    }

    expect(share).not.toHaveBeenCalled();
    expect(downloads).toEqual([]);
  });
});

describe('textos del resultado y del avance', () => {
  it('avisa solo lo entregado', () => {
    expect(deliveryMessage('shared')).toBe('Liquidaciones compartidas');
    expect(deliveryMessage('downloaded')).toBe('ZIP descargado: buscalo en Descargas');
    expect(deliveryMessage('cancelled')).toBeNull();
    expect(deliveryMessage('blocked')).toBeNull();
  });

  it('muestra el avance solo si hay más de uno', () => {
    expect(preparingLabel({ done: 3, total: 23 }, 'Exportando…')).toBe('Preparando 3 de 23…');
    expect(preparingLabel({ done: 1, total: 1 }, 'Exportando…')).toBe('Exportando…');
    expect(preparingLabel(null, 'Exportando…')).toBe('Exportando…');
  });
});

describe('onProgress al preparar', () => {
  const account = { user_name: 'Pedro', date: '2026-12-25', period_from: '2026-12-25' };

  it('cuenta pasadores', async () => {
    vi.mocked(renderLiquidationImage).mockResolvedValue(new Blob(['png']));
    const onProgress = vi.fn();

    await prepareLiquidationSlips({
      sheets: [1, 2, 3].map((n) => ({
        account: account as never,
        cashierCode: `1-${n}`,
        date: '2026-12-25',
      })),
      zipName: 'liquidaciones.zip',
      format: 'image',
      onProgress,
    });

    expect(onProgress.mock.calls).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it('cuenta grupos', async () => {
    vi.mocked(renderLiquidationImage).mockResolvedValue(new Blob(['png']));
    const onProgress = vi.fn();

    await prepareGroupLiquidations({
      sheets: [1, 2].map((number) => ({
        group: { number, name: `G${number}` },
        date: '2026-12-25',
        account: {},
      })) as never,
      zipName: 'liquidaciones.zip',
      format: 'image',
      onProgress,
    });

    expect(onProgress.mock.calls).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });
});
