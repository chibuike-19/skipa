// Route-guard audit (brief §12: "RBAC on every route"). Every route the contract marks as needing
// a device token or a session must run a guard before its handler (a preHandler), or be on the
// short list below of routes that check the caller inside the handler, each with its reason.
// Routes the contract marks public, or signed by a provider, are listed and checked against the
// contract too, so a new public route is a deliberate choice. And every guarded route, called
// with no credentials, refuses.
import { randomUUID } from 'node:crypto';

import { operations } from '@skipa/contracts/operations';
import type { RouteOptions } from 'fastify';
import { beforeAll, describe, expect, it } from 'vitest';

import { identityHarness, type IdentityHarness } from '../identity/harness.ts';

/** Checked in the handler instead of a preHandler; each says how. */
const CHECKED_IN_HANDLER: Record<string, string> = {
  requestOtp: 'AUTH-001 without a device token (identity/routes.ts)',
  verifyOtp: 'AUTH-001 without a device token (identity/routes.ts)',
  registerShopper: 'AUTH-001 without a device token (identity/routes.ts)',
  signOut: 'needs nothing: revokes the session if there is one, else only clears the cookie',
  saveTourProgress: 'subjectOf: a staff session or a device, else AUTH-001 (tours/routes.ts)',
  ingestEvents: 'caller: a device or shopper for the shopper app, else a session of that surface',
  createStreamTicket: 'a device token, checked in the handler (realtime/routes.ts)',
  stream: 'a device, shopper or staff session, then each channel checked (realtime/routes.ts)',
};

/** Public by contract: `security: []`. */
const PUBLIC = new Set([
  'healthLive',
  'healthReady',
  'registerDevice',
  'getInvite',
  'paymentReturn',
  'sentryTunnel',
]);

const SIGNED = new Set(['paystackSignature', 'providerSignature']);

const routes = new Map<string, RouteOptions>();
let h: IdentityHarness;

beforeAll(async () => {
  h = await identityHarness({
    onRoute: (route) => {
      for (const method of [route.method].flat()) routes.set(`${method} ${route.url}`, route);
    },
  });
});

const key = (op: (typeof operations)[number]) =>
  `${op.method.toUpperCase()} ${op.path.replace(/\{(\w+)\}/g, ':$1')}`;
const schemes = (op: (typeof operations)[number]) =>
  op.spec.security.flatMap((s) => Object.keys(s));
const guarded = (route: RouteOptions | undefined) =>
  route !== undefined && [route.preHandler ?? []].flat().length > 0;

describe('route guards (brief §12)', () => {
  it('every operation in the contract is a route', () => {
    // The health routes are the platform's own, registered before the modules (app.ts).
    const missing = operations
      .filter(
        (op) =>
          !routes.has(key(op)) &&
          !h.app.hasRoute({
            method: op.method.toUpperCase(),
            url: key(op).split(' ')[1] ?? '',
          }),
      )
      .map((op) => key(op));
    expect(missing).toEqual([]);
  });

  it('public routes are exactly the ones the contract marks public', () => {
    const open = operations
      .filter((op) => op.spec.security.length === 0)
      .map((op) => op.spec.operationId);
    expect(new Set(open)).toEqual(PUBLIC);
  });

  it('every route that needs a device or a session has a guard before its handler', () => {
    const unguarded = operations
      .filter((op) => op.spec.security.length > 0)
      .filter((op) => !schemes(op).some((s) => SIGNED.has(s)))
      .filter((op) => !guarded(routes.get(key(op))))
      .map((op) => op.spec.operationId)
      .filter((id) => !(id in CHECKED_IN_HANDLER));
    expect(unguarded).toEqual([]);
  });

  it('every guarded GET route refuses a caller with no device and no session', async () => {
    const accepted: string[] = [];
    for (const op of operations) {
      if (op.method !== 'get' || op.spec.security.length === 0) continue;
      if (schemes(op).some((s) => SIGNED.has(s))) continue;
      const url = op.path.replace(/\{\w+\}/g, randomUUID());
      const res = await h.app.inject({
        method: 'GET',
        url,
        headers: { 'x-skipa-client': 'admin/1.0.0' },
      });
      // 400 is a query that fails validation before the guard runs; never a 2xx.
      if (res.statusCode < 400) accepted.push(`${op.spec.operationId} ${String(res.statusCode)}`);
    }
    expect(accepted).toEqual([]);
  });
});
