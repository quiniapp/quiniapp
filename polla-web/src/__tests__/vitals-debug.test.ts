import { describe, expect, it } from 'vitest';
import type { MetricWithAttribution } from 'web-vitals/attribution';
import { describeVital, overlayLines } from '@/lib/vitalsDebug';

// Solo los campos que lee `describeVital`; el resto del objeto no importa acá.
const metric = (m: Record<string, unknown>) => m as unknown as MetricWithAttribution;

describe('describeVital', () => {
  it('LCP: selector y desglose del tiempo', () => {
    const report = describeVital(
      metric({
        name: 'LCP',
        value: 2580.4,
        rating: 'needs-improvement',
        navigationType: 'navigate',
        attribution: {
          target: 'div.flex.pb-[56px]>div>img',
          url: 'https://polladelasuerte.vercel.app/images/logo.png',
          timeToFirstByte: 120,
          resourceLoadDelay: 1800,
          resourceLoadDuration: 400.6,
          elementRenderDelay: 260,
        },
      }),
      '/login'
    );

    expect(report).toEqual({
      name: 'LCP',
      value: 2580,
      rating: 'needs-improvement',
      navigationType: 'navigate',
      path: '/login',
      target: 'div.flex.pb-[56px]>div>img',
      detail:
        'ttfb 120 ms · espera recurso 1800 ms · carga recurso 401 ms · render 260 ms · url https://polladelasuerte.vercel.app/images/logo.png',
    });
  });

  it('LCP de texto: sin url', () => {
    const report = describeVital(
      metric({
        name: 'LCP',
        value: 1200,
        rating: 'good',
        navigationType: 'soft-navigation',
        attribution: {
          target: 'p.text-lg',
          timeToFirstByte: 0,
          resourceLoadDelay: 0,
          resourceLoadDuration: 0,
          elementRenderDelay: 1200,
        },
      }),
      '/jugadas'
    );

    expect(report.detail.endsWith('· texto')).toBe(true);
    expect(report.navigationType).toBe('soft-navigation');
  });

  it('INP: elemento de la interacción y sus tres fases', () => {
    const report = describeVital(
      metric({
        name: 'INP',
        value: 392,
        rating: 'needs-improvement',
        navigationType: 'navigate',
        attribution: {
          interactionTarget: 'button.inline-flex',
          interactionType: 'pointer',
          inputDelay: 12,
          processingDuration: 300,
          presentationDelay: 80,
          loadState: 'complete',
        },
      }),
      '/jugadas'
    );

    expect(report.target).toBe('button.inline-flex');
    expect(report.detail).toBe(
      'entrada 12 ms · proceso 300 ms · pintado 80 ms · pointer · complete'
    );
  });

  it('CLS: valor con tres decimales y elemento del mayor salto', () => {
    const report = describeVital(
      metric({
        name: 'CLS',
        value: 0.49876,
        rating: 'poor',
        navigationType: 'navigate',
        attribution: {
          largestShiftTarget: 'div.bg-slate-800/30',
          largestShiftValue: 0.45,
          loadState: 'complete',
        },
      }),
      '/jugadas'
    );

    expect(report.value).toBe(0.499);
    expect(report.target).toBe('div.bg-slate-800/30');
    expect(report.detail).toBe('mayor salto 0.450 · complete');
  });

  it('CLS sin saltos: no rompe', () => {
    const report = describeVital(
      metric({
        name: 'CLS',
        value: 0,
        rating: 'good',
        navigationType: 'navigate',
        attribution: {},
      }),
      '/resultados'
    );

    expect(report.target).toBeUndefined();
    expect(report.detail).toBe('mayor salto 0 · sin estado');
  });

  it('FCP y TTFB: sin selector, con desglose', () => {
    const fcp = describeVital(
      metric({
        name: 'FCP',
        value: 900,
        rating: 'good',
        navigationType: 'navigate',
        attribution: { timeToFirstByte: 300, firstByteToFCP: 600, loadState: 'dom-interactive' },
      }),
      '/'
    );
    const ttfb = describeVital(
      metric({
        name: 'TTFB',
        value: 320,
        rating: 'good',
        navigationType: 'navigate',
        attribution: {
          waitingDuration: 10,
          cacheDuration: 0,
          dnsDuration: 40,
          connectionDuration: 120,
          requestDuration: 150,
        },
      }),
      '/'
    );

    expect(fcp.target).toBeUndefined();
    expect(fcp.detail).toBe('ttfb 300 ms · hasta FCP 600 ms · dom-interactive');
    expect(ttfb.detail).toBe(
      'espera 10 ms · caché 0 ms · dns 40 ms · conexión 120 ms · pedido 150 ms'
    );
  });
});

describe('overlayLines', () => {
  const report = (name: 'LCP' | 'CLS', target?: string) => ({
    name,
    value: 1,
    rating: 'good' as const,
    target,
    detail: '',
    navigationType: 'navigate' as const,
    path: '/login',
  });

  it('una línea por medición y otra por selector, cortadas al ancho', () => {
    const lines = overlayLines([report('LCP', 'div.flex>img.logo')], 12, 10);
    expect(lines).toEqual(['LCP 1 good /', 'login', '  → div.flex', '>img.logo']);
  });

  it('se queda con las últimas líneas', () => {
    const lines = overlayLines([report('LCP'), report('CLS')], 40, 1);
    expect(lines).toEqual(['CLS 1 good /login']);
  });
});
