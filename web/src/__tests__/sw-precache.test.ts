import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { buildPrecache, renderServiceWorker } from '../../../scripts/sw/vite-plugin-sw.ts';

const dirs: string[] = [];
function dist(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'sw-precache-'));
  dirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('buildPrecache (service worker)', () => {
  const files = {
    'index.html': '<html></html>',
    'js/index-abc.js': 'console.log(1)',
    'js/pdf-vendor-def.js': 'pdf',
    'js/index-abc.js.map': '{}',
    'css/web-123.css': 'body{}',
    'favicon.svg': '<svg/>',
    'sw.js': 'old sw',
    'stats.html': 'mapa',
    '.vite/manifest.json': '{}',
  };

  it('lista todo dist como URLs desde la raíz, ordenado, sin sw.js, mapas ni stats', () => {
    const { urls } = buildPrecache(dist(files));
    expect(urls).toEqual([
      '/css/web-123.css',
      '/favicon.svg',
      '/index.html',
      '/js/index-abc.js',
      '/js/pdf-vendor-def.js',
    ]);
  });

  it('saca lo que matchea exclude (rutas relativas con /)', () => {
    const { urls } = buildPrecache(dist(files), [/^js\/pdf-vendor-/]);
    expect(urls).not.toContain('/js/pdf-vendor-def.js');
    expect(urls).toContain('/js/index-abc.js');
  });

  it('la versión depende solo del contenido: igual si nada cambia, distinta si cambia un archivo', () => {
    const a = buildPrecache(dist(files)).version;
    const b = buildPrecache(dist(files)).version;
    const c = buildPrecache(dist({ ...files, 'index.html': '<html>2</html>' })).version;
    // sw.js y lo excluido no cuentan: cambiarlos no cambia la versión.
    const d = buildPrecache(dist({ ...files, 'sw.js': 'otro', 'js/pdf-vendor-def.js': 'x' }), [
      /^js\/pdf-vendor-/,
    ]).version;
    const e = buildPrecache(dist(files), [/^js\/pdf-vendor-/]).version;
    expect(a).toMatch(/^[0-9a-f]{12}$/);
    expect(b).toBe(a);
    expect(c).not.toBe(a);
    expect(d).toBe(e);
  });
});

describe('renderServiceWorker', () => {
  const template = readFileSync(
    join(import.meta.dirname, '../../../scripts/sw/sw.template.js'),
    'utf8'
  );

  it('completa versión y precache en la plantilla real', () => {
    const sw = renderServiceWorker(template, ['/index.html', '/js/a-1.js'], 'abc123');
    expect(sw).toContain('const VERSION = "abc123";');
    expect(sw).toContain('const PRECACHE = ["/index.html","/js/a-1.js"];');
    expect(sw).not.toMatch(/'__SW_[A-Z]+__'/);
  });

  it('corta si falta un placeholder (no publica un SW con el precache vacío)', () => {
    const broken = template.replace("'__SW_PRECACHE__'", '[]');
    expect(() => renderServiceWorker(broken, ['/index.html'], 'abc123')).toThrow(/__SW_PRECACHE__/);
  });

  it('las URLs con $ no se interpretan como patrones de reemplazo', () => {
    const sw = renderServiceWorker(template, ['/js/a-$&.js'], 'v');
    expect(sw).toContain('["/js/a-$&.js"]');
  });
});
