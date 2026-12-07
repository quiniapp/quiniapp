import { test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import {
  hashRefreshToken,
  pendingRefreshTokenHash,
  verifyRefreshTokenHash,
} from './refresh-token-hash';

const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzZXNzaW9uX2lkIjoiYWJjIiwidG9rZW5fdmVyc2lvbiI6Mn0.firma';

test('sha256: formato con prefijo y 64 hex, determinístico', async () => {
  const hash = await hashRefreshToken(TOKEN, 'sha256');
  assert.match(hash, /^sha256:[0-9a-f]{64}$/);
  assert.equal(hash, await hashRefreshToken(TOKEN, 'sha256'));
});

test('sha256: el mismo token verifica, otro no', async () => {
  const hash = await hashRefreshToken(TOKEN, 'sha256');
  assert.equal(await verifyRefreshTokenHash(TOKEN, hash), true);
  assert.equal(await verifyRefreshTokenHash(`${TOKEN}x`, hash), false);
});

test('sha256: un hash truncado o con otro largo no verifica (sin lanzar)', async () => {
  const hash = await hashRefreshToken(TOKEN, 'sha256');
  assert.equal(await verifyRefreshTokenHash(TOKEN, hash.slice(0, -2)), false);
  assert.equal(await verifyRefreshTokenHash(TOKEN, 'sha256:'), false);
});

test('bcrypt guardado (sesiones de antes): verifica con bcrypt', async () => {
  const legacy = await bcrypt.hash(TOKEN, 4);
  assert.equal(await verifyRefreshTokenHash(TOKEN, legacy), true);
  assert.equal(await verifyRefreshTokenHash(`x${TOKEN}`, legacy), false);
});

test('bcrypt solo mira los primeros 72 bytes; sha256 mira el token entero', async () => {
  // Por esto el hash bcrypt del refresh (un JWT de más de 72 bytes) casi no
  // distinguía tokens: dos refresh del mismo usuario comparten el comienzo.
  const legacy = await bcrypt.hash(TOKEN, 4);
  assert.equal(await verifyRefreshTokenHash(`${TOKEN}x`, legacy), true);
  const current = await hashRefreshToken(TOKEN, 'sha256');
  assert.equal(await verifyRefreshTokenHash(`${TOKEN}x`, current), false);
});

test('modo bcrypt: escribe un hash bcrypt que verifica', async () => {
  const hash = await hashRefreshToken(TOKEN, 'bcrypt');
  assert.match(hash, /^\$2[aby]\$/);
  assert.equal(await verifyRefreshTokenHash(TOKEN, hash), true);
});

test('placeholder de login: único y nunca verifica', async () => {
  const a = pendingRefreshTokenHash();
  const b = pendingRefreshTokenHash();
  assert.notEqual(a, b);
  assert.match(a, /^pending:/);
  assert.equal(await verifyRefreshTokenHash(TOKEN, a), false);
});

test('formato desconocido o vacío: no verifica', async () => {
  assert.equal(await verifyRefreshTokenHash(TOKEN, ''), false);
  assert.equal(await verifyRefreshTokenHash(TOKEN, 'md5:abc'), false);
});
