import { Buffer } from 'node:buffer';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcrypt';
import { SESSION_CONFIG } from 'api/src/config/session.config';

/**
 * Hash del refresh token que se guarda en `sessions.refresh_token_hash`.
 *
 * El refresh token es un JWT firmado con un secreto: tiene entropía de sobra y
 * no se puede adivinar, así que no necesita un hash lento como una contraseña.
 * SHA-256 tarda microsegundos; bcrypt de costo 12 tardaba ~250 ms por llamada
 * y el refresh hacía dos (comparar y volver a hashear).
 *
 * Formatos guardados:
 * - `sha256:<hex>`: el actual.
 * - `$2…`: bcrypt de las sesiones creadas antes del cambio. Se verifica una vez
 *   y la rotación del mismo refresh lo reemplaza por `sha256:`.
 * - `pending:<uuid>`: placeholder del login mientras se crea la sesión (ver
 *   `pendingRefreshTokenHash`). Nunca verifica.
 */

export type RefreshTokenHashAlgo = 'sha256' | 'bcrypt';

const SHA256_PREFIX = 'sha256:';

const sha256Hex = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Hash para guardar. `bcrypt` queda como salida de emergencia por variable de
 * entorno (`REFRESH_TOKEN_HASH=bcrypt`) mientras haya instancias con una
 * versión anterior de la API, que solo sabe comparar bcrypt.
 */
export const hashRefreshToken = async (
  token: string,
  algo: RefreshTokenHashAlgo = SESSION_CONFIG.REFRESH_TOKEN_HASH
): Promise<string> => {
  if (algo === 'bcrypt') return bcrypt.hash(token, SESSION_CONFIG.BCRYPT_ROUNDS);
  return `${SHA256_PREFIX}${sha256Hex(token)}`;
};

/**
 * Valor inicial de `refresh_token_hash` en el login, antes de tener el token
 * final (que lleva el session_id). La columna es UNIQUE: un hash sin sal de un
 * token provisorio fijo chocaría si el mismo usuario entra dos veces en el
 * mismo segundo.
 */
export const pendingRefreshTokenHash = () => `pending:${randomUUID()}`;

/** Compara el token con lo guardado, en tiempo constante para `sha256:`. */
export const verifyRefreshTokenHash = async (token: string, stored: string): Promise<boolean> => {
  if (stored.startsWith(SHA256_PREFIX)) {
    const expected = Buffer.from(stored.slice(SHA256_PREFIX.length), 'hex');
    const actual = Buffer.from(sha256Hex(token), 'hex');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
  if (stored.startsWith('$2')) return bcrypt.compare(token, stored);
  return false;
};
