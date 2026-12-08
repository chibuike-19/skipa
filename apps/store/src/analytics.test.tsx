// Analytics against the MSW mocks (Store-B07, SD-Analytics; 13.3, AN-08–10, SD-07): eight reports
// with each figure's definition and change on the period before, charts that read as tables, the
// period picker, and the branch in view. Pilot stores see the weekly loss report on Exit and loss and
// count a week there; paid-plan stores never see it, nor the catalogue's baseline prompt (CS-07).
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
          body: text === '' ? text : (JSON.parse(text) as unknown),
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

async function open(path: string, email: string = STAFF.store.email) {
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
  await router.navigate({ to: path });
  await screen.findByRole('heading', { name: 'Analytics', level: 1 });
  return router;
}

const reportCalls = (report: string) =>
  requests.filter((r) => r.method === 'GET' && r.url.pathname.endsWith(`/analytics/${report}`));
const lossTable = () => screen.findByRole('table', { name: 'Loss per category against baseline' });
const row = (table: HTMLElement, text: string) => {
  const tr = within(table).getByText(text).closest('tr');
  if (tr === null) throw new Error(`no row for ${text}`);
  return tr;
};

describe('reports', () => {
  it('opens on Traffic for the last 7 days, with this period against the one before', async () => {
    const router = await open('/analytics');
    expect(router.state.location.pathname).toBe('/analytics/traffic');
    expect(screen.getByRole('tab', { name: 'Traffic', selected: true })).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(8);
    expect((await screen.findAllByText('Check-ins')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Unique visitors').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/on the previous 7 days$/).length).toBeGreaterThan(0);
    // Two requests: the period and the one before, each 7 days by day.
    await waitFor(() => {
      expect(reportCalls('traffic')).toHaveLength(2);
    });
    const [now, before] = reportCalls('traffic').map((r) => r.url.searchParams);
    expect(now?.get('granularity')).toBe('day');
    expect(before?.get('to')).not.toBe(now?.get('to'));
    expect(screen.getByText(/^All times WAT\./)).toBeTruthy();
  });

  it('reads a chart as a table', async () => {
    await open('/analytics/traffic');
    const chart = await screen.findByRole('figure', { name: /^Check-ins by day/ });
    fireEvent.click(within(chart).getByRole('button', { name: 'View as table' }));
    const table = within(chart).getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(8);
    fireEvent.click(within(chart).getByRole('button', { name: 'View as chart' }));
    expect(within(chart).queryByRole('table')).toBeNull();
  });

  it('changes tab and period in the address', async () => {
    const router = await open('/analytics/traffic');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Payments' }));
    expect(await screen.findByText('Payment success')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/analytics/payments');
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: '12w' } });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ span: '12w' });
    });
    await waitFor(() => {
      expect(
        reportCalls('payments').some((r) => r.url.searchParams.get('granularity') === 'week'),
      ).toBe(true);
    });
  });

  it('sends an unknown report to Traffic', async () => {
    const router = await open('/analytics/weather');
    expect(router.state.location.pathname).toBe('/analytics/traffic');
  });

  it('head office sees one branch when it picks one', async () => {
    await open('/analytics/sales', HEAD_OFFICE.email);
    await screen.findByText('Skipa sales');
    expect(reportCalls('sales').every((r) => !r.url.searchParams.has('branchId'))).toBe(true);
    expect(screen.getByText(/^All 2 branches · last 7 days/)).toBeTruthy();
  });
});

const figure = (name: string) => screen.findByRole('figure', { name });
const rowsOf = async (name: string) =>
  within(await figure(name))
    .getAllByRole('rowheader')
    .map((r) => r.textContent);
const tabTo = async (name: string, waitFor: string) => {
  fireEvent.mouseDown(screen.getByRole('tab', { name }));
  await screen.findByRole('figure', { name: waitFor });
};

describe('breakdowns (gaps 52–59)', () => {
  it('shows where shoppers came in, why carts stopped, and what they couldn’t buy', async () => {
    await open('/analytics/traffic');
    expect(await rowsOf('Visits by QR location')).toEqual([
      'Main entrance',
      'Trolley bay',
      'Drinks aisle',
      'No location set',
    ]);
    await tabTo('Funnel', 'Why carts stopped');
    expect(await rowsOf('Why carts stopped')).toEqual([
      'Timed out',
      'Left the app',
      'Skipa switched off',
    ]);
    expect(await rowsOf('Where shoppers left')).toEqual([
      'Cart',
      'Payment',
      'Check-in',
      'Guest or register',
    ]);
    expect(await rowsOf('New and returning visitors')).toEqual(['New', 'Returning']);
    await tabTo('Sales', 'Sales by category');
    expect((await rowsOf('Sales by category')).length).toBeGreaterThan(3);
    await tabTo('Products', 'Barcodes not found');
    expect(within(await figure('Barcodes not found')).getByText('Typed in')).toBeTruthy();
    const notSold = await figure('Scanned but not sold on Skipa');
    expect(within(notSold).getByText('Fresh bread, sliced')).toBeTruthy();
    expect(within(notSold).getByText('Till-only')).toBeTruthy();
  });

  it('shows checkers, failures, ratings with comments, and replies by branch', async () => {
    await open('/analytics/exit');
    expect(await rowsOf('Mismatch rate by checker')).toEqual(['Chidi O.', 'Tobi A.']);
    expect(await rowsOf('Mismatches by reason')).toContain('Item missing');
    await tabTo('Payments', 'Why payments failed');
    expect(await rowsOf('Why payments failed')).toContain('Insufficient Funds');
    expect(await rowsOf('Refunds and chargebacks')).toEqual([
      'Refunds paid',
      'Chargebacks opened',
      'Chargebacks lost',
    ]);
    await tabTo('Shoppers and stars', 'Receipt ratings');
    expect(await rowsOf('Receipt ratings')).toEqual([
      '5 stars',
      '4 stars',
      '3 stars',
      '2 stars',
      '1 star',
    ]);
    expect(
      within(await figure('Receipt ratings')).getByText(/^\d\.\d \/ 5 average · /),
    ).toBeTruthy();
    const comments = screen.getByRole('table', { name: 'Shopper comments' });
    expect(within(comments).getByText('Ngozi Adeyemi')).toBeTruthy();
    expect(within(comments).getByText('“So much faster than the queue. Love it.”')).toBeTruthy();
    await tabTo('Support', 'Tickets by category');
    expect(await rowsOf('Tickets by category')).toContain('Payment problem');
    expect(await rowsOf('First reply by branch')).toEqual(['Lekki Phase 1']);
  });
});

