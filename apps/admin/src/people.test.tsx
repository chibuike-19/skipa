// Transactions (SA-Transactions: 11.1, 11.3) and Shoppers (SA-Shoppers: 11.1, RB-05) on the mocks.
import { resetState } from '@skipa/mocks';
import { setScenario } from '@skipa/mocks/scenarios';
import { createMockServer } from '@skipa/mocks/node';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createQueryClient } from './api.ts';
import { accessGrants } from './features/shoppers/grants.ts';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  cleanup();
  setScenario('default');
  resetState();
  accessGrants.clear();
});
afterAll(() => {
  server.close();
});

/** LK-04822, the pack's receipt fixture: card, paid, posted, cleared at exit. */
const FIXTURE_ORDER = '0193a1f2-4444-7000-8000-000000000001';
const ADA = '0193a1f2-0000-7000-8000-00000000d001';

async function openAt(path: string, heading?: string | RegExp) {
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText('Work email'), {
    target: { value: 'tolu@skipa.example' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: '482913' } });
  if (heading !== undefined) await screen.findByRole('heading', { name: heading, level: 1 });
  return router;
}

const bodyRows = async (name: RegExp) =>
  (await within(await screen.findByRole('table', { name })).findAllByRole('row')).slice(1);
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((c) => c.textContent);

describe('Transactions (SA-Transactions list)', () => {
  it('lists every store’s orders, newest first, with store, amount, channel and state', async () => {
    await openAt('/transactions', 'Transactions');
    fireEvent.change(screen.getByLabelText('When'), { target: { value: 'all' } });
    await waitFor(async () => {
      expect((await bodyRows(/Orders across every store/)).length).toBeGreaterThan(15);
    });
    const rows = await bodyRows(/Orders across every store/);
    const [first, second] = rows.map(cells);
    expect(first?.[0]).toBe('LK-04831');
    expect(first?.[1]).toBe('Adunni MartLekki Phase 1');
    // The channel sits under the amount.
    expect(first?.[3]).toBe('₦14,900Transfer');
    expect(second?.[0]).toBe('LK-04822');
    expect(second?.[3]).toBe('₦42,500Card');
    // Both organisations are listed.
    expect(rows.map(cells).some((c) => c[1]?.startsWith('Harbour Grocers'))).toBe(true);
  });

  it('shows Paystack’s state and the POS posting, filters by channel, and opens a trace (gaps 81–82)', async () => {
    const router = await openAt('/transactions', 'Transactions');
    fireEvent.change(screen.getByLabelText('When'), { target: { value: 'all' } });
    await waitFor(async () => {
      expect((await bodyRows(/Orders across every store/)).length).toBeGreaterThan(15);
    });
    const byReceipt = async (receipt: string) => {
      const row = (await bodyRows(/Orders across every store/)).find(
        (r) => cells(r)[0] === receipt,
      );
      if (row === undefined) throw new Error(`no row ${receipt}`);
      return cells(row);
    };
    // Paystack took a second payment (the shopper's refund says so); the till posted it.
    expect((await byReceipt('LK-04818')).slice(4, 6)).toEqual(['Charged twice', 'Posted']);
    // Ikeja's till has been failing: its sales today are queued after 5 tries.
    expect((await byReceipt('IK-01905')).slice(4, 6)).toEqual(['Verified', 'Failed × 5']);
    // Harbour takes an end-of-day file.
    const harbour = (await bodyRows(/Orders across every store/))
      .map(cells)
      .find((c) => c[1]?.startsWith('Harbour Grocers'));
    expect(harbour?.[5]).toBe('In end-of-day file');

    fireEvent.change(screen.getByLabelText('Channel'), { target: { value: 'bank_transfer' } });
    await waitFor(async () => {
      const rows = await bodyRows(/Orders across every store/);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => cells(r)[3]?.endsWith('Transfer'))).toBe(true);
    });
    fireEvent.change(screen.getByLabelText('Channel'), { target: { value: '' } });
    const row = (await bodyRows(/Orders across every store/)).find(
      (r) => cells(r)[0] === 'LK-04822',
    );
    fireEvent.click(within(row as HTMLElement).getByText('LK-04822'));
    await screen.findByRole('heading', { name: 'LK-04822', level: 1 });
    expect(router.state.location.pathname).toBe(`/transactions/${FIXTURE_ORDER}`);
  });

  it('filters by store and by the start of a reference', async () => {
    await openAt('/transactions', 'Transactions');
    fireEvent.change(screen.getByLabelText('When'), { target: { value: 'all' } });
    const store = screen.getByLabelText('Store');
    await within(store).findByRole('option', { name: 'Harbour Grocers' });
    fireEvent.change(store, { target: { value: '0193a1f2-0000-7000-8000-00000000000b' } });
    await waitFor(async () => {
      const rows = await bodyRows(/Orders across every store/);
      expect(rows.every((r) => cells(r)[1]?.startsWith('Harbour Grocers'))).toBe(true);
    });
    fireEvent.change(store, { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Search orders'), { target: { value: 'IK-' } });
    await waitFor(async () => {
      const rows = await bodyRows(/Orders across every store/);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => cells(r)[0]?.startsWith('IK-'))).toBe(true);
    });
  });

  it('no match says so and clears the filters', async () => {
    await openAt('/transactions', 'Transactions');
    fireEvent.change(screen.getByLabelText('Search orders'), { target: { value: 'ZZ-00000' } });
    await screen.findByText('No orders match');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>('Search orders').value).toBe('');
    });
  });

  it('empty: no orders today', async () => {
    setScenario('empty-states');
    await openAt('/transactions', 'Transactions');
    await screen.findByText('No orders today');
  });
});

