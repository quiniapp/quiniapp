import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { formatServerTiming, serverTiming, timed } from './server-timing.middleware';

test('formatServerTiming: etapas en orden y total al final, con un decimal', () => {
  assert.equal(formatServerTiming([['auth', 12.345]], 80), 'auth;dur=12.3, total;dur=80.0');
  assert.equal(formatServerTiming([], 5.04), 'total;dur=5.0');
});

/**
 * Levanta un servidor HTTP real con la cadena de middlewares (sin Express:
 * solo usan `res.locals`, `setHeader` y `writeHead`) y devuelve la cabecera.
 */
async function serverTimingOf(
  chain: RequestHandler[],
  // eslint-disable-next-line no-unused-vars
  respond: (res: ServerResponse) => void
) {
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const r = Object.assign(res, { locals: {} }) as unknown as Response;
    const run = (i: number): void => {
      if (i === chain.length) return respond(res);
      void chain[i](req as Request, r, ((err?: unknown) => {
        if (err) {
          res.statusCode = 500;
          res.end();
          return;
        }
        run(i + 1);
      }) as NextFunction);
    };
    run(0);
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/`);
    await response.text();
    return { header: response.headers.get('server-timing'), status: response.status };
  } finally {
    server.close();
  }
}

test('serverTiming: agrega total aunque la respuesta no llame a writeHead', async () => {
  const { header } = await serverTimingOf([serverTiming], (res) => res.end('ok'));
  assert.match(header ?? '', /^total;dur=\d+\.\d$/);
});

test('serverTiming: respeta las cabeceras pasadas a writeHead', async () => {
  let contentType: string | null = null;
  const { header } = await serverTimingOf([serverTiming], (res) => {
    res.writeHead(201, { 'Content-Type': 'application/json' });
    contentType = String(res.getHeader('content-type'));
    res.end('{}');
  });
  assert.match(header ?? '', /^total;dur=/);
  assert.equal(contentType, 'application/json');
});

test('timed: mide un middleware async y lo pone antes del total', async () => {
  const slowAuth: RequestHandler = (_req, _res, next) => {
    setTimeout(() => next(), 20);
  };
  const { header } = await serverTimingOf([serverTiming, timed('auth', slowAuth)], (res) =>
    res.end('ok')
  );
  const match = /^auth;dur=(\d+\.\d), total;dur=(\d+\.\d)$/.exec(header ?? '');
  assert.ok(match, `cabecera inesperada: ${header}`);
  assert.ok(Number(match[1]) >= 15);
  assert.ok(Number(match[2]) >= Number(match[1]));
});

test('timed: si el middleware falla, también registra y pasa el error', async () => {
  const failingAuth: RequestHandler = (_req, _res, next) => next(new Error('401'));
  const { header, status } = await serverTimingOf(
    [serverTiming, timed('auth', failingAuth)],
    (res) => res.end('ok')
  );
  assert.equal(status, 500);
  assert.match(header ?? '', /^auth;dur=\d+\.\d, total;dur=/);
});
