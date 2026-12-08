import path from 'path';
import { execSync } from 'child_process';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import { serviceWorker } from '../scripts/sw/vite-plugin-sw.ts';
import { visualizer } from 'rollup-plugin-visualizer';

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

/**
 * Chunks propios de las dependencias grandes, para que se cacheen aparte del
 * código de la app. Cada grupo toma solo los paquetes que nombra
 * (`includeDependenciesRecursively: false`); el resto de node_modules queda al
 * reparto automático de Rolldown, que lo pone junto a quien lo usa: una
 * dependencia de una pantalla lazy ya no se precarga en el arranque, como
 * pasaba con el viejo grupo genérico 'vendor' (llevaba jsPDF y sus deps,
 * dnd-kit y zod a la carga inicial).
 *
 * Los grupos que se cargan juntos con el arranque (react, router, query,
 * radix, form) no importan nada fuera de su propio grupo salvo react: así no
 * se arman ciclos entre chunks (`scripts/check-bundle.mjs` lo verifica).
 */
const VENDOR_GROUPS = [
  { name: 'react-vendor', test: pkgs('react|react-dom|scheduler') },
  { name: 'router-vendor', test: pkgs('react-router|react-router-dom|cookie|set-cookie-parser') },
  { name: 'query-vendor', test: pkgs('@tanstack/(?:query-core|react-query)') },
  {
    // Radix y lo que usa por dentro (posicionamiento, bloqueo de scroll, foco).
    name: 'radix-vendor',
    test: pkgs(
      '@radix-ui/[^/]+|@floating-ui/[^/]+|react-remove-scroll|react-remove-scroll-bar|react-style-singleton|use-callback-ref|use-sidecar|aria-hidden'
    ),
  },
  { name: 'form-vendor', test: pkgs('react-hook-form|@hookform/resolvers|zod') },
  // Diferidos: solo los piden las pantallas que los usan.
  // Solo jsPDF: html2canvas, canvg y dompurify los importa de forma dinámica
  // (para `.html()` y SVG) y quedan en chunks propios que nunca se piden.
  { name: 'pdf-vendor', test: pkgs('jspdf|jspdf-autotable') },
  { name: 'calendar-vendor', test: pkgs('react-day-picker|date-fns|@date-fns/tz') },
  { name: 'dnd-vendor', test: pkgs('@dnd-kit/[^/]+') },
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
      // Lo del PDF se guarda en caché recién cuando se usa.
      exclude: [/^js\/(?:pdf-vendor|jspdf\.es\.min|html2canvas|index\.es|purify\.es)-/],
    }),
    // Mapa del bundle solo con `npm run build:analyze` (o ANALYZE=1), en
    // web/stats.html: dentro de dist/ se publicaba en producción.
    (process.env.npm_lifecycle_event === 'build:analyze' || process.env.ANALYZE === '1') &&
      visualizer({
        filename: './stats.html',
        open: false,
        gzipSize: true,
        brotliSize: true,
        template: 'treemap',
      }),
  ],

  css: {
    postcss: {
      plugins: [tailwindcss(), autoprefixer()],
    },
  },

  server: {
    port: 5173,
    hmr: {
      overlay: false,
    },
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
    // Build optimizations
    target: 'es2020',
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true, // Remover console.log en producción
        drop_debugger: true,
        pure_funcs: ['console.log', 'console.info', 'console.debug', 'console.trace'],
      },
      mangle: {
        safari10: true, // Compatibilidad con Safari 10
      },
    },

    // Reportar tamaño comprimido
    reportCompressedSize: true,

    // Advertir si chunks > 500KB
    chunkSizeWarningLimit: 500,

    // CSS code splitting
    cssCodeSplit: true,

    // Sourcemaps solo en dev
    sourcemap: false,

    // Opciones de Rolldown (Vite 8) para code splitting
    rolldownOptions: {
      output: {
        codeSplitting: { groups: VENDOR_GROUPS },
        // Con includeDependenciesRecursively: false, Rolldown pide respetar el
        // orden de ejecución del código fuente entre chunks: sin esto, el
        // CommonJS de un chunk puede no estar inicializado cuando otro lo llama
        // ("require_react_dom is not a function", página en blanco).
        strictExecutionOrder: true,

        // Nombres de archivos con hash para cache busting
        chunkFileNames: 'js/[name]-[hash].js',
        entryFileNames: 'js/[name]-[hash].js',
        assetFileNames: (assetInfo) => {
          // Organizar assets por tipo (`name` está deprecado en Rolldown)
          const name = assetInfo.names[0] ?? '';
          if (/\.css$/.test(name)) {
            return 'css/[name]-[hash][extname]';
          }
          if (/\.(png|jpe?g|gif|svg|webp|avif)$/.test(name)) {
            return 'images/[name]-[hash][extname]';
          }
          if (/\.(woff2?|eot|ttf|otf)$/.test(name)) {
            return 'fonts/[name]-[hash][extname]';
          }
          return 'assets/[name]-[hash][extname]';
        },
      },
    },
  },

  // Optimización de dependencias
  optimizeDeps: {
    include: ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query'],
    exclude: [
      // Excluir jsPDF para lazy loading
      'jspdf',
      'jspdf-autotable',
    ],
  },
});
