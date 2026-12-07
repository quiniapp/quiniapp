import { sessionCache } from 'api/src/session/cache/session.cache';
import { activityCache } from 'api/src/session/cache/session-activity.cache';
import { sseManager } from 'api/src/session/sse/session-sse.manager';

/**
 * Corta en memoria las sesiones dadas: las saca de los caches y avisa por SSE
 * que expiraron. Se usa después de revocarlas en la base.
 */
export const expireCachedSessions = (sessionIds: string[]): void => {
  for (const id of sessionIds) {
    sessionCache.delete(id);
    activityCache.delete(id);
    sseManager.expire(id);
  }
};
