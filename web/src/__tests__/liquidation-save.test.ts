import { MutationObserver, QueryClient, onlineManager } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bulkUpdateOptions } from '@/hooks/mutations/current-account/useBulkUpdateCurrentAccount';
import { updateByUserOptions } from '@/hooks/mutations/current-account/useUpdateCurrentAccoutnByUser';
import { fetchWithAuth } from '@/lib/fetchWithAuth';

vi.mock('@/lib/fetchWithAuth', () => ({ fetchWithAuth: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const UNCONFIRMED =
  'No se pudo confirmar si se guardó. Revisá la cuenta corriente antes de repetir.';

const reply = (body: unknown, status = 200) =>
  vi
    .mocked(fetchWithAuth)
    .mockResolvedValue(
      new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
    );

let queryClient: QueryClient;
let refreshed: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetAllMocks();
  queryClient = new QueryClient();
  refreshed = vi.spyOn(queryClient, 'invalidateQueries');
});
afterEach(() => onlineManager.setOnline(true));

const generate = () =>
  new MutationObserver(queryClient, bulkUpdateOptions(queryClient)).mutate({
    updateCurrentAccount: new Map([['ca-1', { claims: 50 }]]),
    date: '2026-12-24',
  });

const liquidate = () =>
  new MutationObserver(queryClient, updateByUserOptions(queryClient)).mutate({
    current_account_id: 'ca-1',
    date: '2026-12-24',
    updateCurrentAccount: { claims: 50 },
  });

/** Avisa que hay que revisar y vuelve a pedir las cuentas: el servidor pudo haber guardado. */
const expectUnconfirmed = () => {
  expect(toast.error).toHaveBeenCalledExactlyOnceWith(UNCONFIRMED);
  expect(toast.success).not.toHaveBeenCalled();
  expect(refreshed).toHaveBeenCalledWith({ queryKey: ['getCurrentAccount'] });
};

// Las respuestas son las de `bulkUpdateCurrentAccountHandler` (api/src/current-account/route).
describe('Generar liquidaciones (PUT /current_account/bulk)', () => {
  it('200: devuelve el resultado, avisa y vuelve a pedir las cuentas', async () => {
    reply({ data: { result: { updated: [null], failed: [] } } });

    await expect(generate()).resolves.toEqual({ updated: [null], failed: [] });

    expect(toast.success).toHaveBeenCalledExactlyOnceWith('Calculado correctamente');
    expect(toast.error).not.toHaveBeenCalled();
    expect(refreshed).toHaveBeenCalledWith({ queryKey: ['getCurrentAccount'] });
  });

  it('207: avisa cuántas cuentas fallaron', async () => {
    const failed = [
      { id: 'ca-1', error: 'x' },
      { id: 'ca-2', error: 'y' },
    ];
    reply({ data: { result: { updated: [], failed } } }, 207);

    await expect(generate()).resolves.toEqual({ updated: [], failed });

    expect(toast.error).toHaveBeenCalledExactlyOnceWith('No se pudieron actualizar 2 cuentas');
    expect(toast.success).not.toHaveBeenCalled();
    expect(refreshed).toHaveBeenCalledWith({ queryKey: ['getCurrentAccount'] });
  });

  it.each([
    ['sin data', {}],
    ['sin result', { data: { updated: [], failed: [] } }],
    ['sin failed', { data: { result: { updated: [] } } }],
    ['sin updated', { data: { result: { failed: [] } } }],
    ['que no es JSON', '<!doctype html>'],
  ])('200 con una respuesta %s: es un error, no un éxito vacío', async (_, body) => {
    reply(body);

    await expect(generate()).rejects.toThrow();

    expectUnconfirmed();
  });

  it('500: el cálculo pudo fallar con los montos ya guardados', async () => {
    reply({ error: { error: 'AUTH_ERROR', message: 'boom' } }, 500);

    await expect(generate()).rejects.toThrow('boom');

    expectUnconfirmed();
  });

  it('error de red', async () => {
    vi.mocked(fetchWithAuth).mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(generate()).rejects.toThrow('Failed to fetch');

    expectUnconfirmed();
  });
});

describe('Liquidar un pasador (PUT /current_account/:id)', () => {
  it('200: vuelve a pedir las cuentas', async () => {
    reply({ data: { currentaccount: { current_account_id: 'ca-1' } } });

    await liquidate();

    expect(toast.error).not.toHaveBeenCalled();
    expect(refreshed).toHaveBeenCalledWith({ queryKey: ['getCurrentAccount'] });
  });

  it('500', async () => {
    reply({ error: { error: 'AUTH_ERROR', message: 'boom' } }, 500);

    await expect(liquidate()).rejects.toThrow('boom');

    expectUnconfirmed();
  });

  it('error de red', async () => {
    vi.mocked(fetchWithAuth).mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(liquidate()).rejects.toThrow('Failed to fetch');

    expectUnconfirmed();
  });
});

// Con `networkMode: 'online'` el envío quedaría en pausa: el diálogo trabado y el guardado
// saldría solo al volver la conexión.
it.each([
  ['Generar', generate],
  ['Liquidar', liquidate],
])('%s sin conexión falla en el momento', async (_, send) => {
  onlineManager.setOnline(false);
  vi.mocked(fetchWithAuth).mockRejectedValue(new TypeError('Failed to fetch'));

  const outcome = await Promise.race([
    send().then(
      () => 'ok',
      () => 'error'
    ),
    new Promise((resolve) => setTimeout(resolve, 100, 'en pausa')),
  ]);

  expect(outcome).toBe('error');
});
