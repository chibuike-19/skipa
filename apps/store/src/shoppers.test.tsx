// Shoppers and stars against the MSW mocks (SD-Shoppers; ST-09, Q12): registered shoppers by
// visits with their stars here, the figures and the count by star range (which filters), 50 at a
// time, the manager's branches only, the top bar's branch, and head office's export.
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
const requests: URL[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    requests.push(new URL(request.url));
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

async function open(email: string = STAFF.store.email) {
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
  await router.navigate({ to: '/shoppers' });
  await screen.findByRole('heading', { name: 'Shoppers and stars', level: 1 });
  return router;
}

const table = () => screen.findByRole('table', { name: 'Registered shoppers' });
const bodyRows = (t: HTMLElement) => within(t).getAllByRole('row').slice(1);
const column = (t: HTMLElement, index: number) =>
  bodyRows(t).map((r) =>
    Number(within(r).getAllByRole('cell')[index]?.textContent.replace(/\D/g, '')),
  );

describe('shoppers and stars (ST-09)', () => {
  it('lists the manager’s branch shoppers by visits, with their stars here', async () => {
    await open();
    const t = await table();
    expect(screen.getByText(/^Registered shoppers who have paid at Lekki Phase 1/)).toBeTruthy();
    const visits = column(t, 1);
    expect(visits.length).toBeGreaterThan(10);
    expect([...visits].sort((a, b) => b - a)).toEqual(visits);
    expect(within(t).getByText('Ada N.')).toBeTruthy();
    expect(within(t).getAllByText(/^S-[0-9A-F]{8}$/).length).toBe(visits.length);
    // Shopper exports are for head office.
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
    expect(screen.getByText(/^Stars: 1 per paid and exited visit/)).toBeTruthy();
  });

  it('filters by stars', async () => {
    const router = await open();
    await table();
    const panel = screen.getByRole('region', { name: 'Shoppers by stars' });
    fireEvent.click(await within(panel).findByRole('button', { name: /^10–19 stars \d+$/ }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ stars: '10-19' });
    });
    await waitFor(() => {
      expect(requests.some((u) => u.searchParams.get('starRange') === '10-19')).toBe(true);
    });
    await waitFor(async () => {
      const stars = column(await table(), 2);
      expect(stars.length).toBeGreaterThan(0);
      expect(stars.every((n) => n >= 10 && n <= 19)).toBe(true);
    });
    expect(
      within(panel)
        .getByRole('button', { name: /^10–19 stars/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.click(within(panel).getByRole('button', { name: 'Show all shoppers' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({});
    });
  });

  it('shows the figures, and how many shoppers hold each range of stars', async () => {
    await open();
    await table();
    const figure = (label: string) =>
      screen.getByText(label, { selector: 'span' }).parentElement?.textContent ?? '';
    await waitFor(() => {
      expect(figure('Registered shoppers')).toMatch(/^Registered shoppers\d+\+\d+ this week$/);
    });
    expect(figure('Repeat within 30 days')).toMatch(
      /^Repeat within 30 days\d+%Visited twice or more$/,
    );
    expect(figure('Stars issued')).toMatch(/^Stars issued\d+This month$/);
    expect(figure('Average visits')).toMatch(/^Average visits\d+\.\dPer shopper, 90 days$/);
    const total = Number(
      figure('Registered shoppers').replace(/^Registered shoppers(\d+).*$/, '$1'),
    );
    const panel = screen.getByRole('region', { name: 'Shoppers by stars' });
    const counts = within(panel)
      .getAllByRole('button', { name: /stars \d+$/ })
      .map((b) => {
        expect(b.textContent).toMatch(/^(0–4|5–9|10–19|20\+) stars\d+$/);
        return Number(/(\d+)$/.exec(b.textContent)?.[1]);
      });
    expect(counts).toHaveLength(4);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(total);
  });

  it('follows the branch chosen in the top bar', async () => {
    const ikeja = HEAD_OFFICE.branchIds[1];
    localStorage.setItem(`skipa.store.branch.${HEAD_OFFICE.id}`, ikeja);
    await open(HEAD_OFFICE.email);
    await table();
    expect(screen.getByText(/^Registered shoppers who have paid at Ikeja GRA/)).toBeTruthy();
    expect(
      requests.some(
        (u) => u.pathname === '/v1/store/shoppers' && u.searchParams.get('branchId') === ikeja,
      ),
    ).toBe(true);
  });

  it('head office sees every branch, 50 at a time, and may export', async () => {
    await open(HEAD_OFFICE.email);
    const t = await table();
    expect(
      screen.getByText(
        /^Registered shoppers who have paid at every branch, most visits first · 50 shoppers so far$/,
      ),
    ).toBeTruthy();
    expect(bodyRows(t)).toHaveLength(50);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await waitFor(() => {
      expect(bodyRows(screen.getByRole('table', { name: 'Registered shoppers' }))).toHaveLength(64);
    });
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(await screen.findByRole('dialog', { name: 'Export shoppers' })).toBeTruthy();
  });

  it('says when there is no one yet', async () => {
    setScenario('empty-states');
    await open();
    expect(await screen.findByText('No registered shoppers yet')).toBeTruthy();
  });
});
