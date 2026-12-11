import { readFileSync } from 'node:fs';

import { resetState, setScenario } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { generate, TARGET } from '../scripts/gen.ts';
import { createApiClient, unwrap } from './client.ts';
import { ApiError, errorFromResponse, shortRef } from './errors.ts';
import { idempotencyHeader, idempotentAction } from './idempotency.ts';
import {
  POLL_INTERVAL_MS,
  RECONNECT_MAX_MS,
  RECONNECT_MIN_MS,
  subscribeRealtime,
  type RealtimeEvent,
} from './realtime.ts';

const API = 'http://localhost:4000';
const server = createMockServer();
const seen: Request[] = [];
server.events.on('request:start', ({ request }) => {
  seen.push(request.clone());
});

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterAll(() => {
  server.close();
});
beforeEach(() => {
  resetState();
  setScenario('default');
  seen.length = 0;
});
afterEach(() => vi.useRealTimers());

const api = createApiClient({ baseUrl: API, app: 'shopper', version: '1.2.3' });
const PRODUCT = '0193a1f2-3333-7000-8000-000000000001';
const SESSION = '0193a1f2-1111-7000-8000-000000000001';

describe('generated types', () => {
  it('src/generated/schema.ts matches the contract (run pnpm api-client:gen)', async () => {
    expect(readFileSync(TARGET, 'utf8')).toBe(await generate());
  }, 30_000);
});

describe('client', () => {
  it('labels every request with the app and a request ID, and sends cookies', async () => {
    // Capture the Request the client hands to fetch (MSW's copy does not keep `credentials`).
    const sent: Request[] = [];
    const client = createApiClient({
      baseUrl: API,
      app: 'shopper',
      version: '1.2.3',
      fetch: (request) => {
        sent.push(request);
        return globalThis.fetch(request);
      },
    });
    const session = await unwrap(
      client.POST('/v1/check-ins', { body: { qrCode: 'QR-ADU-LKI-01' } }),
    );
    expect(session.branch.storeName).toBe('Adunni Mart');
    const request = sent[0];
    expect(request?.headers.get('X-Skipa-Client')).toBe('shopper/1.2.3');
    expect(request?.headers.get('X-Request-Id')).toMatch(/^[0-9a-f-]{36}$/);
    expect(request?.credentials).toBe('include');
  });

  it('turns the contract error envelope into an ApiError with code, message and reference', async () => {
    setScenario('server-error');
    const error = await unwrap(
      api.POST('/v1/check-ins', { body: { qrCode: 'QR-ADU-LKI-01' } }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      kind: 'api',
      status: 500,
      code: 'SYS-500',
      userMessage: 'Something went wrong on our side.',
    });
    expect((error as ApiError).requestId).toMatch(/^[0-9a-f]{4}-[0-9a-f]{4}$/);
  });

  it('keeps the server’s rendered message for known codes', async () => {
    setScenario('price-changed');
    const error = await unwrap(
      api.POST('/v1/orders', {
        params: { header: idempotencyHeader(crypto.randomUUID()) },
        // The phone still expects the old price (₦400); the mock raised it by ₦250.
        body: {
          sessionId: SESSION,
          items: [{ productId: PRODUCT, quantity: 1, expectedUnitPriceKobo: 40_000 }],
          channel: 'card',
        },
      }),
    ).catch((e: unknown) => e as ApiError);
    expect(error).toMatchObject({
      code: 'CART-006',
      userMessage: 'Some prices changed. Check your cart before paying.',
    });
  });

  it('reports a network failure as kind "network" with no code', async () => {
    setScenario('offline');
    const error = await unwrap(api.GET('/v1/me')).catch((e: unknown) => e as ApiError);
    expect(error).toMatchObject({ kind: 'network', status: null, code: null, requestId: null });
  });

  it('maps unknown codes (e.g. MOCK-501) to SYS-500 but keeps the raw code', async () => {
    const error = await unwrap(api.GET('/v1/auth/sessions')).catch((e: unknown) => e as ApiError);
    expect(error).toMatchObject({ status: 501, code: 'SYS-500', rawCode: 'MOCK-501' });
  });

  it('calls onError with the failing request, for breadcrumbs', async () => {
    const onError = vi.fn();
    const client = createApiClient({ baseUrl: API, app: 'store', version: '0.0.0', onError });
    await unwrap(client.GET('/v1/auth/session')).catch(() => undefined);
    expect(onError).toHaveBeenCalledOnce();
    const [error, info] = onError.mock.calls[0] as [
      ApiError,
      { method: string; path: string; requestId: string },
    ];
    expect(error.code).toBe('AUTH-001');
    expect(info).toMatchObject({ method: 'GET', path: '/v1/auth/session' });
    expect(shortRef(info.requestId)).toMatch(/^[0-9a-f]{4}-[0-9a-f]{4}$/);
  });

  it('does not report 304 Not Modified as a failure (catalogue sinceVersion)', async () => {
    const onError = vi.fn();
    const client = createApiClient({ baseUrl: API, app: 'shopper', version: '0.0.0', onError });
    const { response } = await client.GET('/v1/branches/{branchId}/catalogue', {
      params: {
        path: { branchId: '0193a1f2-0000-7000-8000-0000000000a1' },
        query: { sinceVersion: 4821 },
      },
    });
    expect(response.status).toBe(304);
    expect(onError).not.toHaveBeenCalled();
  });

  it('errorFromResponse falls back to the X-Request-Id header for the reference', () => {
    const res = new Response('oops', {
      status: 502,
      headers: { 'X-Request-Id': '0193a1f2-aaaa-7000-8000-0000091c044ad' },
    });
    expect(errorFromResponse(res, undefined)).toMatchObject({
      code: 'SYS-500',
      rawCode: null,
      requestId: '91c0-44ad',
    });
  });

  it('errorFromResponse keeps the envelope’s details and reads string fields from them', () => {
    const body = {
      error: {
        code: 'SYS-400',
        message: 'email taken',
        userMessage: 'Something in that request wasn’t right.',
        requestId: 'ab12-cd34',
        details: { field: 'email', reason: 'already_invited', count: 2 },
      },
    };
    const error = errorFromResponse(new Response(null, { status: 400 }), body);
    expect(error.detail('field')).toBe('email');
    expect(error.detail('reason')).toBe('already_invited');
    expect(error.detail('count')).toBeNull();
    expect(errorFromResponse(new Response(null, { status: 400 }), undefined).details).toEqual({});
  });
});

