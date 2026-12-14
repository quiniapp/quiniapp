import compression from 'compression';
import type { Request, Response } from 'express';

/**
 * Los server-sent events no se comprimen: el compresor junta bytes antes de
 * mandarlos y cada evento llegaría tarde. Hoy la API no tiene ninguno; el corte
 * queda para que uno nuevo no se rompa en silencio. El resto sigue el filtro del
 * paquete (tipos comprimibles y desde 1 KB).
 */
export function shouldCompress(req: Request, res: Response): boolean {
  const type = String(res.getHeader('Content-Type') ?? '');
  if (type.startsWith('text/event-stream')) return false;
  return compression.filter(req, res);
}

/**
 * Comprime las respuestas con brotli (calidad 4, la del paquete) o gzip según
 * `Accept-Encoding`. Por qué: los listados JSON viajan por el proxy de Vercel o,
 * con el rewrite externo, directo de Railway al navegador.
 */
export const compressResponses = compression({ filter: shouldCompress });
