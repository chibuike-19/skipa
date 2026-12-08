// View as store (SA-ViewAs, SA-03), on the mocks: a reason of 10 characters or more, a branch or
// all branches, and the store dashboard opened in a new tab with the token in the fragment.
import { BRANCHES, ORG, resetState } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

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
  vi.restoreAllMocks();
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

describe('View as store (SA-ViewAs)', () => {
  it('opens from the store page and needs a reason', async () => {
    const router = await signInAt(`/stores/${ORG.adunni}`, 'Adunni Mart');
    fireEvent.click(screen.getByRole('button', { name: 'View as store' }));
    await screen.findByRole('heading', { level: 1, name: 'View Adunni Mart as the store' });
    expect(router.state.location.pathname).toBe(`/view-as/${ORG.adunni}`);

    const open = vi.spyOn(window, 'open');
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Sync' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open store view' }));
    expect(await screen.findByText('Give a reason of at least 10 characters')).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
  });

  it('opens the chosen branch’s store view in a new tab', async () => {
    await signInAt(`/view-as/${ORG.adunni}`, 'View Adunni Mart as the store');
    const tab = { opener: {}, location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    const lekki = BRANCHES[0]?.branch.branchId ?? '';

    fireEvent.change(await screen.findByLabelText('Branch'), { target: { value: lekki } });
    fireEvent.change(screen.getByLabelText('Reason'), {
      target: { value: 'Checking Ikeja sync alert' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open store view' }));

    await screen.findByText(/Store view opened in a new tab · ends by \d\d:\d\d/);
    const url = new URL(tab.location.href);
    expect(url.pathname).toBe('/view-as');
    const fragment = new URLSearchParams(url.hash.slice(1));
    expect(fragment.get('token')).toBe(`mock-view-as.${ORG.adunni}.${lekki}`);
    expect(fragment.get('reason')).toBe('Checking Ikeja sync alert');
    expect(tab.opener).toBeNull();
  });

  it('offers the link when the browser stops the new tab', async () => {
    await signInAt(`/view-as/${ORG.adunni}`, 'View Adunni Mart as the store');
    vi.spyOn(window, 'open').mockReturnValue(null);
    fireEvent.change(await screen.findByLabelText('Reason'), {
      target: { value: 'Helping head office set up' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open store view' }));
    const link = await screen.findByRole('link', { name: 'Open the store view' });
    expect(link.getAttribute('href')).toMatch(/\/view-as#token=mock-view-as\..+\.all&/);
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });
});
