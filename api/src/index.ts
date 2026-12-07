import express, { Request, Response } from 'express';
import cors from 'cors';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';

import { isAuthenticated } from '../middlewares/auth.middleware';
import { errorHandler } from './middlewares/error.middleware';
import { publicRouter, router } from './router';
import { pollaPublicRouter, pollaRouter } from './polla/router';
import { isPollaAuthenticated } from './polla/middleware/polla-auth.middleware';
import { startSessionCleanupJob } from './utils/session-cleanup.job';
import { startSessionMonitorJob, flushActivityCache } from './session/job/session-monitor.job';
import { startDeviceStatsJob, flushDeviceStats } from './analytics/job/device-stats.job';
import { getCronService } from './cron/service/cron.service';
import { initializeActiveDaysCache } from './archive/helper/archive-helper';
import { startKeepWarmJob } from './utils/keep-warm.job';
import { healthRouter } from './health/health.route';
import {
  loginRateLimit,
  authRateLimit,
  publicRateLimit,
  privateRateLimit,
  loginSlowDown,
  authSlowDown,
  publicSlowDown,
  privateSlowDown,
} from './middlewares/rate-limit.middleware';
import { csrfProtection } from './middlewares/csrf.middleware';
import { serverTiming, timed } from './middlewares/server-timing.middleware';
import { compressResponses } from './middlewares/compression.middleware';

import {
  PORT,
  BACKEND_URL,
  NODE_ENV,
  IS_LOCAL,
  IS_PRODUCTION,
  FRONT_URL,
  FRONT_URL_DEV,
  ALLOW_VERCEL_PREVIEWS,
  CORS_EXTRA_ORIGINS,
  ENABLE_BACKGROUND_JOBS,
  INSTANCE_NAME,
} from 'api/envs';
import { URL } from 'url';
import { ARCHIVE_DAYS_TO_KEEP } from 'api/envs';

const app = express();

// Si estás detrás de Vercel/NGINX/Cloudflare: cookies Secure y X-Forwarded-* correctos
app.set('trust proxy', 1);

// ---- CORS ----
const baseAllowedOrigins = [
  FRONT_URL, // tu front principal (prod o dev según env)
  !IS_PRODUCTION ? FRONT_URL_DEV : undefined, // vite dev server solo si no es prod
  ...CORS_EXTRA_ORIGINS, // extras por env
].filter(Boolean) as string[];

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1']);

const isAllowedOrigin = (origin?: string | null) => {
  if (!origin) return true; // para requests server->server, curl, etc.
  if (baseAllowedOrigins.includes(origin)) return true;

  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }

  // En dev vale cualquier puerto local: con varias apps (QuiniApp 5173,
  // Polla 5174) Vite se corre de puerto si está ocupado, y el browser manda
  // `localhost` o `127.0.0.1` según cómo abriste la página.
  if (!IS_PRODUCTION && LOCAL_HOSTNAMES.has(url.hostname.replace(/^\[|\]$/g, ''))) {
    return true;
  }

  // Opcional: permitir previews *.vercel.app
  if (ALLOW_VERCEL_PREVIEWS && url.hostname.endsWith('.vercel.app')) {
    return true;
  }

  return false;
};

