import { APIResponse, ErrorResponse } from '@helper/response/api_response.response';
import { classifyStatus, SessionOutcome, SessionUser, sessionUserFrom } from './authBoot';
import { BACKEND_ROUTES } from '@/routes/backend-routes';
import { dispatchAuthExpired, dispatchAuthSession } from './authEvents';
import {
  calibrateClockSkew,
  clearHint,
  hintRenewedSince,
  readHint,
  REFRESH_LOCK,
} from './sessionHint';

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly errorCode?: string;
  public readonly details?: unknown;

  constructor(statusCode: number, errorResponse: ErrorResponse) {
    super(errorResponse.message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.errorCode = errorResponse.code || String(errorResponse.error);
    this.details = errorResponse.details;
  }
}

export interface RequestConfig extends RequestInit {
  params?: Record<string, string | number | boolean | undefined>;
  _skipRefreshRetry?: boolean; // Internal flag to prevent infinite refresh loops
}

/** Resultado de renovar la sesión. `user` viene cuando el refresh lo hizo esta pestaña. */
export interface RefreshResult {
  outcome: SessionOutcome;
  user?: SessionUser;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Estados con los que el edge (Vercel o Railway) avisa que la API principal no
 * respondió. La API no los devuelve en sus rutas (solo /health usa 503).
 */
const UNREACHABLE_STATUSES = new Set([502, 503, 504]);

/**
 * `/api/x?y` del mismo origen → `/api-backup/x?y`, que vercel.ts manda al
 * backup (solo GET y HEAD). null para cualquier otra URL.
 */
export function backupUrl(url: string): string | null {
  const parsed = new URL(url, window.location.origin);
  if (parsed.origin !== window.location.origin || !parsed.pathname.startsWith('/api/')) {
    return null;
  }
  parsed.pathname = `/api-backup/${parsed.pathname.slice('/api/'.length)}`;
  return parsed.toString();
}

/** Respuesta del backup, o null si tampoco respondió. */
async function fetchBackup(url: string, init: RequestInit): Promise<Response | null> {
  try {
    const response = await fetch(url, init);
    return UNREACHABLE_STATUSES.has(response.status) ? null : response;
  } catch {
    return null;
  }
}

/**
 * fetch con un reintento por el backup para las lecturas: si la API principal
 * no respondió (error de red o 502/503/504), el GET va una vez a /api-backup.
 * Las mutaciones nunca: la principal pudo haberlas procesado. Si el backup
 * tampoco responde, queda el resultado de la principal.
 */
async function fetchWithBackup(url: string, init: RequestInit): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  const backup = method === 'GET' || method === 'HEAD' ? backupUrl(url) : null;
  if (!backup) return fetch(url, init);

  let primary: Response;
  try {
    primary = await fetch(url, init);
  } catch (err) {
    // Solo errores de red: un corte por tiempo o una cancelación siguen de largo.
    if (!(err instanceof TypeError) || init.signal?.aborted) throw err;
    const fallback = await fetchBackup(backup, init);
    if (fallback) return fallback;
    throw err;
  }
  if (!UNREACHABLE_STATUSES.has(primary.status)) return primary;
  return (await fetchBackup(backup, init)) ?? primary;
}
const REFRESH_URL = BACKEND_ROUTES.auth.refresh;

/** Un GET colgado corta acá en lugar de dejar la pantalla esperando. */
export const GET_TIMEOUT_MS = 15_000;
const REFRESH_TIMEOUT_MS = 10_000;

const BASE_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'XMLHttpRequest',
};

/**
 * Señal que aborta a los `ms` o cuando aborta la del que llama. `timedOut`
 * distingue el corte por tiempo de una cancelación (TanStack Query, desmontes).
 */
function withTimeout(ms: number, outer?: AbortSignal | null) {
  const controller = new AbortController();
  const state = { timedOut: false };
  const timer = setTimeout(() => {
    state.timedOut = true;
    controller.abort();
  }, ms);
  const onOuterAbort = () => controller.abort(outer?.reason);
  if (outer?.aborted) controller.abort(outer.reason);
  else outer?.addEventListener('abort', onOuterAbort, { once: true });
  return {
    signal: controller.signal,
    state,
    done: () => {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onOuterAbort);
    },
  };
}

const timeoutError = () =>
  new ApiError(0, {
    code: 'TIMEOUT',
    message: 'El servidor tardó demasiado en responder. Reintentá.',
  });

const networkError = () =>
  new ApiError(0, {
    code: 'NETWORK_ERROR',
    message: 'No se pudo conectar con el servidor. Verifique su conexión.',
  });

class ApiClient {
  /** Refresh en curso en esta pestaña: todos los 401 esperan el mismo. */
  private refreshInFlight: Promise<RefreshResult> | null = null;
  /** Refresh del arranque (index.html): los requests esperan a que termine. */
  private bootGate: Promise<unknown> | null = null;

