import rateLimit from 'express-rate-limit';
import slowDown from 'express-slow-down';
import { RATE_LIMIT_CONFIG, SLOW_DOWN_CONFIG } from '../config/rate-limit.config';
import { rateLimitKey } from './rate-limit-key';

/** Sin `keyGenerator`, la clave es la IP (lo de siempre). */
type KeyGenerator = typeof rateLimitKey;

const makeRateLimit = (cfg: { windowMs: number; max: number }, keyGenerator?: KeyGenerator) =>
  rateLimit({
    windowMs: cfg.windowMs,
    max: cfg.max,
    standardHeaders: true,
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
  });

const makeSlowDown = (
  cfg: { windowMs: number; delayAfter: number; delayMs: number },
  keyGenerator?: KeyGenerator
) =>
  slowDown({
    windowMs: cfg.windowMs,
    delayAfter: cfg.delayAfter,
    delayMs: () => cfg.delayMs,
    skipSuccessfulRequests: false,
    ...(keyGenerator ? { keyGenerator } : {}),
  });

// Login y públicas, por IP. Sesión (refresh, validate, logout) y privadas, por
// usuario cuando el pedido trae un token válido (`rateLimitKey`).
export const loginRateLimit = makeRateLimit(RATE_LIMIT_CONFIG.LOGIN);
export const authRateLimit = makeRateLimit(RATE_LIMIT_CONFIG.AUTH, rateLimitKey);
export const publicRateLimit = makeRateLimit(RATE_LIMIT_CONFIG.PUBLIC);
export const privateRateLimit = makeRateLimit(RATE_LIMIT_CONFIG.PRIVATE, rateLimitKey);

export const loginSlowDown = makeSlowDown(SLOW_DOWN_CONFIG.LOGIN);
export const authSlowDown = makeSlowDown(SLOW_DOWN_CONFIG.AUTH, rateLimitKey);
export const publicSlowDown = makeSlowDown(SLOW_DOWN_CONFIG.PUBLIC);
export const privateSlowDown = makeSlowDown(SLOW_DOWN_CONFIG.PRIVATE, rateLimitKey);
