import { vi } from 'vitest';

/**
 * Lo mínimo del navegador que usan la cookie de pista, el arranque y apiClient,
 * para correr en el entorno `node` de vitest: cookies, localStorage, location,
 * eventos de window y un Web Lock FIFO.
 */

/** Cookie jar con la semántica justa: `name=value` agrega, `Max-Age=0` borra. */
export class CookieJar {
  private jar = new Map<string, string>();

  get cookie(): string {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  set cookie(raw: string) {
    const [pair, ...attrs] = raw.split(';');
    const eq = pair.indexOf('=');
    const name = pair.slice(0, eq).trim();
    if (attrs.some((a) => /^\s*max-age=0\s*$/i.test(a))) this.jar.delete(name);
    else this.jar.set(name, pair.slice(eq + 1).trim());
  }
}

/** Web Lock en memoria: los callbacks del mismo nombre corren de a uno, en orden. */
export function makeLocks() {
  let chain: Promise<unknown> = Promise.resolve();
  const request = vi.fn(<T>(_name: string, callback: () => Promise<T> | T): Promise<T> => {
    const run = chain.then(() => callback());
    chain = run.catch(() => undefined);
    return run;
  });
  return { request };
}

export interface BrowserEnv {
  document: CookieJar;
  storage: Map<string, string>;
  events: string[];
  locks: ReturnType<typeof makeLocks>;
}

export function installBrowserEnv({
  pathname = '/make-plays',
  withLocks = true,
}: { pathname?: string; withLocks?: boolean } = {}): BrowserEnv {
  const document = new CookieJar();
  const storage = new Map<string, string>();
  const target = new EventTarget();
  const events: string[] = [];
  const locks = makeLocks();

  vi.stubGlobal('document', document);
  vi.stubGlobal('location', {
    pathname,
    hostname: 'app.quiniapp.test',
    origin: 'https://app.quiniapp.test',
  });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, String(v)),
    removeItem: (k: string) => void storage.delete(k),
  });
  vi.stubGlobal('navigator', withLocks ? { locks } : {});
  vi.stubGlobal('window', {
    location: { origin: 'https://app.quiniapp.test' },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: (event: Event) => {
      events.push(event.type);
      return target.dispatchEvent(event);
    },
  });

  return { document, storage, events, locks };
}

/** Respuesta JSON como la del proxy. */
export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** Pista de sesión que vence en `ms` desde ahora. */
export function hintIn(ms: number): string {
  return `qa_hint=${Date.now() + ms}`;
}

/**
 * Contenido de los bloques `<script>` inline (sin atributos) de un HTML
 * propio. Sin regex a propósito: CodeQL marca toda regex de `<script>` como
 * filtro de HTML inseguro (js/bad-tag-filter), aunque acá solo se lee el
 * index.html de la app.
 */
export function inlineScripts(html: string): string[] {
  const open = '<script>';
  const close = '</script>';
  const scripts: string[] = [];
  let from = 0;
  for (;;) {
    const start = html.indexOf(open, from);
    if (start === -1) break;
    const end = html.indexOf(close, start);
    if (end === -1) break;
    scripts.push(html.slice(start + open.length, end));
    from = end + close.length;
  }
  return scripts;
}
