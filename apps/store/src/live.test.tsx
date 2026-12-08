// Live view against the MSW mocks (SD-Live, SD-01, SD-03, SD-04): Needs action oldest first with
// its next step, today's numbers per branch and for all branches, switching Skipa off and back on
// with a logged reason and a held button, and the dashboard tour (SD-Tour).
import { HOLD_MS } from '@skipa/ui';
import { HEAD_OFFICE, resetState, STAFF } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { tracker } from './analytics.ts';
import { createQueryClient } from './api.ts';
import { branchStatus } from './features/live/switch.tsx';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
const requests: { method: string; path: string; body: unknown }[] = [];
const events: { events: { name: string; properties: unknown }[] }[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    const path = new URL(request.url).pathname;
    void request
      .clone()
      .text()
      .then((text) => {
        const body: unknown = text === '' ? undefined : JSON.parse(text);
        requests.push({ method: request.method, path, body });
        if (path === '/v1/events') events.push(body as (typeof events)[number]);
      });
  });
});
beforeEach(async () => {
  await tracker.flush();
  requests.length = 0;
  events.length = 0;
  setScenario('default');
  // The tour is tested on its own; elsewhere these people have seen it.
  for (const id of [STAFF.store.id, HEAD_OFFICE.id])
    localStorage.setItem(`skipa.tour.dashboard.${id}`, 'completed');
});
afterEach(() => {
  cleanup();
  resetState();
  branchStatus.clear();
  localStorage.clear();
});
afterAll(() => {
  server.close();
});

async function openLive(email: string = STAFF.store.email) {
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
  return { router };
}

const needsAction = () => screen.getByRole('region', { name: /Needs action/ });

