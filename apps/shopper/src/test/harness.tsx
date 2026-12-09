// Render the shopper app at a path against the MSW mocks, and capture every API request, so tests
// can check what leaves the phone (analytics events, NF-29). IndexedDB is fake-indexeddb
// (test/setup.ts).
import { CATALOGUE_PRODUCTS, OTP, resetState, setScenario, type Scenario } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';

import { tracker } from '../analytics.ts';
import { api, createQueryClient } from '../api.ts';
import { forgetCarts } from '../features/cart/cart-store.ts';
import { clearShopDb } from '../features/scan/shop-db.ts';
import { forgetLocation } from '../lib/geo.ts';
import { forgetVisits, recordVisit } from '../lib/visits.ts';
import { createAppRouter } from '../router.tsx';
import { SessionProvider } from '../session.tsx';

export interface SentRequest {
  method: string;
  url: string;
  body: string;
  idempotencyKey: string | null;
}

export const sent: SentRequest[] = [];

/** Starts the mocks for a test file; returns the server for a test that overrides a handler. */
export function setupMockApi(): ReturnType<typeof createMockServer> {
  const server = createMockServer();
  beforeAll(() => {
    server.events.on('request:start', ({ request }) => {
      void request
        .clone()
        .text()
        .then((body) =>
          sent.push({
            method: request.method,
            url: request.url,
            body,
            idempotencyKey: request.headers.get('Idempotency-Key'),
          }),
        );
    });
    server.listen({ onUnhandledFrame: 'error' });
  });
  beforeEach(() => {
    sent.length = 0;
    // The tours open on a first visit; screens are tested without them (tours.test.tsx).
    localStorage.setItem('skipa.tour.skipa_home', 'completed');
    localStorage.setItem('skipa.tour.store_first_visit', 'completed');
  });
  afterEach(async () => {
    cleanup();
    server.resetHandlers();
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
  return server;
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

// ---------- the scanner (no camera in tests: items are typed through the same lookup) ----------

export const product = (name: string) => {
  const p = CATALOGUE_PRODUCTS.find((x) => x.name === name);
  if (p === undefined) throw new Error(name);
  return p;
};

export function setOnline(online: boolean): void {
  Object.defineProperty(navigator, 'onLine', { value: online, configurable: true });
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

/** Returning guest at Adunni Mart Lekki → Start scanning → camera explained → no camera here. */
export async function openScanner(scenario: Scenario = 'default') {
  recordVisit({
    branchId: '0193a1f2-0000-7000-8000-0000000000a1',
    organisationId: '0193a1f2-0000-7000-8000-00000000000a',
    storeName: 'Adunni Mart',
    branchName: 'Lekki Phase 1',
    logoUrl: null,
    at: '2026-11-20T10:00:00Z',
  });
  const app = renderAt('/q/QR-ADU-LKI-01', scenario);
  fireEvent.click(await screen.findByRole('button', { name: 'Start scanning' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Allow camera' }));
  await screen.findByRole('heading', { name: 'We can’t find a camera' });
  return app;
}

export async function type(barcode: string) {
  const buttons = screen.queryAllByRole('button', { name: /Type the barcode/ });
  if (buttons[0] !== undefined) fireEvent.click(buttons[0]);
  const field = await screen.findByLabelText(/Barcode number/);
  fireEvent.change(field, { target: { value: barcode } });
  fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
}

export async function scanAndWait(name: string) {
  await type(product(name).barcode);
  await screen.findByText(`Added: ${name}`);
}