describe('idempotency (PY-01; brief F3 AC: a double tap sends one request with one key)', () => {
  const createOrder = (key: string) =>
    unwrap(
      api.POST('/v1/orders', {
        params: { header: idempotencyHeader(key) },
        body: { sessionId: SESSION, items: [{ productId: PRODUCT, quantity: 2 }], channel: 'card' },
      }),
    );

  it('a double tap sends one request with one key', async () => {
    const action = idempotentAction(createOrder);
    const [a, b] = await Promise.all([action.run(), action.run()]);
    expect(a.id).toBe(b.id);
    const posts = seen.filter((r) => r.method === 'POST' && r.url.endsWith('/v1/orders'));
    expect(posts).toHaveLength(1);
    expect(posts[0]?.headers.get('Idempotency-Key')).toBe(action.key);
  });

  it('a retry after a failure reuses the key; reset() starts a new action', async () => {
    const keys: string[] = [];
    let fail = true;
    const action = idempotentAction(async (key) => {
      keys.push(key);
      if (fail) throw new Error('timeout');
      return createOrder(key);
    });
    await expect(action.run()).rejects.toThrow('timeout');
    fail = false;
    await action.run();
    expect(keys[0]).toBe(keys[1]);
    action.reset();
    await action.run();
    expect(keys[2]).not.toBe(keys[0]);
  });
});

