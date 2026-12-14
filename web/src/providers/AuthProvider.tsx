import React, { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { USER_TYPE } from '@helper/types/user.type';
import { AuthContext, AuthContextValue, LoginPayload } from '@/contexts/AuthContext';
import { BACKEND_ROUTES } from '../../routes/routes';
import {
  VALIDATE_ON_VISIBILITY,
  VALIDATE_INTERVAL_MS,
  VISIBILITY_MIN_GAP_MS,
} from '@helper/config/session.config';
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

/** Reintentos del arranque cuando la API no responde (5xx, red, timeout). */
const BOOT_RETRY_DELAYS_MS = [2_000, 5_000, 10_000];
/** Si el refresh proactivo no pudo hablar con la API, se reintenta en este tiempo. */
const REFRESH_RETRY_MS = 30_000;

type SessionCheck = { outcome: SessionOutcome; user?: SessionUser };

/**
 * Estado inicial: con pista de sesión y snapshot, la app se pinta al instante con
 * el usuario de la visita anterior (sesión "optimista") mientras el servidor
 * confirma. Sin snapshot, se espera la llamada del arranque; sin pista en /login,
 * no hay nada que esperar.
 */
function initialSession() {
  const boot = getAuthBoot();
  const snapshot = boot.kind !== 'none' && boot.hasHint ? readSnapshot() : null;
  return { boot, snapshot };
}

export const AuthProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const queryClient = useQueryClient();
  const [initial] = useState(initialSession);

  const [user, setUser] = useState<SessionUser | null>(initial.snapshot);
  const [isAuth, setIsAuth] = useState(initial.snapshot !== null);
  // true mientras la sesión mostrada sale del snapshot y el servidor no la confirmó
  const [optimisticAuth, setOptimisticAuth] = useState(initial.snapshot !== null);
  const [loading, setLoading] = useState(initial.snapshot === null && initial.boot.kind !== 'none');
  // Cambia con cada login/refresh: reprograma el refresh proactivo
  const [sessionTick, setSessionTick] = useState(0);

  const lastValidateRef = useRef<number>(0);
  const userRef = useRef<SessionUser | null>(initial.snapshot);

  const setSession = useCallback(
    (u: SessionUser | null) => {
      setOptimisticAuth(false);
      if (u) {
        // Otro usuario (logout y login en otra pestaña): nada de la caché del anterior
        if (userRef.current && userRef.current.user_id !== u.user_id) queryClient.clear();
        // Mismo usuario → misma referencia: nadie re-renderiza por el polling de validate
        if (!sameUser(userRef.current, u)) {
          userRef.current = u;
          setUser(u);
          writeSnapshot(u);
        }
        setIsAuth(true);
      } else {
        userRef.current = null;
        setUser(null);
        setIsAuth(false);
        clearSnapshot();
      }
    },
    [queryClient]
  );

  /** Sesión rechazada por el servidor: limpiar todo lo local, sin llamar a logout. */
  const dropSession = useCallback(() => {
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

  const applyCheck = useCallback(
    (check: SessionCheck) => {
      if (check.outcome === 'ok') {
        if (check.user) setSession(check.user);
        else setOptimisticAuth(false); // otra pestaña renovó; el usuario llega por validate
      } else if (check.outcome === 'denied') {
        dropSession();
      }
      // 'unavailable': no desconectar; el intervalo o el reintento vuelven a probar
    },
    [setSession, dropSession]
  );

  const validate = useCallback(async () => {
    const now = Date.now();
    if (now - lastValidateRef.current < 1500) return; // anti-spam local
    lastValidateRef.current = now;
    applyCheck(await checkSession());
  }, [applyCheck, checkSession]);

  const login = useCallback(
    async (payload: LoginPayload) => {
      setLoading(true);
      const before = readHint();
      try {
        // Sin refresh ante 401: un 401 acá es "usuario o contraseña incorrectos"
        const userData = await apiClient.post<SessionUser>(BACKEND_ROUTES.auth.login, payload, {
          _skipRefreshRetry: true,
        });
        if (!userData) throw new Error('Respuesta inválida del servidor');
        calibrateClockSkew(before);
        setSession(userData);
        setSessionTick((t) => t + 1);
      } catch (err) {
        if (err instanceof ApiError) throw new Error(err.message);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [setSession]
  );

  const logout = useCallback(
    async (logoutAll: boolean = false) => {
      setLoading(true);
      try {
        const endpoint = logoutAll ? BACKEND_ROUTES.auth.logoutAll : BACKEND_ROUTES.auth.logout;
        // Con refresh ante 401: si el access venció (pestaña dormida), sin esto la
        // API no revocaba la sesión ni borraba las cookies, y el próximo arranque
        // volvía a entrar solo con el refresh token.
        await apiClient.post(endpoint);
      } catch {
        // no-op - even if logout fails on server, clear local session
      } finally {
        // Clear all TanStack Query cache to prevent data leakage between users
        clearHint();
        queryClient.clear();
        setSession(null);
        setLoading(false);
      }
    },
    [setSession, queryClient]
  );

  const role: USER_TYPE | null = user?.user_type ?? null;
  const organizationId = user?.organization_id ?? null;
  const groupId = user?.group_id ?? null;

  const hasRole = useCallback((...roles: USER_TYPE[]) => !!role && roles.includes(role), [role]);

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
    const { boot } = initial;
    if (boot.kind === 'none') return;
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

  // Report connection type once per authenticated session (analytics)
  useEffect(() => {
    if (!isAuth) return;
    const conn = (navigator as any).connection || (navigator as any).mozConnection;
    const connection_type: string = conn?.effectiveType ?? 'safari';
    void apiClient.patch(BACKEND_ROUTES.auth.connection, { connection_type });
  }, [isAuth]);

  // Polling periódico — detecta sesión expirada o revocada cada VALIDATE_INTERVAL_MS
  useEffect(() => {
    if (!isAuth) return;
    const interval = window.setInterval(() => void validate(), VALIDATE_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [isAuth, validate]);

  // Refresh proactivo un minuto antes de que venza el access token (según la pista).
  // Con varias pestañas, el Web Lock de apiClient deja que lo haga una sola; las
  // demás ven la pista renovada y solo reprograman. Sin pista (API anterior a la
  // cookie) no hay vencimiento que mirar: el timer quedaría en loop de refresh
  // cada 5 s; alcanza con el polling de validate, que renueva si hace falta.
  useEffect(() => {
    if (!isAuth || !readHint()) return;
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
        if (result.outcome === 'denied') return dropSession();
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
  }, [isAuth, sessionTick, dropSession]);

  // Otra pestaña cerró sesión, entró o cambió de usuario (el snapshot y las
  // cookies son compartidos): esta pestaña se pone al día.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SNAPSHOT_KEY) return;
      const other = readSnapshot();
      if (!other) {
        if (userRef.current) dropSession();
        return;
      }
      if (userRef.current?.user_id === other.user_id) return;
      setSession(other); // limpia la caché si había otro usuario
      lastValidateRef.current = 0;
      void validate(); // usuario completo
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [dropSession, setSession, validate]);

  // Revalidar al volver a la pestaña/ventana con throttle
  useEffect(() => {
    if (!VALIDATE_ON_VISIBILITY) return;

    const onVisibilityOrFocus = () => {
      if (!isAuth || document.visibilityState !== 'visible') return;
      const now = Date.now();
      // Con el token vencido (pestaña dormida) se renueva ya; si no, cada VISIBILITY_MIN_GAP_MS
      if (!isAccessFresh() || now - lastValidateRef.current >= VISIBILITY_MIN_GAP_MS) {
        void validate();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
    };
  }, [isAuth, validate]);

  const value: AuthContextValue = useMemo(
    () => ({
      isAuth,
      optimisticAuth,
      loading,
      user,
      role,
      organizationId,
      groupId,
      login,
      logout,
      validate,
      hasRole,
    }),
    [
      isAuth,
      optimisticAuth,
      loading,
      user,
      role,
      organizationId,
      groupId,
      login,
      logout,
      validate,
      hasRole,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
