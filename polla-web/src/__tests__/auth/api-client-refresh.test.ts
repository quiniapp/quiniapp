import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REFRESH_LOCK } from '@/lib/sessionHint';
import { hintIn, installBrowserEnv, jsonResponse, type BrowserEnv } from './browser-env';

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

const USER = {
  polla_user_id: 'u1',
  user_type: 'CASHIER',
  polla_organization_id: 'o1',
  username: 'caja1',
};

let env: BrowserEnv;
let fetchMock: ReturnType<typeof vi.fn>;
let refreshHandler: Handler;
let dataHandler: Handler;

/** apiClient nuevo en cada test (el single-flight y la puerta del arranque son estado). */
async function loadClient() {
  vi.resetModules();
  return (await import('@/lib/apiClient')).apiClient;
}

/** Como fetch con un servidor que no responde: solo termina si abortan la señal. */
const hangUntilAbort: Handler = (_url, init) =>
  new Promise<Response>((_resolve, reject) => {
    const abort = () => reject(new DOMException('aborted', 'AbortError'));
    if (init.signal?.aborted) abort();
    else init.signal?.addEventListener('abort', abort);
  });

const calls = (path: string) =>
  fetchMock.mock.calls.filter(([url]) => String(url).includes(path)).length;

beforeEach(() => {
  env = installBrowserEnv();
  refreshHandler = () => {
    env.document.cookie = hintIn(15 * 60_000);
    return jsonResponse(200, { data: { success: true, user: USER } });
  };
  dataHandler = () => jsonResponse(200, { data: { bets: [1, 2] } });
  fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = String(input);
    return url.endsWith('/api/polla/auth/refresh')
      ? refreshHandler(url, init)
      : dataHandler(url, init);
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('apiClient: 401 y refresh', () => {
  it('401 → refresh ok → repite el request', async () => {
    env.document.cookie = hintIn(-60_000);
    let first = true;
    dataHandler = () => {
      if (first) {
        first = false;
        return jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'vencido' } });
      }
      return jsonResponse(200, { data: { bets: [1, 2] } });
    };
    const api = await loadClient();

    await expect(api.get('/api/polla/private/bet')).resolves.toEqual([1, 2]);
    expect(calls('/api/polla/auth/refresh')).toBe(1);
    expect(env.events).toContain('auth:session'); // el usuario del refresh llega al AuthProvider
  });

  it('varios 401 a la vez comparten un solo refresh', async () => {
    env.document.cookie = hintIn(-60_000);
    dataHandler = () =>
      calls('/api/polla/auth/refresh') > 0
        ? jsonResponse(200, { data: { bets: [] } })
        : jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'vencido' } });
    const api = await loadClient();

    await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')]);
    expect(calls('/api/polla/auth/refresh')).toBe(1);
  });

  it('refresh rechazado (401): REFRESH_FAILED, avisa auth:expired y borra la pista', async () => {
    env.document.cookie = hintIn(-60_000);
    dataHandler = () => jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'vencido' } });
    refreshHandler = () => jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'no' } });
    const api = await loadClient();

    await expect(api.get('/x')).rejects.toMatchObject({
      statusCode: 401,
      errorCode: 'REFRESH_FAILED',
    });
    expect(env.events).toContain('auth:expired');
    expect(env.document.cookie).not.toContain('polla_hint');
  });

  it.each([
    ['503', () => jsonResponse(503, { error: { code: 'X', message: 'caído' } })],
    ['429', () => jsonResponse(429, { error: { code: 'X', message: 'límite' } })],
    ['502 HTML del proxy', () => new Response('<html/>', { status: 502 })],
    [
      'red caída',
      () => {
        throw new TypeError('Failed to fetch');
      },
    ],
  ])(
    'refresh sin respuesta útil (%s): falla el request pero NO desloguea',
    async (_name, handler) => {
      env.document.cookie = hintIn(-60_000);
      dataHandler = () =>
        jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'vencido' } });
      refreshHandler = handler as Handler;
      const api = await loadClient();

      await expect(api.get('/x')).rejects.toMatchObject({
        statusCode: 503,
        errorCode: 'SESSION_UNAVAILABLE',
      });
      expect(env.events).not.toContain('auth:expired');
      expect(env.document.cookie).toContain('polla_hint');
    }
  );

  it('si otra pestaña renovó mientras esperaba el lock, no repite el refresh', async () => {
    env.document.cookie = hintIn(-60_000);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    void env.locks.request(REFRESH_LOCK, () => held); // otra pestaña refrescando
    const api = await loadClient();

    const pending = api.refreshSession();
    env.document.cookie = hintIn(15 * 60_000); // la otra pestaña terminó
    release();

    await expect(pending).resolves.toEqual({ outcome: 'ok' });
    expect(calls('/api/polla/auth/refresh')).toBe(0);
  });

  it('sin Web Locks: un 401 del refresh con la pista ya renovada cuenta como ok', async () => {
    env = installBrowserEnv({ withLocks: false });
    vi.stubGlobal('fetch', fetchMock);
    env.document.cookie = hintIn(-60_000);
    refreshHandler = () => {
      env.document.cookie = hintIn(15 * 60_000); // otra pestaña ganó la carrera
      return jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'concurrente' } });
    };
    const api = await loadClient();

    await expect(api.refreshSession()).resolves.toEqual({ outcome: 'ok' });
    expect(env.events).not.toContain('auth:expired');
  });

  it('un 401 tardío de un request que salió con la pista vieja no pide otro refresh', async () => {
    env.document.cookie = hintIn(-60_000);
    dataHandler = () => {
      // Mientras el request viajaba, otro refresh terminó y renovó la pista
      env.document.cookie = hintIn(15 * 60_000);
      dataHandler = () => jsonResponse(200, { data: { bets: [3] } });
      return jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'vencido' } });
    };
    const api = await loadClient();

    await expect(api.get('/x')).resolves.toEqual([3]);
    expect(calls('/api/polla/auth/refresh')).toBe(0);
  });

  it('sin Web Locks, un refresh espera al del arranque y no manda otro con la misma cookie', async () => {
    env = installBrowserEnv({ withLocks: false });
    vi.stubGlobal('fetch', fetchMock);
    env.document.cookie = hintIn(-60_000);
    const api = await loadClient();
    let finishBoot!: () => void;
    api.setBootGate(new Promise<void>((r) => (finishBoot = r)));

    const pending = api.refreshSession(); // p. ej. el timer proactivo o un focus
    env.document.cookie = hintIn(15 * 60_000); // el refresh del arranque renovó
    finishBoot();

    await expect(pending).resolves.toEqual({ outcome: 'ok' });
    expect(calls('/api/polla/auth/refresh')).toBe(0);
  });

  it('el refresh ok devuelve el usuario y calibra el desfase de reloj', async () => {
    env.document.cookie = hintIn(-60_000);
    const api = await loadClient();

    const result = await api.refreshSession();
    expect(result).toEqual({ outcome: 'ok', user: USER });
    expect(Math.abs(Number(env.storage.get('polla_clock_skew')))).toBeLessThan(1_000);
  });

  it('con _skipRefreshRetry (login) un 401 devuelve el mensaje de la API, sin refresh', async () => {
    dataHandler = () =>
      jsonResponse(401, {
        error: { code: 'UNAUTHORIZED', message: 'Usuario o contraseña incorrectos' },
      });
    const api = await loadClient();

    await expect(
      api.post('/api/polla/auth/login', { u: 1 }, { _skipRefreshRetry: true })
    ).rejects.toThrow('Usuario o contraseña incorrectos');
    expect(calls('/api/polla/auth/refresh')).toBe(0);
  });

  it('fetchRaw: 401 → refresh → repite; rechazado → avisa auth:expired', async () => {
    env.document.cookie = hintIn(-60_000);
    let first = true;
    dataHandler = () => {
      if (first) {
        first = false;
        return jsonResponse(401, {});
      }
      return jsonResponse(200, { data: { lottery: [] } });
    };
    const api = await loadClient();
    const res = await api.fetchRaw('/api/polla/private/lottery');
    expect(res.status).toBe(200);

    dataHandler = () => jsonResponse(401, {});
    refreshHandler = () => jsonResponse(401, {});
    await expect(api.fetchRaw('/api/polla/private/lottery')).rejects.toMatchObject({
      errorCode: 'REFRESH_FAILED',
    });
    expect(env.events).toContain('auth:expired');
  });
});

