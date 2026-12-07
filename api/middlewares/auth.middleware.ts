import { Request, Response, NextFunction } from 'express';
import { IUserEntityFront } from '@helper/types/user.type';
import { UnauthorizedError } from '@helper/errors';
import { asyncHandler } from 'api/src/middlewares/error.middleware';
import { verifyAccessToken } from 'api/helper/JWT';
import { SessionRepository } from 'api/src/session/repository/session.repository';
import { AuthRepository } from 'api/src/auth/repository/auth.repository';
import { parseUser } from 'api/src/user/helper/parseUser';
import { SESSION_CONFIG } from 'api/src/config/session.config';
import { sessionCache } from 'api/src/session/cache/session.cache';
import { activityCache } from 'api/src/session/cache/session-activity.cache';
import { SessionCacheEntry } from 'api/src/session/cache/session.cache';
import { userCache } from 'api/src/session/cache/user.cache';

// Extend Express Request interface to include session info
declare module 'express' {
  export interface Request {
    user?: {
      user: IUserEntityFront;
      session_id: string;
      organization_id: string;
    };
    organization_id?: string;
  }
}

const sessionRepository = new SessionRepository();
const authRepository = new AuthRepository();

/** Session cache miss: read it from the DB and keep it in memory. */
async function loadSession(sessionId: string): Promise<SessionCacheEntry> {
  const session = await sessionRepository.getById(sessionId);
  if (!session || !session.is_active) {
    throw new UnauthorizedError('Sesión inválida o expirada');
  }
  const entry: SessionCacheEntry = {
    user_id: session.user_id,
    organization_id: session.organization_id,
    expires_at: session.expires_at,
    created_at: session.created_at,
  };
  sessionCache.set(sessionId, entry);
  return entry;
}

// Endpoints that don't count as user activity (passive checks)
const PASSIVE_PATHS = ['/auth/validate', '/auth/stream'];

/**
 * Session-based authentication middleware.
 *
 * Uses in-memory caches to avoid per-request DB round-trips:
 * - SessionCache: avoids DB reads on cache hit
 * - ActivityCache: buffers activity updates, flushed to DB every 30 min by the monitor job
 * - userCache: user row, reread in the background (see `session/cache/user.cache.ts`)
 *
 * Passive endpoints (/auth/validate, /auth/stream) do not update activity.
 */
export const isAuthenticated = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    const accessToken = req.cookies[SESSION_CONFIG.ACCESS_TOKEN_COOKIE_NAME];

    if (!accessToken) {
      throw new UnauthorizedError('No autenticado - token no encontrado');
    }

    // 1. Verify access token JWT
    let decoded: ReturnType<typeof verifyAccessToken>;
    try {
      decoded = verifyAccessToken(accessToken);
    } catch {
      throw new UnauthorizedError('Token de acceso inválido');
    }

    // 2. Session (cache miss → DB read) and user (userCache) in parallel
    const [sessionEntry, userData] = await Promise.all([
      sessionCache.get(decoded.session_id) ?? loadSession(decoded.session_id),
      userCache.get(decoded.user_id, (userId) => authRepository.getSessionUser(userId)),
    ]);

    // 3. Check expiry — activity cache may have a newer expires_at than the DB-sourced cache
    const activityEntry = activityCache.get(decoded.session_id);
    const effectiveExpiry = activityEntry ? activityEntry.expires_at : sessionEntry.expires_at;

    if (new Date() > effectiveExpiry) {
      await sessionRepository.revoke(decoded.session_id, 'expired');
      sessionCache.delete(decoded.session_id);
      activityCache.delete(decoded.session_id);
      throw new UnauthorizedError('Sesión expirada');
    }

    // 4. Update activity for real requests (not passive endpoints)
    const isPassive = PASSIVE_PATHS.some((p) => req.path.endsWith(p));
    if (!isPassive) {
      const newExpiry = activityCache.mark(decoded.session_id, sessionEntry.created_at);
      sessionCache.updateExpiry(decoded.session_id, newExpiry);
    }

    // 5. Un usuario bloqueado queda afuera aunque esta instancia aún tenga su sesión en memoria.
    // userCache lo relee en segundo plano cada pocos segundos y los repositorios lo invalidan
    // en cada escritura a `users`, así que en esta instancia el bloqueo vale en el acto.
    if (userData.disabled) {
      throw new UnauthorizedError('Tu usuario está bloqueado. Consultá con tu administrador.');
    }

    // 6. Attach user to request
    req.user = {
      user: parseUser(userData),
      session_id: decoded.session_id,
      organization_id: sessionEntry.organization_id,
    };
    req.organization_id = sessionEntry.organization_id;

    next();
  }
);

/**
 * Helper function to get session info from request
 */
export const getSessionInfo = (req: Request) => {
  if (!req.user) {
    throw new UnauthorizedError('No active session');
  }

  return {
    user_id: req.user.user.user_id!,
    session_id: req.user.session_id,
    organization_id: req.user.organization_id,
    user_type: req.user.user.user_type,
  };
};
