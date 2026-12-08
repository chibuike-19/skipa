// Data and privacy against the MSW mocks (SD-Privacy; RB-04, RB-05, RB-07, NF-16, SD-05): head
// office sees shopper requests with their due dates, Skipa's access with reasons, the audit log by
// kind with before and after, and every export with its rows and file; a manager sees only the
// exports they made, and the rest of the API is never asked.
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
const calls: URL[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    calls.push(new URL(request.url));
  });
});
beforeEach(() => {
  calls.length = 0;
  setScenario('default');
  for (const id of [STAFF.store.id, HEAD_OFFICE.id])
    localStorage.setItem(`skipa.tour.dashboard.${id}`, 'completed');
});
afterEach(() => {
  cleanup();
  resetState();
  localStorage.clear();
  vi.restoreAllMocks();
});
afterAll(() => {
  server.close();
});

async function open(path: string, email: string = HEAD_OFFICE.email) {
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
  await router.navigate({ href: path });
  await screen.findByRole('heading', { name: 'Data and privacy', level: 1 });
  return router;
}

const rowOf = (table: HTMLElement, text: string | RegExp) => {
  const tr = within(table).getAllByText(text)[0]?.closest('tr');
  if (tr === null || tr === undefined) throw new Error(`no row for ${String(text)}`);
  return tr;
};

