// Reconciliation against the MSW mocks (SD-Recon, PO-05–09, 12.3, 12.4): the daily three-way match
// with its figures; unmatched items with what can be done (retry the POS posting; head office
// resolves with a reason); the payout report beside the shift close; and the POS files.
import { HEAD_OFFICE, resetState, STAFF } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from './api.ts';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
const requests: { method: string; path: string; body: unknown }[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    const path = new URL(request.url).pathname;
    void request
      .clone()
      .text()
      .then((text) => {
        let body: unknown;
        try {
          body = text === '' ? undefined : (JSON.parse(text) as unknown);
        } catch {
          body = text;
        }
        requests.push({ method: request.method, path, body });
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

type Tab = 'unmatched' | 'payout';

async function open(tab: Tab | null, email: string = HEAD_OFFICE.email) {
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
  await router.navigate({ to: '/reconciliation', search: tab === null ? {} : { tab } });
  await screen.findByRole('heading', { name: 'Reconciliation' });
  return router;
}

const sent = (method: string, suffix: string) =>
  requests.filter((r) => r.method === method && r.path.endsWith(suffix));
const card = (ref: string) => screen.getByRole('article', { name: ref });

describe('daily match (PO-07)', () => {
  it('shows each day for the store, with yesterday’s items to look at and the POS failing', async () => {
    const router = await open(null);
    const table = await screen.findByRole('table', { name: 'Each day’s three-way match' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(14);
    // Today and yesterday wait for their payout; older days show it.
    expect(within(rows[0] as HTMLElement).getByText('Waiting')).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText('Mismatch')).toBeTruthy();
    expect(rows[2]?.textContent).not.toContain('Waiting');
    expect(screen.getByText('3 to look at')).toBeTruthy();
    expect(screen.getByText('Failing')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Unmatched/ }).textContent).toContain('4');
    // The last 30 days and this month's Skipa fees (gap 44), from the API's summary.
    expect(screen.getByText('Orders matched first time')).toBeTruthy();
    expect(await screen.findByText(/^(99\.\d|100\.0)%$/)).toBeTruthy();
    expect(screen.getByText('Skipa fees this month')).toBeTruthy();
    expect(screen.getByText('No Skipa fee during the pilot')).toBeTruthy();
    expect(screen.queryByText('Open items')).toBeNull();

    const investigate = within(rows[1] as HTMLElement).getByRole('button', {
      name: /^Investigate/,
    });
    fireEvent.click(investigate);
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ tab: 'unmatched' });
    });
    expect(await screen.findByRole('heading', { name: '3 items don’t match yet' })).toBeTruthy();
  });

  it('a manager sees their branch; the payout is a whole-store figure', async () => {
    await open(null, STAFF.store.email);
    const table = await screen.findByRole('table', { name: 'Each day’s three-way match' });
    expect(within(table).getAllByText('Whole store only').length).toBeGreaterThan(0);
    // No fees for a manager: their open items instead.
    expect(screen.getByText('Open items')).toBeTruthy();
    expect(screen.queryByText('Skipa fees this month')).toBeNull();
    expect(await screen.findByText(/^(99\.\d|100\.0)%$/)).toBeTruthy();
    expect(sent('GET', '/v1/store/reconciliation/summary').length).toBeGreaterThan(0);
  });
});

