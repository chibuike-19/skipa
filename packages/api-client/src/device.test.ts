// The staff apps' device (device.ts): registered before the first sign-in code, kept, sent after,
// and registered again once when the API no longer knows it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApiClient, deviceOf, unwrap } from './client.ts';

const API = 'https://api.test.skipa.example';

function fakeStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => {
      m.clear();
    },
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => {
      m.delete(k);
    },
    setItem: (k, v) => {
      m.set(k, v);
    },
  };
}

const refused = () =>
  Response.json(
    {
      error: {
        code: 'AUTH-001',
        message: 'device token required',
        userMessage: 'Please sign in again.',
        requestId: '91c0-44ad',
      },
    },
    { status: 401 },
  );

const tooMany = () =>
  Response.json(
    {
      error: {
        code: 'SYS-429',
        message: 'too many requests',
        userMessage: 'Too many requests. Wait a moment and try again.',
        requestId: '91c0-44ad',
      },
    },
    { status: 429 },
  );

/** A fake API: registers devices dt-1, dt-2, …; sign-in codes need a known device. */
function fakeApi(
  options: { known?: (token: string) => boolean; registerFails?: () => Response | null } = {},
) {
  const calls: { path: string; device: string | null }[] = [];
  let n = 0;
  const fetch = vi.fn(async (request: Request) => {
    const path = new URL(request.url).pathname;
    const device = request.headers.get('X-Skipa-Device');
    calls.push({ path, device });
    if (path === '/v1/devices') {
      const failure = options.registerFails?.() ?? null;
      if (failure !== null) return failure;
      n += 1;
      // A moment's wait, so calls made together share one registration.
      await new Promise((r) => setTimeout(r, 5));
      return Response.json(
        { deviceId: `d-${String(n)}`, deviceToken: `dt-${String(n)}` },
        {
          status: 201,
        },
      );
    }
    if (path.startsWith('/v1/auth/otp')) {
      if (device === null || !(options.known?.(device) ?? true)) return refused();
      return Response.json(
        {
          challengeId: '0193a1f2-0000-7000-8000-0000000000c1',
          destinationMasked: 'c***@adunnimart.example',
          expiresAt: '2026-12-09T10:10:00Z',
          resendAfter: '2026-12-09T10:01:00Z',
        },
        { status: 201 },
      );
    }
    return refused();
  });
  const api = createApiClient({
    baseUrl: API,
    app: 'exit',
    version: '1.0.0',
    device: { storageKey: 'skipa.exit.device', appVersion: 'exit@1.0.0' },
    fetch,
  });
  return { api, calls };
}

const otp = (api: ReturnType<typeof fakeApi>['api']) =>
  unwrap(
    api.POST('/v1/auth/otp', {
      body: {
        destination: 'chidi.o@adunnimart.example',
        purpose: 'staff_sign_in',
        surface: 'exit',
      },
    }),
  );

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeStorage());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('staff device (AUTH-001 "device token required" on staging)', () => {
  it('registers once before the first sign-in code, then sends the token with every call', async () => {
    const { api, calls } = fakeApi();
    // The signed-out session probe neither needs nor registers a device.
    await api.GET('/v1/auth/session');
    expect(calls).toEqual([{ path: '/v1/auth/session', device: null }]);

    await Promise.all([otp(api), otp(api)]);
    expect(calls.filter((c) => c.path === '/v1/devices')).toHaveLength(1);
    expect(calls.filter((c) => c.path === '/v1/auth/otp').map((c) => c.device)).toEqual([
      'dt-1',
      'dt-1',
    ]);
    expect(JSON.parse(localStorage.getItem('skipa.exit.device') ?? '{}')).toEqual({
      deviceId: 'd-1',
      deviceToken: 'dt-1',
    });

    await api.GET('/v1/auth/session');
    expect(calls.at(-1)).toEqual({ path: '/v1/auth/session', device: 'dt-1' });
    expect(deviceOf(api)?.token()).toBe('dt-1');
  });

  it('registers again, once, when the API no longer knows the kept token', async () => {
    localStorage.setItem(
      'skipa.exit.device',
      JSON.stringify({ deviceId: 'old', deviceToken: 'dt-old' }),
    );
    const { api, calls } = fakeApi({ known: (t) => t !== 'dt-old' });
    await otp(api);
    expect(calls.map((c) => `${c.path} ${c.device ?? '-'}`)).toEqual([
      '/v1/auth/otp dt-old',
      '/v1/devices -',
      '/v1/auth/otp dt-1',
    ]);
  });

  it('a refused registration is the answer: no sign-in call without a device (SYS-429)', async () => {
    const { api, calls } = fakeApi({ registerFails: tooMany });
    await expect(otp(api)).rejects.toMatchObject({
      code: 'SYS-429',
      status: 429,
      userMessage: 'Too many requests. Wait a moment and try again.',
    });
    expect(calls.map((c) => c.path)).toEqual(['/v1/devices']);
    expect(localStorage.getItem('skipa.exit.device')).toBeNull();
  });

  it('a registration with no answer is a network failure, and the next try registers again', async () => {
    let down = true;
    const { api, calls } = fakeApi({
      registerFails: () => {
        if (!down) return null;
        throw new TypeError('Failed to fetch');
      },
    });
    await expect(otp(api)).rejects.toMatchObject({ kind: 'network' });
    down = false;
    await otp(api);
    expect(calls.map((c) => c.path)).toEqual(['/v1/devices', '/v1/devices', '/v1/auth/otp']);
  });
});
