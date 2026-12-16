import path from 'path';
import { execSync } from 'child_process';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import { serviceWorker } from '../scripts/sw/vite-plugin-sw.ts';

// Versión visible en la app, como en QuiniApp: la fecha del último commit.
const commitDate = (() => {
  try {
    return execSync('git log -1 --format=%cd --date=format:"%d/%m/%Y"').toString().trim();
  } catch {
    return '';
  }
})();

// Fracción de page views que Speed Insights envía a Vercel: SPEED_INSIGHTS_SAMPLE_RATE
// en el build (de process.env, no de los .env), 0.01 (1 %) si no está. Un valor fuera
// de (0, 1] corta el build: el paquete trata 0 como "sin muestreo" y mandaría el 100 %.
const speedInsightsSampleRate = (() => {
  const raw = process.env.SPEED_INSIGHTS_SAMPLE_RATE?.trim();
  if (!raw) return 0.01;
  const rate = Number(raw);
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1) {
    throw new Error(
      `SPEED_INSIGHTS_SAMPLE_RATE inválida: "${raw}". Debe ser un número mayor que 0 y hasta 1.`
    );
  }
  return rate;
})();

/**
 * `test` de un grupo: el módulo es de alguno de estos paquetes de node_modules
 * (nombres o patrones de regex, como `@radix-ui/[^/]+`). El id se normaliza a
 * `/` porque en Windows puede venir con `\`.
 */
const pkgs = (pattern: string) => {
  const re = new RegExp(`/node_modules/(?:${pattern})/`);
  return (id: string) => re.test(id.replaceAll('\\', '/'));
};

/** Radix y lo que usa por dentro (posicionamiento, bloqueo de scroll, foco). */
const RADIX = pkgs(
  '@radix-ui/[^/]+|@floating-ui/[^/]+|react-remove-scroll|react-remove-scroll-bar|react-style-singleton|use-callback-ref|use-sidecar|aria-hidden'
);
/** Primitivas chicas que piden `Button` (slot) y `Label` en el login y el layout. */
const RADIX_EAGER = pkgs('@radix-ui/react-(?:slot|label|primitive|compose-refs)');

/**
 * Chunks propios de las dependencias grandes, para que se cacheen aparte del
 * código de la app. Cada grupo toma solo los paquetes que nombra
 * (`includeDependenciesRecursively: false`) y el resto queda al reparto
 * automático de Rolldown, junto a quien lo usa. Antes los grupos arrastraban
 * sus dependencias: `query-vendor` dejaba la mitad de query-core en la entrada.
 * `scripts/check-bundle.mjs` verifica que no se armen ciclos entre chunks.
 */
const VENDOR_GROUPS = [
  { name: 'react-vendor', test: pkgs('react|react-dom|scheduler') },
  { name: 'router-vendor', test: pkgs('react-router|react-router-dom|cookie|set-cookie-parser') },
  { name: 'query-vendor', test: pkgs('@tanstack/(?:query-core|react-query)') },
  {
    // Sin las primitivas de la carga inicial: con ellas adentro, todo Radix
    // (select, dialog, tooltip…) entraba en la carga inicial.
    name: 'radix-vendor',
    test: (id: string) => RADIX(id) && !RADIX_EAGER(id),
  },
  // Diferido, al generar un PDF. html2canvas, canvg y dompurify los importa de
  // forma dinámica (para `.html()` y SVG) y quedan en chunks que no se piden.
  { name: 'pdf-vendor', test: pkgs('jspdf|jspdf-autotable') },
].map((group) => ({ ...group, includeDependenciesRecursively: false }));

// Service worker (scripts/sw/): encendido salvo que el build corra con
// ENABLE_SW=false, que publica un sw.js que se desregistra y borra las cachés.
const enableServiceWorker = process.env.ENABLE_SW !== 'false';

export default defineConfig({
  define: {
    __COMMIT_DATE__: JSON.stringify(commitDate),
    // Speed Insights se monta solo si el build corre con ENABLE_SPEED_INSIGHTS=true
    // (en Vercel, cargarla solo en el entorno Production). Se lee de process.env,
    // no de los .env. Sin la variable, el paquete queda fuera del bundle.
    __ENABLE_SPEED_INSIGHTS__: JSON.stringify(process.env.ENABLE_SPEED_INSIGHTS === 'true'),
    __SPEED_INSIGHTS_SAMPLE_RATE__: JSON.stringify(speedInsightsSampleRate),
    __ENABLE_SW__: JSON.stringify(enableServiceWorker),
  },

  plugins: [
    react(),
    serviceWorker({
      enabled: enableServiceWorker,
      exclude: [
        // Lo del PDF se guarda en caché recién cuando se usa. El worker del PDF
        // de tickets tiene su propia copia de jsPDF y de autotable.
        /^assets\/(?:pdf-vendor|jspdf\.es\.min|jspdf\.plugin\.autotable|html2canvas|index\.es|purify\.es|editionTicketsPdf\.worker)-/,
        // Íconos de instalación (hasta 176 KB): el navegador los pide al instalar.
        /^icons\/(?!favicon-)/,
      ],
    }),
  ],

  // Workers como módulos ES: el del PDF de tickets importa jsPDF, que a su vez
  // importa de forma dinámica (html2canvas, dompurify), y el formato por
  // defecto (IIFE) no admite chunks aparte. El build de los workers no pasa por
  // terser (`build.minify`): sin `minify` salía sin minificar (jsPDF, 571 KB).
  worker: {
    format: 'es',
    rolldownOptions: { output: { minify: true } },
  },

  css: {
    postcss: {
      plugins: [tailwindcss(), autoprefixer()],
    },
  },

  server: {
    // 5174 para poder levantar QuiniApp (5173) y Polla a la vez.
    port: 5174,
    hmr: { overlay: false },
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
      },
    },
  },

  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
      '@helper': path.resolve(import.meta.dirname, '../helper'),
    },
  },

  build: {
    target: 'es2020',
    minify: 'terser',
    terserOptions: {
      compress: { drop_console: true, drop_debugger: true },
    },
    // Reparto de chunks de Rolldown (Vite 8): grupos de VENDOR_GROUPS.
    rolldownOptions: {
      output: {
        codeSplitting: { groups: VENDOR_GROUPS },
        // Con includeDependenciesRecursively: false, Rolldown pide respetar el
        // orden de ejecución del código fuente entre chunks: sin esto, el
        // CommonJS de un chunk puede no estar inicializado cuando otro lo llama
        // (página en blanco; ver la config de web).
        strictExecutionOrder: true,
      },
    },
    chunkSizeWarningLimit: 500,
  },
});
