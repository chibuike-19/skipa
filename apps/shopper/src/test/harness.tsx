// Render the shopper app at a path against the MSW mocks, and capture every API request, so tests
// can check what leaves the phone (analytics events, NF-29). IndexedDB is fake-indexeddb
// (test/setup.ts).
import { OTP, resetState, setScenario, type Scenario } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, render } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';

import { tracker } from '../analytics.ts';
import { api, createQueryClient } from '../api.ts';
import { forgetCarts } from '../features/cart/cart-store.ts';
import { clearShopDb } from '../features/scan/shop-db.ts';
import { forgetLocation } from '../lib/geo.ts';
import { forgetVisits } from '../lib/visits.ts';
import { createAppRouter } from '../router.tsx';
import { SessionProvider } from '../session.tsx';

export interface SentRequest {
  method: string;
  url: string;
  body: string;
}

export const sent: SentRequest[] = [];

export function setupMockApi(): void {
  const server = createMockServer();
  beforeAll(() => {
    server.events.on('request:start', ({ request }) => {
      void request
        .clone()
        .text()
        .then((body) => sent.push({ method: request.method, url: request.url, body }));
    });
    server.listen({ onUnhandledFrame: 'error' });
  });
  beforeEach(() => {
    sent.length = 0;
    // The Skipa home tour opens on a first visit; screens are tested without it (tours.test.tsx).
    localStorage.setItem('skipa.tour.skipa_home', 'completed');
  });
  afterEach(async () => {
    cleanup();
    forgetCarts();
    await clearShopDb();
    resetState();
    setScenario('default');
    forgetVisits();
    forgetLocation();
    localStorage.clear();
  });
  afterAll(() => {
    tracker.stop();
    server.close();
  });
}

export function renderAt(path: string, scenario: Scenario = 'default') {
  setScenario(scenario);
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

/** Sign the seeded shopper (Ada Nwosu) in on the mocks, as a returning registered shopper. */
export async function signInSeededShopper(): Promise<void> {
  const { data } = await api.POST('/v1/auth/otp', {
    body: { destination: '+2348030004471', purpose: 'shopper_sign_in' },
  });
  if (data === undefined) throw new Error('no challenge');
  await api.POST('/v1/auth/otp/verify', {
    body: { challengeId: data.challengeId, code: '123456' },
  });
}

/** Analytics events sent so far (after flushing the outbox). */
export async function sentEvents(): Promise<
  { name: string; properties: Record<string, unknown> }[]
> {
  await tracker.flush();
  return sent
    .filter((r) => r.url.endsWith('/v1/events'))
    .flatMap(
      (r) =>
        (JSON.parse(r.body) as { events: { name: string; properties: Record<string, unknown> }[] })
          .events,
    );
}

export { OTP };
