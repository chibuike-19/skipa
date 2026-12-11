// Exit check log against the MSW mocks (SD-Exit, EX-06, EX-08): figures for the period, every
// check with result, why flagged, weight and notes, checker signals narrowing the log, search and
// the result filter, head office's branch column.
import { HEAD_OFFICE, OPEN_MISMATCH_ID, resetState, resolvesMismatch, STAFF } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createQueryClient } from './api.ts';
import { periodStart } from './features/exit-log/exitLog.ts';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
const urls: URL[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    urls.push(new URL(request.url));
  });
});
beforeEach(() => {
  urls.length = 0;
  setScenario('default');
  for (const id of [STAFF.store.id, HEAD_OFFICE.id])
    localStorage.setItem(`skipa.tour.dashboard.${id}`, 'completed');
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  resetState();
  localStorage.clear();
});
afterAll(() => {
  server.close();
});

async function openDashboard(email: string = STAFF.store.email) {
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

async function openLog(email: string = STAFF.store.email) {
  const { router } = await openDashboard(email);
  await router.navigate({ to: '/exit-checks' });
  await screen.findByRole('heading', { name: 'Exit check log' });
  return { router };
}

const rows = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((tr) => tr.textContent);
const logCalls = () => urls.filter((u) => u.pathname === '/v1/store/exit-checks');

describe('exit check log (SD-Exit)', () => {
  it('shows the last 7 days at the branch: figures, then every check newest first', async () => {
    await openLog();
    await screen.findByText('LK-04822');
    const stat = (label: string) => screen.getByText(label).closest('div')?.textContent;
    expect(stat('Checks')).toContain('11');
    // 7 of 11 flagged; 2 mismatches among the 6 flagged checks with a result.
    expect(stat('Flagged')).toContain('63.6%');
    expect(stat('Flagged')).toContain('7 baskets');
    expect(stat('Mismatch rate')).toContain('33.3%');
    // From payment to the exit: the mocks pay 95–275 s before each check.
    expect(stat('Median time to exit')).toMatch(/\d min \d+ sFrom payment$/);
    expect(rows()).toHaveLength(11);
    expect(rows()[0]).toContain('LK-04822');
    expect(rows()[0]).toContain('Clear');
    const mismatch = rows().find((r) => r.includes('LK-04801'));
    expect(mismatch).toContain('Mismatch');
    expect(mismatch).toContain('Large basket');
    expect(mismatch).toContain('8.62 kg (−8.5%)');
    expect(mismatch).toContain('Detergent 2 kg');
    expect(rows().find((r) => r.includes('LK-04812'))).toContain('9.51 kg (+1.0%)');
    expect(rows().find((r) => r.includes('LK-04804'))).toContain('Random check');
    expect(rows().find((r) => r.includes('LK-04761'))).toContain('Not finished');
    // Lekki only; the request asks from midnight WAT six days ago.
    expect(screen.queryByText('IK-01905')).toBeNull();
    expect(logCalls()[0]?.searchParams.get('from')).toBe(
      periodStart('week', new Date()).toISOString(),
    );
  });

  it('a checker signal narrows the log to that checker, and back', async () => {
    await openLog();
    const banner = await screen.findByRole('region', { name: 'Unusual pattern · Tobi Adewale' });
    expect(within(banner).getByText(/This doesn’t mean wrongdoing/)).toBeTruthy();
    // The signal's own figures (batch 2's typed metrics).
    expect(within(banner).getByText(/18 flagged checks, median 9 s\./)).toBeTruthy();
    fireEvent.click(within(banner).getByRole('button', { name: 'Review checks' }));
    await screen.findByText('Showing checks by Tobi Adewale');
    await waitFor(() => {
      expect(rows().every((r) => r.includes('Tobi A.'))).toBe(true);
    });
    expect(rows()).toHaveLength(6);
    // Set against the branch (gap 13): the signal's figures, then the fastest flagged checks.
    const panel = screen.getByRole('region', { name: 'Tobi Adewale · compared with the branch' });
    const figure = (label: string) =>
      within(panel).getByText(label).closest('div')?.textContent ?? '';
    expect(figure('Checks')).toMatch(/^Checks6Branch: \d+ avg$/);
    expect(figure('Mismatch rate')).toBe('Mismatch rate0.0%Branch: 2.6%');
    expect(figure('Median flagged check')).toMatch(/^Median flagged check9 sBranch: \d+ s$/);
    expect(figure('Weighed when large')).toBe('Weighed when large71.4%7 large baskets');
    expect(within(panel).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(logCalls().at(-1)?.searchParams.get('checkerId')).toMatch(/^[0-9a-f-]{36}$/);
    expect(screen.getByLabelText<HTMLSelectElement>('Checker').value).toMatch(/^[0-9a-f-]{36}$/);
    fireEvent.click(screen.getByRole('button', { name: 'Show all checkers' }));
    await waitFor(() => {
      expect(rows()).toHaveLength(11);
    });
  });

  it('searches by receipt or checker and filters by result', async () => {
    await openLog();
    await screen.findByText('LK-04822');
    fireEvent.change(screen.getByLabelText('Search checks'), { target: { value: '04821' } });
    await waitFor(() => {
      expect(rows()).toHaveLength(1);
    });
    // The API searches, so checks on pages not loaded yet are found too.
    expect(logCalls().at(-1)?.searchParams.get('q')).toBe('04821');
    // The figures stay those of the period.
    expect(screen.getByText('Checks').closest('div')?.textContent).toContain('11');
    fireEvent.change(screen.getByLabelText('Search checks'), { target: { value: 'chidi' } });
    await waitFor(() => {
      expect(rows()).toHaveLength(5);
    });
    fireEvent.change(screen.getByLabelText('Search checks'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Result'), { target: { value: 'mismatch' } });
    await waitFor(() => {
      expect(rows()).toHaveLength(2);
    });
    expect(screen.getByText('Showing 2 of 2')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search checks'), { target: { value: 'nobody' } });
    await screen.findByRole('heading', { name: 'No checks match' });
  });

  it('loads a page at a time, with figures for the whole period', async () => {
    // Four to a page, so the mocks' eleven checks take three.
    server.use(
      http.get('*/v1/store/exit-checks', ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.has('limit')) return undefined;
        url.searchParams.set('limit', '4');
        return fetch(new Request(url, { headers: request.headers }));
      }),
    );
    await openLog();
    await screen.findByText('Showing 4 of 11');
    expect(rows()).toHaveLength(4);
    await screen.findByText('63.6%');
    expect(screen.getByText('Checks').closest('div')?.textContent).toContain('11');
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByText('Showing 8 of 11');
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByText('Showing 11 of 11');
    expect(new Set(rows()).size).toBe(11);
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('says when only the figures fail, and gets them again', async () => {
    let fail = true;
    server.use(
      http.get('*/v1/store/exit-checks/summary', () =>
        fail ? new HttpResponse(null, { status: 403 }) : undefined,
      ),
    );
    await openLog();
    await screen.findByText('LK-04822');
    await screen.findByText('We couldn’t load the figures');
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('63.6%');
    expect(screen.queryByText('We couldn’t load the figures')).toBeNull();
  });

  it('today leaves out earlier days', async () => {
    await openLog();
    await screen.findByText('LK-04788');
    fireEvent.click(screen.getByRole('radio', { name: 'Today' }));
    await waitFor(() => {
      expect(screen.queryByText('LK-04788')).toBeNull();
    });
    expect(logCalls().at(-1)?.searchParams.get('from')).toBe(
      periodStart('today', new Date()).toISOString(),
    );
  });

  it('head office sees every branch with a branch column', async () => {
    await openLog(HEAD_OFFICE.email);
    await screen.findByText('IK-01905');
    expect(screen.getByRole('columnheader', { name: 'Branch' })).toBeTruthy();
    expect(rows().find((r) => r.includes('IK-01905'))).toContain('Ikeja GRA');
    expect(rows()).toHaveLength(12);
  });

  it('no checks says so', async () => {
    setScenario('empty-states');
    await openLog();
    await screen.findByRole('heading', { name: 'No exit checks' });
    expect(screen.queryByRole('region', { name: /Unusual pattern/ })).toBeNull();
  });
});

describe('resolving an exit mismatch (EX-06)', () => {
  it('opens from Needs action, asks what was done, and leaves Needs action once resolved', async () => {
    const { router } = await openDashboard();
    const needsAction = await screen.findByRole('region', { name: /Needs action/ });
    const alert = await within(needsAction).findByText('Mismatch at exit · SKP-LK-04821');
    fireEvent.click(
      within(alert.closest('li') as HTMLElement).getByRole('button', { name: 'Open' }),
    );
    const panel = await screen.findByRole('dialog', { name: 'Exit mismatch' });
    expect(router.state.location.pathname).toBe('/exit-checks');
    expect(router.state.location.search).toEqual({ check: OPEN_MISMATCH_ID });
    expect(within(panel).getByText('LK-04821')).toBeTruthy();
    expect(within(panel).getByText(/Second bottle of red wine in the bag/)).toBeTruthy();

    // A note is needed: nothing is sent without one.
    fireEvent.click(within(panel).getByRole('button', { name: 'Mark resolved' }));
    expect(within(panel).getByText('Say what was done (at least 3 characters).')).toBeTruthy();
    expect(urls.some((u) => u.pathname.endsWith('/resolve'))).toBe(false);

    fireEvent.change(within(panel).getByLabelText(/What was done/), {
      target: { value: ' Paid for the second bottle at till 2 ' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Mark resolved' }));
    await screen.findByText('Mismatch on LK-04821 marked resolved.');
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => {
      expect(rows().find((r) => r.includes('LK-04821'))).toContain('MismatchResolved');
    });

    // Opened again: what was done and by whom, and no second go.
    fireEvent.click(screen.getByRole('button', { name: 'Resolved, LK-04821: see what was done' }));
    const again = await screen.findByRole('dialog', { name: 'Exit mismatch' });
    expect(within(again).getByText(/^Resolved by Bisi Kalu · /)).toBeTruthy();
    expect(within(again).getByText('Paid for the second bottle at till 2')).toBeTruthy();
    expect(within(again).queryByRole('button', { name: 'Mark resolved' })).toBeNull();
    fireEvent.click(within(again).getByRole('button', { name: 'Close' }));

    await router.navigate({ to: '/live' });
    await screen.findByRole('heading', { name: 'Live view' });
    const after = await screen.findByRole('region', { name: /Needs action/ });
    await within(after).findByText('Record the refund payment · SKP-LK-04815');
    expect(within(after).queryByText('Mismatch at exit · SKP-LK-04821')).toBeNull();
  });

  it('says so when someone else resolved it first, and shows what they did', async () => {
    await openLog();
    fireEvent.click(await screen.findByRole('button', { name: 'Review LK-04801' }));
    const panel = await screen.findByRole('dialog', { name: 'Exit mismatch' });
    resolvesMismatch('LK-04801', 'Femi Ogunleye', 'Refunded');
    fireEvent.change(within(panel).getByLabelText(/What was done/), {
      target: { value: 'Refund offered' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Mark resolved' }));
    await within(panel).findByText(/^Resolved by Femi Ogunleye · /);
    expect(within(panel).getByText('Refunded')).toBeTruthy();
  });

  it('finds a mismatch older than the period on screen, and says when there is none', async () => {
    const { router } = await openLog();
    await screen.findByText('LK-04822');
    // Not in the log on screen: the mismatches are searched for it.
    await router.navigate({
      to: '/exit-checks',
      search: { check: '0193a1f2-0000-7000-8000-00000000dead' },
    });
    await screen.findByRole('heading', { name: 'We can’t find that check' });
    const search = logCalls().find((u) => u.searchParams.get('result') === 'mismatch');
    expect(search?.searchParams.has('from')).toBe(false);
  });
});
