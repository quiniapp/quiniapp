import { afterEach, describe, expect, it, vi } from 'vitest';

const KEYS = [
  'POLLA_API_BASE_URL',
  'API_BASE_URL',
  'API_BASE_URL_STAGING',
  'API_BASE_URL_DEV',
] as const;
type Env = Partial<Record<(typeof KEYS)[number], string>>;

/** vercel.ts lee el entorno al importarse: módulo nuevo por test. */
async function loadConfig(env: Env) {
  vi.resetModules();
  for (const key of KEYS) vi.stubEnv(key, env[key] ?? '');
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const { config } = await import('../../vercel');
  return { config, log: log.mock.calls.map(([line]) => String(line)) };
}

const apiRewrite = (config: Awaited<ReturnType<typeof loadConfig>>['config']) =>
  config.rewrites.find((r) => r.source.startsWith('/api/'));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('vercel.ts de polla-web', () => {
  it('con API_BASE_URL: /api es un rewrite externo (sin barra final)', async () => {
    const { config, log } = await loadConfig({ API_BASE_URL: 'https://api.ejemplo.test/' });

    expect(apiRewrite(config)).toEqual({
      source: '/api/:path*',
      destination: 'https://api.ejemplo.test/api/:path*',
    });
    expect(log.join('\n')).toContain('rewrite externo a api.ejemplo.test');
  });

  it('POLLA_API_BASE_URL gana sobre las de QuiniApp', async () => {
    const { config } = await loadConfig({
      POLLA_API_BASE_URL: 'https://polla.test',
      API_BASE_URL: 'https://main.test',
    });
    expect(apiRewrite(config)?.destination).toBe('https://polla.test/api/:path*');
  });

  it('usa el mismo orden que api-proxy: API_BASE_URL, _STAGING, _DEV', async () => {
    const dev = await loadConfig({ API_BASE_URL_DEV: 'https://dev.test' });
    expect(apiRewrite(dev.config)?.destination).toBe('https://dev.test/api/:path*');

    const staging = await loadConfig({
      API_BASE_URL_STAGING: 'https://staging.test',
      API_BASE_URL_DEV: 'https://dev.test',
    });
    expect(apiRewrite(staging.config)?.destination).toBe('https://staging.test/api/:path*');

    const main = await loadConfig({
      API_BASE_URL: 'https://main.test',
      API_BASE_URL_DEV: 'https://dev.test',
    });
    expect(apiRewrite(main.config)?.destination).toBe('https://main.test/api/:path*');
  });

  it.each([
    ['sin variable', {}],
    ['sin esquema', { API_BASE_URL: 'api.ejemplo.test' }],
    ['otro protocolo', { API_BASE_URL: 'ftp://api.ejemplo.test' }],
  ])('%s: /api sigue por la función api-proxy', async (_name, env: Env) => {
    const { config, log } = await loadConfig(env);

    expect(apiRewrite(config)).toEqual({ source: '/api/(.*)', destination: '/api/api-proxy' });
    expect(log.join('\n')).toContain('sigue por la función api-proxy');
  });

  it('/api-backup va a la función antes que nada y el SPA queda último', async () => {
    const { config } = await loadConfig({ API_BASE_URL: 'https://api.ejemplo.test' });

    expect(config.rewrites[0]).toEqual({
      source: '/api-backup/(.*)',
      destination: '/api/api-proxy',
    });
    expect(config.rewrites[config.rewrites.length - 1]).toEqual({
      source: '/(.*)',
      destination: '/index.html',
    });
  });

  it('la API nunca se cachea en el edge y los assets conservan sus headers', async () => {
    const { config } = await loadConfig({ API_BASE_URL: 'https://api.ejemplo.test' });
    const bySource = Object.fromEntries(config.headers.map((h) => [h.source, h.headers]));

    expect(bySource['/api/:path*']).toEqual([
      { key: 'x-vercel-enable-rewrite-caching', value: '0' },
    ]);
    for (const source of ['/js/(.*)', '/css/(.*)', '/images/(.*)', '/assets/(.*)']) {
      expect(bySource[source]).toEqual([
        { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
      ]);
    }
    for (const source of ['/index.html', '/sw.js']) {
      expect(bySource[source]).toEqual([
        { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
      ]);
    }
  });
});
