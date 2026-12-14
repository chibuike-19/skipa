// After paying (SH-F05 05.2, 05.4–05.5; SH-F07; SH-21, SH-22, SH-24, SH-32, AD-02, AD-07): email the
// receipt, the exit, stars and rating, and refunds, on the mocks. Paystack is a fake the test drives.
import { emailedTo, exitReceipt, ratingFor, setScenario, type Scenario } from '@skipa/mocks';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { flushMutations } from '../features/outbox/mutations.ts';
import type { PaystackHandlers, PaystackStart } from '../features/pay/paystack.ts';
import type { LoadedReceipt } from '../features/receipt/receipt-cache.ts';
import {
  openScanner,
  renderAt,
  scanAndWait,
  sent,
  sentEvents,
  setOnline,
  setupMockApi,
  signInSeededShopper,
} from '../test/harness.tsx';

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
  setOnline(true);
});

/** Scan, pay, wait for Paid, open the receipt. Returns the receipt's path and ID. */
async function paidReceipt(scenario: Scenario = 'default') {
  const app = await openScanner(scenario);
  await scanAndWait('Spaghetti 500 g');
  fireEvent.click(screen.getByRole('button', { name: 'Pay ₦950' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Pay ₦950 by card' }));
  await waitFor(() => {
    expect(paystack.opened).toHaveLength(1);
  });
  paystack.opened[0]?.handlers.onSuccess('ref');
  fireEvent.click(
    await screen.findByRole('button', { name: 'Show my receipt' }, { timeout: 10_000 }),
  );
  await screen.findByText('Paid · valid for exit');
  const path = app.router.state.location.pathname;
  return { path, receiptId: path.split('/')[2] ?? '', router: app.router };
}

describe('the store’s receipt text (BR-02)', () => {
  it('shows the header above the receipt and the footer below it', async () => {
    await paidReceipt();
    const header = screen.getByText('Adunni Mart · Lekki Phase 1');
    const footer = screen.getByText(
      'Thank you for shopping with us. Returns at the service desk within 7 days.',
    );
    const card = screen.getByText('Paid · valid for exit');
    expect(header.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }, 20_000);
});

describe('email the receipt (SH-21, AD-02)', () => {
  it('sends by email only, with a key, and says where it went', async () => {
    const { receiptId } = await paidReceipt();
    fireEvent.click(screen.getByRole('button', { name: 'Email it to me' }));
    const sheet = await screen.findByRole('dialog', { name: 'Send your receipt' });
    expect(within(sheet).queryByText(/SMS/)).toBeNull();
    const field = within(sheet).getByLabelText(/Email address/);
    fireEvent.change(field, { target: { value: 'ada@' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Send receipt' }));
    await within(sheet).findByText('Enter an email address like name@example.com.');
    fireEvent.change(field, { target: { value: 'ada.n@mail.example' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Send receipt' }));
    await screen.findByText('Receipt sent by email');
    expect(screen.getByText('To ada.n@mail.example')).toBeTruthy();
    expect(emailedTo(receiptId)).toBe('ada.n@mail.example');
    const post = sent.find((r) => r.url.endsWith(`/v1/receipts/${receiptId}/email`));
    expect(post?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  }, 20_000);

  it('a failure says the receipt is still here (NOTIF-005)', async () => {
    await paidReceipt();
    setScenario('email-failed');
    fireEvent.click(screen.getByRole('button', { name: 'Email it to me' }));
    fireEvent.change(await screen.findByLabelText(/Email address/), {
      target: { value: 'ada.n@mail.example' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send receipt' }));
    await screen.findByText('We couldn’t email your receipt. It’s still here.');
  }, 20_000);
});

describe('after the exit (SH-24, ST-01)', () => {
  it('guest: all done, register to claim the star, rate the visit', async () => {
    const { path, receiptId } = await paidReceipt();
    exitReceipt(receiptId);
    renderAt(path);
    await screen.findByRole('heading', { name: 'You’re all done' });
    expect(screen.getByText(/Register in 30 seconds to keep this receipt/)).toBeTruthy();
    const send = screen.getByRole<HTMLButtonElement>('button', { name: 'Send rating' });
    expect(send).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('radio', { name: '4 of 5, Good' }));
    expect(screen.getByText('Good. Thanks! Add a comment if you like.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Anything to add/), { target: { value: 'Quick exit' } });
    fireEvent.click(send);
    await screen.findByText('Thanks for your rating');
    expect(ratingFor(receiptId)).toEqual({ score: 4, comment: 'Quick exit' });
    const events = await sentEvents();
    expect(events).toContainEqual(
      expect.objectContaining({ name: 'rating_submitted', properties: { score: 4 } }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'View receipt' }));
    await screen.findByText('Already used for exit');
  }, 20_000);

  it('once rated, Skipa home is the main button, and the used receipt leads home too', async () => {
    const { path, receiptId } = await paidReceipt();
    exitReceipt(receiptId);
    const { router } = renderAt(path);
    await screen.findByRole('heading', { name: 'You’re all done' });
    // Before rating, home is there for those who skip it.
    expect(screen.getByRole('button', { name: 'Go to Skipa home' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: '5 of 5, Excellent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send rating' }));
    await screen.findByText('Thanks for your rating');
    expect(screen.queryByRole('button', { name: 'Send rating' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View receipt' }));
    await screen.findByText('Already used for exit');
    fireEvent.click(screen.getByRole('button', { name: 'Go to Skipa home' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
  }, 20_000);

  it('the thanks stay when the receipt refreshes right after the rating is sent', async () => {
    const { path, receiptId } = await paidReceipt();
    exitReceipt(receiptId);
    const { queryClient } = renderAt(path);
    await screen.findByRole('heading', { name: 'You’re all done' });
    fireEvent.click(screen.getByRole('radio', { name: '4 of 5, Good' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send rating' }));
    await screen.findByText('Thanks for your rating');
    // What a live event, the stream opening or the poll does.
    await act(() => queryClient.refetchQueries({ queryKey: ['receipt', receiptId] }));
    const fresh = queryClient.getQueryData<LoadedReceipt>(['receipt', receiptId]);
    expect(fresh?.receipt).toMatchObject({ rating: 4, ratingPrompt: false });
    expect(screen.getByText('Thanks for your rating')).toBeTruthy();
    // It goes when the shopper opens the receipt.
    fireEvent.click(screen.getByRole('button', { name: 'View receipt' }));
    await screen.findByText('Already used for exit');
    expect(screen.queryByText('Thanks for your rating')).toBeNull();
  }, 20_000);

  it('once rated, opening the receipt again shows the receipt, not the rating (P4)', async () => {
    const { path, receiptId } = await paidReceipt();
    exitReceipt(receiptId);
    const { router } = renderAt(path);
    await screen.findByRole('heading', { name: 'You’re all done' });
    fireEvent.click(screen.getByRole('radio', { name: '4 of 5, Good' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send rating' }));
    await screen.findByText('Thanks for your rating');
    fireEvent.click(screen.getByRole('button', { name: 'Go to Skipa home' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    await router.navigate({ to: path });
    await screen.findByText('Already used for exit');
    expect(screen.queryByRole('heading', { name: 'You’re all done' })).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Request a refund' }).length).toBeGreaterThan(0);
  }, 20_000);

  it('registered: today’s star, and the email is filled in', async () => {
    await signInSeededShopper();
    const { path, receiptId } = await paidReceipt();
    fireEvent.click(screen.getByRole('button', { name: 'Email it to me' }));
    const field = await screen.findByLabelText<HTMLInputElement>(/Email address/);
    expect(field.value).toBe('ada.n@mail.example');
    exitReceipt(receiptId);
    renderAt(path);
    await screen.findByText('+1 star for today’s visit');
    expect(screen.queryByText(/Register in 30 seconds/)).toBeNull();
  }, 20_000);

  it('a rating with no signal is kept and sent later', async () => {
    const { path, receiptId } = await paidReceipt();
    exitReceipt(receiptId);
    renderAt(path);
    await screen.findByRole('heading', { name: 'You’re all done' });
    setOnline(false);
    fireEvent.click(screen.getByRole('radio', { name: '5 of 5, Excellent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send rating' }));
    await screen.findByText('Saved. We’ll send your rating when you’re back online.');
    expect(ratingFor(receiptId)).toBeUndefined();
    setOnline(true);
    await flushMutations();
    expect(ratingFor(receiptId)).toEqual({ score: 5 });
  }, 20_000);
});

describe('refunds (SH-22, SH-32, AD-07)', () => {
  it('requests a whole-order refund once, then shows its status', async () => {
    const { receiptId } = await paidReceipt();
    fireEvent.click(screen.getByRole('link', { name: 'Request a refund' }));
    await screen.findByRole('heading', { name: 'Request a refund' });
    expect(
      screen.getByText(/The store will pay you back directly .* Don’t share card details or PINs/),
    ).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Send request' });
    fireEvent.click(send);
    await screen.findByText('Choose what went wrong.');
    fireEvent.click(screen.getByRole('radio', { name: 'Charged twice' }));
    fireEvent.change(screen.getByLabelText(/Tell the store more/), {
      target: { value: 'Two debits on my statement' },
    });
    fireEvent.change(screen.getByLabelText(/Your email, for the store’s reply/), {
      target: { value: 'ada.n@mail.example' },
    });
    fireEvent.click(send);
    fireEvent.click(send);
    await screen.findByRole('heading', { name: 'Request sent' });
    await screen.findByText(/Adunni Mart usually replies within a day/);
    expect(screen.queryByText(/text you/i)).toBeNull();
    const posts = sent.filter((r) => r.url.endsWith(`/v1/receipts/${receiptId}/refund-requests`));
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0]?.body ?? '{}')).toMatchObject({
      reason: 'charged_twice',
      note: 'Two debits on my statement',
      contactEmail: 'ada.n@mail.example',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Back to receipt' }));
    await screen.findByRole('link', { name: 'Refund: Requested' });
  }, 20_000);

  it('“Paid” is the store paying back, as recorded by a manager', async () => {
    const { router } = await paidReceipt();
    fireEvent.click(screen.getByRole('link', { name: 'Request a refund' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Wrong price' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await screen.findByRole('heading', { name: 'Request sent' });
    const refundPath = router.state.location.pathname;
    expect(refundPath).toMatch(/^\/refunds\/[0-9a-f-]+$/);
    renderAt(refundPath, 'refund-paid');
    await screen.findByRole('heading', { name: 'Refund paid by the store' });
    expect(screen.getByText(/₦950 was paid back by the store by bank transfer on/)).toBeTruthy();
    expect(screen.getByText(/Recorded by Bisi Kalu/)).toBeTruthy();
    expect(screen.queryByText(/Paystack|card ending/)).toBeNull();
  }, 20_000);

  it('a request with no signal is kept and sent later', async () => {
    const { receiptId } = await paidReceipt();
    fireEvent.click(screen.getByRole('link', { name: 'Request a refund' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Item missing or damaged' }));
    setScenario('offline');
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await screen.findByText('Saved. We’ll send your request when you’re back online.');
    setScenario('default');
    await flushMutations();
    const posts = sent.filter((r) => r.url.endsWith(`/v1/receipts/${receiptId}/refund-requests`));
    // One try offline, one when back: the same key and clientRequestId both times.
    expect(posts.length).toBeGreaterThanOrEqual(1);
    const ids = new Set(
      posts.map((p) => (JSON.parse(p.body) as { clientRequestId: string }).clientRequestId),
    );
    expect(ids.size).toBe(1);
    expect(new Set(posts.map((p) => p.idempotencyKey)).size).toBe(1);
  }, 20_000);
});
