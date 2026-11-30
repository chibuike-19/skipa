// Scan and cart (SH-F03, SH-09–16) on the mocks. The test browser has no camera, so the scanner
// shows "We can't find a camera" and items are typed, through the same lookup as camera reads.
import { CATALOGUE_PRODUCTS, reportedUnknownBarcodes } from '@skipa/mocks';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { forgetCarts, SYNC_DEBOUNCE_MS } from '../features/cart/cart-store.ts';
import { flushUnknownBarcodes } from '../features/scan/unknown-outbox.ts';
import { recordVisit } from '../lib/visits.ts';
import { renderAt, sent, sentEvents, setupMockApi } from '../test/harness.tsx';
import type { Scenario } from '@skipa/mocks';

setupMockApi();

const product = (name: string) => {
  const p = CATALOGUE_PRODUCTS.find((x) => x.name === name);
  if (p === undefined) throw new Error(name);
  return p;
};

function setOnline(online: boolean): void {
  Object.defineProperty(navigator, 'onLine', { value: online, configurable: true });
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

afterEach(() => {
  setOnline(true);
});

/** Returning guest at Adunni Mart Lekki → Start scanning → camera explained → no camera here. */
async function openScanner(scenario: Scenario = 'default') {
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

async function type(barcode: string) {
  const buttons = screen.queryAllByRole('button', { name: /Type the barcode/ });
  if (buttons[0] !== undefined) fireEvent.click(buttons[0]);
  const field = await screen.findByLabelText(/Barcode number/);
  fireEvent.change(field, { target: { value: barcode } });
  fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
}

async function scanAndWait(name: string) {
  await type(product(name).barcode);
  await screen.findByText(`Added: ${name}`);
}

const cartBar = () => screen.getByRole('contentinfo');

describe('scanning (SH-09–13)', () => {
  it('adds an item from the catalogue on the phone, with the total and Undo', async () => {
    await openScanner();
    await scanAndWait('Parboiled rice 5 kg');
    expect(screen.getByText('₦9,800 · 1 item · ₦9,800')).toBeTruthy();
    expect(within(cartBar()).getByText('₦9,800')).toBeTruthy();
    await scanAndWait('Parboiled rice 5 kg');
    expect(within(cartBar()).getByText('2 items')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(within(cartBar()).getByText('1 item')).toBeTruthy();
    });
    const events = await sentEvents();
    const rice = product('Parboiled rice 5 kg');
    expect(events).toContainEqual(
      expect.objectContaining({
        name: 'product_scanned',
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- asymmetric matcher
        properties: expect.objectContaining({
          barcode: rice.barcode,
          product_id: rice.id,
          found: true,
        }),
      }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        name: 'cart_item_added',
        properties: {
          product_id: rice.id,
          price_kobo: 980_000,
          quantity: 1,
          cart_value_kobo: 980_000,
        },
      }),
    );
    expect(events.map((e) => e.name)).toContain('cart_quantity_changed');
  });

  it('reads UPC-E typed numbers as their UPC-A product (brief §11.3)', async () => {
    await openScanner();
    await type('04252614');
    await screen.findByText('Added: Chewing gum 10 pack');
  });

  it('never adds till-only or category-off items; tells the store (SH-12)', async () => {
    await openScanner();
    await type(product('Vegetable oil 1 L').barcode);
    await screen.findByRole('heading', { name: 'Not sold through Skipa here yet' });
    expect(screen.getByText(/sells Vegetable oil 1 L at the till only/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'OK, keep scanning' }));
    await type(product('Red wine 75 cl').barcode);
    await screen.findByText(/Red wine 75 cl isn’t in the sections you can scan at Adunni Mart/);
    fireEvent.click(screen.getByRole('button', { name: 'OK, keep scanning' }));
    expect(within(cartBar()).getByText('0 items')).toBeTruthy();
    await flushUnknownBarcodes();
    expect(reportedUnknownBarcodes().map((u) => [u.barcode, u.reason, u.typed])).toEqual([
      [product('Vegetable oil 1 L').barcode, 'till_only', true],
      [product('Red wine 75 cl').barcode, 'category_off', true],
    ]);
    const events = await sentEvents();
    expect(
      events.filter((e) => e.name === 'product_not_included').map((e) => e.properties),
    ).toEqual([
      { barcode: product('Vegetable oil 1 L').barcode, reason: 'till_only' },
      { barcode: product('Red wine 75 cl').barcode, reason: 'category_off' },
    ]);
  });

  it('a price being updated sends the item to the till', async () => {
    await openScanner();
    await type(product('Groundnut paste 340 g').barcode);
    await screen.findByRole('heading', { name: 'This price is being updated' });
    await flushUnknownBarcodes();
    expect(reportedUnknownBarcodes()).toEqual([
      expect.objectContaining({
        barcode: product('Groundnut paste 340 g').barcode,
        reason: 'price_stale',
      }),
    ]);
  });

  it('not on the list → pay at the till; a mistyped number asks to check it (SH-13)', async () => {
    await openScanner();
    // Wrong check digit: a typo, not an unknown product, so nothing is reported.
    await type('6151100054321');
    await screen.findByText('That number doesn’t look right. Check each digit and try again.');
    await type('61511');
    await screen.findByText('Check the number. Barcodes have 8, 12 or 13 digits.');
    await type('6151100054326');
    await screen.findByRole('heading', { name: 'This item isn’t on our list' });
    expect(screen.getByText(/Barcode 6151100054326 isn’t in Adunni Mart’s list/)).toBeTruthy();
    await flushUnknownBarcodes();
    expect(reportedUnknownBarcodes()).toEqual([
      expect.objectContaining({ barcode: '6151100054326', reason: 'not_found', typed: true }),
    ]);
    const events = await sentEvents();
    expect(events).toContainEqual(
      expect.objectContaining({
        name: 'product_not_found',
        properties: { barcode: '6151100054326', typed: true },
      }),
    );
  });

  it('keeps scanning with data off; Pay waits for a connection (5.9 AC, SH-11)', async () => {
    await openScanner();
    // Wait for the product list to be on the phone, then lose the connection.
    await scanAndWait('Bottled water 75 cl');
    act(() => {
      setOnline(false);
    });
    const before = sent.length;
    await scanAndWait('Instant noodles 70 g');
    await scanAndWait('Evaporated milk 160 g');
    expect(
      screen.getByText('No connection. Scanning still works; you’ll need data to pay.'),
    ).toBeTruthy();
    expect(
      screen.getByText('You’re offline. Keep scanning; Pay works when you’re back online.'),
    ).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Pay ₦1,200' }).disabled).toBe(
      true,
    );
    // Nothing tried the network for the scans themselves.
    await new Promise((r) => setTimeout(r, SYNC_DEBOUNCE_MS + 100));
    expect(sent.slice(before).filter((r) => r.url.includes('/cart'))).toEqual([]);
  });
});

