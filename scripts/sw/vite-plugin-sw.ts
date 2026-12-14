import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Service worker propio (sin Workbox), generado al final del build: una sola
 * pasada de Rolldown, sin tocar el reparto de chunks.
 *
 * Escribe `dist/sw.js` a partir de `sw.template.js` con:
 * - la lista de precache: todo `dist` (index.html, chunks, CSS, imágenes)
 *   menos lo que matchea `exclude` (los chunks de PDF, los íconos grandes);
 * - una versión: hash del contenido de esa lista. Un deploy que no cambia nada
 *   da el mismo sw.js y el navegador no reinstala.
 *
 * Con `enabled: false` escribe `sw-kill.js`: un SW que borra las cachés, se
 * desregistra y recarga las pestañas. Es el apagado de emergencia: las que ya
 * tenían el SW lo toman en el próximo chequeo de actualización.
 */
export interface ServiceWorkerOptions {
  enabled: boolean;
  /** Rutas (relativas a dist, con `/`) que no se precachean. */
  exclude?: RegExp[];
}

const TEMPLATE_DIR = import.meta.dirname;
const ALWAYS_EXCLUDED = [/^sw\.js$/, /^stats\.html$/, /\.map$/, /^\.vite\//];

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

/** Lista de precache (URLs desde la raíz) y versión del build en `outDir`. */
export function buildPrecache(outDir: string, exclude: RegExp[] = []) {
  const files = listFiles(outDir)
    .map((full) => ({ full, rel: relative(outDir, full).split(sep).join('/') }))
    .filter(({ rel }) => ![...ALWAYS_EXCLUDED, ...exclude].some((re) => re.test(rel)))
    .sort((a, b) => a.rel.localeCompare(b.rel));

  const hash = createHash('sha256');
  for (const { full, rel } of files) {
    hash.update(rel);
    hash.update(createHash('sha256').update(readFileSync(full)).digest());
  }
  return { urls: files.map(({ rel }) => `/${rel}`), version: hash.digest('hex').slice(0, 12) };
}

/**
 * `sw.js` a partir de la plantilla: cada placeholder tiene que aparecer una
 * sola vez. Si falta (por ejemplo, porque un formateo lo cambió), corta el
 * build en vez de publicar un SW con el precache vacío.
 */
export function renderServiceWorker(template: string, urls: string[], version: string): string {
  const values: Record<string, string> = {
    "'__SW_VERSION__'": JSON.stringify(version),
    "'__SW_PRECACHE__'": JSON.stringify(urls),
  };
  let source = template;
  for (const [placeholder, value] of Object.entries(values)) {
    if (source.split(placeholder).length !== 2) {
      throw new Error(`sw.template.js: ${placeholder} tiene que aparecer exactamente una vez`);
    }
    source = source.replace(placeholder, () => value);
  }
  return source;
}

export function serviceWorker({ enabled, exclude = [] }: ServiceWorkerOptions): Plugin {
  let outDir = '';
  return {
    name: 'quiniapp-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (!enabled) {
        writeFileSync(join(outDir, 'sw.js'), readFileSync(join(TEMPLATE_DIR, 'sw-kill.js')));
        this.info('sw.js de apagado (ENABLE_SW=false)');
        return;
      }
      const { urls, version } = buildPrecache(outDir, exclude);
      const template = readFileSync(join(TEMPLATE_DIR, 'sw.template.js'), 'utf8');
      writeFileSync(join(outDir, 'sw.js'), renderServiceWorker(template, urls, version));
      this.info(`sw.js ${version}: ${urls.length} archivos en precache`);
    },
  };
}
