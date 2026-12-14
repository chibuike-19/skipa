// The event stream's response headers, over a real connection: browsers only read it when the CORS
// headers are there (AD §6.11), and inject() does not see what is written to the socket.
import { request as httpRequest, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { registerHttpPolicy } from './http.ts';
import { type RealtimeHub, streamEvents } from './realtime.ts';

const SHOP = 'https://shop.example.test';

describe('streamEvents headers', () => {
  let app: FastifyInstance;
  let port: number;
  const unsubscribe = vi.fn();

  beforeAll(async () => {
    app = Fastify();
    registerHttpPolicy(app, [SHOP]);
    const hub = { subscribe: () => unsubscribe } as unknown as RealtimeHub;
    app.get('/stream', (_request, reply) => {
      streamEvents(reply, hub, ['order:1']);
      return reply;
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    port = (app.server.address() as AddressInfo).port;
  });
  afterAll(() => app.close());

  const open = (headers: Record<string, string>) =>
    new Promise<IncomingMessage>((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port, path: '/stream', headers }, resolve);
      req.on('error', reject);
      req.end();
    });

  it('lets an app origin read the stream, with the security headers', async () => {
    const res = await open({ origin: SHOP });
    expect(res.statusCode).toBe(200);
    expect(res.headers).toMatchObject({
      'access-control-allow-origin': SHOP,
      'access-control-allow-credentials': 'true',
      vary: 'Origin',
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-content-type-options': 'nosniff',
      'strict-transport-security': 'max-age=31536000; includeSubDomains',
    });
    res.destroy();
    await vi.waitFor(() => {
      expect(unsubscribe).toHaveBeenCalled();
    });
  });

  it('gives any other origin no CORS headers', async () => {
    const res = await open({ origin: 'https://evil.example.test' });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    res.destroy();
  });
});
