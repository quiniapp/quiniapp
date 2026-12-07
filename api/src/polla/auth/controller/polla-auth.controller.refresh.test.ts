import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers';
import { PollaAuthController } from './polla-auth.controller';
import { signPollaRefreshToken } from '../../helper/polla-jwt';
import type { IPollaSessionRow } from '../repository/polla-auth.repository';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '33333333-3333-4333-8333-333333333333';
const ORG_ID = '44444444-4444-4444-8444-444444444444';

const is401 = (error: unknown) => (error as { statusCode?: number }).statusCode === 401;

const sessionUser = {
  polla_user_id: USER_ID,
  name: 'Jugador',
  last_name: null,
  username: 'jugador',
  number: 1,
  user_type: 'PLAYER',
  polla_organization_id: ORG_ID,
  polla_group_id: null,
  parent_polla_user_id: null,
  password_reset_required: false,
  theme: 'dark',
};

/** Repositorio en memoria con la semántica del UPDATE condicional real. */
class FakeRepo {
  session!: IPollaSessionRow;
  rotations = 0;
  revoked = 0;

  async getSessionById(sessionId: string) {
    return this.session.polla_session_id === sessionId ? { ...this.session } : null;
  }

  async getSessionUserById(pollaUserId: string) {
    return pollaUserId === USER_ID ? sessionUser : null;
  }

  async rotateSession(sessionId: string, currentVersion: number) {
    await new Promise((resolve) => setImmediate(resolve));
    const s = this.session;
    if (s.polla_session_id !== sessionId || !s.is_active || s.token_version !== currentVersion) {
      return false;
    }
    s.token_version = currentVersion + 1;
    this.rotations += 1;
    return true;
  }

  async revokeSession() {
    this.revoked += 1;
    this.session.is_active = false;
  }
}

let repo: FakeRepo;
let controller: PollaAuthController;

const makeSession = (overrides: Partial<IPollaSessionRow> = {}): IPollaSessionRow => ({
  polla_session_id: SESSION_ID,
  polla_user_id: USER_ID,
  polla_organization_id: ORG_ID,
  token_version: 1,
  is_active: true,
  expires_at: new Date(Date.now() + 60 * 60_000).toISOString(),
  last_activity_at: new Date().toISOString(),
  created_at: new Date().toISOString(),
  ...overrides,
});

beforeEach(() => {
  repo = new FakeRepo();
  controller = new PollaAuthController();
  Object.assign(controller as unknown as Record<string, unknown>, { repository: repo });
});

test('refresh: devuelve el usuario y rota en un solo UPDATE condicional', async () => {
  repo.session = makeSession();

  const result = await controller.refresh(signPollaRefreshToken(USER_ID, SESSION_ID, 1));

  assert.equal(result.user.polla_user_id, USER_ID);
  assert.equal(repo.rotations, 1);
  assert.equal(repo.session.token_version, 2);
});

test('dos refresh con el mismo token a la vez: gana uno, el otro 401 sin revocar', async () => {
  repo.session = makeSession();
  const token = signPollaRefreshToken(USER_ID, SESSION_ID, 1);

  const results = await Promise.allSettled([controller.refresh(token), controller.refresh(token)]);

  const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(failed.length, 1);
  assert.ok(is401(failed[0].reason));
  assert.equal(repo.rotations, 1);
  assert.equal(repo.revoked, 0);
  assert.equal(repo.session.is_active, true);
});

test('token de una versión anterior (leído después de rotar): reuso, se revoca la sesión', async () => {
  repo.session = makeSession({ token_version: 2 });

  await assert.rejects(controller.refresh(signPollaRefreshToken(USER_ID, SESSION_ID, 1)), is401);
  assert.equal(repo.revoked, 1);
  assert.equal(repo.rotations, 0);
});

test('JWT de otro usuario para esta sesión: 401 sin rotar', async () => {
  repo.session = makeSession();

  await assert.rejects(
    controller.refresh(signPollaRefreshToken(OTHER_USER_ID, SESSION_ID, 1)),
    is401
  );
  assert.equal(repo.rotations, 0);
});

test('sesión vencida: se revoca y 401', async () => {
  repo.session = makeSession({ expires_at: new Date(Date.now() - 1000).toISOString() });

  await assert.rejects(controller.refresh(signPollaRefreshToken(USER_ID, SESSION_ID, 1)), is401);
  assert.equal(repo.revoked, 1);
});
