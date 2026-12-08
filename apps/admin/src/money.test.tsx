// Refunds and disputes (SA-Refunds), Reconciliation (SA-Recon) and Billing (SA-Billing, with the
// chargeback reserve and what stores owe) on the mocks.
import { resetState } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createQueryClient } from './api.ts';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  cleanup();
  setScenario('default');
  resetState();
});
afterAll(() => {
  server.close();
});

async function signInAt(path: string, heading: string) {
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
  await screen.findByRole('heading', { level: 1, name: heading });
  return router;
}

const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((c) => c.textContent);

async function rowsOf(name: RegExp) {
  const table = await screen.findByRole('table', { name });
  await waitFor(() => {
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(1);
  });
  return within(table).getAllByRole('row').slice(1);
}

const rowWith = (rows: HTMLElement[], text: string) => {
  const row = rows.find((r) => r.textContent.includes(text));
  if (row === undefined) throw new Error(`no row with ${text}`);
  return row;
};

describe('Refunds and disputes (SA-Refunds)', () => {
  it('lists every store’s chargebacks with evidence, deadline, who pays and status', async () => {
    await signInAt('/disputes', 'Refunds and disputes');
    const rows = await rowsOf(/Chargebacks: All/);
    expect(rows).toHaveLength(7);
    const harbour = rowWith(rows, 'SKP-VI-00912');
    const [order, amount, reason, deadline, who, status] = cells(harbour);
    // Gap 85: the store and the date raised; gap 87: why the upload failed and how often.
    expect(order).toMatch(
      /^SKP-VI-00912Harbour Grocers · Victoria IslandRaised \d{1,2} [A-Z][a-z]{2} \d{4}$/,
    );
    expect(amount).toBe('₦46,200');
    expect(reason).toMatch(
      /^Goods not receivedUpload failed × 3 · last \d{2}:\d{2}Paystack: the evidence upload timed out.*Send evidence again$/,
    );
    expect(deadline).toMatch(/^In (5|6) h/);
    expect(who).toBe('Store');
    expect(status).toBe('Open');
    expect(cells(rowWith(rows, 'SKP-IK-01877'))).toContain('Skipa (system fault)');
    expect(cells(rowWith(rows, 'SKP-SU-00377'))).toContain('Accepted, not answered');
    // The order opens its trace.
    expect(
      within(harbour).getByRole('link', { name: 'Trace SKP-VI-00912' }).getAttribute('href'),
    ).toBe('/transactions/0193a1f2-e1e1-7000-8000-000000000001');
  });

  it('shows the figures and filters by state in the URL', async () => {
    const router = await signInAt('/disputes', 'Refunds and disputes');
    expect(await screen.findByText('1 due within a day')).toBeTruthy();
    expect(screen.getByText('1 of 4')).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('tab', { name: /With the bank/ }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ tab: 'bank' });
    });
    const rows = await rowsOf(/Chargebacks: With the bank/);
    expect(rows.map((r) => cells(r)[0]?.slice(0, 12))).toEqual(['SKP-SU-00391', 'SKP-LK-04760']);
  });

  it('sends evidence again for an open chargeback whose upload failed, once', async () => {
    await signInAt('/disputes?tab=open', 'Refunds and disputes');
    const rows = await rowsOf(/Chargebacks: Open/);
    expect(rows).toHaveLength(1);
    fireEvent.click(
      within(rowWith(rows, 'SKP-VI-00912')).getByRole('button', { name: 'Send evidence again' }),
    );
    expect(
      await screen.findByText(
        'Evidence for SKP-VI-00912 queued. It goes to Paystack within a minute.',
      ),
    ).toBeTruthy();
    // Next read: the evidence went; the chargeback is with the bank, no button left.
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Send evidence again' })).toBeNull();
    });
    fireEvent.mouseDown(screen.getByRole('tab', { name: /With the bank/ }));
    const bank = await rowsOf(/Chargebacks: With the bank/);
    expect(cells(rowWith(bank, 'SKP-VI-00912'))[2]).toMatch(/^Goods not receivedEvidence sent /);
  });

  it('lists every store’s refunds with who pays, and narrows to Skipa (gap 86)', async () => {
    await signInAt('/disputes', 'Refunds and disputes');
    const rows = await rowsOf(/Refunds at every store/);
    const bodes = cells(rowWith(rows, 'BS-00377'));
    expect(bodes.slice(1)).toEqual([
      'BS-00377Bode’s Supermarket',
      '₦9,800',
      'Wrong price',
      'Skipa (system fault)',
      expect.stringMatching(/^RefundedPaid /) as string,
    ]);
    expect(cells(rowWith(rows, 'VI-01341')).slice(1, 5)).toEqual([
      'VI-01341Harbour Grocers · Victoria Island',
      '₦6,400',
      'Item missing or damaged',
      'Store',
    ]);
    expect(cells(rowWith(rows, 'LK-04818'))[1]).toBe('LK-04818Adunni Mart · Lekki Phase 1');

    fireEvent.change(screen.getByLabelText('Who pays'), { target: { value: 'skipa' } });
    const skipa = await rowsOf(/Refunds at every store, newest first: Skipa/);
    expect(skipa.every((r) => r.textContent.includes('Skipa (system fault)'))).toBe(true);
    expect(skipa.some((r) => r.textContent.includes('VI-01341'))).toBe(false);
    expect(screen.getByText(/^Skipa pays ₦[\d,]+ across \d+ refunds shown$/)).toBeTruthy();
  });

  it('says so when there are none', async () => {
    setScenario('empty-states');
    await signInAt('/disputes', 'Refunds and disputes');
    expect(await screen.findByText('No chargebacks yet')).toBeTruthy();
    expect(await screen.findByText('No refunds yet')).toBeTruthy();
  });
});

