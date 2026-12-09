import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hintIn, installBrowserEnv, jsonResponse, type BrowserEnv } from './browser-env';

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

let env: BrowserEnv;
let fetchMock: ReturnType<typeof vi.fn>;
let primary: Handler;
let backup: Handler;

/** apiClient nuevo en cada test (el single-flight y la puerta del arranque son estado). */
async function loadModule() {
  vi.resetModules();
  return import('@/lib/apiClient');
}

const gateway = (status: number) => () =>
  new Response('upstream caído', { status, headers: { 'Content-Type': 'text/plain' } });

const networkDown: Handler = () => {
  throw new TypeError('Failed to fetch');
};

const ORIGIN = 'https://app.quiniapp.test';
const pathOf = (url: unknown) => new URL(String(url), ORIGIN).pathname;
const urls = () => fetchMock.mock.calls.map(([url]) => pathOf(url));

beforeEach(() => {
  env = installBrowserEnv();
  env.document.cookie = hintIn(15 * 60_000);
  primary = () => jsonResponse(200, { data: { ticket: ['principal'] } });
  backup = () => jsonResponse(200, { data: { ticket: ['backup'] } });
  fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = String(input);
    return pathOf(url).startsWith('/api-backup/') ? backup(url, init) : primary(url, init);
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('backupUrl', () => {
  it('pasa /api/ a /api-backup/ y conserva la query', async () => {
    const { backupUrl } = await loadModule();
    expect(backupUrl('https://app.quiniapp.test/api/private/ticket?page=2&q=a%20b')).toBe(
      'https://app.quiniapp.test/api-backup/private/ticket?page=2&q=a%20b'
    );
    expect(backupUrl('/api/health')).toBe('https://app.quiniapp.test/api-backup/health');
  });

  it('otro origen u otra ruta: null', async () => {
    const { backupUrl } = await loadModule();
    expect(backupUrl('https://otro.test/api/x')).toBeNull();
    expect(backupUrl('/assets/logo.png')).toBeNull();
    expect(backupUrl('/apix/y')).toBeNull();
  });
});

describe('apiClient: lecturas por el backup', () => {
  it.each([502, 503, 504])(
    'GET con %i de la principal → reintenta en /api-backup',
    async (status) => {
      primary = gateway(status);
      const { apiClient } = await loadModule();

      await expect(apiClient.get('/api/private/ticket', { params: { page: 2 } })).resolves.toEqual([
        'backup',
      ]);
      expect(urls()).toEqual(['/api/private/ticket', '/api-backup/private/ticket']);
      expect(String(fetchMock.mock.calls[1][0])).toContain('page=2');
    }
  );

  it('GET con error de red → reintenta en /api-backup', async () => {
    primary = networkDown;
    const { apiClient } = await loadModule();

    await expect(apiClient.get('/api/private/ticket')).resolves.toEqual(['backup']);
    expect(urls()).toEqual(['/api/private/ticket', '/api-backup/private/ticket']);
  });

  it('el backup también caído → queda el error de la principal', async () => {
    primary = gateway(502);
    backup = gateway(502);
    const { apiClient } = await loadModule();

    await expect(apiClient.get('/api/private/ticket')).rejects.toMatchObject({ statusCode: 502 });
    expect(urls()).toHaveLength(2);
  });

  it('sin red en ninguno → NETWORK_ERROR', async () => {
    primary = networkDown;
    backup = networkDown;
    const { apiClient } = await loadModule();

    await expect(apiClient.get('/api/private/ticket')).rejects.toMatchObject({
      errorCode: 'NETWORK_ERROR',
    });
  });

  it('un error de la API (500, 404) no va al backup', async () => {
    primary = () => jsonResponse(500, { error: { code: 'INTERNAL', message: 'falló' } });
    const { apiClient } = await loadModule();

    await expect(apiClient.get('/api/private/ticket')).rejects.toMatchObject({ statusCode: 500 });
    expect(urls()).toEqual(['/api/private/ticket']);
  });

  it.each(['post', 'put', 'patch', 'delete'] as const)(
    '%s nunca va al backup (la principal pudo haberlo procesado)',
    async (method) => {
      primary = gateway(502);
      const { apiClient } = await loadModule();

      const call =
        method === 'delete'
          ? apiClient.delete('/api/private/ticket/1')
          : apiClient[method]('/api/private/ticket', { a: 1 });
      await expect(call).rejects.toMatchObject({ statusCode: 502 });
      expect(urls()).toEqual([
        method === 'delete' ? '/api/private/ticket/1' : '/api/private/ticket',
      ]);
    }
  );

  it('fetchRaw GET también reintenta en el backup', async () => {
    primary = gateway(504);
    backup = () => new Response('pdf', { status: 200 });
    const { apiClient } = await loadModule();

    const res = await apiClient.fetchRaw('/api/private/report.pdf');
    expect(await res.text()).toBe('pdf');
    expect(urls()).toEqual(['/api/private/report.pdf', '/api-backup/private/report.pdf']);
  });
});