describe('apiClient: arranque, headers y timeout', () => {
  it('con un refresh de arranque en curso, los requests esperan a que termine', async () => {
    const api = await loadClient();
    let finishBoot!: () => void;
    api.setBootGate(new Promise<void>((r) => (finishBoot = r)));

    const pending = api.get('/api/polla/private/bet');
    await new Promise((r) => setTimeout(r, 10));
    expect(fetchMock).not.toHaveBeenCalled();

    finishBoot();
    await expect(pending).resolves.toEqual([1, 2]);
  });

  it('los headers del que llama se suman a los base (antes los reemplazaban)', async () => {
    const api = await loadClient();
    await api.post('/api/polla/private/bet', { a: 1 }, { headers: { 'X-Custom': '1' } });
    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect(headers).toMatchObject({ 'X-Custom': '1', 'X-Requested-With': 'XMLHttpRequest' });
  });

  it('un GET colgado corta a los 15 s con TIMEOUT', async () => {
    vi.useFakeTimers();
    dataHandler = hangUntilAbort;
    const api = await loadClient();

    const pending = api.get('/lento');
    const assertion = expect(pending).rejects.toMatchObject({ errorCode: 'TIMEOUT' });
    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
  });

  it('la cancelación del que llama no se confunde con un timeout', async () => {
    dataHandler = hangUntilAbort;
    const api = await loadClient();
    const controller = new AbortController();

    const pending = api.get('/lento', { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
