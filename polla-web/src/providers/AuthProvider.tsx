import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { POLLA_THEME } from '@helper/polla/types/user.type';
import { POLLA_VALIDATE_INTERVAL_MS } from '@helper/polla/config/session.config';
import { apiClient, ApiError } from '@/lib/apiClient';
import { AUTH_EXPIRED_EVENT, AUTH_SESSION_EVENT } from '@/lib/authEvents';
import {
  BootResponse,
  classifyStatus,
  getAuthBoot,
  SessionOutcome,
  SessionUser,
  sessionUserFrom,
} from '@/lib/authBoot';
import {
  calibrateClockSkew,
  clearHint,
  isAccessFresh,
  msUntilProactiveRefresh,
  readHint,
} from '@/lib/sessionHint';
import {
  clearSnapshot,
  readSnapshot,
  sameUser,
  SNAPSHOT_KEY,
  writeSnapshot,
} from '@/lib/sessionSnapshot';
import { applyTheme } from '@/lib/theme';
import { BACKEND_ROUTES } from '@/routes/backend-routes';
import { AuthContext } from './AuthContext';

/** Claves viejas de sessionStorage: se limpian si quedaron guardadas. */
const LEGACY_KEYS = ['polla_auth_hint', 'polla_active_org'];
/** Reintentos del arranque cuando la API no responde (5xx, red, timeout). */
const BOOT_RETRY_DELAYS_MS = [2_000, 5_000, 10_000];
/** Si el refresh proactivo no pudo hablar con la API, se reintenta en este tiempo. */
const REFRESH_RETRY_MS = 30_000;
/** Anti-spam de las validaciones automáticas (polling, foco). */
const VALIDATE_MIN_GAP_MS = 1_500;

type SessionCheck = { outcome: SessionOutcome; user?: SessionUser };

/**
 * Estado inicial: con pista de sesión y snapshot, la app se pinta al instante con
 * el usuario de la visita anterior mientras el servidor confirma. Sin snapshot, se
 * espera la llamada del arranque; sin pista en /login, no hay nada que esperar.
 */
