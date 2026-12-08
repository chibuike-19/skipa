// Receipts against the MSW mocks (SD-Receipts, SD-02, SD-05, CS-01): the list for the person's
// branches with search, period, channel, status and amount kept in the address; flagged exits;
// one receipt's items, payment, exit check, refund, chargeback and timeline; and a full refund
// started from the receipt.
import { HEAD_OFFICE, resetState, STAFF } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createQueryClient } from './api.ts';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
const requests: { method: string; url: URL; body: unknown }[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    void request
      .clone()
      .text()
      .then((text) => {
        requests.push({
          method: request.method,
          url,
          body: text === '' ? undefined : (JSON.parse(text) as unknown),
        });
      });
  });
});
beforeEach(() => {
  requests.length = 0;
  setScenario('default');
  for (const id of [STAFF.store.id, HEAD_OFFICE.id])
    localStorage.setItem(`skipa.tour.dashboard.${id}`, 'completed');
});
afterEach(() => {
  cleanup();
  resetState();
  localStorage.clear();
});
afterAll(() => {
  server.close();
});

type Search = Record<string, string>;

async function open(to: string, search: Search = {}, email: string = STAFF.store.email) {
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: ['/'] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText('Work email'), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: '482913' } });
  await screen.findByRole('heading', { name: 'Live view' });
  await router.navigate({ to, search } as never);
  return router;
}

const listed = () =>
  within(screen.getByRole('table'))
    .queryAllByRole('button', { name: /^Open receipt / })
    .map((b) => b.textContent);
const row = (receipt: string) => {
  const tr = screen.getByRole('button', { name: `Open receipt ${receipt}` }).closest('tr');
  if (tr === null) throw new Error(`no row for ${receipt}`);
  return tr;
};
const lastList = () => requests.filter((r) => r.url.pathname === '/v1/store/receipts').at(-1);

describe('the list (SD-05)', () => {
  it('starts with today at the manager’s branch, newest first', async () => {
    await open('/receipts');
    await screen.findByRole('heading', { name: 'Receipts' });
    await waitFor(() => {
      expect(lastList()).toBeDefined();
    });
    const q = lastList()?.url.searchParams;
    expect(q?.get('branchId')).toBe(STAFF.store.branchIds[0]);
    expect(q?.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(q?.get('to')).toBe(q?.get('from'));
  });

  it('shows every receipt over all time: flagged exits, statuses, no other branch', async () => {
    await open('/receipts', { period: 'all' });
    await screen.findByRole('button', { name: 'Open receipt LK-04831' });
    const numbers = listed();
    expect(numbers[0]).toBe('LK-04831');
    expect(numbers).not.toContain('IK-01902');
    expect(numbers).not.toContain('VI-01377');
    // The exit result in words (gap 39) and the shopper's store label (gap 38).
    expect(within(row('LK-04821')).getByText('Mismatch')).toBeTruthy();
    expect(row('LK-04821').getAttribute('data-tone') ?? row('LK-04821').className).toMatch(
      /mismatch/,
    );
    expect(within(row('LK-04831')).getByText('Shopper · 803 *** 8747')).toBeTruthy();
    expect(within(row('LK-04818')).getByText('Refund requested')).toBeTruthy();
    expect(within(row('LK-04760')).getByText('Disputed')).toBeTruthy();
    expect(within(row('LK-04711')).getByText('Refunded')).toBeTruthy();
    expect(screen.getByText(/Lekki Phase 1 · all time · \d+ receipts · ₦/)).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Branch' })).toBeNull();
  });

  it('searches by the start of a receipt number; the address keeps it', async () => {
    const router = await open('/receipts', { period: 'all' });
    await screen.findByRole('button', { name: 'Open receipt LK-04831' });
    fireEvent.change(screen.getByLabelText('Search receipts'), { target: { value: 'LK-0482' } });
    await waitFor(() => {
      expect(listed()).toEqual(['LK-04822', 'LK-04821']);
    });
    expect(router.state.location.search).toMatchObject({ q: 'LK-0482', period: 'all' });

    fireEvent.change(screen.getByLabelText('Search receipts'), { target: { value: 'LK-0499' } });
    expect(await screen.findByText('No receipts match “LK-0499”')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    await screen.findByRole('button', { name: 'Open receipt LK-04831' });
  });

  it('finds a receipt by its amount or the last 4 digits of the phone (gap 40)', async () => {
    await open('/receipts', { period: 'all' });
    await screen.findByRole('button', { name: 'Open receipt LK-04831' });
    const amount = within(row('LK-04831')).getByText(/^₦[\d,]+$/).textContent;
    fireEvent.change(screen.getByLabelText('Search receipts'), { target: { value: amount } });
    await waitFor(() => {
      expect(listed()).toContain('LK-04831');
      expect(listed().every((n) => within(row(n)).queryByText(amount) !== null)).toBe(true);
    });
    fireEvent.change(screen.getByLabelText('Search receipts'), { target: { value: '8747' } });
    await waitFor(() => {
      expect(listed()).toEqual(['LK-04831']);
    });
    // The heading counts what matches, across every page (gap 41).
    expect(screen.getByText(/· 1 receipt · ₦/)).toBeTruthy();
  });

  it('filters by status, channel and amount', async () => {
    await open('/receipts', { period: 'all' });
    await screen.findByRole('button', { name: 'Open receipt LK-04831' });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'refund_requested' } });
    await waitFor(() => {
      expect(listed().sort()).toEqual(['LK-04809', 'LK-04815', 'LK-04818']);
    });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Channel'), { target: { value: 'ussd' } });
    await waitFor(() => {
      expect(listed().sort()).toEqual(['LK-04807', 'LK-04818']);
    });
    fireEvent.change(screen.getByLabelText('To (₦)'), { target: { value: '12,450' } });
    fireEvent.blur(screen.getByLabelText('To (₦)'));
    await waitFor(() => {
      expect(listed()).toEqual(['LK-04818']);
    });
    expect(lastList()?.url.searchParams.get('maxKobo')).toBe('1245000');
  });

  it('head office sees every branch, with a Branch column', async () => {
    await open('/receipts', { period: 'all' }, HEAD_OFFICE.email);
    await screen.findByRole('button', { name: 'Open receipt IK-01902' });
    expect(screen.getByRole('columnheader', { name: 'Branch' })).toBeTruthy();
    expect(within(row('IK-01902')).getByText('Ikeja GRA')).toBeTruthy();
    expect(listed()).not.toContain('VI-01377');
  });
});

