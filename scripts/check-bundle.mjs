#!/usr/bin/env node
/**
 * Chequeo del build de una app Vite (web o polla-web).
 *
 *   node scripts/check-bundle.mjs <dist> [--budget <KB>] [--top <n>]
 *
 * - Carga inicial: el script de entrada de index.html más todo lo que importa
 *   de forma estática (los modulepreload). Suma su tamaño gzip y, con
 *   --budget, falla si pasa el presupuesto.
 * - Ciclos: falla si dos o más chunks se importan en ciclo de forma estática.
 *   Con Rolldown un ciclo puede dar página en blanco en runtime aunque el build
 *   pase (memoria de la migración a Vite 8): por eso se chequea acá.
 * - Chunks inválidos: falla si alguno no parsea como módulo ES. Rolldown llegó a
 *   emitir un chunk que exporta un nombre que no define (`init_jspdf_es_min`):
 *   el build pasa y el error recién sale al importarlo (todo PDF de polla-web).
 * - Lista los chunks diferidos más pesados (--top, 8 por defecto).
 *
 * Solo usa Node: los imports estáticos de un chunk minificado están al inicio
 * de una sentencia (`import{a as b}from"./x.js"`, `import"./y.js"`), y
 * `import("./z.js")` es dinámico y no cuenta.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const args = process.argv.slice(2);
const distArg = args.find((a) => !a.startsWith('--'));
if (!distArg) {
  console.error('Uso: node scripts/check-bundle.mjs <dist> [--budget <KB>] [--top <n>]');
  process.exit(2);
}
const option = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : Number(args[i + 1]);
};
const budgetKB = option('--budget');
const top = option('--top') ?? 8;

const dist = resolve(distArg);
const toKey = (file) => relative(dist, file).split(sep).join('/');
const kb = (bytes) => (bytes / 1024).toFixed(1);

function listJs(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return listJs(full);
    return name.endsWith('.js') ? [full] : [];
  });
}

const STATIC_IMPORT =
  /(?:^|[;}\n])\s*(?:import|export)\s*(?:[^;"'`()]*?\bfrom\s*)?["'](\.{1,2}\/[^"']+\.js)["']/g;

const files = listJs(dist);
const chunks = new Map();
for (const file of files) {
  const code = readFileSync(file);
  const text = code.toString('utf8');
  const imports = [...text.matchAll(STATIC_IMPORT)].map((m) => toKey(resolve(dirname(file), m[1])));
  chunks.set(toKey(file), { gzip: gzipSync(code, { level: 9 }).length, imports });
}

/**
 * Parsea cada chunk como módulo ES (`vm.SourceTextModule`, sin enlazar ni
 * ejecutar) en un proceso aparte, porque la API pide `--experimental-vm-modules`.
 * Los errores tempranos (un export de un nombre no definido) salen acá.
 * Devuelve `[archivo, error]` por cada chunk que no parsea.
 */
function unparsableChunks(paths) {
  const child = spawnSync(
    process.execPath,
    [
      '--experimental-vm-modules',
      '--no-warnings',
      '-e',
      `const vm = require('node:vm');
       const fs = require('node:fs');
       const errors = [];
       for (const file of JSON.parse(fs.readFileSync(0, 'utf8'))) {
         try {
           new vm.SourceTextModule(fs.readFileSync(file, 'utf8'), { identifier: file });
         } catch (error) {
           errors.push([file, error.name + ': ' + error.message]);
         }
       }
       process.stdout.write(JSON.stringify(errors));`,
    ],
    { input: JSON.stringify(paths), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  );
  if (child.status !== 0) {
    console.error(`No pude parsear los chunks: ${child.error?.message ?? child.stderr}`);
    process.exit(2);
  }
  return JSON.parse(child.stdout).map(([file, error]) => [toKey(file), error]);
}
const invalid = unparsableChunks(files);

// Entrada: el <script type="module" src> de index.html.
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const entrySrc = html.match(/<script\b[^>]*type="module"[^>]*src="\/?([^"]+)"/)?.[1];
if (!entrySrc || !chunks.has(entrySrc)) {
  console.error(`No encontré el script de entrada en ${join(dist, 'index.html')}`);
  process.exit(2);
}