describe('what stands out (gap 60)', () => {
  it('shows the API’s notes on figures that moved against the period before', async () => {
    // Today so far against the whole of the same day last week: every count is down.
    await open('/analytics/traffic?span=today');
    const notes = await screen.findByRole('region', { name: 'What stands out' });
    const items = within(notes).getAllByRole('listitem');
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(3);
    expect(items[0]?.textContent).toMatch(
      /^Worth a look:(Check-ins|Visitors) down \d+% on the day before\.$/,
    );
  });
});

describe('loss report (pilot)', () => {
  it('shows the last full week per branch and category, with the one over its allowance', async () => {
    await open('/analytics/exit');
    const table = await lossTable();
    expect(screen.getByText('1 category over its allowance')).toBeTruthy();
    expect(within(row(table, 'Lekki Phase 1 · Alcoholic drinks')).getByText('Over')).toBeTruthy();
    expect(within(row(table, 'Lekki Phase 1 · Snacks')).getByText('No baseline')).toBeTruthy();
    // A manager sees their own branch only.
    expect(within(table).queryByText(/^Ikeja GRA/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Next week' }).hasAttribute('disabled')).toBe(true);
  });

  it('head office counts a week that has no count yet', async () => {
    await open('/analytics/exit', HEAD_OFFICE.email);
    const table = await lossTable();
    const ikeja = row(table, 'Ikeja GRA · Alcoholic drinks');
    fireEvent.click(
      within(ikeja).getByRole('button', {
        name: 'Enter the count for Ikeja GRA · Alcoholic drinks',
      }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Stock-count loss: Ikeja GRA · Alcoholic drinks',
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save count' }));
    expect(await within(dialog).findByText('Type an amount like 12,500.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Loss in naira'), {
      target: { value: '9,000' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save count' }));
    expect(await screen.findByText(/^Count saved for Ikeja GRA · Alcoholic drinks/)).toBeTruthy();
    const posted = requests.find((r) => r.url.pathname.endsWith('/v1/store/loss-counts'));
    expect(posted?.body).toMatchObject({ lossKobo: 900_000 });
    await waitFor(() => {
      expect(
        within(
          row(
            screen.getByRole('table', { name: /Loss per category/ }),
            'Ikeja GRA · Alcoholic drinks',
          ),
        ).queryByText('Not counted'),
      ).toBeNull();
    });
  });

  it('opens from the weekly email link and /loss-report on that week', async () => {
    const router = await open('/analytics/traffic');
    await screen.findAllByText('Check-ins');
    await router.navigate({ to: '/loss-report' });
    await lossTable();
    expect(router.state.location.pathname).toBe('/analytics/exit');
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }));
    await waitFor(() => {
      expect(router.state.location.search).toHaveProperty('weekStart');
    });
    const week = (router.state.location.search as { weekStart: string }).weekStart;
    await router.navigate({ href: `/analytics/loss?weekStart=${week}` });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/analytics/exit');
    });
    expect(router.state.location.search).toEqual({ weekStart: week });
  });
});

describe('paid plan (CS-07)', () => {
  it('shows no loss report, and the catalogue asks for no baseline', async () => {
    setScenario('paid-plan');
    const router = await open('/loss-report');
    expect(router.state.location.pathname).toBe('/analytics/exit');
    expect(await screen.findByText('Exit checks')).toBeTruthy();
    expect(screen.queryByText('Loss per category against baseline')).toBeNull();
    expect(requests.some((r) => r.url.pathname.endsWith('/v1/store/loss-report'))).toBe(false);

    await router.navigate({ to: '/catalogue' });
    await screen.findByRole('heading', { name: 'Catalogue' });
    fireEvent.click(
      await screen.findByRole('switch', { name: 'Alcoholic drinks at Lekki Phase 1' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Switch on Alcoholic drinks at Lekki Phase 1?',
    });
    expect(within(dialog).queryByText(/Loss baseline/)).toBeNull();
  });
});