function initialSession() {
  const boot = getAuthBoot();
  const snapshot = boot.kind !== 'none' && boot.hasHint ? readSnapshot() : null;
  return { boot, snapshot };
}

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const queryClient = useQueryClient();
  const [initial] = useState(initialSession);

  const [user, setUser] = useState<SessionUser | null>(initial.snapshot);
  const [loading, setLoading] = useState(initial.snapshot === null && initial.boot.kind !== 'none');
  // Cambia con cada login/refresh: reprograma el refresh proactivo
  const [sessionTick, setSessionTick] = useState(0);

  const userRef = useRef<SessionUser | null>(initial.snapshot);
  const lastValidateRef = useRef(0);
  const isAuth = user !== null;

  const setSession = useCallback(
    (u: SessionUser | null) => {
      if (u) {
        // Otro usuario (logout y login en otra pestaña): nada de la caché del anterior
        if (userRef.current && userRef.current.polla_user_id !== u.polla_user_id) {
          queryClient.clear();
        }
        // Mismo usuario → misma referencia: nadie re-renderiza por el polling de validate
        if (!sameUser(userRef.current, u)) {
          userRef.current = u;
          setUser(u);
          writeSnapshot(u);
        }
      } else {
        userRef.current = null;
        setUser(null);
        clearSnapshot();
      }
    },
    [queryClient]
  );

  /** Sesión cerrada (logout, rechazo del servidor): limpiar todo lo local. */
  const clearSession = useCallback(() => {
    clearHint();
    queryClient.clear();
    setSession(null);
  }, [queryClient, setSession]);

  /**
   * Pregunta al servidor por la sesión. Con el access vigente según la pista va a
   * validate; vencido, directo a refresh (que devuelve el usuario): una llamada en
   * lugar de validate 401 → refresh → validate.
   */
  const checkSession = useCallback(async (): Promise<SessionCheck> => {
    if (!isAccessFresh()) {
      const result = await apiClient.refreshSession();
      // Sin usuario = otra pestaña renovó, quizás con otro login: se pregunta a validate
      if (result.outcome !== 'ok' || result.user) return result;
    }
    try {
      const u = await apiClient.get<SessionUser>(BACKEND_ROUTES.auth.validate);
      return u ? { outcome: 'ok', user: u } : { outcome: 'unavailable' };
    } catch (err) {
      // El 401 ya pasó por refresh dentro de apiClient: si llega acá, fue rechazado
      if (err instanceof ApiError && err.statusCode === 401) return { outcome: 'denied' };
      return { outcome: 'unavailable' };
    }
  }, []);

  /**
   * Antes cualquier error de validate (también un 5xx o la red caída) cerraba la
   * sesión. Ahora solo el rechazo del servidor; si no respondió, se sigue y el
   * próximo intento vuelve a probar.
   */
  const applyCheck = useCallback(
    (check: SessionCheck) => {
      if (check.outcome === 'ok' && check.user) setSession(check.user);
      else if (check.outcome === 'denied') clearSession();
    },
    [setSession, clearSession]
  );

  /** Validación automática (polling, foco), con anti-spam. */
  const validate = useCallback(async () => {
    const now = Date.now();
    if (now - lastValidateRef.current < VALIDATE_MIN_GAP_MS) return;
    lastValidateRef.current = now;
    applyCheck(await checkSession());
  }, [applyCheck, checkSession]);

  /** Usuario fresco del servidor, siempre (p. ej. después de cambiar la contraseña). */
  const refreshUser = useCallback(async () => {
    lastValidateRef.current = Date.now();
    applyCheck(await checkSession());
  }, [applyCheck, checkSession]);

  // apiClient avisa: refresh rechazado (sesión muerta) o refresh ok con usuario
  useEffect(() => {
    const onExpired = () => {
      queryClient.clear();
      setSession(null);
    };
    const onSession = (event: Event) => {
      const u = (event as CustomEvent<SessionUser>).detail;
      if (u) setSession(u);
      setSessionTick((t) => t + 1);
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    window.addEventListener(AUTH_SESSION_EVENT, onSession);
    return () => {
      window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
      window.removeEventListener(AUTH_SESSION_EVENT, onSession);
    };
  }, [queryClient, setSession]);

  // Arranque: consumir la llamada que hizo index.html (o hacerla si no corrió)
  useEffect(() => {
    try {
      for (const key of LEGACY_KEYS) sessionStorage.removeItem(key);
    } catch {
      // sin storage
    }
    const { boot } = initial;
    if (boot.kind === 'none') return undefined;
    let cancelled = false;
    let retryTimer: number | undefined;

    const fromBoot = async (res: BootResponse): Promise<SessionCheck> => {
      const outcome = classifyStatus(res.status);
      // validate 401 con pista "vigente" (reloj corrido, sesión rotada): probar refresh
      if (res.kind === 'validate' && outcome === 'denied') return apiClient.refreshSession();
      const bootUser = sessionUserFrom(res.body);
      if (outcome === 'ok' && !bootUser) return checkSession();
      return { outcome, user: bootUser ?? undefined };
    };

    const run = async (attempt: number) => {
      const check =
        attempt === 0 && boot.promise ? await fromBoot(await boot.promise) : await checkSession();
      if (cancelled) return;
      lastValidateRef.current = Date.now();
      applyCheck(check);
      if (check.outcome === 'ok') setSessionTick((t) => t + 1);

      if (check.outcome !== 'unavailable') {
        setLoading(false);
        return;
      }
      // API caída: con snapshot se sigue mostrando la app; sin él, se reintenta antes
      // de mandar al login (que no sirve de nada si el servidor no responde).
      const delay = BOOT_RETRY_DELAYS_MS[attempt];
      if (userRef.current || delay === undefined) {
        setLoading(false);
        return;
      }
      retryTimer = window.setTimeout(() => void run(attempt + 1), delay);
    };

    void run(0);
    return () => {
      cancelled = true;
      window.clearTimeout(retryTimer);
    };
    // Solo al montar: `initial` no cambia
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Revalidación periódica. Depende de `isAuth`, no de `user`: antes cada validate
  // traía un objeto nuevo, el efecto se rearmaba y el intervalo de refresh (13 min)
  // se reiniciaba cada 5 min sin llegar a dispararse nunca.
  useEffect(() => {
    if (!isAuth) return undefined;
    const timer = window.setInterval(() => void validate(), POLLA_VALIDATE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isAuth, validate]);

  // Refresh proactivo un minuto antes de que venza el access token (según la pista).
  // Con varias pestañas, el Web Lock de apiClient deja que lo haga una sola; las
  // demás ven la pista renovada y solo reprograman. Sin pista (API anterior a la
  // cookie) no hay vencimiento que mirar: el timer quedaría en loop de refresh
  // cada 5 s; alcanza con el polling de validate, que renueva si hace falta.
  useEffect(() => {
    if (!isAuth || !readHint()) return undefined;
    let timer: number | undefined;
    // Un refresh en vuelo puede terminar después del cleanup: no reprogramar
    let cancelled = false;

    const schedule = (delay: number) => {
      if (cancelled) return;
      timer = window.setTimeout(async () => {
        // Otra pestaña (o el arranque) ya renovó: solo reprogramar
        if (msUntilProactiveRefresh() > 5_000) return schedule(nextDelay());
        const result = await apiClient.refreshSession();
        if (cancelled) return;
        if (result.outcome === 'denied') return clearSession();
        if (result.outcome === 'unavailable') return schedule(REFRESH_RETRY_MS);
        if (result.user) return; // el evento de sesión reprograma vía sessionTick
        schedule(nextDelay());
      }, delay);
    };
    // Jitter de hasta 15 s para que las pestañas no se despierten juntas. Con la
    // pista vencida (un refresh que no la renovó, cookie ilegible) se reintenta
    // cada 30 s, no cada 5: los requests igual renuevan solos ante un 401.
    const nextDelay = () =>
      isAccessFresh()
        ? Math.max(5_000, msUntilProactiveRefresh() - Math.random() * 15_000)
        : REFRESH_RETRY_MS;

    schedule(nextDelay());
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isAuth, sessionTick, clearSession]);

  // Volver a una pestaña dormida con el token vencido: renovar ya
  useEffect(() => {
    if (!isAuth) return undefined;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !isAccessFresh()) void validate();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [isAuth, validate]);

  // Otra pestaña cerró sesión, entró o cambió de usuario (el snapshot y las
  // cookies son compartidos): esta pestaña se pone al día.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SNAPSHOT_KEY) return;
      const other = readSnapshot();
      if (!other) {
        if (userRef.current) clearSession();
        return;
      }
      if (userRef.current?.polla_user_id === other.polla_user_id) return;
      setSession(other); // limpia la caché si había otro usuario
      void refreshUser(); // usuario completo
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [clearSession, setSession, refreshUser]);

  // El tema viaja en el usuario: se aplica al validar, loguear o cambiarlo.
  useEffect(() => {
    if (user?.theme) applyTheme(user.theme);
  }, [user?.theme]);

  const login = useCallback(
    async (username: string, password: string) => {
      const before = readHint();
      // Sin refresh ante 401: un 401 acá es "usuario o contraseña incorrectos"
      const logged = await apiClient.post<SessionUser>(
        BACKEND_ROUTES.auth.login,
        { username, password },
        { _skipRefreshRetry: true }
      );
      calibrateClockSkew(before);
      setSession(logged);
      setSessionTick((t) => t + 1);
      setLoading(false);
    },
    [setSession]
  );

  const logout = useCallback(async () => {
    try {
      // Con refresh ante 401: con el access vencido la API igual revoca la sesión
      // y borra las cookies.
      await apiClient.post(BACKEND_ROUTES.auth.logout, {});
    } catch {
      // Aunque falle en el servidor, la sesión local se cierra igual
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const setTheme = useCallback(
    async (theme: POLLA_THEME) => {
      const updated = await apiClient.put<SessionUser>(BACKEND_ROUTES.auth.preferences, {
        theme,
      });
      setSession(updated);
    },
    [setSession]
  );

  const value = useMemo(
    () => ({
      user,
      role: user?.user_type ?? null,
      organizationId: user?.polla_organization_id ?? null,
      isAuth,
      loading,
      login,
      logout,
      refreshUser,
      setTheme,
    }),
    [user, isAuth, loading, login, logout, refreshUser, setTheme]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
