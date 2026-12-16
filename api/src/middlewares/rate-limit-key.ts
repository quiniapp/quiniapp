import type { Request } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import { verifyAccessToken, verifyRefreshToken } from 'api/helper/JWT';
import { SESSION_CONFIG } from 'api/src/config/session.config';
import { POLLA_SESSION_CONFIG } from '../polla/config/polla-session.config';
import { verifyPollaAccessToken, verifyPollaRefreshToken } from '../polla/helper/polla-jwt';

// Slow-down y rate limit llaman a la clave por separado: se calcula una vez por pedido.
const keys = new WeakMap<Request, string>();

const cookieValue = (req: Request, name: string): string | null => {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[name];
  return typeof value === 'string' && value ? value : null;
};

/** El payload del token, o `null` si no verifica (firma, vencimiento o tipo). */
const orNull = <T>(verify: () => T): T | null => {
  try {
    return verify();
  } catch {
    return null;
  }
};

/** El usuario de la sesión si el pedido trae un token válido (access o refresh) de su app. */
function sessionUserKey(req: Request): string | null {
  if (req.originalUrl.startsWith('/api/polla/')) {
    const access = cookieValue(req, POLLA_SESSION_CONFIG.ACCESS_TOKEN_COOKIE_NAME);
    const refresh = cookieValue(req, POLLA_SESSION_CONFIG.REFRESH_TOKEN_COOKIE_NAME);
    const payload =
      (access ? orNull(() => verifyPollaAccessToken(access)) : null) ??
      (refresh ? orNull(() => verifyPollaRefreshToken(refresh)) : null);
    return payload ? `polla:${payload.polla_user_id}` : null;
  }

  const access = cookieValue(req, SESSION_CONFIG.ACCESS_TOKEN_COOKIE_NAME);
  const refresh = cookieValue(req, SESSION_CONFIG.REFRESH_TOKEN_COOKIE_NAME);
  const payload =
    (access ? orNull(() => verifyAccessToken(access)) : null) ??
    (refresh ? orNull(() => verifyRefreshToken(refresh)) : null);
  return payload ? `qa:${payload.user_id}` : null;
}

/**
 * Clave de los límites de las rutas privadas y de sesión: el usuario, si el
 * pedido trae un token firmado por la API; si no, la IP (IPv6 agrupado por /56).
 * Contados por IP, los usuarios que comparten una (terminales de una misma
 * agencia, clientes detrás de la IP del proveedor de internet) se frenaban entre
 * sí. Un token inventado no verifica y cuenta por IP, así que no sirve para
 * esquivar el límite. El login sigue contando por IP.
 */
export function rateLimitKey(req: Request): string {
  const cached = keys.get(req);
  if (cached) return cached;
  const key = sessionUserKey(req) ?? `ip:${ipKeyGenerator(req.ip ?? '')}`;
  keys.set(req, key);
  return key;
}
