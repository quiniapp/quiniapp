import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import type { AddressInfo } from 'node:net';
import express, { type Request } from 'express';
import cookieParser from 'cookie-parser';
import slowDown from 'express-slow-down';
import { signAccessToken, signRefreshToken } from 'api/helper/JWT';
import { signPollaAccessToken, signPollaRefreshToken } from '../polla/helper/polla-jwt';
import { rateLimitKey } from './rate-limit-key';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const SESSION = '33333333-3333-4333-8333-333333333333';
const ORG = '44444444-4444-4444-8444-444444444444';

const qaAccess = (userId: string) => signAccessToken(userId, 'cajero', 'CASHIER', SESSION, ORG);
const pollaAccess = (userId: string) =>
  signPollaAccessToken(userId, 'pasador', 'CASHIER', SESSION, ORG);

const fakeReq = (url: string, cookies: Record<string, string> = {}, ip = '190.1.2.3') =>
  ({ originalUrl: url, cookies, ip }) as unknown as Request;

test('QuiniApp: con access token válido, la clave es el usuario', () => {
  const req = fakeReq('/api/private/ticket', { access_token: qaAccess(USER_A) });
  assert.equal(rateLimitKey(req), `qa:${USER_A}`);
});

test('QuiniApp: sin access, usa el refresh token válido (refresh y validate)', () => {
  const req = fakeReq('/api/auth/refresh', { refresh_token: signRefreshToken(USER_A, SESSION, 1) });
  assert.equal(rateLimitKey(req), `qa:${USER_A}`);
});

test('dos usuarios detrás de la misma IP tienen claves distintas', () => {
  const a = rateLimitKey(fakeReq('/api/private/bet', { access_token: qaAccess(USER_A) }));
  const b = rateLimitKey(fakeReq('/api/private/bet', { access_token: qaAccess(USER_B) }));
  assert.notEqual(a, b);
});

test('token inventado o vencido: cae a la IP', () => {
  const forged = qaAccess(USER_A).slice(0, -4) + 'AAAA';
  assert.equal(rateLimitKey(fakeReq('/api/private/bet', { access_token: forged })), 'ip:190.1.2.3');
  assert.equal(
    rateLimitKey(fakeReq('/api/private/bet', { access_token: 'basura' })),
    'ip:190.1.2.3'
  );
});

test('sin cookies: la IP; IPv6 agrupado por /56', () => {
  assert.equal(rateLimitKey(fakeReq('/api/private/bet')), 'ip:190.1.2.3');
  const v6 = rateLimitKey(fakeReq('/api/private/bet', {}, '2800:810:4a1:1234:5678:9abc:def0:1'));
  assert.equal(v6, 'ip:2800:810:4a1:1200::/56');
});

test('Polla: access o refresh de Polla; el token de QuiniApp no cuenta en rutas de Polla', () => {
  assert.equal(
    rateLimitKey(fakeReq('/api/polla/private/bet', { polla_access_token: pollaAccess(USER_A) })),
    `polla:${USER_A}`
  );
  assert.equal(
    rateLimitKey(
      fakeReq('/api/polla/auth/refresh', {
        polla_refresh_token: signPollaRefreshToken(USER_B, SESSION, 1),
      })
    ),
    `polla:${USER_B}`
  );
  assert.equal(
    rateLimitKey(fakeReq('/api/polla/private/bet', { access_token: qaAccess(USER_A) })),
    'ip:190.1.2.3'
  );
});

test('con express-slow-down: un usuario que se pasa no frena a otro de la misma IP', async () => {
  const app = express();
  app.use(cookieParser());
  app.use(
    slowDown({ windowMs: 10_000, delayAfter: 2, delayMs: () => 400, keyGenerator: rateLimitKey })
  );
  app.get('/api/private/x', (_req, res) => {
    res.json({ ok: true });
  });
  const server = app.listen(0);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const timed = async (cookie?: string) => {
    const t0 = performance.now();
    const res = await fetch(`http://127.0.0.1:${port}/api/private/x`, {
      headers: cookie ? { cookie } : {},
    });
    assert.equal(res.status, 200);
    return performance.now() - t0;
  };
  try {
    const a = `access_token=${qaAccess(USER_A)}`;
    const b = `access_token=${qaAccess(USER_B)}`;
    await timed(a);
    await timed(a);
    assert.ok((await timed(a)) >= 350, 'el tercer pedido de A se demora');
    assert.ok((await timed(b)) < 300, 'B, misma IP, no se demora');
  } finally {
    server.close();
  }
});