describe('Reconciliation (SA-Recon)', () => {
  it('shows every store’s last 7 days and the day picked', async () => {
    const router = await signInAt('/reconciliation', 'Reconciliation');
    const rows = await rowsOf(/Each store’s match status/);
    expect(rows.map((r) => cells(r)[0])).toEqual([
      'Adunni Mart',
      'Harbour Grocers',
      'Bode’s Supermarket',
      'Eko Fresh Market',
    ]);
    const adunni = cells(rowWith(rows, 'Adunni Mart'));
    // Yesterday: three open items (SD-Recon); five days back one resolved.
    expect(adunni[7]).toBe('3');
    expect(adunni[3]).toBe('Fixed');
    expect(cells(rowWith(rows, 'Harbour Grocers'))[7]).toBe('…');
    expect(cells(rowWith(rows, 'Eko Fresh Market')).slice(1, 8)).toEqual(Array(7).fill('—'));

    // Yesterday's figures at first; Bode's missed sale five days back.
    const day = await rowsOf(/Each store’s figures for/);
    expect(cells(rowWith(day, 'Adunni Mart')).slice(-3)).toEqual(['Due', '3', 'Unmatched']);
    const bodes = within(rowWith(rows, 'Bode’s Supermarket')).getAllByRole('button');
    fireEvent.click(bodes[2] as HTMLElement);
    await waitFor(() => {
      expect(router.state.location.search).toHaveProperty('date');
    });
    const picked = await rowsOf(/Each store’s figures for/);
    const b = cells(rowWith(picked, 'Bode’s'));
    expect(b[4]).toBe('₦2,650');
    expect(b.slice(-2)).toEqual(['1', 'Unmatched']);
  });

  it('lists every store’s unmatched items and runs a day again (gaps 88–89)', async () => {
    await signInAt('/reconciliation', 'Reconciliation');
    const items = await rowsOf(/Every store’s unmatched items still open/);
    const bodes = cells(rowWith(items, 'SKP-SU-00402'));
    expect(bodes.slice(1)).toEqual([
      'Bode’s Supermarket',
      'SKP-SU-00402',
      'Not in the POSNot in the end-of-day file the POS sent back.',
      '₦2,650',
      'Store',
    ]);
    expect(cells(rowWith(items, 'SKP-IK-02219')).slice(1, 3)).toEqual([
      'Adunni MartIkeja GRA',
      'SKP-IK-02219',
    ]);

    fireEvent.click(screen.getByRole('button', { name: /^Run .+ again$/ }));
    expect(
      await screen.findByText(/queued again for 3 stores\. The figures update in about a minute\./),
    ).toBeTruthy();
  });
});