describe('order trace (SA-Transactions trace, 11.3)', () => {
  it('shows the order from creation to exit on one screen, with Paystack and the POS', async () => {
    await openAt(`/transactions/${FIXTURE_ORDER}`, 'LK-04822');
    screen.getByText(/^Adunni Mart Lekki Phase 1 · ₦42,500 · Card/);
    // The request that made the order, for the API logs (gap 83).
    screen.getByText(/^request ID req_/);
    const journey = screen.getByRole('list', { name: /Everything that happened/ });
    const steps = within(journey)
      .getAllByRole('listitem')
      .map((li) => li.querySelector('b')?.textContent);
    // Check-in and cart come first (gap 83); the exit check stands in for "Walked out"; the POS
    // posting falls between paying and exit.
    expect(steps).toEqual([
      'Checked in',
      'Cart',
      'Order created',
      'Payment started',
      'Paid',
      'Posted',
      'Exit check',
    ]);
    within(journey).getByText('Entrance QR · web · chrome · app 1.4.2 · Lekki Phase 1');
    within(journey).getByText(/^8 items scanned in \d+ min$/);
    // Each step of the API's timeline carries its own request ID.
    expect(within(journey).getAllByText(/^req_/)).toHaveLength(3);
    within(journey).getByText('Exit check by Chidi O. · cleared');
    within(journey).getByText('Posted to the POS · sale 778102');

    const paystack = screen.getByRole('region', { name: 'Paystack' });
    within(paystack).getByText('T284917627');
    within(paystack).getByText('Card · 506099••4194');
    within(paystack).getByText('₦637.50');
    within(paystack).getByText('With the next settlement');
    const pos = screen.getByRole('region', { name: 'POS' });
    within(pos).getByText('Posted', { selector: 'dd' });
    within(pos).getByText('778102');
    screen.getByRole('region', { name: '8 items' });
  });

  it('an order with no receipt is not found, with a way back', async () => {
    await openAt('/transactions/0193a1f2-0000-7000-8000-0000000fffff');
    await screen.findByText('We can’t find that order');
    fireEvent.click(screen.getByRole('button', { name: 'Back to Transactions' }));
    await screen.findByRole('heading', { name: 'Transactions', level: 1 });
  });
});

