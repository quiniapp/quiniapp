import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueryClient } from '@tanstack/react-query';
import { unzipSync } from 'fflate';
import type { ICurrentAccountEntityFront } from '@helper/types/current_account.type';

const mocks = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  isMobileDevice: vi.fn(),
  shareFiles: vi.fn(),
  downloadFiles: vi.fn(),
  render: vi.fn(),
  bets: vi.fn(),
}));

vi.mock('react-hot-toast', () => ({ default: { success: mocks.success, error: mocks.error } }));
vi.mock('@/functions/isMobileDevice', () => ({ isMobileDevice: mocks.isMobileDevice }));
vi.mock('@/functions/shareFiles', () => ({
  shareFiles: mocks.shareFiles,
  downloadFiles: mocks.downloadFiles,
}));
vi.mock('@/functions/liquidationImage', () => ({ renderLiquidationImage: mocks.render }));
vi.mock('@/features/current-account/handlers/shared', () => ({
  fetchCurrentAccountData: vi.fn(),
  fetchWinningBetsForAccount: mocks.bets,
}));

import { exportLiquidacion } from '@/features/current-account/handlers/exportLiquidacion';

const queryClient = {} as QueryClient;
const account = (user_number: number, user_name: string) =>
  ({
    current_account_id: `c${user_number}`,
    user_id: `u${user_number}`,
    user_number,
    user_name,
    date: '2026-11-15',
    total: 100,
  }) as unknown as ICurrentAccountEntityFront;

const two = [account(1, 'Ana'), account(2, 'Beto')];
const bet = { number: '12', place: 'head', amount: 1, hits: 1, prize: 2 };

/** El ZIP entregado, por descarga o por compartir. */
const deliveredZip = async () => {
  const files: File[] = (mocks.downloadFiles.mock.calls[0] ?? mocks.shareFiles.mock.calls[0])[0];
  expect(files).toHaveLength(1);
  return new Uint8Array(await files[0]!.arrayBuffer());
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.isMobileDevice.mockReturnValue(false);
  mocks.bets.mockResolvedValue([]);
  mocks.render.mockImplementation(async () => new Blob(['png'.repeat(100)]));
});

describe('exportLiquidacion', () => {
  it('en imagen: un PNG por página, sin recomprimir, y el avance cuenta pasadores', async () => {
    mocks.bets.mockImplementation(async (_: unknown, a: ICurrentAccountEntityFront) =>
      a.user_number === 1 ? Array.from({ length: 21 }, () => bet) : []
    );
    const onProgress = vi.fn();
    await expect(
      exportLiquidacion(queryClient, two, '2026-11-15', [], { format: 'image', onProgress })
    ).resolves.toBe(true);

    expect(onProgress.mock.calls).toEqual([
      [1, 2],
      [2, 2],
    ]);
    const methods: number[] = [];
    const entries = unzipSync(await deliveredZip(), {
      filter: (file) => {
        methods.push(file.compression);
        return true;
      },
    });
    const root = 'quiniela_liquidaciones_15-11-2026';
    expect(Object.keys(entries)).toEqual([
      `${root}/quiniela_1 Ana 15-11-2026.png`,
      `${root}/quiniela_1 Ana 15-11-2026 (2).png`,
      `${root}/quiniela_2 Beto 15-11-2026.png`,
    ]);
    expect(methods).toEqual([0, 0, 0]);
  });

  it('en PDF: un PDF comprimido por pasador', async () => {
    await exportLiquidacion(queryClient, two, '2026-11-15', [], { format: 'pdf' });
    const methods: number[] = [];
    const entries = unzipSync(await deliveredZip(), {
      filter: (file) => {
        methods.push(file.compression);
        return true;
      },
    });
    expect(Object.keys(entries).every((name) => name.endsWith('.pdf'))).toBe(true);
    expect(methods).toEqual([8, 8]);
    expect(mocks.render).not.toHaveBeenCalled();
  });

  it.each([
    [false, 'downloaded', 'ZIP descargado: buscalo en Descargas', 1],
    [true, 'shared', 'ZIP compartido', 0],
    [true, 'downloaded', 'ZIP descargado: buscalo en Descargas', 0],
    [true, 'blocked', 'ZIP descargado: buscalo en Descargas', 1],
  ])('celular %s, compartir %s: un solo aviso', async (mobile, result, message, downloads) => {
    mocks.isMobileDevice.mockReturnValue(mobile);
    mocks.shareFiles.mockResolvedValue(result);
    await expect(
      exportLiquidacion(queryClient, two, '2026-11-15', [], { format: 'pdf' })
    ).resolves.toBe(true);
    expect(mocks.success.mock.calls).toEqual([[message]]);
    expect(mocks.downloadFiles).toHaveBeenCalledTimes(downloads);
    expect(mocks.shareFiles).toHaveBeenCalledTimes(mobile ? 1 : 0);
  });

  it('al cancelar el compartir no avisa ni descarga, y devuelve false', async () => {
    mocks.isMobileDevice.mockReturnValue(true);
    mocks.shareFiles.mockResolvedValue('cancelled');
    await expect(
      exportLiquidacion(queryClient, two, '2026-11-15', [], { format: 'pdf' })
    ).resolves.toBe(false);
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
    expect(mocks.downloadFiles).not.toHaveBeenCalled();
  });

  it('si falla un pasador, falla todo: no se entrega un ZIP a medias', async () => {
    mocks.bets.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('red'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      exportLiquidacion(queryClient, two, '2026-11-15', [], { format: 'image' })
    ).resolves.toBe(false);
    expect(mocks.error.mock.calls).toEqual([['Error exportando liquidaciones.']]);
    expect(mocks.downloadFiles).not.toHaveBeenCalled();
  });
});
