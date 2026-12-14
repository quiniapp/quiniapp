import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers';
import bcrypt from 'bcrypt';
import { AuthController } from './auth.controller';
import { signRefreshToken } from 'api/helper/JWT';
import { hashRefreshToken, verifyRefreshTokenHash } from 'api/helper/refresh-token-hash';
import { userCache } from 'api/src/session/cache/user.cache';
import type { ISession } from 'api/src/session/repository/session.repository';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '33333333-3333-4333-8333-333333333333';
const ORG_ID = '44444444-4444-4444-8444-444444444444';

const is401 = (error: unknown) => (error as { statusCode?: number }).statusCode === 401;

/** Sesiones en memoria con la misma semántica que el UPDATE condicional real. */
class FakeSessions {
  session!: ISession;
  rotations: { version: number; hash: string }[] = [];
  revoked: string[] = [];
  revokedAll = 0;

  // Copia al momento de la llamada, como una lectura real.
  async getById(sessionId: string) {
    const s = this.session;
    return s.session_id === sessionId && s.is_active ? { ...s } : null;
  }

  async rotateRefreshTokenIfCurrent(sessionId: string, currentVersion: number, hash: string) {
    await new Promise((resolve) => setImmediate(resolve));
    const s = this.session;
    if (s.session_id !== sessionId || !s.is_active || s.refresh_token_version !== currentVersion) {
      return false;
    }
    s.refresh_token_version = currentVersion + 1;
    s.refresh_token_hash = hash;
    this.rotations.push({ version: currentVersion + 1, hash });
    return true;
  }

  async revoke(_sessionId: string, reason: string) {
    this.revoked.push(reason);
    this.session.is_active = false;
  }

  async revokeAllUserSessions() {
    this.revokedAll += 1;
    this.session.is_active = false;
  }
}

const baseUser = {
  user_id: USER_ID,
  username: 'cajero',
  name: 'Caja',
  user_type: 'CASHIER',
  organization_id: ORG_ID,
  disabled: false,
};

let sessions: FakeSessions;
let currentUser: typeof baseUser;
let audits: { event_type: string }[];
let controller: AuthController;

const makeSession = (overrides: Partial<ISession> = {}): ISession => ({
  session_id: SESSION_ID,
  user_id: USER_ID,
  organization_id: ORG_ID,
  refresh_token_hash: '',
  refresh_token_version: 1,
  ip_address: null,
  user_agent: null,
  device_fingerprint: null,
  created_at: new Date(Date.now() - 60_000),
  last_activity_at: new Date(),
  expires_at: new Date(Date.now() + 60 * 60_000),
  is_active: true,
  revoked_at: null,
  revoked_reason: null,
  ...overrides,
});

beforeEach(() => {
  userCache.clear();
  sessions = new FakeSessions();
  currentUser = { ...baseUser };
  audits = [];
  controller = new AuthController();
  Object.assign(controller as unknown as Record<string, unknown>, {
    sessionRepository: sessions,
    repository: { getSessionUser: async () => currentUser },
    auditRepository: { log: async (entry: { event_type: string }) => void audits.push(entry) },
  });
});

const tokenFor = (version: number, userId = USER_ID) =>
  signRefreshToken(userId, SESSION_ID, version);

test('refresh con hash sha256: devuelve el usuario y rota en un solo UPDATE condicional', async () => {
  const token = tokenFor(1);
  sessions.session = makeSession({ refresh_token_hash: await hashRefreshToken(token, 'sha256') });

  const result = await controller.refreshToken(token);

  assert.equal(result.user.user_id, USER_ID);
  assert.equal(result.organization_id, ORG_ID);
  assert.equal(sessions.rotations.length, 1);
  assert.equal(sessions.rotations[0].version, 2);
  assert.match(sessions.rotations[0].hash, /^sha256:/);
  assert.equal(
    await verifyRefreshTokenHash(result.refresh_token, sessions.rotations[0].hash),
    true
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(audits.some((a) => a.event_type === 'refresh_token_used'));
});

test('sesión vieja con bcrypt: verifica una vez y la rotación la pasa a sha256', async () => {
  const token = tokenFor(1);
  sessions.session = makeSession({ refresh_token_hash: await bcrypt.hash(token, 4) });

  await controller.refreshToken(token);

  assert.match(sessions.session.refresh_token_hash, /^sha256:/);
});

test('dos refresh con el mismo token a la vez: gana uno, el otro 401 sin revocar nada', async () => {
  const token = tokenFor(1);
  sessions.session = makeSession({ refresh_token_hash: await hashRefreshToken(token, 'sha256') });

  const results = await Promise.allSettled([
    controller.refreshToken(token),
    controller.refreshToken(token),
  ]);

  const ok = results.filter((r) => r.status === 'fulfilled');
  const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  assert.equal(ok.length, 1);
  assert.equal(failed.length, 1);
  assert.ok(is401(failed[0].reason));
  assert.equal(sessions.rotations.length, 1);
  assert.equal(sessions.revokedAll, 0);
  assert.equal(sessions.session.is_active, true);
});

test('token con versión vieja: 401 sin rotar ni revocar', async () => {
  const current = tokenFor(2);
  sessions.session = makeSession({
    refresh_token_version: 2,
    refresh_token_hash: await hashRefreshToken(current, 'sha256'),
  });

  await assert.rejects(controller.refreshToken(tokenFor(1)), is401);
  assert.equal(sessions.rotations.length, 0);
  assert.equal(sessions.revokedAll, 0);
});

test('hash que no coincide con la misma versión: reuso, se revocan todas las sesiones', async () => {
  sessions.session = makeSession({
    refresh_token_hash: await hashRefreshToken('otro-token', 'sha256'),
  });

  await assert.rejects(controller.refreshToken(tokenFor(1)), is401);
  assert.equal(sessions.revokedAll, 1);
  assert.equal(sessions.rotations.length, 0);
});

test('placeholder del login (pending:) nunca vale como token', async () => {
  sessions.session = makeSession({ refresh_token_hash: 'pending:abc' });

  await assert.rejects(controller.refreshToken(tokenFor(1)), is401);
  assert.equal(sessions.rotations.length, 0);
});

test('usuario bloqueado: se revoca la sesión y 401', async () => {
  const token = tokenFor(1);
  sessions.session = makeSession({ refresh_token_hash: await hashRefreshToken(token, 'sha256') });
  currentUser = { ...baseUser, disabled: true };

  await assert.rejects(controller.refreshToken(token), is401);
  assert.deepEqual(sessions.revoked, ['user_blocked']);
  assert.equal(sessions.rotations.length, 0);
});

test('JWT de otro usuario para esta sesión: 401 sin rotar', async () => {
  const token = tokenFor(1, OTHER_USER_ID);
  sessions.session = makeSession({ refresh_token_hash: await hashRefreshToken(token, 'sha256') });

  await assert.rejects(controller.refreshToken(token), is401);
  assert.equal(sessions.rotations.length, 0);
});

test('sesión vencida: se revoca y 401', async () => {
  const token = tokenFor(1);
  sessions.session = makeSession({
    refresh_token_hash: await hashRefreshToken(token, 'sha256'),
    expires_at: new Date(Date.now() - 1000),
  });

  await assert.rejects(controller.refreshToken(token), is401);
  assert.deepEqual(sessions.revoked, ['expired']);
});