const corsMiddleware = cors({
  origin: (origin, cb) => {
    if (isAllowedOrigin(origin)) return cb(null, true);
    return cb(new Error(`Not allowed by CORS: ${origin}`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-XSRF-TOKEN', 'X-Requested-With'],
});

// Server-Timing (total y auth) en todas las respuestas; primero, para que el
// total incluya CORS, rate limit y body parsers.
app.use(serverTiming);

// Añadimos Vary para caches
app.use((req, res, next) => {
  res.header('Vary', 'Origin');
  next();
});
// También responde los preflight (OPTIONS → 204). Express 5 ya no acepta `app.options('*')`.
app.use(corsMiddleware);

// Brotli o gzip según Accept-Encoding, desde 1 KB y sin server-sent events.
app.use(compressResponses);

// Express 5 (body-parser 2) deja `req.body` en undefined cuando no hay cuerpo JSON
// (GET/DELETE, o un POST sin Content-Type). Los handlers esperan `{}`, como en Express 4.
const ensureBody: express.RequestHandler = (req, _res, next) => {
  req.body ??= {};
  next();
};

// ---- Health (público, sin auth/csrf/rate-limit/logging) ----
// Antes de morgan para no llenar logs con los pings del keep-warm/uptime monitors.
app.use(healthRouter);

// ---- Middlewares globales ----
// Custom Morgan token para mostrar info de errores en logs
morgan.token('error-info', (req, res) => {
  // Type assertion: Morgan usa tipos de http nativo, pero Express agrega locals
  const expressRes = res as unknown as Response;
  if (expressRes.locals?.errorInfo && expressRes.statusCode >= 400) {
    const { code, message } = expressRes.locals.errorInfo;
    // Truncar mensaje a 100 chars para logs limpios
    const truncatedMsg = message.length > 100 ? message.substring(0, 97) + '...' : message;
    return `[${code}: ${truncatedMsg}]`;
  }
  return '';
});

// Custom Morgan token para mostrar el username del usuario autenticado
morgan.token('username', (req) => {
  const expressReq = req as unknown as Request;
  return expressReq.user?.user?.username ?? '-';
});

// Formato custom que incluye username y error-info
const morganFormat = IS_LOCAL
  ? ':method :url :status :response-time ms - :username'
  : ':remote-addr - :username [:date[clf]] ":method :url HTTP/:http-version" :status :res[content-length] :error-info ":referrer" ":user-agent"';

app.use(morgan(morganFormat));

app.use(cookieParser());

// ---- CSRF (stateless: validates X-Requested-With: XMLHttpRequest header) ----
app.use(csrfProtection);

// ---- Rate Limiters (ANTES de body parsers, más específicos primero) ----
// slow-down: adds delay on repeated requests (silent DDoS mitigation)
// rate-limit: hard cap at very high thresholds (extreme abuse only)
app.use('/api/auth/login', loginSlowDown, loginRateLimit);
app.use('/api/auth', authSlowDown, authRateLimit);
app.use('/api/polla/auth/login', loginSlowDown, loginRateLimit);
app.use('/api/polla/auth', authSlowDown, authRateLimit);

// ---- Body parsers por ruta ----
// Polla es un sistema aparte: auth propia, cookies propias, esquema polla_*.
// Se monta antes que QuiniApp y con /private primero, porque Express matchea
// por prefijo en orden de registro ('/api/polla' también matchea /api/polla/private).
app.use(
  '/api/polla/private',
  privateSlowDown,
  privateRateLimit,
  express.json({ limit: '1mb' }),
  ensureBody,
  timed('auth', isPollaAuthenticated),
  pollaRouter
);
app.use(
  '/api/polla',
  publicSlowDown,
  publicRateLimit,
  express.json({ limit: '200kb' }),
  ensureBody,
  pollaPublicRouter
);

app.use(
  '/api/private',
  privateSlowDown,
  privateRateLimit,
  express.json({ limit: '5mb' }),
  ensureBody,
  timed('auth', isAuthenticated),
  router
);
app.use(
  '/api',
  publicSlowDown,
  publicRateLimit,
  express.json({ limit: '200kb' }),
  ensureBody,
  publicRouter
);

// ---- 404 Handler ----
app.use((req, res) => {
  const errorMessage = `Ruta ${req.path} no encontrada`;
  // Guardar info para Morgan custom token
  res.locals.errorInfo = {
    code: 'NOT_FOUND',
    message: errorMessage,
    statusCode: 404,
  };
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: errorMessage,
    },
  });
});

// ---- Error Handler (DEBE SER EL ÚLTIMO MIDDLEWARE) ----
app.use(errorHandler);

// ---- Arranque ----
// Solo iniciar servidor si no estamos en entorno de test
if (process.env.NODE_ENV !== 'test') {
  // En Express 5 este callback también recibe el error de listen (p. ej. EADDRINUSE) y el
  // proceso ya no se cae solo: sin este corte arrancarían los jobs sin servidor HTTP.
  app.listen(PORT, async (err?: Error) => {
    if (err) {
      console.error('[Server] No se pudo escuchar en el puerto', PORT, err);
      process.exit(1);
    }
    console.log(
      `Servidor corriendo en ${BACKEND_URL}:${PORT} [node_env=${NODE_ENV}] [instance=${INSTANCE_NAME}]`
    );
    console.log('[CORS] allowed origins:', baseAllowedOrigins);
    if (ALLOW_VERCEL_PREVIEWS) console.log('[CORS] Vercel previews habilitadas (*.vercel.app)');

    // ---- Flush jobs por-instancia (corren en CADA instancia) ----
    // Cada instancia persiste su propio buffer en memoria de los requests que sirvió.
    // Esto importa cuando el backup (Render) recibe tráfico durante un failover.

    // Start session monitor job (flushes activity cache + checks revocations every 30 min)
    startSessionMonitorJob();

    // Start device stats job (flushes analytics cache to DB every 6h)
    startDeviceStatsJob();

    // Initialize active days cache (for query routing)
    await initializeActiveDaysCache();

    // ---- Jobs singleton (deben correr en UNA sola instancia: la main) ----
    // Gated por ENABLE_BACKGROUND_JOBS para evitar doble ejecución con el backup activo.
    if (ENABLE_BACKGROUND_JOBS) {
      // Start session cleanup job (runs every hour)
      startSessionCleanupJob();

      // Start archive cron job (runs daily at 3:00 AM Argentina Time)
      const cronService = getCronService(ARCHIVE_DAYS_TO_KEEP);
      cronService.startArchiveCron();
      console.log('[Archive] Cron job initialized - Daily archiving of old bets/tickets');

      // Keep the backup instance warm by pinging its /health (no-op if BACKUP_HEALTH_URL unset)
      startKeepWarmJob();
    } else {
      console.log('[Jobs] ENABLE_BACKGROUND_JOBS=false — singleton jobs disabled (passive backup)');
    }
  });
}

// Flush activity cache on graceful shutdown so in-flight activity isn't lost
process.on('SIGTERM', () => {
  console.log('[Server] SIGTERM received, flushing caches...');
  Promise.all([flushActivityCache(), flushDeviceStats()]).finally(() => process.exit(0));
});

// Exportar app para tests
export default app;
