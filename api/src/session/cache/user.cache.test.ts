import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers';
import { UserCache } from './user.cache';

type User = { id: string; version: number };

/** Reloj manual y loader que cuenta llamadas y se puede demorar o hacer fallar. */
function setup(opts: { ttlMs?: number; refreshAfterMs?: number; maxEntries?: number } = {}) {
  let now = 0;
  const cache = new UserCache<User>({
    ttlMs: opts.ttlMs ?? 30_000,
    refreshAfterMs: opts.refreshAfterMs ?? 5_000,
    maxEntries: opts.maxEntries,
    now: () => now,
  });
  let version = 1;
  let calls = 0;
  let fail = false;
  let gate: Promise<void> | null = null;
  const load = async (id: string): Promise<User> => {
    calls++;
    const v = version;
    if (gate) await gate;
    if (fail) throw new Error('db caída');
    return { id, version: v };
  };
  return {
    cache,
    load,
    advance: (ms: number) => (now += ms),
    bump: () => version++,
    calls: () => calls,
    setFail: (v: boolean) => (fail = v),
    hold: () => {
      let release!: () => void;
      gate = new Promise<void>((r) => (release = r));
      return () => {
        gate = null;
        release();
      };
    },
  };
}

const flush = () => new Promise((r) => setImmediate(r));

test('la primera lectura va a la base y la siguiente sale del cache', async () => {
  const t = setup();
  assert.deepEqual(await t.cache.get('u1', t.load), { id: 'u1', version: 1 });
  t.bump();
  assert.deepEqual(await t.cache.get('u1', t.load), { id: 'u1', version: 1 });
  assert.equal(t.calls(), 1);
});

test('pasado refreshAfterMs devuelve el valor guardado y refresca en segundo plano', async () => {
  const t = setup();
  await t.cache.get('u1', t.load);
  t.bump();
  t.advance(5_000);

  assert.equal((await t.cache.get('u1', t.load)).version, 1);
  await flush();
  assert.equal(t.calls(), 2);
  assert.equal((await t.cache.get('u1', t.load)).version, 2);
  assert.equal(t.calls(), 2);
});

test('pasado ttlMs espera a la base', async () => {
  const t = setup();
  await t.cache.get('u1', t.load);
  t.bump();
  t.advance(30_000);
  assert.equal((await t.cache.get('u1', t.load)).version, 2);
  assert.equal(t.calls(), 2);
});

test('lecturas simultáneas comparten una sola consulta', async () => {
  const t = setup();
  const release = t.hold();
  const all = Promise.all([t.cache.get('u1', t.load), t.cache.get('u1', t.load)]);
  release();
  const [a, b] = await all;
  assert.equal(a, b);
  assert.equal(t.calls(), 1);
});

test('invalidate obliga a releer en el request siguiente', async () => {
  const t = setup();
  await t.cache.get('u1', t.load);
  t.bump();
  t.cache.invalidate('u1');
  assert.equal((await t.cache.get('u1', t.load)).version, 2);
});

test('una lectura que empezó antes de invalidate no vuelve a llenar el cache', async () => {
  const t = setup();
  const release = t.hold();
  const before = t.cache.get('u1', t.load); // lee la versión 1
  t.bump();
  t.cache.invalidate('u1'); // la escritura termina mientras la lectura sigue en vuelo
  release();
  assert.equal((await before).version, 1);

  // El request siguiente no recibe el valor viejo ni se suma a la lectura vieja.
  assert.equal((await t.cache.get('u1', t.load)).version, 2);
  assert.equal(t.calls(), 2);
});

test('clear descarta todo, también las lecturas en vuelo', async () => {
  const t = setup();
  await t.cache.get('u1', t.load);
  const release = t.hold();
  t.advance(5_000);
  await t.cache.get('u1', t.load); // dispara el refresco en segundo plano
  t.bump();
  t.cache.clear();
  release();
  await flush();
  assert.equal((await t.cache.get('u1', t.load)).version, 2);
});

test('un error en la lectura se propaga y no queda guardado', async () => {
  const t = setup();
  t.setFail(true);
  await assert.rejects(t.cache.get('u1', t.load), /db caída/);
  t.setFail(false);
  assert.equal((await t.cache.get('u1', t.load)).version, 1);
  assert.equal(t.calls(), 2);
});

test('si falla el refresco en segundo plano, el request siguiente espera a la base', async () => {
  // P. ej. el usuario se dio de baja en otra instancia y la relectura tira "no encontrado".
  const t = setup();
  await t.cache.get('u1', t.load);
  t.setFail(true);
  t.advance(5_000);
  assert.equal((await t.cache.get('u1', t.load)).version, 1);
  await flush();
  await assert.rejects(t.cache.get('u1', t.load), /db caída/);
  assert.equal(t.cache.size(), 0);
});

test('con más de maxEntries descarta primero las vencidas', async () => {
  const t = setup({ maxEntries: 2 });
  await t.cache.get('u1', t.load);
  t.advance(30_000);
  await t.cache.get('u2', t.load);
  await t.cache.get('u3', t.load); // supera el tope: se va u1, que está vencida
  assert.equal(t.cache.size(), 2);
  const callsBefore = t.calls();
  await t.cache.get('u2', t.load);
  await t.cache.get('u3', t.load);
  assert.equal(t.calls(), callsBefore);
});