describe('Billing (SA-Billing)', () => {
  it('shows last month’s fee per store, and a month whose split didn’t match', async () => {
    await signInAt('/billing', 'Billing');
    const rows = await rowsOf(/Fee statements for/);
    const harbour = cells(rowWith(rows, 'Harbour Grocers'));
    expect(harbour).toEqual([
      'Harbour Grocers',
      'Paid',
      '2%',
      '₦21,714,000',
      '₦434,280',
      '₦434,280',
      'Deducted at settlement',
    ]);
    expect(cells(rowWith(rows, 'Adunni Mart')).slice(1, 3)).toEqual(['Pilot to 28 Feb 2027', '—']);
    expect(cells(rowWith(rows, 'Adunni Mart'))[6]).toBe('Pilot · no fee');
    expect(screen.getByText('Matches the fee')).toBeTruthy();
    expect(screen.queryByText(/Refunds reverse the fee/)).toBeNull();

    const month = screen.getByLabelText<HTMLSelectElement>('Month');
    fireEvent.change(month, { target: { value: month.options[1]?.value } });
    const before = await screen.findByText('₦1,280 short of the fee');
    expect(before).toBeTruthy();
    const older = await rowsOf(/Fee statements for/);
    expect(cells(rowWith(older, 'Harbour Grocers'))[6]).toBe('Doesn’t match the split');
  });

  it('lists the chargeback reserve and adds an entry with a note', async () => {
    await signInAt('/billing/chargeback-reserve', 'Billing');
    const rows = await rowsOf(/Reserve entries/);
    expect(rows).toHaveLength(5);
    expect(cells(rows[0] as HTMLElement).slice(1)).toEqual([
      'Recovered from a store',
      '+₦9,800',
      'Bode’s paid SKP-SU-00377 back by transfer',
      '₦474,100',
    ]);
    expect(screen.getByText('Low-water mark ₦100,000')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add an entry' }));
    const panel = await screen.findByRole('dialog', { name: 'Add a reserve entry' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Add entry' }));
    expect(within(panel).getByText('Enter an amount in naira, more than ₦0.')).toBeTruthy();
    expect(
      within(panel).getByText('Say what the entry is for, in at least 5 characters.'),
    ).toBeTruthy();

    fireEvent.click(within(panel).getByRole('radio', { name: /Adjustment/ }));
    fireEvent.change(within(panel).getByLabelText('Amount (₦)'), {
      target: { value: '-400,000' },
    });
    fireEvent.change(within(panel).getByLabelText('What it’s for'), {
      target: { value: 'Moved to the operating account' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Add entry' }));
    expect(await screen.findByText('Adjustment of −₦400,000 added.')).toBeTruthy();
    expect(
      screen.getByText(
        'The reserve is ₦74,100, below its ₦100,000 low-water mark. Top it up so lost chargebacks stay covered.',
      ),
    ).toBeTruthy();
    expect(cells((await rowsOf(/Reserve entries/))[0] as HTMLElement).slice(1)).toEqual([
      'Adjustment',
      '−₦400,000',
      'Moved to the operating account',
      '₦74,100',
    ]);
  });

  it('lists what stores owe, opens what’s behind it and records a payment (gap 90)', async () => {
    await signInAt('/billing/receivables', 'Billing');
    const rows = await rowsOf(/What each store owes/);
    expect(rows.map(cells)).toEqual([
      [
        'Harbour Grocers',
        '₦18,500',
        '1',
        expect.stringMatching(/^Chargeback \+₦18,500 · /) as string,
        'Record a payment',
      ],
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Open what Harbour Grocers owes' }));
    const panel = await screen.findByRole('dialog', { name: 'Harbour Grocers' });
    expect(within(panel).getByText('Owes ₦18,500')).toBeTruthy();
    const list = within(panel).getByRole('list', { name: 'Behind the balance' });
    expect(within(list).getAllByRole('listitem')[0]?.textContent).toMatch(
      /^ChargebackSKP-VI-00744.*Chargeback lost\+₦18,500$/,
    );

    // Checked here first: more than owed, and a reason too short.
    const amount = within(panel).getByLabelText('Amount paid');
    fireEvent.change(amount, { target: { value: '20,000' } });
    fireEvent.change(within(panel).getByLabelText('How and when it paid'), {
      target: { value: 'paid' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Record payment' }));
    expect(within(panel).getByText('Enter an amount above ₦0, no more than ₦18,500')).toBeTruthy();
    expect(
      within(panel).getByText('Say how and when it paid, in 10 characters or more'),
    ).toBeTruthy();

    fireEvent.change(amount, { target: { value: '8,500' } });
    fireEvent.change(within(panel).getByLabelText('How and when it paid'), {
      target: { value: 'Bank transfer, ref 000987654321' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Record payment' }));
    expect(await screen.findByText('₦8,500 recorded as paid by Harbour Grocers.')).toBeTruthy();
    await waitFor(async () => {
      expect(cells((await rowsOf(/What each store owes/))[0] as HTMLElement)[1]).toBe('₦10,000');
    });
  });
});