describe('Live view (SD-01)', () => {
  it('lists what needs action oldest first, each with its next step', async () => {
    const { router } = await openLive();
    // The same mismatch is in the activity feed too; Needs action is the list with next steps.
    await screen.findByRole('region', { name: /Needs action/ });
    await within(needsAction()).findByText('Mismatch at exit · SKP-LK-04821');
    const rows = within(needsAction())
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    // Lekki's two: the refund to record (64 min) before the mismatch (11 min).
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('Record the refund payment · SKP-LK-04815');
    expect(rows[0]).toContain('1 h 4 min');
    expect(rows[1]).toContain('11 min');
    const review = within(needsAction()).getByRole('button', { name: 'Review' });
    expect(review.getAttribute('aria-describedby')).not.toBeNull();
    fireEvent.click(review);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/refunds');
    });
  });

  it('shows today at the branch in view: sales, shoppers, confirming, exit checks', async () => {
    await openLive();
    await screen.findByText('₦1,284,600');
    expect(screen.getByText('Sales today · 41 receipts')).toBeTruthy();
    expect(screen.getByText('23')).toBeTruthy();
    expect(screen.getByText('64 visits today')).toBeTruthy();
    expect(screen.getByText('Exit checks · 1 mismatch')).toBeTruthy();
    expect(screen.getByText('38')).toBeTruthy();
    expect(screen.getByText('1 exit phone online')).toBeTruthy();
    // Each number links to its records and says how it is worked out (AN-08).
    const sales = screen.getByRole('link', { name: /Sales today/ });
    expect(sales.getAttribute('href')).toBe('/receipts');
    expect(sales.getAttribute('title')).toContain('Sum of Paid receipts since 00:00 WAT');
    expect(requests.some((r) => r.path === '/v1/store/live')).toBe(true);
  });

  it('head office sees all branches together and switches one branch at a time', async () => {
    await openLive(HEAD_OFFICE.email);
    // Lekki ₦1,284,600 + Ikeja ₦612,300.
    await screen.findByText('₦1,896,900');
    expect(screen.getByText(/^All 2 branches · /)).toBeTruthy();
    // Both branches' alerts and head office's own.
    await waitFor(() => {
      expect(within(needsAction()).getAllByRole('listitem')).toHaveLength(4);
    });
    expect(screen.queryByRole('button', { name: 'Switch off Skipa' })).toBeNull();
    expect(
      screen.getByText('Choose one branch in the top bar to switch Skipa off or on there.'),
    ).toBeTruthy();
  });

  it('shows who is in the store now, today’s activity and sales against last week', async () => {
    await openLive();
    await screen.findByRole('heading', { name: 'Shoppers in store now · 23' });
    const rows = within(screen.getByRole('table', { name: 'Shoppers in store now' }))
      .getAllByRole('row')
      .slice(1)
      .map((r) => r.textContent);
    // The 8 longest in store; the two paying are Lekki's payments confirming.
    expect(rows).toHaveLength(8);
    expect(rows.filter((r) => r?.includes('Paying'))).toHaveLength(2);
    expect(screen.getByText('Showing the 8 longest in store of 23')).toBeTruthy();
    // Shoppers by the store label only: a name if shared, else a masked number, or Guest.
    expect(rows.some((r) => r?.startsWith('Shopper · 803 *** 1180'))).toBe(true);

    const feed = screen.getByRole('region', { name: 'Live activity' });
    expect(
      await within(feed).findByText('Guest paid ₦8,950 by transfer · SKP-LK-04831'),
    ).toBeTruthy();
    expect(within(feed).getByText('Ngozi A. cleared at exit')).toBeTruthy();
    expect(within(feed).getByText('Refund requested · ₦12,450 · charged twice')).toBeTruthy();
    expect(screen.getByText(/^12% more than last [A-Z][a-z]+day$/)).toBeTruthy();
  });

  it('head office’s All branches has a row per branch, and every line names its branch', async () => {
    await openLive(HEAD_OFFICE.email);
    const table = await screen.findByRole('table', { name: 'Every branch today' });
    const rowTexts = () =>
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((r) => r.textContent);
    await waitFor(() => {
      expect(rowTexts()).toHaveLength(2);
    });
    const rows = rowTexts();
    expect(rows[0]).toMatch(/^Lekki Phase 1On23₦1,284,6001OK$/);
    expect(rows[1]).toMatch(/^Ikeja GRAOn9₦612,3002Failing$/);
    // No shopper list for all branches: the branch rows stand in for it.
    expect(screen.queryByRole('table', { name: 'Shoppers in store now' })).toBeNull();
    await waitFor(() => {
      expect(within(needsAction()).getByText(/· Ikeja GRA$/)).toBeTruthy();
    });
    const feed = screen.getByRole('region', { name: 'Live activity' });
    expect(within(feed).getAllByText(/· Ikeja GRA$/).length).toBeGreaterThan(0);
  });

  it('nothing to do says so', async () => {
    setScenario('empty-states');
    await openLive();
    await screen.findByRole('heading', { name: 'Nothing needs you right now' });
  });
});

