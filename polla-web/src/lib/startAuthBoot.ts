import { ROUTE_CHUNKS } from '@/routes/chunks';
import { homePath } from '@/routes/pages';
import { apiClient } from './apiClient';
import { classifyStatus, getAuthBoot, sessionUserFrom } from './authBoot';
import { calibrateClockSkew, clearHint } from './sessionHint';
import { readSnapshot } from './sessionSnapshot';

const noop = () => {};

/** `/` lleva al inicio del rol (Jugadas, o Cargar jugada para el Súper). */
const resolveRoute = (pathname: string, role: Parameters<typeof homePath>[0]) =>
  pathname === '/' ? homePath(role) : pathname;

/**
 * Engancha la llamada de auth que el script de `index.html` disparó antes de
 * cargar el JS, y precarga en paralelo lo que la primera pantalla va a pedir:
 * - refresh en curso → los requests esperan a que termine (si no, cada uno
 *   recibiría 401 y pediría su propio refresh);
 * - chunk de la ruta actual, ya mismo (el layout va en el bundle inicial);
 * - datos de la ruta, apenas la sesión responde ok con el usuario.
 * Corre una vez, antes del primer render.
 */
export function startAuthBoot(): void {
  const boot = getAuthBoot();
  if (boot.kind === 'none') return;

  if (boot.kind === 'refresh' && boot.promise) apiClient.setBootGate(boot.promise);

  // Sin pista lo más probable es un visitante que termina en el login: no se
  // bajan chunks de la app para él.
  const routeData = boot.hasHint ? import('./routeData') : null;
  if (boot.hasHint) {
    void ROUTE_CHUNKS[resolveRoute(location.pathname, readSnapshot()?.user_type)]?.().catch(noop);
  }

  boot.promise
    ?.then(({ kind, status, body }) => {
      const outcome = classifyStatus(status);
      if (kind === 'refresh') {
        if (outcome === 'ok') calibrateClockSkew(boot.hint);
        if (outcome === 'denied') clearHint();
      }
      const user = outcome === 'ok' ? sessionUserFrom(body) : null;
      // Con la contraseña inicial la app manda a cambiarla: nada que precargar.
      if (!user || user.password_reset_required) return;
      const route = resolveRoute(location.pathname, user.user_type);
      routeData
        ?.then((m) => m.prefetchRouteData(route, user.polla_organization_id, user.user_type))
        .catch(noop);
    })
    .catch(noop);
}
