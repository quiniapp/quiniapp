import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { compressResponses } from './compression.middleware';

async function serve(app: express.Express) {
  const server = app.listen(0);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() };
}

function makeApp() {
  const app = express();
  app.use(compressResponses);
  app.get('/big', (_req, res) => {
    res.json({ rows: Array.from({ length: 200 }, (_, i) => ({ id: i, name: `fila ${i}` })) });
  });
  app.get('/small', (_req, res) => {
    res.json({ ok: true });
  });
  app.get('/stream', (_req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.write(`data: ${'x'.repeat(4096)}\n\n`);
    res.end();
  });
  return app;
}

test('comprime un JSON grande con gzip', async () => {
  const { url, close } = await serve(makeApp());
  try {
    const res = await fetch(`${url}/big`, { headers: { 'accept-encoding': 'gzip' } });
    assert.equal(res.headers.get('content-encoding'), 'gzip');
    const body = (await res.json()) as { rows: unknown[] };
    assert.equal(body.rows.length, 200);
  } finally {
    close();
  }
});

test('usa brotli si el cliente lo acepta', async () => {
  const { url, close } = await serve(makeApp());
  try {
    const res = await fetch(`${url}/big`, { headers: { 'accept-encoding': 'gzip, deflate, br' } });
    assert.equal(res.headers.get('content-encoding'), 'br');
    await res.arrayBuffer();
  } finally {
    close();
  }
});

test('no comprime respuestas chicas', async () => {
  const { url, close } = await serve(makeApp());
  try {
    const res = await fetch(`${url}/small`, { headers: { 'accept-encoding': 'gzip' } });
    assert.equal(res.headers.get('content-encoding'), null);
    await res.arrayBuffer();
  } finally {
    close();
  }
});

test('no comprime server-sent events', async () => {
  const { url, close } = await serve(makeApp());
  try {
    const res = await fetch(`${url}/stream`, { headers: { 'accept-encoding': 'gzip' } });
    assert.equal(res.headers.get('content-encoding'), null);
    assert.match(await res.text(), /^data: x+/);
  } finally {
    close();
  }
});