describe('unmatched items (12.3, 12.4, PO-05)', () => {
  it('retries a POS posting and resolves another with a reason', async () => {
    await open('unmatched');
    await screen.findByRole('heading', { name: '4 items don’t match yet' });
    const missing = card('SKP-IK-02219');
    expect(within(missing).getByText('Not in the POS')).toBeTruthy();
    // Which branch and day it's from (gap 45).
    expect(
      within(missing).getByText(/^Ikeja GRA · [A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}$/),
    ).toBeTruthy();
    expect(within(missing).getByText('Skipa pays (pilot agreement)')).toBeTruthy();
    fireEvent.click(within(missing).getByRole('button', { name: 'Retry SKP-IK-02219 now' }));
    await screen.findByText(
      'SKP-IK-02219 sent to the POS again. It clears when the next check finds it there.',
    );
    expect(sent('POST', '/items/0193a1f2-8888-7000-8000-000000000001/retry')).toHaveLength(1);

    fireEvent.click(
      within(card('SKP-LK-04711')).getByRole('button', { name: 'Mark SKP-LK-04711 resolved' }),
    );
    const dialog = await screen.findByRole('alertdialog', { name: 'Mark SKP-LK-04711 resolved?' });
    fireEvent.change(within(dialog).getByLabelText('What was done'), {
      target: { value: 'Refunded' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark resolved' }));
    expect(await within(dialog).findByText('Write at least 10 characters.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('What was done'), {
      target: { value: 'Shopper refunded the ₦1,200 difference at the desk.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark resolved' }));
    await screen.findByText('SKP-LK-04711 marked resolved.');
    expect(sent('POST', '/items/0193a1f2-8888-7000-8000-000000000003/resolve')[0]?.body).toEqual({
      reason: 'Shopper refunded the ₦1,200 difference at the desk.',
    });
    await screen.findByRole('heading', { name: '3 items don’t match yet' });

    fireEvent.click(screen.getByRole('radio', { name: 'Fixed' }));
    expect(await screen.findByRole('article', { name: 'SKP-LK-04711' })).toBeTruthy();
    // A settlement is the whole store's.
    expect(within(card('PSTK-SETTLE-3381')).getByText(/^Whole store · /)).toBeTruthy();
  });

  it('a manager can retry but head office resolves', async () => {
    await open('unmatched', STAFF.store.email);
    await screen.findByRole('heading', { name: '3 items don’t match yet' });
    expect(screen.queryByRole('article', { name: 'SKP-IK-02219' })).toBeNull();
    expect(within(card('SKP-LK-04711')).getByText('Head office marks this resolved')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /resolved$/ })).toBeNull();
  });
});

describe('payout and shift close (PO-06, PO-08)', () => {
  it('shows how a settled day ties, the till’s shift close and the POS files', async () => {
    await open('payout');
    expect(await screen.findByText('Paystack hasn’t paid this day out yet')).toBeTruthy();
    const days = screen.getByLabelText<HTMLSelectElement>('Day');
    fireEvent.change(days, { target: { value: days.options[2]?.value } });
    // The bank and the day Paystack paid out (gap 46).
    expect(
      await screen.findByText(
        /^Ties exactly to the GTBank payout of [A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}$/,
      ),
    ).toBeTruthy();
    const tie = screen.getByRole('region', { name: 'How the payout ties to sales' });
    expect(within(tie).getByText('To the GTBank account ending 2041')).toBeTruthy();
    expect(within(tie).getByText('Pilot · no fee')).toBeTruthy();

    const shift = await screen.findByRole('region', { name: 'Web app till · shift close' });
    expect(within(shift).getByText(/^Lekki Phase 1 · /)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Branch'), {
      target: { value: HEAD_OFFICE.branchIds[1] },
    });
    expect(await screen.findByText(/^Ikeja GRA · /)).toBeTruthy();

    const files = screen.getByRole('region', { name: 'POS files' });
    const sales = await within(files).findAllByRole('button', { name: /^Mark Sales and refunds/ });
    expect(sales).toHaveLength(1);
    fireEvent.click(sales[0] as HTMLElement);
    await screen.findByText(/^Sales and refunds · .+ marked as imported into the POS\.$/);
    expect(sent('POST', '/confirm')).toHaveLength(1);

    const saved: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    fireEvent.click(
      within(files).getAllByRole('button', { name: /^Download Shift close/ })[0] as HTMLElement,
    );
    await screen.findByText(/^Shift close · .+ downloaded\.$/);
    expect(saved[0]).toMatch(/^shift_close-\d{4}-\d{2}-\d{2}\.csv$/);
    click.mockRestore();
  });
});
