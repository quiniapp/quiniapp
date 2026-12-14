/**
 * Configuración de Vercel de Polla. Reemplaza a vercel.json: Vercel compila
 * este archivo en cada build y no admite los dos a la vez.
 *
 * /api va directo a la API con un rewrite externo. El edge de Vercel reenvía el
 * request sin pasar por una función: sin arranque en frío, sin el corte a los
 * 4 s de api-proxy y sin el desvío por la región de la función. Las cookies
 * siguen siendo del mismo origen.
 *
 * La URL de la API se lee del entorno al compilar, en el mismo orden que usa
 * api/api-proxy.ts. Si el build no la ve, /api sigue por la función como antes.
 * El log del build dice qué modo quedó.
 *
 * /api-backup/* va a la función, que solo deja pasar GET y HEAD hacia el backup
 * (Render). apiClient lo usa para reintentar una lectura cuando la API
 * principal no responde.
 *
 * Vercel valida `config` al crear el deploy, antes del build y sin ejecutar el
 * archivo: un valor que no es literal (una constante, un ternario,
 * process.env) cuenta como ausente y el deploy falla. Por eso los valores del
 * objeto son literales, y lo que depende del entorno va dentro de una llamada
 * (apiRewrite), que el build sí ejecuta. src/__tests__/vercel-config.test.ts
 * lo controla.
 */

type Header = { key: string; value: string };
type Rewrite = { source: string; destination: string };

const IMMUTABLE = 'public, max-age=31536000, immutable';
const REVALIDATE = 'public, max-age=0, must-revalidate';
const PROXY_FUNCTION = '/api/api-proxy';

/** Origen de la API (sin barra final), o null si falta o no es una URL http(s). */
function apiBaseUrl(): string | null {
  // Polla usa el mismo backend que QuiniApp; POLLA_API_BASE_URL permite
  // apuntarlo a otro deploy sin tocar el proyecto de QuiniApp.
  const raw =
    process.env.POLLA_API_BASE_URL ||
    process.env.API_BASE_URL ||
    process.env.API_BASE_URL_STAGING ||
    process.env.API_BASE_URL_DEV;
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return raw.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

const apiBase = apiBaseUrl();
console.log(
  apiBase
    ? `[vercel.ts] /api → rewrite externo a ${new URL(apiBase).host}`
    : '[vercel.ts] sin URL de la API en el build: /api sigue por la función api-proxy'
);

const cache = (source: string, value: string): { source: string; headers: Header[] } => ({
  source,
  headers: [{ key: 'Cache-Control', value }],
});

/** /api: rewrite externo si el build vio la URL de la API; si no, la función. */
function apiRewrite(): Rewrite {
  return apiBase
    ? { source: '/api/:path*', destination: `${apiBase}/api/:path*` }
    : { source: '/api/(.*)', destination: PROXY_FUNCTION };
}

export const config = {
  headers: [
    cache('/js/(.*)', IMMUTABLE),
    cache('/css/(.*)', IMMUTABLE),
    cache('/images/(.*)', IMMUTABLE),
    cache('/assets/(.*)', IMMUTABLE),
    cache('/index.html', REVALIDATE),
    cache('/sw.js', REVALIDATE),
    // Los proyectos creados después de abril de 2026 cachean los rewrites
    // externos según los headers de la respuesta. La API nunca se cachea.
    {
      source: '/api/:path*',
      headers: [{ key: 'x-vercel-enable-rewrite-caching', value: '0' }],
    },
  ],
  rewrites: [
    // Literal a propósito (ver el encabezado): es el mismo valor que PROXY_FUNCTION.
    { source: '/api-backup/(.*)', destination: '/api/api-proxy' },
    apiRewrite(),
    { source: '/(.*)', destination: '/index.html' },
  ],
};
