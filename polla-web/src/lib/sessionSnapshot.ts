import type { SessionUser } from './authBoot';

/**
 * Copia del usuario en localStorage para pintar la app al instante en la próxima
 * visita, antes de que responda la API. Solo los campos de la sesión que usa la
 * UI (rol, menú, encabezado, tema). Se borra en logout y cuando el servidor
 * rechaza la sesión.
 */
export const SNAPSHOT_KEY = 'polla_session_v1';

const SNAPSHOT_FIELDS = [
  'polla_user_id',
  'name',
  'last_name',
  'username',
  'number',
  'user_type',
  'polla_organization_id',
  'polla_group_id',
  'parent_polla_user_id',
  'password_reset_required',
  'theme',
] as const;

export function toSnapshot(user: SessionUser): SessionUser {
  const source = user as unknown as Record<string, unknown>;
  const snapshot: Record<string, unknown> = {};
  for (const field of SNAPSHOT_FIELDS) {
    if (field in source) snapshot[field] = source[field];
  }
  return snapshot as unknown as SessionUser;
}

export function readSnapshot(): SessionUser | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SessionUser> | null;
    return parsed &&
      typeof parsed.polla_user_id === 'string' &&
      typeof parsed.user_type === 'string' &&
      typeof parsed.polla_organization_id === 'string'
      ? (parsed as SessionUser)
      : null;
  } catch {
    return null;
  }
}

export function writeSnapshot(user: SessionUser): void {
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(toSnapshot(user)));
  } catch {
    // Sin localStorage: la próxima visita espera a la API, como antes.
  }
}

export function clearSnapshot(): void {
  try {
    localStorage.removeItem(SNAPSHOT_KEY);
  } catch {
    // no-op
  }
}

/** Mismo usuario campo por campo: evita re-renderizar a todos con un objeto nuevo. */
export function sameUser(a: SessionUser | null, b: SessionUser | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a) as (keyof SessionUser)[];
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.is(a[k], b[k]));
}
