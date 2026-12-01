// Exit check log against the MSW mocks (SD-Exit, EX-06, EX-08): figures for the period, every
// check with result, why flagged, weight and notes, checker signals narrowing the log, search and
// the result filter, head office's branch column.
import { HEAD_OFFICE, resetState, STAFF } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  resetState();
  localStorage.clear();
});
afterAll(() => {
  server.close();
});

async function openLog(email: string = STAFF.store.email) {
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
    expect(stat('Median flagged check')).toContain('38 s');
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
    fireEvent.click(within(banner).getByRole('button', { name: 'Review checks' }));
    await screen.findByText('Showing checks by Tobi Adewale');
    await waitFor(() => {
      expect(rows().every((r) => r.includes('Tobi A.'))).toBe(true);
    });
    expect(rows()).toHaveLength(6);
    expect(logCalls().at(-1)?.searchParams.get('checkerId')).toMatch(/^[0-9a-f-]{36}$/);
    fireEvent.click(screen.getByRole('button', { name: 'Show all checkers' }));
    await waitFor(() => {
      expect(rows()).toHaveLength(11);
    });
  });

  it('searches by receipt or checker and filters by result', async () => {
    await openLog();
    await screen.findByText('LK-04822');
    fireEvent.change(screen.getByLabelText('Search checks'), { target: { value: '04821' } });
    expect(rows()).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Search checks'), { target: { value: 'chidi' } });
    expect(rows()).toHaveLength(5);
    fireEvent.change(screen.getByLabelText('Search checks'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Result'), { target: { value: 'mismatch' } });
    await waitFor(() => {
      expect(rows()).toHaveLength(2);
    });
    fireEvent.change(screen.getByLabelText('Search checks'), { target: { value: 'nobody' } });
    await screen.findByRole('heading', { name: 'No checks match' });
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
