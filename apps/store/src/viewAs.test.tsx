// View as store (SA-ViewAs, SA-03) on the store dashboard, against the mocks: the super admin's
// link opens Live view read-only behind the striped banner, the token goes out as a Bearer header
// (writes are refused with AUTH-008), and leaving or expiry ends the view without a staff sign-in.
import { BRANCHES, ORG, resetState, STAFF, viewAsToken } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { tracker } from './analytics.ts';
import { api, createQueryClient } from './api.ts';
import { currentViewAs, forgetViewAs } from './features/viewas/viewAs.ts';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
const events: unknown[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    if (new URL(request.url).pathname === '/v1/events') events.push(request.url);
  });
});
afterEach(() => {
  cleanup();
  resetState();
  forgetViewAs();
  sessionStorage.clear();
  events.length = 0;
});
afterAll(() => {
  server.close();
});

const HOUR = 60 * 60 * 1000;

function openLink(branchId: string | null, expiresAt = new Date(Date.now() + HOUR)) {
  const fragment = new URLSearchParams({
    token: viewAsToken(ORG.adunni, branchId),
    expiresAt: expiresAt.toISOString(),
    reason: 'Checking Ikeja sync alert',
  });
  window.history.replaceState(null, '', `/view-as#${fragment.toString()}`);
  const queryClient = createQueryClient();
  const router = createAppRouter(
    queryClient,
    createMemoryHistory({ initialEntries: ['/view-as'] }),
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe('View as store (SA-ViewAs)', () => {
  it('opens Live view read-only behind the banner, as the Skipa team member', async () => {
    const router = openLink(null);
    await screen.findByRole('heading', { name: 'Live view' });
    expect(router.state.location.pathname).toBe('/live');
    // The token never stays in the address bar.
    expect(window.location.hash).toBe('');

    const banner = screen.getByText(/^Viewing as Adunni Mart/).closest('[role="status"]');
    expect(banner?.textContent).toContain('Viewing as Adunni Mart · All branches · read only');
    expect(banner?.textContent).toMatch(
      new RegExp(
        `${STAFF.admin.name}, Skipa · started \\d\\d:\\d\\d · reason “Checking Ikeja sync alert” · logged`,
      ),
    );
    expect(
      screen.getByText(
        'Buttons are switched off in store view. Nothing you click changes the store.',
      ),
    ).toBeTruthy();

    // Every call carries the token; the API refuses writes.
    const { error } = await api.POST('/v1/auth/sign-out');
    expect((error as { error: { code: string } } | undefined)?.error.code).toBe('AUTH-008');

    // No dashboard analytics for a Skipa visit.
    await tracker.flush();
    expect(events).toHaveLength(0);
  });

  it('names the one branch chosen', async () => {
    openLink(BRANCHES[0]?.branch.branchId ?? null);
    await screen.findByRole('heading', { name: 'Live view' });
    expect(screen.getByText(/^Viewing as Adunni Mart/).textContent).toBe(
      'Viewing as Adunni Mart · Lekki Phase 1 · read only',
    );
  });

  it('ends on “Exit store view”, and an expired link never asks for a staff sign-in', async () => {
    openLink(null);
    await screen.findByRole('heading', { name: 'Live view' });
    fireEvent.click(screen.getByRole('button', { name: 'Exit store view' }));
    await screen.findByRole('heading', { name: 'This store view has ended' });
    expect(currentViewAs()).toBeNull();
    cleanup();

    openLink(null, new Date(Date.now() - 1000));
    await screen.findByRole('heading', { name: 'This store view has ended' });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in as store staff' }));
    await screen.findByLabelText('Work email');
  });
});
