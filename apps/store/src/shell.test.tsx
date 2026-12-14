// The dashboard shell against the MSW mocks: the session guard, email sign-in (SD-Signin), invites
// (RB-03), the sidebar, the top bar's branch menu, alerts and name menu (DashNav), and
// `dashboard_viewed` on every screen (AD §9.1).
import { HEAD_OFFICE, OTP, resetState, STAFF } from '@skipa/mocks';
import { unwrap } from '@skipa/api-client';
import { PHONE } from '@skipa/ui';
import { createMockServer } from '@skipa/mocks/node';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { tracker } from './analytics.ts';
import { api, createQueryClient } from './api.ts';
import { NAV } from './nav.ts';
import { createAppRouter } from './router.tsx';
import { safeNext } from './routes/sign-in.tsx';

const server = createMockServer();
/** Analytics batches sent to POST /v1/events. */
const events: { events: { name: string; properties: unknown }[] }[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    if (request.method === 'POST' && request.url.endsWith('/v1/events'))
      void request
        .clone()
        .json()
        .then((b: (typeof events)[number]) => events.push(b));
  });
});
beforeEach(async () => {
  // Events still waiting from the last test go now, so each test sees only its own.
  await tracker.flush();
  events.length = 0;
  // The dashboard tour is tested in live.test.tsx; here these people have seen it.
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

function renderAt(path: string, queryClient = createQueryClient()) {
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

async function signIn(code = '482913', email: string = STAFF.store.email) {
  fireEvent.change(await screen.findByLabelText('Work email'), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: code } });
}

/** Radix menus open from the keyboard too (Enter on the trigger). */
function openMenu(trigger: HTMLElement) {
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
}

describe('sign-in (SD-Signin, RB-02)', () => {
  it('sends a signed-out user to sign-in, then back to the page they asked for', async () => {
    const { router } = renderAt('/refunds');
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(router.state.location.pathname).toBe('/sign-in');
    await signIn();
    await screen.findByRole('heading', { name: 'Refunds and disputes' });
    expect(router.state.location.pathname).toBe('/refunds');
  });

  it('a wrong code is said under the code, which stays open', async () => {
    renderAt('/sign-in');
    await signIn(OTP.wrongCode);
    await screen.findByText("That code isn't right. Check and try again.");
    expect(screen.getByRole('heading', { name: 'Check your email' })).toBeTruthy();
  });

  it('an expired code changes the screen and sends a new one', async () => {
    renderAt('/sign-in');
    await signIn(OTP.expiredCode);
    await screen.findByRole('heading', { name: 'That code has expired' });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a new code' }));
    await screen.findByRole('heading', { name: 'Check your email' });
    expect(screen.getByText(/^Didn’t get it\? Resend in /)).toBeTruthy();
  });

  it('never follows `next` off-site', () => {
    expect(safeNext('/refunds')).toBe('/refunds');
    expect(safeNext('//evil.example')).toBe('/');
    expect(safeNext('https://evil.example')).toBe('/');
  });
});

describe('invites (RB-03)', () => {
  it('a pending invite fills in the email and welcomes the person by role', async () => {
    renderAt('/invite/inv-store');
    await screen.findByText('You’re invited to Adunni Mart as store manager.');
    expect(screen.getByLabelText<HTMLInputElement>('Work email').value).toBe(STAFF.store.email);
  });

  it('an exit checker’s invite points to the store phone', async () => {
    renderAt('/invite/inv-exit');
    await screen.findByRole('heading', { name: 'This invite is for exit mode' });
  });

  it('a used invite says so (AUTH-007)', async () => {
    renderAt('/invite/inv-used');
    await screen.findByRole('heading', { name: 'This invite has expired. Ask for a new one.' });
  });
});

describe('frame (DashNav)', () => {
  it('opens on Live view and marks the current section in the sidebar', async () => {
    const { router } = renderAt('/');
    await signIn();
    await screen.findByRole('heading', { name: 'Live view' });
    expect(router.state.location.pathname).toBe('/live');
    const nav = screen.getByRole('navigation', { name: 'Store dashboard' });
    expect(within(nav).getByRole('link', { name: 'Live view' }).getAttribute('aria-current')).toBe(
      'page',
    );
    fireEvent.click(within(nav).getByRole('link', { name: 'Refunds and disputes' }));
    await screen.findByRole('heading', { name: 'Refunds and disputes' });
  });

  it('a store manager sees their branch, not a menu; the bell counts their open alerts', async () => {
    renderAt('/');
    await signIn();
    await screen.findByRole('heading', { name: 'Live view' });
    expect(screen.getByText('Lekki Phase 1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Lekki Phase 1/ })).toBeNull();
    // Mismatch and refund to record at Lekki; the Ikeja ticket and head office's alert are not theirs.
    await screen.findByRole('button', { name: 'Notifications, 2 need action' });
  });

  it('head office starts on All branches and can choose one branch', async () => {
    renderAt('/');
    await signIn('482913', HEAD_OFFICE.email);
    await screen.findByRole('heading', { name: 'Live view' });
    const picker = await screen.findByRole('button', { name: /All branches/ });
    openMenu(picker);
    const menu = await screen.findByRole('menu', { name: 'Choose branch, All branches' });
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: /Ikeja GRA/ }));
    await screen.findByRole('button', { name: /Ikeja GRA/ });
    // Remembered for this person on this computer.
    expect(localStorage.getItem(`skipa.store.branch.${HEAD_OFFICE.id}`)).toBe(
      HEAD_OFFICE.branchIds[1],
    );
    // The bell follows the branch: Ikeja's late ticket and head office's store-wide refund.
    await screen.findByRole('button', { name: 'Notifications, 2 need action' });
  });

  it('the name menu opens notification settings and signs out', async () => {
    const { router } = renderAt('/');
    await signIn();
    await screen.findByRole('heading', { name: 'Live view' });
    openMenu(screen.getByRole('button', { name: /account menu/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Notification settings' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/settings');
      expect(router.state.location.search).toEqual({ tab: 'notifications' });
    });
    openMenu(screen.getByRole('button', { name: /account menu/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(router.state.location.pathname).toBe('/sign-in');
  });

  it('an unknown section is a not-found page, not a blank screen', async () => {
    renderAt('/');
    await signIn();
    await screen.findByRole('heading', { name: 'Live view' });
    cleanup();
    renderAt('/no-such-section');
    await screen.findByRole('heading', { name: 'This aisle is empty' });
    fireEvent.click(screen.getByRole('button', { name: 'Back to the dashboard' }));
    await screen.findByRole('heading', { name: 'Live view' });
  });

  it('a call that answers AUTH-001 ends the session and returns to sign-in', async () => {
    const { router, queryClient } = renderAt('/refunds');
    await signIn();
    await screen.findByRole('heading', { name: 'Refunds and disputes' });
    // The server forgets the session (expired or revoked elsewhere); the next call says AUTH-001.
    resetState();
    await queryClient
      .query({ queryKey: ['probe'], queryFn: () => unwrap(api.GET('/v1/auth/session')) })
      .catch(() => undefined);
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(router.state.location.pathname).toBe('/sign-in');
  });

  it('every screen sends dashboard_viewed with the screen and role', async () => {
    renderAt('/');
    await signIn();
    await screen.findByRole('heading', { name: 'Live view' });
    fireEvent.click(screen.getByRole('link', { name: 'Staff' }));
    await screen.findByRole('heading', { name: 'Staff and roles' });
    await tracker.flush();
    const viewed = events.flatMap((b) => b.events).filter((e) => e.name === 'dashboard_viewed');
    expect(viewed.map((e) => e.properties)).toEqual([
      { screen: 'live', role: 'store_manager' },
      { screen: 'staff', role: 'store_manager' },
    ]);
  });
});

// TEMPORARY (features/staging): without VITE_STAGING_TOOLS, as in production, there is no way in.
describe('the staging-only test product page', () => {
  it('has no sidebar link, and its address is not found', async () => {
    expect(NAV.map((n) => n.href)).not.toContain('/test-products');
    renderAt('/test-products');
    await screen.findByRole('button', { name: 'Back to the dashboard' });
    expect(screen.queryByText('Add a test product')).toBeNull();
  });
});

describe('on a phone', () => {
  const real = globalThis.matchMedia;
  beforeEach(() => {
    // A 390 px window: every "narrower than" query the frame asks about matches.
    globalThis.matchMedia = (query: string) =>
      Object.assign(new EventTarget(), {
        matches: query === PHONE || query.startsWith('(max-width'),
        media: query,
        onchange: null,
      }) as unknown as MediaQueryList;
  });
  afterEach(() => {
    globalThis.matchMedia = real;
  });

  it('the sidebar is a menu behind a button; choosing a page opens it and closes the menu', async () => {
    const { router } = renderAt('/');
    await signIn();
    await screen.findByRole('heading', { name: 'Live view' });
    expect(screen.queryByRole('navigation', { name: 'Store dashboard' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open the menu' }));
    const menu = await screen.findByRole('dialog', { name: 'Store dashboard' });
    fireEvent.click(within(menu).getByRole('link', { name: 'Receipts' }));
    await screen.findByRole('heading', { name: 'Receipts' });
    expect(router.state.location.pathname).toBe('/receipts');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});