  private getXsrfToken(): string {
    const match = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/);
    return match ? decodeURIComponent(match[1]) : '';
  }

  private csrfHeader(method: string): Record<string, string> {
    return SAFE_METHODS.has(method) ? {} : { 'X-XSRF-TOKEN': this.getXsrfToken() };
  }

  /**
   * Los requests esperan esta promesa antes de salir. La usa el arranque cuando
   * hace refresh: si no, cada query de la primera pantalla recibiría 401 con el
   * token vencido y pediría su propio refresh.
   */
  setBootGate(promise: Promise<unknown>): void {
    const gate: Promise<unknown> = promise
      .catch(() => undefined)
      .finally(() => {
        if (this.bootGate === gate) this.bootGate = null;
      });
    this.bootGate = gate;
  }

  private async waitForBoot(): Promise<void> {
    if (this.bootGate) await this.bootGate;
  }

  /**
   * Renueva el access token. Un solo refresh a la vez por pestaña (single-flight)
   * y entre pestañas (Web Lock): con dos pestañas haciendo refresh a la vez, la
   * que pierde presentaría un token ya rotado y la API lo tomaría como reuso. La
   * pestaña que espera el lock ve la pista renovada y no repite el refresh.
   *
   * `sentWith`: la pista con la que salió el request que recibió 401. Si desde
   * entonces cambió y quedó vigente, un refresh ya terminó (un 401 tardío de un
   * request viejo): se repite el request sin pedir otro.
   */
  refreshSession(sentWith?: number): Promise<RefreshResult> {
    if (sentWith !== undefined && hintRenewedSince(sentWith)) {
      return Promise.resolve({ outcome: 'ok' });
    }
    if (!this.refreshInFlight) {
      this.refreshInFlight = this.runRefresh(sentWith ?? readHint()).finally(() => {
        this.refreshInFlight = null;
      });
    }
    return this.refreshInFlight;
  }

  private async runRefresh(before: number): Promise<RefreshResult> {
    // El refresh del arranque (index.html) corre fuera de este cliente: se lo
    // espera. Sin Web Locks (iOS 15.0–15.3) es lo único que evita mandar un
    // segundo refresh con la misma cookie, que la API tomaría como reuso.
    await this.waitForBoot();
    const attempt = async (): Promise<RefreshResult> => {
      if (hintRenewedSince(before)) return { outcome: 'ok' };
      const result = await this.postRefresh();
      // Sin Web Locks, otro refresh pudo ganar la carrera: sus cookies sirven.
      if (result.outcome === 'denied' && hintRenewedSince(before)) return { outcome: 'ok' };
      return result;
    };

    const result =
      typeof navigator !== 'undefined' && navigator.locks?.request
        ? await navigator.locks.request(REFRESH_LOCK, attempt)
        : await attempt();

    if (result.outcome === 'ok') {
      calibrateClockSkew(before);
      if (result.user) dispatchAuthSession(result.user);
    } else if (result.outcome === 'denied') {
      clearHint();
    }
    return result;
  }

  private async postRefresh(): Promise<RefreshResult> {
    const timeout = withTimeout(REFRESH_TIMEOUT_MS);
    try {
      const response = await fetch(REFRESH_URL, {
        method: 'POST',
        credentials: 'include',
        headers: { ...BASE_HEADERS, ...this.csrfHeader('POST') },
        signal: timeout.signal,
      });
      const outcome = classifyStatus(response.status);
      if (outcome !== 'ok') return { outcome };
      const body = await response.json().catch(() => null);
      return { outcome, user: sessionUserFrom(body) ?? undefined };
    } catch {
      return { outcome: 'unavailable' };
    } finally {
      timeout.done();
    }
  }

  /**
   * Error para el request que no pudo renovar la sesión. Solo un rechazo del
   * servidor desloguea; si el servidor no respondió, el request falla y la sesión
   * sigue (TanStack Query reintenta).
   */
  private refreshFailure(outcome: SessionOutcome): ApiError {
    if (outcome === 'denied') {
      dispatchAuthExpired();
      return new ApiError(401, { code: 'REFRESH_FAILED', message: 'Sesión expirada.' });
    }
    return new ApiError(503, {
      code: 'SESSION_UNAVAILABLE',
      message: 'No se pudo renovar la sesión. Reintentá en unos segundos.',
    });
  }

  private buildURL(endpoint: string, params?: Record<string, unknown>): string {
    const url = new URL(endpoint, window.location.origin);

    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          url.searchParams.append(key, String(value));
        }
      });
    }

    return url.toString();
  }

  private async request<T>(endpoint: string, config: RequestConfig = {}): Promise<T> {
    const { params, _skipRefreshRetry, signal, headers, ...fetchConfig } = config;
    await this.waitForBoot();

    const url = this.buildURL(endpoint, params);
    const method = ((fetchConfig.method ?? 'GET') as string).toUpperCase();
    const timeout = method === 'GET' ? withTimeout(GET_TIMEOUT_MS, signal) : null;

    let response: Response;
    let data: APIResponse<T>;
    const hintAtSend = readHint();
    try {
      try {
        response = await fetchWithBackup(url, {
          credentials: 'include', // Siempre incluir cookies
          ...fetchConfig,
          // Los headers del que llama se suman a los base (antes los reemplazaban).
          headers: {
            ...BASE_HEADERS,
            ...this.csrfHeader(method),
            ...(headers as Record<string, string> | undefined),
          },
          signal: timeout?.signal ?? signal,
        });
      } catch (err) {
        if (timeout?.state.timedOut) throw timeoutError();
        if (err instanceof TypeError) throw networkError();
        throw err; // cancelación del que llama
      }

      const contentType = response.headers.get('content-type');
      if (!contentType?.includes('application/json')) {
        throw new ApiError(response.status, {
          code: 'INVALID_RESPONSE',
          message: `Formato de respuesta inválido: ${contentType}`,
        });
      }
      try {
        data = await response.json();
      } catch (err) {
        if (timeout?.state.timedOut) throw timeoutError();
        throw err;
      }
    } finally {
      timeout?.done();
    }

    if (!response.ok || data.error) {
      // 401: access vencido o revocado → renovar y repetir una vez.
      if (response.status === 401 && !_skipRefreshRetry) {
        return this.handleUnauthorized<T>(endpoint, config, hintAtSend);
      }
      throw new ApiError(
        response.status,
        data.error || {
          code: 'UNKNOWN_ERROR',
          message: `La solicitud falló con estado ${response.status}`,
        }
      );
    }

    // Extract data from APIResponse wrapper
    const responseData = data.data;
    if (!responseData) {
      throw new ApiError(response.status, {
        code: 'EMPTY_RESPONSE',
        message: 'La respuesta no contiene datos',
      });
    }

    // Return the actual data (first value from the data object)
    return Object.values(responseData)[0] as T;
  }

  private async handleUnauthorized<T>(
    endpoint: string,
    config: RequestConfig,
    hintAtSend: number
  ): Promise<T> {
    const { outcome } = await this.refreshSession(hintAtSend);
    if (outcome === 'ok') {
      return this.request<T>(endpoint, { ...config, _skipRefreshRetry: true });
    }
    throw this.refreshFailure(outcome);
  }

  async fetchRaw(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    await this.waitForBoot();

    const method = ((init?.method ?? 'GET') as string).toUpperCase();
    const merged: RequestInit = {
      credentials: 'include',
      ...init,
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        ...this.csrfHeader(method),
        ...(init?.headers as Record<string, string> | undefined),
      },
    };

    const send = async (): Promise<Response> => {
      if (method !== 'GET') return fetch(input, merged);
      const timeout = withTimeout(GET_TIMEOUT_MS, init?.signal);
      try {
        // El cuerpo se lee después: el corte por tiempo cubre hasta los headers.
        const init = { ...merged, signal: timeout.signal };
        return typeof input === 'string' || input instanceof URL
          ? await fetchWithBackup(input.toString(), init)
          : await fetch(input, init);
      } catch (err) {
        if (timeout.state.timedOut) throw timeoutError();
        throw err;
      } finally {
        timeout.done();
      }
    };

    const hintAtSend = readHint();
    const res = await send();
    if (res.status !== 401) return res;

    const { outcome } = await this.refreshSession(hintAtSend);
    if (outcome === 'ok') return send();
    throw this.refreshFailure(outcome);
  }

  async get<T>(endpoint: string, config?: RequestConfig): Promise<T> {
    return this.request<T>(endpoint, { ...config, method: 'GET' });
  }

  async post<T>(endpoint: string, body?: unknown, config?: RequestConfig): Promise<T> {
    return this.request<T>(endpoint, {
      ...config,
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  async put<T>(endpoint: string, body?: unknown, config?: RequestConfig): Promise<T> {
    return this.request<T>(endpoint, {
      ...config,
      method: 'PUT',
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  async delete<T>(endpoint: string, config?: RequestConfig): Promise<T> {
    return this.request<T>(endpoint, { ...config, method: 'DELETE' });
  }

  async patch<T>(endpoint: string, body?: unknown, config?: RequestConfig): Promise<T> {
    return this.request<T>(endpoint, {
      ...config,
      method: 'PATCH',
      body: body ? JSON.stringify(body) : undefined,
    });
  }
}

export const apiClient = new ApiClient();
