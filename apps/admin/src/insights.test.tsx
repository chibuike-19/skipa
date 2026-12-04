// Platform analytics (SA-Analytics) and Loss and exit checks (SA-Loss) on the mocks.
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

const tile = async (label: string) => {
  const spans = await screen.findAllByText(label, { selector: 'span' });
  for (const span of spans) {
    const el = span.closest('a');
    if (el !== null) return el;
  }
  throw new Error(`no tile ${label}`);
};

describe('Platform analytics (SA-Analytics)', () => {
  it('opens Growth for the last 30 days, with figures and charts', async () => {
    const router = await signInAt('/analytics', 'Platform analytics');
    expect(router.state.location.pathname).toBe('/analytics/growth');
    const stores = await tile('Live stores');
    within(stores).getByText('3');
    within(stores).getByText('4 live branches');
    expect(stores.getAttribute('href')).toBe('/analytics/growth');
    expect(within(await tile('New devices')).getByText(/on the 30 days before$/)).toBeTruthy();
    expect(screen.getByText(/^All stores · last 30 days · /)).toBeTruthy();
    expect(screen.getByRole('figure', { name: 'Devices and registrations' })).toBeTruthy();
  });

  it('ranks the stores by sales and keeps the tab and period in the URL', async () => {
    const router = await signInAt('/analytics/growth', 'Platform analytics');
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Store comparison' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/analytics/compare');
    });
    const ranked = (
      await screen.findByText('Adunni Mart', { selector: '[role=rowheader]' })
    ).closest('[role=table]') as HTMLElement;
    expect(
      within(ranked)
        .getAllByRole('rowheader')
        .map((r) => r.textContent),
    ).toEqual(['Adunni Mart', 'Harbour Grocers', 'Bode’s Supermarket']);
    within(await tile('Stores with sales')).getByText('3');
    within(await tile('Most sales')).getByText('Adunni Mart');

    fireEvent.change(screen.getByLabelText('Period'), { target: { value: '7d' } });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ span: '7d' });
    });
    expect(await screen.findByText(/^All stores · last 7 days · /)).toBeTruthy();
  });

  it('shows Skipa’s fee from paid stores only', async () => {
    await signInAt('/analytics/revenue', 'Platform analytics');
    const fee = await tile('Fee of sales');
    // 2% of Harbour's sales only, so well under 2% of everyone's.
    expect(within(fee).getByText(/^(0|1)(\.\d)?%$/, { selector: 'span' })).toBeTruthy();
    within(fee).getByText('Paid stores pay a fee; pilots don’t');
  });

  it('marks product health against its limits', async () => {
    await signInAt('/analytics/health', 'Platform analytics');
    const postings = await tile('POS postings given up');
    expect(postings.className).toMatch(/status-error/);
    expect(within(await tile('Payment success')).getByText('Red below 90%')).toBeTruthy();
  });

  it('sends the API’s loss report to its own page, and unknown reports to Growth', async () => {
    const router = await signInAt('/analytics/loss', 'Loss and exit checks');
    expect(router.state.location.pathname).toBe('/loss');
    await router.navigate({ to: '/analytics/$report', params: { report: 'nope' } });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/analytics/growth');
    });
  });

  it('shows dashes where there is nothing to divide', async () => {
    setScenario('empty-states');
    await signInAt('/analytics/conversion', 'Platform analytics');
    within(await tile('Check-in to paid')).getByText('—');
    within(await tile('Paid orders')).getByText('0');
  });
});

describe('Loss and exit checks (SA-Loss)', () => {
  it('shows mismatches and the pilot stores’ weekly loss counts', async () => {
    await signInAt('/loss', 'Loss and exit checks');
    const mismatches = await tile('Mismatches at the exit');
    expect(
      Number(
        within(mismatches)
          .getAllByText(/^\d[\d,]*$/)[0]
          ?.textContent.replace(',', ''),
      ),
    ).toBeGreaterThan(0);
    const counted = await tile('Loss counted');
    within(counted).getByText(/^₦[\d,]+$/);
    within(await tile('Loss a counted week')).getByText(/^Over [34] weeks counted$/);
    expect(screen.getByRole('figure', { name: 'Loss counted' })).toBeTruthy();
    expect(screen.getByText(/each category against its baseline and agreed margin/)).toBeTruthy();
  });

  it('says no week is counted when there are none', async () => {
    setScenario('empty-states');
    await signInAt('/loss', 'Loss and exit checks');
    within(await tile('Loss a counted week')).getByText('No week counted yet');
  });
});