describe('Shoppers (SA-Shoppers, RB-05)', () => {
  function find(text: string) {
    fireEvent.change(screen.getByLabelText(/Find a shopper by phone or receipt/), {
      target: { value: text },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
  }

  it('finds by phone, masked, and opens the details only with a reason', async () => {
    const router = await openAt('/shoppers', 'Shoppers');
    screen.getByText(/Names and full numbers stay hidden until you give a reason/);
    find('0803 123 4471');
    const [row] = await bodyRows(/Shoppers matching/);
    if (row === undefined) throw new Error('no row');
    expect(cells(row).slice(0, 6)).toEqual([
      'A.',
      '+234 803 *** 4471',
      '2',
      '11',
      '10',
      expect.any(String),
    ]);

    fireEvent.click(
      within(row).getByRole('button', { name: 'Open the shopper +234 803 *** 4471' }),
    );
    const gate = await screen.findByRole('alertdialog', {
      name: 'Why do you need this shopper’s details?',
    });
    fireEvent.click(within(gate).getByRole('button', { name: 'Open details' }));
    within(gate).getByText('Choose a reason', { selector: '[id$="-error"], p, span' });
    fireEvent.change(within(gate).getByLabelText('Reason'), {
      target: { value: 'Support ticket' },
    });
    fireEvent.click(within(gate).getByRole('button', { name: 'Open details' }));
    // "Support ticket" alone is 14 characters: enough for the API.
    await screen.findByRole('heading', { name: 'Ada Nwosu', level: 1 });
    expect(router.state.location.pathname).toBe(`/shoppers/${ADA}`);
    screen.getByText(/^Personal data open · reason: “Support ticket” · until \d{2}:\d{2}/);
    screen.getByText(
      /^\+234 803 123 4471 · joined .* · ada\.n@mail\.example · privacy notice v1\.2$/,
    );
  });

  it('shows the shopper’s figures to any admin, and their stores and orders only when open (gap 84)', async () => {
    await openAt(`/shoppers/${ADA}`, 'A.');
    const stat = (label: string) =>
      screen.getByText(label, { selector: 'span' }).parentElement?.textContent ?? '';
    expect(stat('Visits')).toMatch(/^Visits11At|^Visits11Across/);
    expect(stat('Total spent')).toMatch(/^Total spent₦[\d,]+(\.\d+)?Last visit /);
    expect(stat('Refunds')).toMatch(/^Refunds(None open|\d open)/);
    screen.getByText('2 devices signed in');
    // Masked: no stores, no orders, no consent.
    screen.getByText('Open the details to see which stores this shopper uses and their orders.');
    screen.getByText('Shown with the details open.');

    fireEvent.click(screen.getByRole('button', { name: 'Open details…' }));
    const gate = await screen.findByRole('alertdialog');
    fireEvent.change(within(gate).getByLabelText('Reason'), {
      target: { value: 'Support ticket' },
    });
    fireEvent.click(within(gate).getByRole('button', { name: 'Open details' }));
    await screen.findByRole('heading', { name: 'Ada Nwosu', level: 1 });
    const orders = await bodyRows(/This shopper’s orders at every store/);
    expect(orders.length).toBeGreaterThan(0);
    const consent = screen.getByRole('region', { name: 'Consent' });
    within(consent).getAllByText(/^(Shares details|Doesn’t share details)$/);
    // Stars split by store, named.
    expect(stat('Stars')).toMatch(/^Stars10\d+ \w/);
  });

  it('the reason and its reference are logged together', async () => {
    await openAt(`/shoppers/${ADA}`, 'A.');
    screen.getByText('Personal data hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Open details…' }));
    const gate = await screen.findByRole('alertdialog');
    fireEvent.change(within(gate).getByLabelText('Reason'), {
      target: { value: 'Chargeback or dispute' },
    });
    fireEvent.change(within(gate).getByLabelText(/Ticket, dispute or request reference/), {
      target: { value: 'DSP-3310' },
    });
    fireEvent.click(within(gate).getByRole('button', { name: 'Open details' }));
    await screen.findByText(/^Personal data open · reason: “Chargeback or dispute: DSP-3310”/);
    await screen.findByRole('heading', { name: 'Ada Nwosu', level: 1 });
  });

  it('finds by receipt number', async () => {
    await openAt('/shoppers', 'Shoppers');
    find('lk-04822');
    const [row] = await bodyRows(/Shoppers matching/);
    if (row === undefined) throw new Error('no row');
    expect(cells(row)[0]).toBe('N.');
  });

  it('a number that isn’t Nigerian is said under the field; no match says so', async () => {
    await openAt('/shoppers', 'Shoppers');
    find('12345');
    await screen.findByText('That isn’t a Nigerian phone number. Check it, or search by receipt.');
    find('0809 999 9999');
    await screen.findByText('No shopper found');
  });

  it('suspends an account with a reason; the shopper is signed out everywhere', async () => {
    await openAt(`/shoppers/${ADA}`, 'A.');
    fireEvent.click(screen.getByRole('button', { name: 'Suspend account…' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Suspend this account?' });
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), { target: { value: 'abuse' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Suspend account' }));
    within(dialog).getByText('Give a reason of at least 10 characters.');
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), {
      target: { value: 'Repeated chargeback abuse across stores' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Suspend account' }));
    await screen.findByText('Account suspended. The shopper was signed out everywhere.');
    await screen.findByText(/This account is suspended/);
    expect(screen.queryByRole('button', { name: 'Suspend account…' })).toBeNull();
  });

  it('an unknown shopper is not found', async () => {
    await openAt('/shoppers/0193a1f2-0000-7000-8000-0000000fffff');
    await screen.findByText('We can’t find that shopper');
  });
});
