import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { performance } from 'node:perf_hooks';

/**
 * Cabecera `Server-Timing` en cada respuesta: `total` (desde que el request
 * entra al middleware hasta que se escriben las cabeceras) y las etapas que se
 * miden con `timed` (hoy, `auth`). Se ve en la pestaña Network del navegador
 * (Timing) y sirve para separar el tiempo de la API del de la red y el proxy.
 * Solo lleva duraciones: ningún dato del usuario ni del request.
 */

type Timings = Array<[name: string, durationMs: number]>;

const TIMINGS_KEY = 'serverTimings';

export function formatServerTiming(timings: Timings, totalMs: number): string {
  return [...timings, ['total', totalMs] as const]
    .map(([name, duration]) => `${name};dur=${duration.toFixed(1)}`)
    .join(', ');
}

export const serverTiming: RequestHandler = (_req, res, next) => {
  const start = performance.now();
  const timings: Timings = [];
  res.locals[TIMINGS_KEY] = timings;

  // Toda respuesta pasa por `writeHead` (también `res.end()` sin cabeceras
  // previas), justo antes de mandar las cabeceras: es el último momento para
  // agregar una. Node mezcla lo puesto con `setHeader` con lo que reciba.
  // eslint-disable-next-line no-unused-vars
  const writeHead = res.writeHead.bind(res) as (...args: unknown[]) => Response;
  res.writeHead = ((...args: unknown[]) => {
    res.setHeader('Server-Timing', formatServerTiming(timings, performance.now() - start));
    return writeHead(...args);
  }) as Response['writeHead'];

  next();
};

/** Mide cuánto tarda `middleware` en llamar a `next` y lo suma como `name`. */
export const timed =
  (name: string, middleware: RequestHandler): RequestHandler =>
  (req: Request, res: Response, next: NextFunction) => {
    const start = performance.now();
    return middleware(req, res, (err?: unknown) => {
      (res.locals[TIMINGS_KEY] as Timings | undefined)?.push([name, performance.now() - start]);
      next(err);
    });
  };
