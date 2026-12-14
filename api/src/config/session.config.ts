/**
 * Session Configuration
 * Centralized session management settings for QuiniApp authentication
 *
 * IMPORTANT: Keep in sync with helper/config/session.config.ts for frontend
 */

import { SESSION_HINT_COOKIE } from '@helper/config/session.config';

// Helper to parse time strings (15m, 2h, 7d, etc.)
function parseTime(timeStr: string): number {
  const units: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };

  const match = timeStr.match(/^(\d+)([smhd])$/);
  if (!match) throw new Error(`Invalid time format: ${timeStr}`);

  const [, value, unit] = match;
  return parseInt(value) * units[unit];
}

export const SESSION_CONFIG = {
  // JWT Token Durations
  JWT_ACCESS_EXPIRATION: process.env.JWT_ACCESS_TOKEN_EXPIRATION || '15m', // 15 minutes
  JWT_REFRESH_EXPIRATION: process.env.JWT_REFRESH_TOKEN_EXPIRATION || '30d', // 30 days

  // Session Timeouts (in milliseconds)
  // UPDATED: 4 hours inactivity (not 30 minutes from sessions.md)
  INACTIVITY_TIMEOUT: parseTime(process.env.SESSION_INACTIVITY_TIMEOUT || '4h'), // 4 hours

  // Sliding window extension per activity
  SLIDING_WINDOW: parseTime(process.env.SESSION_SLIDING_WINDOW || '15m'), // 15 minutes

  // Absolute session timeout (very long or disabled)
  // UPDATED: 30 days max session (not 8 hours from sessions.md)
  ABSOLUTE_TIMEOUT: parseTime(process.env.SESSION_ABSOLUTE_TIMEOUT || '30d'), // 30 days

  // Cleanup interval for expired sessions
  CLEANUP_INTERVAL: parseTime(process.env.SESSION_CLEANUP_INTERVAL || '1h'), // 1 hour

  // Security Settings
  BCRYPT_ROUNDS: parseInt(process.env.BCRYPT_ROUNDS || '12'), // 12 rounds
  MAX_CONCURRENT_SESSIONS: parseInt(process.env.MAX_CONCURRENT_SESSIONS || '0'), // 0 = unlimited
  // Hash del refresh token guardado en `sessions` (ver api/helper/refresh-token-hash.ts).
  // 'bcrypt' solo mientras quede alguna instancia con una API anterior a SHA-256.
  REFRESH_TOKEN_HASH: (process.env.REFRESH_TOKEN_HASH === 'bcrypt' ? 'bcrypt' : 'sha256') as
    'sha256' | 'bcrypt',

  // Cookie Settings
  COOKIE_DOMAIN: process.env.COOKIE_DOMAIN || undefined,
  COOKIE_SECURE: process.env.COOKIE_SECURE !== 'false', // default true
  COOKIE_SAME_SITE: (process.env.COOKIE_SAME_SITE as 'strict' | 'lax' | 'none') || 'lax', // lax provides CSRF protection
  COOKIE_HTTP_ONLY: true, // Always true for security

  // Token Names
  ACCESS_TOKEN_COOKIE_NAME: 'access_token',
  REFRESH_TOKEN_COOKIE_NAME: 'refresh_token',
  // Cookie de pista legible desde JS (ver SESSION_HINT_COOKIE en @helper)
  HINT_COOKIE_NAME: SESSION_HINT_COOKIE,
  ACCESS_TOKEN_MAX_AGE_MS: 15 * 60 * 1000,
  REFRESH_TOKEN_MAX_AGE_MS: 30 * 24 * 60 * 60 * 1000,
};

// Validation
if (SESSION_CONFIG.INACTIVITY_TIMEOUT > SESSION_CONFIG.ABSOLUTE_TIMEOUT) {
  console.warn('[SESSION_CONFIG] INACTIVITY_TIMEOUT is greater than ABSOLUTE_TIMEOUT');
}

export type SessionConfig = typeof SESSION_CONFIG;
