import type { IUserEntityBack } from '@helper/types/user.type';

export interface UserCacheOptions {
  /** Hasta esta edad el valor guardado se sirve; después se espera a la base. */
  ttlMs: number;
  /** Desde esta edad se sirve el valor guardado y se relee en segundo plano. */
  refreshAfterMs: number;
  /** Tope de entradas: al pasarlo se descartan las vencidas y, si no alcanza, las más viejas. */
  maxEntries?: number;
  now?: () => number;
}

interface Entry<T> {
  value: T;
  fetchedAt: number;
}

/**
 * Cache en memoria con relectura en segundo plano (stale-while-revalidate),
 * para no consultar la base en cada request autenticado.
 *
 * - Lecturas simultáneas de la misma clave comparten una sola consulta.
 * - `invalidate` y `clear` también descartan las lecturas en vuelo: una lectura
 *   que empezó antes de una escritura no vuelve a llenar el cache con el valor
 *   viejo.
 * - Si falla la relectura en segundo plano, la entrada se descarta y el request
 *   siguiente espera a la base. Así un usuario dado de baja en otra instancia no
 *   sigue entrando hasta el vencimiento.
 */
export class UserCache<T> {
  private entries = new Map<string, Entry<T>>();
  private inflight = new Map<string, Promise<T>>();
  private readonly now: () => number;
  private readonly maxEntries: number;

  constructor(private readonly options: UserCacheOptions) {
    this.now = options.now ?? Date.now;
    this.maxEntries = options.maxEntries ?? 10_000;
  }

  // eslint-disable-next-line no-unused-vars
  async get(key: string, load: (key: string) => Promise<T>): Promise<T> {
    const entry = this.entries.get(key);
    if (entry) {
      const age = this.now() - entry.fetchedAt;
      if (age < this.options.ttlMs) {
        if (age >= this.options.refreshAfterMs) {
          this.load(key, load).catch((err) => {
            if (this.entries.get(key) === entry) this.entries.delete(key);
            console.error('[UserCache] Falló la relectura en segundo plano:', err);
          });
        }
        return entry.value;
      }
    }
    return this.load(key, load);
  }

  invalidate(key: string): void {
    this.entries.delete(key);
    this.inflight.delete(key);
  }

  clear(): void {
    this.entries.clear();
    this.inflight.clear();
  }

  size(): number {
    return this.entries.size;
  }

  // eslint-disable-next-line no-unused-vars
  private load(key: string, load: (key: string) => Promise<T>): Promise<T> {
    const pending = this.inflight.get(key);
    if (pending) return pending;

    const startedAt = this.now();
    const promise: Promise<T> = load(key)
      .then((value) => {
        // Si en el medio hubo invalidate/clear, esta lectura ya no es la vigente.
        if (this.inflight.get(key) === promise) {
          this.entries.set(key, { value, fetchedAt: startedAt });
          this.prune();
        }
        return value;
      })
      .finally(() => {
        if (this.inflight.get(key) === promise) this.inflight.delete(key);
      });

    this.inflight.set(key, promise);
    return promise;
  }

  private prune(): void {
    if (this.entries.size <= this.maxEntries) return;
    const now = this.now();
    for (const [key, entry] of this.entries) {
      if (now - entry.fetchedAt >= this.options.ttlMs) this.entries.delete(key);
    }
    for (const key of this.entries.keys()) {
      if (this.entries.size <= this.maxEntries) break;
      this.entries.delete(key);
    }
  }
}

/**
 * Usuario del middleware `isAuthenticated` de QuiniApp, por `user_id`.
 *
 * Los repositorios que escriben en `users` invalidan la entrada (o todo el
 * cache, en la baja de una organización), así que en la misma instancia un
 * bloqueo, un cambio de rol o una baja valen desde el request siguiente. En otra
 * instancia (el backup de Render) tardan como mucho `refreshAfterMs` más un
 * request.
 */
export const userCache = new UserCache<IUserEntityBack>({
  ttlMs: 30_000,
  refreshAfterMs: 5_000,
});
