// Pay, confirming and the receipt (SH-F04, SH-F05; SH-17–20, SH-23; 8.5 AC) on the mocks.
// Paystack's window is replaced by a fake the test drives; the mocked API decides the outcome.
import type { Scenario } from '@skipa/mocks';
import { setScenario } from '@skipa/mocks';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PaystackHandlers, PaystackStart } from '../features/pay/paystack.ts';
import {
  openScanner,
  renderAt,
  scanAndWait,
  sent,
  sentEvents,
  setupMockApi,
} from '../test/harness.tsx';
import { EXPIRING_MS, receiptState } from './receipts.$receiptId.tsx';

const paystack = vi.hoisted(() => ({
  opened: [] as { start: PaystackStart; handlers: PaystackHandlers }[],
}));
vi.mock('../features/pay/paystack.ts', () => ({
  openPaystack: (start: PaystackStart, handlers: PaystackHandlers) => {
    paystack.opened.push({ start, handlers });
    return Promise.resolve();
  },
}));

setupMockApi();

afterEach(() => {
  paystack.opened.length = 0;
  vi.restoreAllMocks();
});

const lastPaystack = () => {
  const p = paystack.opened.at(-1);
  if (p === undefined) throw new Error('Paystack was not opened');
  return p;
};
const posts = (path: RegExp) => sent.filter((r) => r.method === 'POST' && path.test(r.url));

/** Scan two items and go through the cart's price check to the pay screen. */
async function toPay(scenario: Scenario = 'default') {
  const app = await openScanner(scenario);
  await scanAndWait('Spaghetti 500 g');
  await scanAndWait('Tomato paste 400 g');
  fireEvent.click(screen.getByRole('button', { name: 'Pay ₦2,350' }));
  await screen.findByText('How do you want to pay?');
  return app;
}

