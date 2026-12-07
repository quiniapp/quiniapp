import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { POLLA_HINT_COOKIE } from '@helper/polla/config/session.config';
import { CLOCK_SKEW_KEY, REFRESH_LOCK } from '@/lib/sessionHint';
import type { AuthBoot } from '@/lib/authBoot';
import { BACKEND_ROUTES } from '@/routes/backend-routes';
import { CookieJar, jsonResponse, makeLocks } from './browser-env';

// El script inline de index.html, tal cual se publica.
const html = readFileSync(resolve(__dirname, '../../../index.html'), 'utf8');
const bootScript = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map((m) => m[1])
  .find((code) => code.includes('__authBoot'))!;

interface RunOptions {
  cookie?: string;
  pathname?: string;
  skew?: number;
  locks?: ReturnType<typeof makeLocks> | null;
  fetch?: (...args: unknown[]) => Promise<Response>;
}

function runBoot({ cookie, pathname = '/jugadas', skew, locks = makeLocks(), fetch }: RunOptions) {
  const jar = new CookieJar();
  if (cookie) jar.cookie = cookie;
  const attributes: Record<string, string> = {};
  const fetchMock = vi.fn(
    fetch ?? (async () => jsonResponse(200, { data: { user: { polla_user_id: 'u1' } } }))
  );
  const sandbox: Record<string, unknown> = {
    document: Object.assign(jar, {
      documentElement: { setAttribute: (k: string, v: string) => (attributes[k] = v) },
    }),
    location: { pathname },
    localStorage: {
      getItem: (k: string) => (k === CLOCK_SKEW_KEY && skew !== undefined ? String(skew) : null),
    },
    navigator: locks ? { locks } : {},
    fetch: fetchMock,
    AbortController,
    setTimeout,
    clearTimeout,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(bootScript, sandbox);
  return { boot: sandbox.__authBoot as AuthBoot, attributes, fetchMock, jar };
}

const hintIn = (ms: number) => `${POLLA_HINT_COOKIE}=${Date.now() + ms}`;

describe('script de arranque de index.html', () => {
  it('llama a los mismos endpoints que la app', () => {
    expect(bootScript).toContain(`'${BACKEND_ROUTES.auth.validate}'`);
    expect(bootScript).toContain(`'${BACKEND_ROUTES.auth.refresh}'`);
  });

  it('usa los mismos nombres que la app (cookie, lock y desfase de reloj)', () => {
    expect(bootScript).toContain(`${POLLA_HINT_COOKIE}=`);
    expect(bootScript).toContain(`'${REFRESH_LOCK}'`);
    expect(bootScript).toContain(`'${CLOCK_SKEW_KEY}'`);
  });

  it('sin pista en /login no llama a nada y muestra el shell de login', () => {
    const { boot, attributes, fetchMock } = runBoot({ pathname: '/login' });
    expect(boot).toEqual({ kind: 'none', hasHint: false, hint: 0 });
    expect(attributes['data-auth']).toBe('none');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('con el access vigente llama a validate (GET) sin lock', async () => {
    const locks = makeLocks();
    const { boot, attributes, fetchMock } = runBoot({ cookie: hintIn(10 * 60_000), locks });
    expect(boot.kind).toBe('validate');
    expect(attributes['data-auth']).toBe('validate');
    await expect(boot.promise).resolves.toEqual({
      kind: 'validate',
      status: 200,
      body: { data: { user: { polla_user_id: 'u1' } } },
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/polla/private/auth/validate');
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('include');
    expect(locks.request).not.toHaveBeenCalled();
  });

  it('con el access vencido llama a refresh (POST, X-Requested-With) bajo el lock', async () => {
    const locks = makeLocks();
    const { boot, fetchMock } = runBoot({ cookie: hintIn(-60_000), locks });
    expect(boot.kind).toBe('refresh');
    expect(boot.hasHint).toBe(true);
    await boot.promise;
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/polla/auth/refresh');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['X-Requested-With']).toBe('XMLHttpRequest');
    expect(locks.request).toHaveBeenCalledWith(REFRESH_LOCK, expect.any(Function));
  });

  it('le quedan menos de 30 s: refresh', () => {
    expect(runBoot({ cookie: hintIn(20_000) }).boot.kind).toBe('refresh');
  });

  it('sin pista fuera de /login prueba refresh (sesiones de antes de la pista)', () => {
    const { boot } = runBoot({ pathname: '/' });
    expect(boot).toMatchObject({ kind: 'refresh', hasHint: false });
  });

  it('si otra pestaña renovó mientras esperaba el lock, valida en lugar de refrescar', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const locks = makeLocks();
    void locks.request(REFRESH_LOCK, () => held); // otra pestaña tiene el lock

    const { boot, fetchMock, jar } = runBoot({ cookie: hintIn(-60_000), locks });
    jar.cookie = hintIn(15 * 60_000); // la otra pestaña renovó
    release();

    await expect(boot.promise).resolves.toMatchObject({ kind: 'validate', status: 200 });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/polla/private/auth/validate');
  });

  it('sin Web Locks hace el refresh igual', async () => {
    const { boot, fetchMock } = runBoot({ cookie: hintIn(-60_000), locks: null });
    await boot.promise;
    expect(fetchMock.mock.calls[0][0]).toBe('/api/polla/auth/refresh');
  });

  it('aplica el desfase de reloj guardado (teléfono con la hora adelantada)', () => {
    // La pista vence en 5 min del servidor, pero el reloj local va 10 min adelantado.
    const hint = `${POLLA_HINT_COOKIE}=${Date.now() - 10 * 60_000 + 5 * 60_000}`;
    expect(runBoot({ cookie: hint }).boot.kind).toBe('refresh');
    expect(runBoot({ cookie: hint, skew: -10 * 60_000 }).boot.kind).toBe('validate');
  });

  it('red caída: status 0 y body null (no rechaza)', async () => {
    const { boot } = runBoot({
      cookie: hintIn(10 * 60_000),
      fetch: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    await expect(boot.promise).resolves.toEqual({ kind: 'validate', status: 0, body: null });
  });

  it('respuesta no JSON (502 del proxy): status sin body', async () => {
    const { boot } = runBoot({
      cookie: hintIn(-60_000),
      fetch: async () => new Response('<html>Bad gateway</html>', { status: 502 }),
    });
    await expect(boot.promise).resolves.toEqual({ kind: 'refresh', status: 502, body: null });
  });
});