describe('data and privacy', () => {
  it('shows shopper requests with what they asked and when they are due', async () => {
    await open('/privacy');
    const table = await screen.findByRole('table', { name: 'Shopper data requests' });
    expect(screen.getByRole('tab', { name: /^Shopper requests/, selected: true })).toBeTruthy();
    // Three open requests: the count on the tab.
    expect(screen.getByRole('tab', { name: /^Shopper requests/ }).textContent).toContain('3');
    expect(within(table).getAllByRole('row')).toHaveLength(6);
    const deletion = rowOf(table, 'Delete their account');
    expect(within(deletion).getByText(/· 27 days left$/)).toBeTruthy();
    expect(within(deletion).getByText('New')).toBeTruthy();
    // Who asked (gap 67): a name if they share it with the store, else their masked number.
    expect(within(deletion).getByText('+234 803 *** 4521')).toBeTruthy();
    expect(within(rowOf(table, 'Ngozi Adeyemi')).getByText('In progress')).toBeTruthy();
    // Received 27 days ago: due in 3 days, flagged.
    expect(within(table).getByText(/· 3 days left$/)).toBeTruthy();
    // When each was done; a deleted account is a former shopper.
    expect(within(table).getAllByText(/^Done \d{1,2} [A-Z][a-z]{2}/)).toHaveLength(2);
    expect(within(rowOf(table, 'Former shopper')).getByText(/^Done /)).toBeTruthy();
  });

  it('lists Skipa access with reasons, and the audit log by kind with before and after', async () => {
    const router = await open('/privacy?tab=access');
    const access = await screen.findByRole('table', { name: 'Skipa staff access' });
    const ticket = rowOf(access, /^Ticket #1042/);
    expect(within(ticket).getByText('A shopper’s details')).toBeTruthy();
    // Whose data (gap 69): the shopper by the store label, or the order.
    expect(within(ticket).getByText('Ngozi Adeyemi')).toBeTruthy();
    expect(within(rowOf(access, 'Receipts')).getByText('SKP-LK-04402')).toBeTruthy();
    expect(within(rowOf(access, 'Your dashboard, as your store')).getByText('—')).toBeTruthy();

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Audit log' }));
    const audit = await screen.findByRole('table', { name: 'Audit log' });
    expect(router.state.location.search).toEqual({ tab: 'audit' });
    const off = rowOf(audit, 'Switched off Skipa · Lekki Phase 1');
    expect(within(off).getByText('On')).toBeTruthy();
    expect(within(off).getByText('Off')).toBeTruthy();
    expect(within(off).getByText('POS down at the tills')).toBeTruthy();
    const threshold = rowOf(audit, 'Changed settings · Lekki Phase 1');
    expect(within(threshold).getByText('₦20,000')).toBeTruthy();
    expect(within(threshold).getByText('₦25,000')).toBeTruthy();
    // 60 entries: 50, then the rest.
    expect(within(audit).getAllByRole('row')).toHaveLength(51);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await waitFor(() => {
      expect(within(audit).getAllByRole('row')).toHaveLength(61);
    });

    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'refunds' } });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ tab: 'audit', kind: 'refunds' });
    });
    await waitFor(() => {
      expect(
        calls.some(
          (u) => u.pathname === '/v1/store/audit-log' && u.searchParams.get('action') === 'refund.',
        ),
      ).toBe(true);
    });
    const refunds = await screen.findByRole('table', { name: 'Audit log' });
    await waitFor(() => {
      expect(within(refunds).getAllByRole('row')).toHaveLength(2);
    });
    expect(within(refunds).getByText('Approved a refund · Lekki Phase 1')).toBeTruthy();
    expect(within(refunds).getByText('Approved · Amount: ₦12,450')).toBeTruthy();
  });

  it('lists every export with its rows and file; a new one joins the list', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await open('/privacy?tab=exports');
    const table = await screen.findByRole('table', { name: 'Exports' });
    // The store's exports (gap 61), newest first, with rows and format (gap 70).
    await waitFor(() => {
      expect(within(table).getAllByRole('row')).toHaveLength(5);
    });
    const mine = rowOf(table, /^Receipts · all branches · /);
    expect(within(mine).getByText(HEAD_OFFICE.name)).toBeTruthy();
    expect(within(mine).getByText('1,163')).toBeTruthy();
    expect(within(mine).getByText('CSV')).toBeTruthy();
    const ikeja = rowOf(table, /^Receipts · Ikeja GRA · /);
    expect(within(ikeja).getByText('Musa Ibrahim')).toBeTruthy();
    expect(within(ikeja).getByRole('button', { name: /^Download again: Receipts/ })).toBeTruthy();
    // Past its 24 hours, the file is gone.
    const old = rowOf(table, /^Shoppers · all branches · all dates$/);
    expect(within(old).getByText('Expired')).toBeTruthy();
    expect(within(old).queryByRole('button')).toBeNull();
    fireEvent.click(within(mine).getByRole('button', { name: /^Download again: Receipts/ }));
    expect(await screen.findByText(/^Saved as skipa-receipts-.+\.csv\.$/)).toBeTruthy();

    // Export the audit log from its tab; it's then first on the list.
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Audit log' }));
    await screen.findByRole('table', { name: 'Audit log' });
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create export' }));
    await within(dialog).findByRole('button', { name: 'Download CSV' }, { timeout: 5000 });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Exports' }));
    const after = await screen.findByRole('table', { name: 'Exports' });
    await waitFor(() => {
      expect(within(after).getAllByRole('row')).toHaveLength(6);
    });
    const tr = within(after).getAllByRole('row')[1];
    if (tr === undefined) throw new Error('no export row');
    expect(within(tr).getByText(/^Audit log · all branches · /)).toBeTruthy();
    expect(within(tr).getByText(HEAD_OFFICE.name)).toBeTruthy();
    fireEvent.click(within(tr).getByRole('button', { name: /^Download again: Audit log/ }));
    expect(await screen.findByText(/^Saved as skipa-audit_log-.+\.csv\.$/)).toBeTruthy();
  });

  it('shows a manager only the exports they made, and asks nothing else', async () => {
    await open('/privacy', STAFF.store.email);
    expect(
      screen.getByText(
        'Shopper requests, the Skipa access log and the audit log are for head office. Here are the exports you made.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('tab')).toBeNull();
    const table = await screen.findByRole('table', { name: 'Exports' });
    await waitFor(() => {
      expect(within(table).getAllByRole('row')).toHaveLength(2);
    });
    const row = rowOf(table, /^Exit checks · Lekki Phase 1 · /);
    expect(within(row).getByText(STAFF.store.name)).toBeTruthy();
    expect(within(row).getByText('412')).toBeTruthy();
    expect(within(row).getByText('Expired')).toBeTruthy();
    expect(
      calls.some((u) => /\/v1\/store\/(data-requests|audit-log|admin-access-log)/.test(u.pathname)),
    ).toBe(false);
  });

  it('shows empty states', async () => {
    setScenario('empty-states');
    await open('/privacy');
    expect(await screen.findByText('No requests from shoppers')).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Skipa access log' }));
    expect(await screen.findByText('No one from Skipa has opened your data')).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Exports' }));
    expect(await screen.findByText('No exports yet')).toBeTruthy();
  });
});
