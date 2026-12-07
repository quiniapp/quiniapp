import type { MetricWithAttribution } from 'web-vitals/attribution';

/**
 * Atribución de Core Web Vitals en el propio dispositivo: qué elemento causa
 * cada métrica (lo que Speed Insights muestra como selector) y en qué se va el
 * tiempo, para una página y un viewport concretos.
 *
 * Se activa con `localStorage.setItem('vitals_debug', '1')` y recargando. Cada
 * medición queda en `window.__vitals` y en un cartel fijo abajo a la izquierda.
 * No usa la consola: el build de producción borra `console.*`. Sin la clave,
 * `web-vitals` ni se descarga.
 */

export interface VitalReport {
  name: MetricWithAttribution['name'];
  value: number;
  rating: MetricWithAttribution['rating'];
  /** Selector del elemento responsable, si la métrica tiene uno. */
  target?: string;
  /** En qué se fue el tiempo (o el valor del mayor salto, en CLS). */
  detail: string;
  navigationType: MetricWithAttribution['navigationType'];
  path: string;
}

declare global {
  interface Window {
    __vitals?: VitalReport[];
  }
}

const ms = (value: number) => `${Math.round(value)} ms`;

export function describeVital(metric: MetricWithAttribution, path: string): VitalReport {
  const base = {
    name: metric.name,
    value: metric.name === 'CLS' ? Number(metric.value.toFixed(3)) : Math.round(metric.value),
    rating: metric.rating,
    navigationType: metric.navigationType,
    path,
  };

  switch (metric.name) {
    case 'LCP': {
      const a = metric.attribution;
      return {
        ...base,
        target: a.target,
        detail: [
          `ttfb ${ms(a.timeToFirstByte)}`,
          `espera recurso ${ms(a.resourceLoadDelay)}`,
          `carga recurso ${ms(a.resourceLoadDuration)}`,
          `render ${ms(a.elementRenderDelay)}`,
          a.url ? `url ${a.url}` : 'texto',
        ].join(' · '),
      };
    }
    case 'INP': {
      const a = metric.attribution;
      return {
        ...base,
        target: a.interactionTarget,
        detail: [
          `entrada ${ms(a.inputDelay)}`,
          `proceso ${ms(a.processingDuration)}`,
          `pintado ${ms(a.presentationDelay)}`,
          a.interactionType ?? 'sin tipo',
          a.loadState,
        ].join(' · '),
      };
    }
    case 'CLS': {
      const a = metric.attribution;
      return {
        ...base,
        target: a.largestShiftTarget,
        detail: `mayor salto ${a.largestShiftValue?.toFixed(3) ?? '0'} · ${a.loadState ?? 'sin estado'}`,
      };
    }
    case 'FCP': {
      const a = metric.attribution;
      return {
        ...base,
        detail: `ttfb ${ms(a.timeToFirstByte)} · hasta FCP ${ms(a.firstByteToFCP)} · ${a.loadState}`,
      };
    }
    case 'TTFB': {
      const a = metric.attribution;
      return {
        ...base,
        detail: [
          `espera ${ms(a.waitingDuration)}`,
          `caché ${ms(a.cacheDuration)}`,
          `dns ${ms(a.dnsDuration)}`,
          `conexión ${ms(a.connectionDuration)}`,
          `pedido ${ms(a.requestDuration)}`,
        ].join(' · '),
      };
    }
  }
}

/**
 * Las últimas líneas del cartel: por medición, el encabezado y el selector,
 * cortados a `charsPerLine`. El detalle completo queda en `window.__vitals`.
 */
export function overlayLines(reports: VitalReport[], charsPerLine: number, maxLines: number) {
  const width = Math.max(charsPerLine, 10);
  const lines = reports.flatMap((r) => {
    const text = [`${r.name} ${r.value} ${r.rating} ${r.path}`];
    if (r.target) text.push(`  → ${r.target}`);
    return text.flatMap((line) => {
      const chunks: string[] = [];
      for (let i = 0; i < line.length; i += width) chunks.push(line.slice(i, i + width));
      return chunks;
    });
  });
  return lines.slice(-maxLines);
}

const LINE_HEIGHT = 12;
const MAX_LINES = 14;
const PADDING = 4;

/**
 * El cartel es un `<canvas>` de tamaño fijo: un canvas no es candidato a LCP
 * y, como no cambia de tamaño al llegar mediciones, tampoco genera saltos.
 * Con un `<pre>` el propio cartel aparecía como LCP y como fuente de CLS.
 */
function createOverlay(): (reports: VitalReport[]) => void {
  const canvas = document.createElement('canvas');
  const cssWidth = Math.min(window.innerWidth - 8, 640);
  const cssHeight = MAX_LINES * LINE_HEIGHT + PADDING * 2;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(cssWidth * ratio);
  canvas.height = Math.round(cssHeight * ratio);
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText =
    `position:fixed;left:4px;bottom:4px;width:${cssWidth}px;height:${cssHeight}px;` +
    'z-index:2147483647;pointer-events:none;border-radius:4px;';

  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  ctx.scale(ratio, ratio);
  ctx.font = '10px monospace';
  const charsPerLine = Math.floor((cssWidth - PADDING * 2) / ctx.measureText('M').width);

  return (reports) => {
    if (!canvas.isConnected) document.body.appendChild(canvas);
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    ctx.fillStyle = 'rgba(0,0,0,.75)';
    ctx.fillRect(0, 0, cssWidth, cssHeight);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'top';
    overlayLines(reports, charsPerLine, MAX_LINES).forEach((line, i) => {
      ctx.fillText(line, PADDING, PADDING + i * LINE_HEIGHT);
    });
  };
}

export function startVitalsDebug(): void {
  if (typeof window === 'undefined') return;
  try {
    if (localStorage.getItem('vitals_debug') !== '1') return;
  } catch {
    return;
  }

  const reports: VitalReport[] = (window.__vitals = []);
  const draw = createOverlay();

  const onReport = (metric: MetricWithAttribution) => {
    reports.push(describeVital(metric, window.location.pathname));
    draw(reports);
  };

  // Con `reportAllChanges` se ve cada nuevo peor valor de INP y CLS mientras
  // se usa la página; `reportSoftNavs` mide cada navegación interna aparte,
  // como hace Speed Insights.
  const opts = { reportAllChanges: true, reportSoftNavs: true };
  void import('web-vitals/attribution').then(({ onCLS, onFCP, onINP, onLCP, onTTFB }) => {
    onCLS(onReport, opts);
    onFCP(onReport, opts);
    onINP(onReport, opts);
    onLCP(onReport, opts);
    onTTFB(onReport, opts);
  });
}
