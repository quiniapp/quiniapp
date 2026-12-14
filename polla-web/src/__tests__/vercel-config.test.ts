import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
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

/**
 * Vercel valida vercel.ts al crear el deploy, antes del build y sin ejecutarlo:
 * lee los objetos literales del config y un valor que no es literal (una
 * constante, un ternario, process.env) cuenta como ausente. Con
 * `destination: PROXY_FUNCTION` el deploy falló con "`rewrites[0]` missing
 * required property `destination`". Las llamadas a función no se validan ahí:
 * el build las ejecuta, así que lo que depende del entorno va dentro de una.
 */
function nonLiteralValues(source: string): string[] {
  const file = ts.createSourceFile('vercel.ts', source, ts.ScriptTarget.Latest, true);
  const problems: string[] = [];

  const check = (node: ts.Expression, path: string): void => {
    while (
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isParenthesizedExpression(node)
    ) {
      node = node.expression;
    }
    if (ts.isObjectLiteralExpression(node)) {
      for (const prop of node.properties) {
        if (!ts.isPropertyAssignment(prop)) {
          problems.push(`${path}: ${prop.getText(file)}`);
          continue;
        }
        check(prop.initializer, `${path}.${prop.name.getText(file)}`);
      }
      return;
    }
    if (ts.isArrayLiteralExpression(node)) {
      node.elements.forEach((el, i) => check(el, `${path}[${i}]`));
      return;
    }
    const literal =
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isNumericLiteral(node) ||
      node.kind === ts.SyntaxKind.TrueKeyword ||
      node.kind === ts.SyntaxKind.FalseKeyword ||
      node.kind === ts.SyntaxKind.NullKeyword;
    if (!literal && !ts.isCallExpression(node)) problems.push(`${path}: ${node.getText(file)}`);
  };

  const config = file.statements
    .filter(ts.isVariableStatement)
    .flatMap((stmt) => stmt.declarationList.declarations)
    .find((decl) => decl.name.getText(file) === 'config');
  if (!config?.initializer) throw new Error('vercel.ts no declara config');
  check(config.initializer, 'config');
  return problems;
}

describe('vercel.ts pasa la validación previa al build', () => {
  const source = readFileSync(resolve(__dirname, '../../vercel.ts'), 'utf8');

  it('cada valor del config es literal o una llamada a función', () => {
    expect(nonLiteralValues(source)).toEqual([]);
  });

  it('detecta constantes, ternarios y process.env (control del propio chequeo)', () => {
    const bad = `const X = '/a';
export const config = {
  rewrites: [
    { source: '/x', destination: X },
    cond ? { source: '/y', destination: '/y' } : { source: '/z', destination: '/z' },
    { source: '/w', destination: \`\${process.env.API}/w\` },
    rewrite('/ok'),
  ],
};`;
    expect(nonLiteralValues(bad)).toEqual([
      'config.rewrites[0].destination: X',
      "config.rewrites[1]: cond ? { source: '/y', destination: '/y' } : { source: '/z', destination: '/z' }",
      'config.rewrites[2].destination: `${process.env.API}/w`',
    ]);
  });
});