describe('realtime', () => {
  it('delivers order.updated and receipt.issued from the stream', async () => {
    const order = await unwrap(
      api.POST('/v1/orders', {
        params: { header: idempotencyHeader(crypto.randomUUID()) },
        body: { sessionId: SESSION, items: [{ productId: PRODUCT, quantity: 1 }], channel: 'card' },
      }),
    );
    const events: RealtimeEvent[] = [];
    const got = new Promise<void>((resolve) => {
      const sub = subscribeRealtime({
        baseUrl: API,
        channels: [`order:${order.id}`],
        // As a guest's phone: without a ticket the stream would be refused.
        ticket: async () =>
          (
            await unwrap(
              api.POST('/v1/stream/tickets', { headers: { 'X-Skipa-Device': 'mock.device' } }),
            )
          ).ticket,
        onEvent: (e) => {
          events.push(e);
          if (e.type === 'receipt.issued') {
            sub.close();
            resolve();
          }
        },
      });
    });
    await new Promise((r) => setTimeout(r, 50)); // let the stream open
    vi.useFakeTimers({ toFake: ['Date'] });
    await unwrap(
      api.POST('/v1/orders/{orderId}/payment-attempts', {
        params: { path: { orderId: order.id }, header: idempotencyHeader(crypto.randomUUID()) },
        body: { channel: 'card' },
      }),
    );
    vi.setSystemTime(Date.now() + 4_000);
    await unwrap(
      api.POST('/v1/orders/{orderId}/verify', { params: { path: { orderId: order.id } } }),
    );
    await got;
    expect(events.map((e) => e.type)).toEqual(['order.updated', 'receipt.issued']);
    expect(events[1]?.data).toMatchObject({ orderId: order.id });
  });

  it('streams from the page’s own origin when no API address is set (mocks with no .env)', () => {
    const opened: string[] = [];
    class Recorder {
      constructor(url: string) {
        opened.push(url);
      }
      addEventListener() {
        return undefined;
      }
      close() {
        return undefined;
      }
    }
    vi.stubGlobal('location', { origin: 'https://admin.skipa.example' });
    for (const baseUrl of [undefined, '']) {
      const sub = subscribeRealtime({
        baseUrl,
        channels: ['platform'],
        onEvent: vi.fn(),
        EventSourceImpl: Recorder as unknown as typeof EventSource,
      });
      sub.close();
    }
    vi.unstubAllGlobals();
    expect(opened).toEqual([
      'https://admin.skipa.example/v1/stream?channels=platform',
      'https://admin.skipa.example/v1/stream?channels=platform',
    ]);
  });

  it('falls back to polling every 3 s without EventSource, and stops on close', () => {
    vi.useFakeTimers();
    const poll = vi.fn();
    const sub = subscribeRealtime({
      baseUrl: API,
      channels: ['order:x'],
      onEvent: vi.fn(),
      poll,
      EventSourceImpl: undefined,
    });
    expect(sub.mode).toBe('polling');
    vi.advanceTimersByTime(POLL_INTERVAL_MS * 3);
    expect(poll).toHaveBeenCalledTimes(3);
    sub.close();
    vi.advanceTimersByTime(POLL_INTERVAL_MS * 3);
    expect(poll).toHaveBeenCalledTimes(3);
  });

  it('polls until the stream opens, and again if it drops', () => {
    vi.useFakeTimers();
    const listeners = new Map<string, () => void>();
    class FakeSource {
      readonly url: string;
      constructor(url: string) {
        this.url = url;
      }
      addEventListener(type: string, fn: () => void) {
        listeners.set(type, fn);
      }
      close() {}
    }
    const poll = vi.fn();
    const sub = subscribeRealtime({
      baseUrl: API,
      channels: ['order:x'],
      onEvent: vi.fn(),
      poll,
      EventSourceImpl: FakeSource as unknown as typeof EventSource,
    });
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    expect(poll).toHaveBeenCalledTimes(1);
    listeners.get('open')?.();
    expect(sub.mode).toBe('open');
    vi.advanceTimersByTime(POLL_INTERVAL_MS * 2);
    expect(poll).toHaveBeenCalledTimes(1);
    listeners.get('error')?.();
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    expect(poll).toHaveBeenCalledTimes(2);
    sub.close();
  });
});

