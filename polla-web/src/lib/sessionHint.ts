import {
  POLLA_ACCESS_TOKEN_MAX_AGE_MS,
  POLLA_HINT_COOKIE,
} from '@helper/polla/config/session.config';

/**
 * Cookie de pista de sesión (`polla_hint`): la pone la API en login y refresh con
 * el vencimiento del access token (epoch en ms, reloj del servidor). Es legible
 * desde JS y no lleva el token. El script de arranque de `index.html` la lee con
 * la misma regla; si cambia algo acá, cambiarlo también allá.
 */

/** Vida del access token: la API fija la pista en "ahora del servidor + esto". */
export const ACCESS_TOKEN_MS = POLLA_ACCESS_TOKEN_MAX_AGE_MS;

/** El access token se da por vigente si le quedan al menos estos ms. */
export const FRESH_MARGIN_MS = 30 * 1000;

/** Nombre del Web Lock que serializa los refresh entre pestañas (también en index.html). */
export const REFRESH_LOCK = 'polla-auth-refresh';

/** Diferencia reloj del servidor − reloj local, en ms (también en index.html). */
export const CLOCK_SKEW_KEY = 'polla_clock_skew';

const HINT_RE = new RegExp(`(?:^|; )${POLLA_HINT_COOKIE}=(\\d+)`);

/** Vencimiento del access token según la pista, o 0 si no hay pista. */
export function readHint(): number {
  const match = document.cookie.match(HINT_RE);
  return match ? Number(match[1]) : 0;
}

function readSkew(): number {
  try {
    const skew = Number(localStorage.getItem(CLOCK_SKEW_KEY));
    return Number.isFinite(skew) ? skew : 0;
  } catch {
    return 0;
  }
}

/** Hora actual en el reloj del servidor (la pista viene en ese reloj). */
export function serverNow(): number {
  return Date.now() + readSkew();
}

/**
 * Recalcula el desfase con el reloj del servidor justo después de un login o
 * refresh, cuando la pista vale "ahora del servidor + ACCESS_TOKEN_MS". Un
 * teléfono con la hora corrida, sin esto, llamaría a validate con el token vencido
 * (o a refresh con el token vigente) en cada arranque.
 *
 * `before`: la pista antes del login o refresh. Si no cambió, la respuesta no
 * trajo pista nueva (una API sin la cookie) y calibrar contra la vieja daría un
 * desfase falso, que además quedaría guardado: se deja el que estaba.
 */
export function calibrateClockSkew(before?: number): void {
  const hint = readHint();
  if (!hint || hint === before) return;
  try {
    localStorage.setItem(CLOCK_SKEW_KEY, String(Math.round(hint - ACCESS_TOKEN_MS - Date.now())));
  } catch {
    // Sin localStorage (modo privado viejo): se sigue con el reloj local.
  }
}

/** ¿El access token de la pista sigue vigente (con margen)? */
export function isAccessFresh(hint: number = readHint()): boolean {
  return hint > serverNow() + FRESH_MARGIN_MS;
}

/**
 * ¿La pista cambió desde `before` y ahora indica un token vigente? Es la señal de
 * que otra pestaña (u otro request) ya renovó la sesión: las cookies son nuevas y
 * no hace falta otro refresh.
 */
export function hintRenewedSince(before: number): boolean {
  const now = readHint();
  return now !== before && isAccessFresh(now);
}

/** ms hasta el refresh proactivo: un minuto antes del vencimiento. */
export function msUntilProactiveRefresh(hint: number = readHint()): number {
  return hint - serverNow() - 60 * 1000;
}

/**
 * Borra la pista cuando el servidor rechaza la sesión. Se prueba sin dominio y con
 * cada dominio padre, porque la API puede emitirla con `COOKIE_DOMAIN`.
 */
export function clearHint(): void {
  const expired = `${POLLA_HINT_COOKIE}=; Max-Age=0; path=/`;
  document.cookie = expired;
  const labels = location.hostname.split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    document.cookie = `${expired}; domain=.${labels.slice(i).join('.')}`;
  }
}