describe('pay (SH-17, 8.5 AC)', () => {
  it('sends web_app_loaded when the catalogue is ready and checkout_started on Pay (AD §9.1)', async () => {
    await toPay();
    const events = await sentEvents();
    const loaded = events.find((e) => e.name === 'web_app_loaded');
    expect(Object.keys(loaded?.properties ?? {}).sort()).toEqual(['cached', 'load_ms']);
    expect(typeof loaded?.properties.load_ms).toBe('number');
    expect(typeof loaded?.properties.cached).toBe('boolean');
    expect(events).toContainEqual(
      expect.objectContaining({
        name: 'checkout_started',
        properties: { cart_value_kobo: 235_000, item_count: 2 },
      }),
    );
  });

  it('a double tap on Pay sends one order and one payment attempt, each with one key', async () => {
    await toPay();
    const pay = screen.getByRole('button', { name: 'Pay ₦2,350 by card' });
    fireEvent.click(pay);
    fireEvent.click(pay);
    await waitFor(() => {
      expect(paystack.opened).toHaveLength(1);
    });
    const orders = posts(/\/v1\/orders$/);
    const attempts = posts(/\/payment-attempts$/);
    expect(orders).toHaveLength(1);
    expect(attempts).toHaveLength(1);
    expect(orders[0]?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(attempts[0]?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(lastPaystack().start.amountKobo).toBe(235_000);
  });

  it('never shows success before the API says Paid; then the receipt with its exit code', async () => {
    const { router } = await toPay();
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₦2,350 by card' }));
    await waitFor(() => {
      expect(paystack.opened).toHaveLength(1);
    });
    // Paystack says success: that is not payment truth (brief §2).
    lastPaystack().handlers.onSuccess(lastPaystack().start.reference);
    await screen.findByRole('heading', { name: 'Confirming your payment' });
    expect(screen.getByText(/Please don’t pay again/)).toBeTruthy();
    expect(screen.queryByText('Payment confirmed')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show my receipt' })).toBeNull();
    expect(router.state.location.pathname).toMatch(/^\/orders\/[0-9a-f-]+\/confirming$/);

    // The mocked API confirms about 4 s later.
    await screen.findByRole('heading', { name: 'Payment confirmed' }, { timeout: 10_000 });
    fireEvent.click(screen.getByRole('button', { name: 'Show my receipt' }));
    await screen.findByText('Paid · valid for exit');
    expect(screen.getByRole('img', { name: /^Exit code for receipt LK-/ })).toBeTruthy();
    expect(screen.getByText('Show this code at the express exit. It works once.')).toBeTruthy();
    expect(screen.getByText('₦2,350')).toBeTruthy();
  }, 20_000);

  it('closing Paystack keeps the order; paying again reuses it with a new attempt key', async () => {
    await toPay();
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₦2,350 by card' }));
    await waitFor(() => {
      expect(paystack.opened).toHaveLength(1);
    });
    lastPaystack().handlers.onCancel();
    await screen.findByText('You closed Paystack before paying');
    fireEvent.click(screen.getByRole('radio', { name: /Bank transfer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₦2,350 by transfer' }));
    await waitFor(() => {
      expect(paystack.opened).toHaveLength(2);
    });
    expect(posts(/\/v1\/orders$/)).toHaveLength(1);
    const attempts = posts(/\/payment-attempts$/);
    expect(attempts).toHaveLength(2);
    expect(attempts[0]?.idempotencyKey).not.toBe(attempts[1]?.idempotencyKey);
    expect(JSON.parse(attempts[1]?.body ?? '{}')).toEqual({ channel: 'bank_transfer' });
  });

  it('offers the redirect when Paystack’s window can’t load (Q09)', async () => {
    await toPay();
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₦2,350 by card' }));
    await waitFor(() => {
      expect(paystack.opened).toHaveLength(1);
    });
    lastPaystack().handlers.onError('blocked');
    await screen.findByText('Your browser blocked the payment window');
    expect(screen.getByRole('button', { name: 'Open Paystack' })).toBeTruthy();
  });

  it('a failed payment says so, with the reference, and Try again pays the same order', async () => {
    await toPay('payment-failed');
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₦2,350 by card' }));
    await waitFor(() => {
      expect(paystack.opened).toHaveLength(1);
    });
    lastPaystack().handlers.onSuccess('ref');
    await screen.findByRole('heading', { name: 'Payment didn’t go through' }, { timeout: 10_000 });
    expect(screen.getByText(/Reference for support: SKP-LK-/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pay ₦2,350 by card' }));
    await waitFor(() => {
      expect(paystack.opened).toHaveLength(2);
    });
    expect(posts(/\/v1\/orders$/)).toHaveLength(1);
  }, 20_000);

  it('after 2 minutes pending: wait, don’t pay again (PAY-007)', async () => {
    await toPay('payment-pending-long');
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₦2,350 by card' }));
    await waitFor(() => {
      expect(paystack.opened).toHaveLength(1);
    });
    lastPaystack().handlers.onSuccess('ref');
    await screen.findByRole('heading', { name: 'Confirming your payment' });
    const later = Date.now() + 125_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    await screen.findByRole(
      'heading',
      { name: 'This is taking longer than usual' },
      { timeout: 10_000 },
    );
    expect(screen.getByText(/Don’t pay again; we’re still checking/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Try again|Pay/ })).toBeNull();
  }, 20_000);

  it('accepting a changed price goes on to pay at the new price (SH-16, CART-006)', async () => {
    await openScanner('price-changed');
    await scanAndWait('Tomato paste 400 g');
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₦1,400' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pay ₦1,650' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pay ₦1,650 by card' }));
    await waitFor(() => {
      expect(paystack.opened).toHaveLength(1);
    });
    expect(lastPaystack().start.amountKobo).toBe(165_000);
  });
});

describe('receipt (SH-20, SH-23)', () => {
  async function paidReceipt() {
    const app = await toPay();
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₦2,350 by card' }));
    await waitFor(() => {
      expect(paystack.opened).toHaveLength(1);
    });
    lastPaystack().handlers.onSuccess('ref');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Show my receipt' }, { timeout: 10_000 }),
    );
    await screen.findByText('Paid · valid for exit');
    return app.router.state.location.pathname;
  }

  it('opens from the phone with no signal', async () => {
    const path = await paidReceipt();
    setScenario('offline');
    renderAt(path, 'offline');
    expect((await screen.findAllByText(/You’re offline. Saved on this phone at/)).length).toBe(1);
    expect(screen.getAllByText('Paid · valid for exit').length).toBeGreaterThan(1);
  }, 20_000);

  it('shows a used code crossed out, with what to do', async () => {
    const path = await paidReceipt();
    renderAt(path, 'receipt-used');
    await screen.findByText('Already used for exit');
    expect(screen.getByText(/This code was scanned at the exit at/)).toBeTruthy();
  }, 20_000);

  it('lists every item, and the saved cart is gone after paying', async () => {
    await paidReceipt();
    fireEvent.click(screen.getByRole('button', { name: 'All 2 items' }));
    const sheet = await screen.findByRole('dialog', { name: 'What you paid for' });
    expect(within(sheet).getByText('Spaghetti 500 g × 1')).toBeTruthy();
    await waitFor(() => {
      expect(localStorage.getItem('skipa.savedCart')).toBeNull();
    });
  }, 20_000);

  it('counts down on the phone: valid → under 5 minutes → expired', () => {
    const r = {
      exit: { status: 'valid' as const, validUntil: '2026-11-30T15:06:00Z' },
    } as Parameters<typeof receiptState>[0];
    const until = Date.parse('2026-11-30T15:06:00Z');
    expect(receiptState(r, until - EXPIRING_MS - 1)).toBe('valid');
    expect(receiptState(r, until - 60_000)).toBe('expiring');
    expect(receiptState(r, until + 1)).toBe('expired');
  });
});