describe('one receipt (SD-02, CS-01)', () => {
  it('shows the items, payment, exit check and timeline; refunds it in full', async () => {
    await open('/receipts', { period: 'all' });
    fireEvent.click(await screen.findByRole('button', { name: 'Open receipt LK-04821' }));
    await screen.findByRole('heading', { name: 'LK-04821', level: 1 });
    const exit = screen.getByRole('region', { name: 'Exit check' });
    expect(within(exit).getByText('Mismatch')).toBeTruthy();
    expect(within(exit).getByText('Needs a check, High basket value')).toBeTruthy();
    expect(
      within(exit).getByText('Second bottle of red wine in the bag, not on the receipt'),
    ).toBeTruthy();
    const payment = screen.getByRole('region', { name: 'Payment' });
    expect(within(payment).getByText(/^Card 506099••••\d{4}$/)).toBeTruthy();
    expect(within(payment).getByText(/^Posted · sale \d+ · \d\d:\d\d$/)).toBeTruthy();
    const timeline = screen.getByRole('list', { name: 'What happened to this order, in order' });
    expect(
      within(timeline)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      expect.stringContaining('Order created'),
      expect.stringContaining('Payment started'),
      expect.stringContaining('Paid'),
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Refund in full' }));
    const dialog = await screen.findByRole('alertdialog', { name: /Refund this order in full/ });
    fireEvent.change(within(dialog).getByLabelText('Reason (logged)'), {
      target: { value: 'item_missing' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Refund in full' }));
    await screen.findByText('Refund started for LK-04821. It’s on the Refunds page.');
    const refund = requests.find(
      (r) => r.method === 'POST' && r.url.pathname === '/v1/store/refunds',
    );
    expect(refund?.body).toMatchObject({ reason: 'item_missing' });
    await waitFor(() => {
      expect(screen.getByText(/^Refund approved, to record · ₦/)).toBeTruthy();
    });
    expect(screen.queryByRole('button', { name: 'Refund in full' })).toBeNull();
  });

  it('a chargeback shows what Skipa did and when Paystack decides', async () => {
    await open('/receipts', { period: 'all', q: 'LK-04760' });
    fireEvent.click(await screen.findByRole('button', { name: 'Open receipt LK-04760' }));
    expect(await screen.findByText('Chargeback raised by the card issuer · ₦31,300')).toBeTruthy();
    expect(screen.getByText(/Reason: “Goods not received”\. Skipa sent the receipt/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Refund in full' })).toBeNull();
  });

  it('another store’s receipt is not found', async () => {
    await open('/receipts/0193a1f2-7777-7000-8000-000000000199');
    expect(await screen.findByText('We can’t find that receipt')).toBeTruthy();
  });
});
