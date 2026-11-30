// Session timeout and the saved cart (SH-F01 01.7, SH-03, IR-13, SH-25 "Continue") on the mocks.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { carryOverSavedCart, SAVED_CART_MS } from '../features/cart/cart-store.ts';
import { shopDb } from '../features/scan/shop-db.ts';
import { recordVisit } from '../lib/visits.ts';
import {
  openScanner,
  product,
  renderAt,
  scanAndWait,
  sent,
  setupMockApi,
} from '../test/harness.tsx';

setupMockApi();

afterEach(() => {
  vi.restoreAllMocks();
});

const LK = '0193a1f2-0000-7000-8000-0000000000a1';
const cartBar = () => screen.getByRole('contentinfo');

/** Pretend the phone was put away for `minutes`, then brought back to the front. */
function awayFor(minutes: number): void {
  const later = Date.now() + minutes * 60_000;
  vi.spyOn(Date, 'now').mockReturnValue(later);
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('session timed out (SH-03)', () => {
  it('pauses the visit after an hour away; Continue checks in again with the cart', async () => {
    const { router } = await openScanner();
    await scanAndWait('Spaghetti 500 g');
    await scanAndWait('Spaghetti 500 g');
    const firstSession = router.state.location.pathname;
    awayFor(61);
    await screen.findByRole('heading', { name: 'Welcome back' });
    expect(
      screen.getByText(
        'You were away for over an hour, so we paused your visit. Your 2 items are still saved on this phone.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('We’ll re-check prices before you pay.')).toBeTruthy();
    vi.restoreAllMocks();

    fireEvent.click(screen.getByRole('button', { name: 'Continue with 2 items' }));
    await screen.findByRole('heading', { name: 'Your cart' });
    expect(router.state.location.pathname).toMatch(/\/cart$/);
    expect(router.state.location.pathname).not.toBe(firstSession.replace(/scan$/, 'cart'));
    expect(screen.getByText('Spaghetti 500 g')).toBeTruthy();
    expect(within(cartBar()).getByText('2 items')).toBeTruthy();
    const checkIns = sent.filter((r) => r.url.endsWith('/v1/check-ins'));
    expect(JSON.parse(checkIns.at(-1)?.body ?? '{}')).toEqual({
      qrCode: 'QR-ADU-LKI-01',
      entryPoint: 'resume',
    });
    // Prices are re-checked for the new visit.
    await waitFor(() => {
      const syncs = sent.filter((r) => r.method === 'PUT' && r.url.endsWith('/cart'));
      expect(syncs.at(-1)?.url).not.toContain(firstSession.split('/')[2]);
    });
  });

  it('Start a new cart forgets the saved items and ends the old visit', async () => {
    const { router } = await openScanner();
    await scanAndWait('Spaghetti 500 g');
    const oldId = router.state.location.pathname.split('/')[2] ?? '';
    awayFor(90);
    fireEvent.click(await screen.findByRole('button', { name: 'Start a new cart' }));
    vi.restoreAllMocks();
    await screen.findByRole('button', { name: 'Start scanning' });
    expect(sent.some((r) => r.url.endsWith(`/v1/sessions/${oldId}/end`))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Start scanning' }));
    await waitFor(() => {
      expect(within(cartBar()).getByText('0 items')).toBeTruthy();
    });
  });

  it('the API saying the visit timed out (CART-001) shows the same screen', async () => {
    recordVisit({
      branchId: LK,
      organisationId: '0193a1f2-0000-7000-8000-00000000000a',
      storeName: 'Adunni Mart',
      branchName: 'Lekki Phase 1',
      logoUrl: null,
      at: '2026-11-20T10:00:00Z',
    });
    renderAt('/q/QR-ADU-LKI-01', 'session-timed-out');
    fireEvent.click(await screen.findByRole('button', { name: 'Start scanning' }));
    // The first cart sync gets CART-001.
    await screen.findByRole('heading', { name: 'Welcome back' });
    expect(screen.getByRole('button', { name: 'Start again' })).toBeTruthy();
  });
});

describe('the saved cart (IR-13, 24 h per branch)', () => {
  it('Skipa home offers to continue it', async () => {
    await openScanner();
    await scanAndWait('Bottled water 75 cl');
    renderAt('/');
    const card = (await screen.findAllByText('Continue at Adunni Mart Lekki Phase 1'))[0];
    const link = card?.closest('a');
    expect(link?.getAttribute('href')).toBe('/q/QR-ADU-LKI-01?from=resume');
    expect(within(link as HTMLElement).getByText('1 item saved · just now')).toBeTruthy();
  });

  it('scanning the entrance QR again brings the cart back', async () => {
    await openScanner();
    await scanAndWait('Bottled water 75 cl');
    renderAt('/q/QR-ADU-LKI-01');
    const buttons = await screen.findAllByRole('button', { name: 'Start scanning' });
    const latest = buttons.at(-1);
    if (latest === undefined) throw new Error('no Start scanning');
    fireEvent.click(latest);
    await waitFor(() => {
      expect(screen.getAllByText('1 item').length).toBeGreaterThan(0);
    });
  });

  it('a cart older than 24 h is not carried over, and is deleted', async () => {
    const water = product('Bottled water 75 cl');
    await shopDb().carts.put({
      sessionId: 'old',
      branchId: LK,
      qrCode: 'QR-ADU-LKI-01',
      lines: [
        {
          productId: water.id,
          barcode: water.barcode,
          name: water.name,
          unitPriceKobo: water.priceKobo,
          quantity: 3,
          addedAt: '2026-11-28T10:00:00Z',
        },
      ],
      updatedAt: '2026-11-28T10:00:00Z',
    });
    const now = Date.parse('2026-11-28T10:00:00Z') + SAVED_CART_MS + 60_000;
    expect(await carryOverSavedCart('new', LK, 'QR-ADU-LKI-01', now)).toBe(0);
    expect(await shopDb().carts.get('old')).toBeUndefined();
    const fresh = Date.parse('2026-11-28T10:00:00Z') + SAVED_CART_MS - 60_000;
    await shopDb().carts.put({
      sessionId: 'old2',
      branchId: LK,
      qrCode: 'QR-ADU-LKI-01',
      lines: [
        {
          productId: water.id,
          barcode: water.barcode,
          name: water.name,
          unitPriceKobo: water.priceKobo,
          quantity: 3,
          addedAt: '2026-11-28T10:00:00Z',
        },
      ],
      updatedAt: '2026-11-28T10:00:00Z',
    });
    expect(await carryOverSavedCart('new2', LK, 'QR-ADU-LKI-01', fresh)).toBe(3);
  });
});