describe('realtime for guests: a ticket for every connection', () => {
  class FakeSource {
    static all: FakeSource[] = [];
    readonly url: URL;
    closed = false;
    readonly listeners = new Map<string, (e: unknown) => void>();
    constructor(url: string) {
      this.url = new URL(url);
      FakeSource.all.push(this);
    }
    addEventListener(type: string, fn: (e: unknown) => void) {
      this.listeners.set(type, fn);
    }
    emit(type: string, event: unknown = {}) {
      this.listeners.get(type)?.(event);
    }
    close() {
      this.closed = true;
    }
  }
  const source = (n: number): FakeSource => {
    const s = FakeSource.all.at(n);
    if (s === undefined) throw new Error(`no connection ${String(n)}`);
    return s;
  };
  const Impl = FakeSource as unknown as typeof EventSource;
  const settle = () => vi.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    FakeSource.all = [];
    vi.useFakeTimers();
  });

  it('reconnects with a new ticket, from the last event it had', async () => {
    let n = 0;
    const onEvent = vi.fn();
    const onOpen = vi.fn();
    const sub = subscribeRealtime({
      baseUrl: API,
      channels: ['order:x'],
      onEvent,
      onOpen,
      ticket: () => Promise.resolve(`t${String(++n)}`),
      EventSourceImpl: Impl,
    });
    expect(FakeSource.all).toHaveLength(0); // not before the ticket
    await settle();
    expect(source(0).url.searchParams.get('ticket')).toBe('t1');
    expect(source(0).url.searchParams.has('lastEventId')).toBe(false);
    source(0).emit('open');
    expect(sub.mode).toBe('open');
    source(0).emit('order.updated', {
      data: JSON.stringify({ id: 'e7', type: 'order.updated', at: 'now', data: {} }),
    });
    expect(onEvent).toHaveBeenCalledTimes(1);

    source(0).emit('error');
    expect(source(0).closed).toBe(true); // or the browser would retry the expired address
    expect(sub.mode).toBe('polling');
    await vi.advanceTimersByTimeAsync(RECONNECT_MIN_MS);
    expect(FakeSource.all).toHaveLength(2);
    expect(source(1).url.searchParams.get('ticket')).toBe('t2');
    expect(source(1).url.searchParams.get('lastEventId')).toBe('e7');
    source(1).emit('open');
    expect(onOpen).toHaveBeenCalledTimes(2); // catches up on what it missed, each time
    sub.close();
  });

  it('waits longer after each failure, up to a minute, and polls meanwhile', async () => {
    const ticket = vi.fn(() => Promise.reject(new Error('no signal')));
    const poll = vi.fn();
    const sub = subscribeRealtime({
      baseUrl: API,
      channels: ['order:x'],
      onEvent: vi.fn(),
      poll,
      ticket,
      EventSourceImpl: Impl,
    });
    await settle();
    expect(ticket).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(RECONNECT_MIN_MS);
    expect(ticket).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(RECONNECT_MIN_MS);
    expect(ticket).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    const before = ticket.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5 * RECONNECT_MAX_MS);
    expect(ticket.mock.calls.length - before).toBe(5);
    expect(poll.mock.calls.length).toBeGreaterThan(100);
    expect(FakeSource.all).toHaveLength(0);
    sub.close();
    const total = ticket.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5 * RECONNECT_MAX_MS);
    expect(ticket).toHaveBeenCalledTimes(total);
  });

  it('opens nothing when the screen closes while the ticket is on its way', async () => {
    const sub = subscribeRealtime({
      baseUrl: API,
      channels: [],
      onEvent: vi.fn(),
      ticket: () => Promise.resolve('late'),
      EventSourceImpl: Impl,
    });
    sub.close();
    await settle();
    expect(FakeSource.all).toHaveLength(0);
  });

  it('leaves out the ticket without a device, and the channels for the caller’s own', async () => {
    const sub = subscribeRealtime({
      baseUrl: API,
      channels: [],
      onEvent: vi.fn(),
      ticket: () => Promise.resolve(null),
      EventSourceImpl: Impl,
    });
    await settle();
    expect(source(0).url.search).toBe('');
    sub.close();
  });

  it('keeps polling while open when asked to', async () => {
    const poll = vi.fn();
    const sub = subscribeRealtime({
      baseUrl: API,
      channels: ['branch:x'],
      onEvent: vi.fn(),
      poll,
      alwaysPoll: true,
      EventSourceImpl: Impl,
    });
    source(0).emit('open');
    expect(sub.mode).toBe('open');
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    expect(poll).toHaveBeenCalledTimes(2);
    sub.close();
  });
});