const initial = new Set();
const visit = (key) => {
  if (initial.has(key) || !chunks.has(key)) return;
  initial.add(key);
  for (const dep of chunks.get(key).imports) visit(dep);
};
visit(entrySrc);

const preloads = [...html.matchAll(/<link\b[^>]*rel="modulepreload"[^>]*href="\/?([^"]+)"/g)].map(
  (m) => m[1]
);
const notPreloaded = [...initial].filter((k) => k !== entrySrc && !preloads.includes(k));

// Ciclos: componentes fuertemente conexos (Tarjan) del grafo de imports estáticos.
const cycles = [];
{
  let index = 0;
  const stack = [];
  const meta = new Map();
  const strongConnect = (v) => {
    meta.set(v, { index, low: index, onStack: true });
    index++;
    stack.push(v);
    for (const w of chunks.get(v).imports) {
      if (!chunks.has(w)) continue;
      if (!meta.has(w)) {
        strongConnect(w);
        meta.get(v).low = Math.min(meta.get(v).low, meta.get(w).low);
      } else if (meta.get(w).onStack) {
        meta.get(v).low = Math.min(meta.get(v).low, meta.get(w).index);
      }
    }
    if (meta.get(v).low === meta.get(v).index) {
      const component = [];
      let w;
      do {
        w = stack.pop();
        meta.get(w).onStack = false;
        component.push(w);
      } while (w !== v);
      if (component.length > 1 || chunks.get(v).imports.includes(v)) cycles.push(component);
    }
  };
  for (const v of chunks.keys()) if (!meta.has(v)) strongConnect(v);
}

const initialBytes = [...initial].reduce((sum, k) => sum + chunks.get(k).gzip, 0);
const rows = [...initial]
  .map((k) => [k, chunks.get(k).gzip])
  .sort((a, b) => b[1] - a[1])
  .map(([k, g]) => `  ${kb(g).padStart(7)} KB  ${k}${k === entrySrc ? '  (entrada)' : ''}`);

console.log(`Carga inicial (JS gzip): ${kb(initialBytes)} KB en ${initial.size} archivos`);
console.log(rows.join('\n'));

const deferred = [...chunks]
  .filter(([k]) => !initial.has(k))
  .sort((a, b) => b[1].gzip - a[1].gzip)
  .slice(0, top)
  .map(([k, c]) => `  ${kb(c.gzip).padStart(7)} KB  ${k}`);
console.log(`\nDiferidos más pesados (de ${chunks.size - initial.size}):`);
console.log(deferred.join('\n'));

let failed = false;
if (notPreloaded.length) {
  // No es error: el navegador los pide igual, pero en cascada.
  console.log(
    `\nAviso: imports estáticos de la carga inicial sin modulepreload: ${notPreloaded.join(', ')}`
  );
}
if (invalid.length) {
  failed = true;
  console.error(`\nERROR: ${invalid.length} chunk(s) que no parsean como módulo ES:`);
  for (const [file, error] of invalid) console.error(`  ${file}: ${error}`);
}
if (cycles.length) {
  failed = true;
  console.error(`\nERROR: ${cycles.length} ciclo(s) de imports estáticos entre chunks:`);
  for (const c of cycles) console.error(`  ${c.join(' <-> ')}`);
}
if (budgetKB !== undefined && initialBytes / 1024 > budgetKB) {
  failed = true;
  console.error(
    `\nERROR: la carga inicial (${kb(initialBytes)} KB) pasa el presupuesto de ${budgetKB} KB`
  );
}
if (!failed) {
  console.log(
    `\nOK: chunks válidos, sin ciclos${budgetKB !== undefined ? `, dentro de ${budgetKB} KB` : ''}.`
  );
}
process.exit(failed ? 1 : 0);