describe('switching Skipa off and on (SD-03)', () => {
  it('needs a reason and a 1.5 s hold, then says who, when and why', async () => {
    await openLive();
    await screen.findByText('₦1,284,600');
    fireEvent.click(screen.getByRole('button', { name: 'Switch off Skipa' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Switch off Skipa at Lekki Phase 1?',
    });
    expect(within(dialog).getByText('23 shoppers in store will be told to pay at the tills.'));
    const hold = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: 'Hold to switch off',
    });
    expect(hold.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Reason (required, logged)'), {
      target: { value: 'POS is down; can’t post sales' },
    });
    expect(hold.disabled).toBe(false);
    fireEvent.pointerDown(hold);
    await act(() => new Promise((r) => setTimeout(r, HOLD_MS + 100)));
    fireEvent.pointerUp(hold);

    await screen.findByText(/^Skipa is off at Lekki Phase 1 since \d\d:\d\d$/);
    expect(
      screen.getByText(/Switched off by Bisi Kalu \(reason: POS is down; can’t post sales\)/),
    ).toBeTruthy();
    const sent = requests.find((r) => r.path.endsWith('/switch-off'));
    expect(sent?.body).toEqual({ reason: 'POS is down; can’t post sales' });

    fireEvent.click(screen.getByRole('button', { name: 'Switch Skipa back on' }));
    const on = await screen.findByRole('alertdialog', {
      name: 'Switch Skipa back on at Lekki Phase 1?',
    });
    fireEvent.click(within(on).getByRole('button', { name: 'Switch back on' }));
    await screen.findByText('Skipa is back on at Lekki Phase 1');
    expect(screen.queryByText(/^Skipa is off at/)).toBeNull();
    expect(requests.find((r) => r.path.endsWith('/switch-on'))?.body).toEqual({
      reason: 'The problem is fixed',
    });
  });

  it('a branch already off says so when the page opens, with who, when and why', async () => {
    setScenario('branch-switched-off');
    await openLive();
    expect(await screen.findByText(/^Skipa is off at Lekki Phase 1 since \d\d:\d\d$/)).toBeTruthy();
    expect(
      screen.getByText(/Switched off by Bisi Kalu \(reason: POS down at the tills\)/),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Switch Skipa back on' })).toBeTruthy();
    // The top bar's chip says so too, and the table shows who is still finishing.
    expect(screen.getAllByText('Switched off').length).toBeGreaterThan(0);
    await screen.findByRole('heading', { name: 'Shoppers finishing up · 2 paying' });
  });

  it('releasing early sends nothing; "Keep it on" closes without a change', async () => {
    await openLive();
    await screen.findByText('₦1,284,600');
    fireEvent.click(screen.getByRole('button', { name: 'Switch off Skipa' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText('Reason (required, logged)'), {
      target: { value: 'Other' },
    });
    const hold = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: 'Hold to switch off',
    });
    // "Other" needs words of its own first.
    expect(hold.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Tell us what happened'), {
      target: { value: 'Card machine queue' },
    });
    fireEvent.pointerDown(hold);
    await act(() => new Promise((r) => setTimeout(r, 300)));
    fireEvent.pointerUp(hold);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep it on' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(requests.some((r) => r.path.endsWith('/switch-off'))).toBe(false);
  });
});

describe('dashboard tour (SD-Tour, D-22)', () => {
  it('welcomes a first-time manager; Skip for now ends it and it stays ended', async () => {
    localStorage.removeItem(`skipa.tour.dashboard.${STAFF.store.id}`);
    await openLive();
    const welcome = await screen.findByRole('dialog', {
      name: 'Welcome to your dashboard, Bisi',
    });
    expect(within(welcome).getByText(/at Lekki Phase 1, and sort out anything/)).toBeTruthy();
    fireEvent.click(within(welcome).getByRole('button', { name: 'Skip for now' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(localStorage.getItem(`skipa.tour.dashboard.${STAFF.store.id}`)).toBe('skipped');
  });

  it('replays from the name menu, from step 1 to the name menu, and is tracked', async () => {
    await openLive();
    await screen.findByText('₦1,284,600');
    const menu = screen.getByRole('button', { name: /account menu/ });
    menu.focus();
    fireEvent.keyDown(menu, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Take the tour again' }));
    await screen.findByRole('dialog', { name: 'Start with Needs action' });
    for (const title of [
      'Today at a glance',
      'Everything in one place',
      'Your branches',
      'Switch Skipa off in an emergency',
      'Your account',
    ]) {
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      await screen.findByRole('dialog', { name: title });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    await tracker.flush();
    const tour = events
      .flatMap((b) => b.events)
      .filter((e) => e.name.startsWith('tour_'))
      .map((e) => [e.name, e.properties]);
    expect(tour).toEqual([
      ['tour_started', { tour: 'dashboard', step_reached: 1, replay: true }],
      ['tour_completed', { tour: 'dashboard', step_reached: 6, replay: true }],
    ]);
  });
});
