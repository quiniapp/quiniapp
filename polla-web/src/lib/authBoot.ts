import type { IPollaSessionUser } from '@helper/polla/types/user.type';
import { ROUTES } from '@/types/routes.type';
import { isAccessFresh, readHint } from './sessionHint';

/** Usuario de la sesión tal como lo devuelven login, refresh y validate. */
export type SessionUser = IPollaSessionUser;

/**
 * Qué llamada de auth disparó el arranque: `validate` (access vigente), `refresh`
 * (vencido, o sin pista fuera de /login) o `none` (sin pista en /login).
 */
export type BootKind = 'validate' | 'refresh' | 'none';

/** Respuesta cruda de la llamada del arranque. `status` 0 = red o timeout. */
export interface BootResponse {
  kind: 'validate' | 'refresh';
  status: number;
  body: unknown;
}

/** Lo que deja el script inline de `index.html` en `window.__authBoot`. */
export interface AuthBoot {
  kind: BootKind;
  /** Había cookie de pista al cargar la página. */
  hasHint: boolean;
  /** Valor de la pista al cargar la página (0 sin pista). */
  hint?: number;
  /** Llamada en curso; no existe con `kind: 'none'`. */
  promise?: Promise<BootResponse>;
}

declare global {
  interface Window {
    __authBoot?: AuthBoot;
  }
}

/** Resultado de una llamada de sesión, para decidir si se desloguea. */
export type SessionOutcome = 'ok' | 'denied' | 'unavailable';

/**
 * Solo 401/403 significan "el servidor rechazó la sesión". 429, 5xx, timeout,
 * red caída o respuestas raras del proxy no deben desloguear a nadie.
 */
export function classifyStatus(status: number): SessionOutcome {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 401 || status === 403) return 'denied';
  return 'unavailable';
}

/** Saca el usuario de `{ data: { user } }` (login, refresh y validate). */
export function sessionUserFrom(body: unknown): SessionUser | null {
  const user = (body as { data?: { user?: unknown } } | null)?.data?.user;
  if (!user || typeof user !== 'object') return null;
  const candidate = user as Partial<SessionUser>;
  return typeof candidate.polla_user_id === 'string' && typeof candidate.user_type === 'string'
    ? (candidate as SessionUser)
    : null;
}

/** Misma regla que el script de `index.html`, para cuando no corrió (tests, HTML viejo). */
export function computeBootKind(pathname: string): BootKind {
  const hint = readHint();
  if (hint && isAccessFresh(hint)) return 'validate';
  if (hint || pathname !== ROUTES.LOGIN) return 'refresh';
  return 'none';
}

/**
 * Arranque de auth que dejó el script inline (el body ya viene parseado, así que
 * varios pueden esperar la misma promesa). Sin script, devuelve el tipo calculado
 * y sin promesa: el que llama hace la llamada.
 */
export function getAuthBoot(): AuthBoot {
  return (
    window.__authBoot ?? {
      kind: computeBootKind(location.pathname),
      hasHint: readHint() > 0,
      hint: readHint(),
    }
  );
}