describe('cart (SH-14–16)', () => {
  async function toCart() {
    fireEvent.click(screen.getByRole('button', { name: /^Open your cart: / }));
    await screen.findByRole('heading', { name: 'Your cart' });
  }

  it('changes quantities, removes with Undo, empties', async () => {
    await openScanner();
    await scanAndWait('Spaghetti 500 g');
    await toCart();
    fireEvent.click(screen.getByRole('button', { name: 'Add one more' }));
    expect(within(cartBar()).getByText('₦1,900')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'One fewer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove item' }));
    await screen.findByText('Spaghetti 500 g removed');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await screen.findByText('Spaghetti 500 g');
    fireEvent.click(screen.getByRole('button', { name: 'Remove item' }));
    await waitFor(
      () => {
        expect(screen.getByRole('heading', { name: 'Your cart is empty' })).toBeTruthy();
      },
      { timeout: 7_000 },
    );
    expect(
      screen.getByText(/anything from drinks, packaged food, household, baby or snacks/),
    ).toBeTruthy();
    const names = (await sentEvents()).map((e) => e.name);
    expect(names).toContain('cart_item_removed');
    expect(names).toContain('cart_quantity_changed');
  }, 15_000);

  it('the limit stops Pay until items come off (PRD 5.3, CART-004)', async () => {
    await openScanner('cart-limit');
    await scanAndWait('Baby formula 900 g');
    await scanAndWait('Rechargeable torch');
    expect(
      screen.getByText(
        'Skipa takes baskets up to ₦20,000. Remove items, or pay for this basket at the till.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Pay ₦26,000' }).disabled).toBe(
      true,
    );
  });

  it('checks prices before paying and shows what changed (SH-16)', async () => {
    const { router } = await openScanner('price-changed');
    await scanAndWait('Tomato paste 400 g');
    await scanAndWait('Tomato paste 400 g');
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₦2,800' }));
    await screen.findByRole('heading', { name: 'A price changed' });
    expect(screen.getByText('Tomato paste 400 g × 2')).toBeTruthy();
    expect(screen.getAllByText('₦3,300').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₦3,300' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toMatch(/\/pay$/);
    });
    const syncs = sent.filter((r) => r.url.endsWith('/cart'));
    expect(JSON.parse(syncs.at(-1)?.body ?? '{}')).toMatchObject({
      items: [
        {
          productId: product('Tomato paste 400 g').id,
          quantity: 2,
          expectedUnitPriceKobo: 140_000,
        },
      ],
    });
  });

  it('switched off mid-visit: scanning stops, the cart says pay at the till (SD-03, CART-002)', async () => {
    recordVisit({
      branchId: '0193a1f2-0000-7000-8000-0000000000a1',
      organisationId: '0193a1f2-0000-7000-8000-00000000000a',
      storeName: 'Adunni Mart',
      branchName: 'Lekki Phase 1',
      logoUrl: null,
      at: '2026-11-20T10:00:00Z',
    });
    const { router } = renderAt('/q/QR-ADU-LKI-01', 'switched-off-mid-visit');
    fireEvent.click(await screen.findByRole('button', { name: 'Start scanning' }));
    // The first cart sync says the branch is off.
    await screen.findByRole('heading', { name: 'Skipa is off at this branch right now' });
    const cartPath = router.state.location.pathname.replace(/scan$/, 'cart');
    await router.navigate({ to: cartPath });
    await screen.findByRole('button', { name: 'Pay at the till today' });
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Pay at the till today' }).disabled,
    ).toBe(true);
  });

  it('keeps the cart on the phone across a reload of the screen (IR-13)', async () => {
    const { router } = await openScanner();
    await scanAndWait('Sardines in oil 125 g');
    const path = router.state.location.pathname.replace(/scan$/, 'cart');
    cleanup();
    // Let the saved cart and its sync settle, then forget everything held in memory.
    await new Promise((r) => setTimeout(r, SYNC_DEBOUNCE_MS + 200));
    forgetCarts();
    renderAt(path);
    expect(await screen.findAllByText('Sardines in oil 125 g')).not.toHaveLength(0);
  });
});
