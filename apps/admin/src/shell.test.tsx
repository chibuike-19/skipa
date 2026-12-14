// Sign-in (SA-Signin: SA-01, D-23) and the frame (DashNav sidebar-admin, top bar) on the mocks.
import { OTP, resetState, TOTP } from '@skipa/mocks';
import { setScenario } from '@skipa/mocks/scenarios';
import { unwrap } from '@skipa/api-client';
import { PHONE } from '@skipa/ui';
import { createMockServer } from '@skipa/mocks/node';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { api, createQueryClient } from './api.ts';
import { tracker } from './analytics.ts';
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
});
afterEach(() => {
  cleanup();
  setScenario('default');
  resetState();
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

async function signIn(code = '482913') {
  fireEvent.change(await screen.findByLabelText('Work email'), {
    target: { value: 'tolu@skipa.example' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: code } });
}

/** Radix menus open from the keyboard too (Enter on the trigger). */
function openMenu(trigger: HTMLElement) {
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
}

describe('sign-in (SA-Signin, SA-01)', () => {
  it('sends a signed-out user to sign-in, then back to the page they asked for', async () => {
    const { router } = renderAt('/disputes');
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(screen.getByRole('heading', { name: 'For the Skipa team only.' })).toBeTruthy();
    await signIn();
    await screen.findByRole('heading', { name: 'Refunds and disputes' });
    expect(router.state.location.pathname).toBe('/disputes');
  });

  it('shows where the code went, how long it lasts and when it can be resent', async () => {
    renderAt('/sign-in');
    fireEvent.change(await screen.findByLabelText('Work email'), {
      target: { value: 'tolu@skipa.example' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
    await screen.findByRole('heading', { name: 'Check your email' });
    screen.getByText('We sent a 6-digit code to t***@skipa.example. It lasts 10 minutes.');
    screen.getByText(/^Resend in [01]:\d\d$/);
  });

  it('a wrong code is said under the code and stays on the code step', async () => {
    renderAt('/sign-in');
    await signIn(OTP.wrongCode);
    await screen.findByText("That code isn't right. Check and try again.");
    expect(screen.getByRole('heading', { name: 'Check your email' })).toBeTruthy();
  });

  it('an expired code offers a new one', async () => {
    renderAt('/sign-in');
    await signIn(OTP.expiredCode);
    await screen.findByRole('heading', { name: 'That code has expired' });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a new code' }));
    await screen.findByRole('heading', { name: 'Check your email' });
  });

  it('never follows `next` off-site', () => {
    expect(safeNext('/disputes')).toBe('/disputes');
    expect(safeNext('//evil.example')).toBe('/');
    expect(safeNext('https://evil.example')).toBe('/');
  });
});

describe('second step (D-23)', () => {
  it('is not asked while the flag is off', async () => {
    renderAt('/');
    await signIn();
    await screen.findByRole('heading', { name: 'Overview' });
    expect(screen.queryByText('Enter your authenticator code')).toBeNull();
  });

  it('asks for the authenticator code after the emailed one, then signs in', async () => {
    setScenario('admin-second-step');
    const { router } = renderAt('/disputes');
    await signIn();
    await screen.findByRole('heading', { name: 'Enter your authenticator code' });
    screen.getByText('Super admin · step 2 of 2');
    // Already set up: no QR code.
    expect(screen.queryByRole('img', { name: /QR code/ })).toBeNull();
    fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: '604912' } });
    await screen.findByRole('heading', { name: 'Refunds and disputes' });
    expect(router.state.location.pathname).toBe('/disputes');
  });

  it('a wrong authenticator code is said under the code; five lock sign-in', async () => {
    setScenario('admin-second-step');
    renderAt('/');
    await signIn();
    await screen.findByRole('heading', { name: 'Enter your authenticator code' });
    for (let i = 0; i < 4; i++) {
      fireEvent.change(await screen.findByLabelText('Digit 1'), {
        target: { value: TOTP.wrongCode },
      });
      await screen.findByText('That code doesn’t match. Check the app and use the newest code.');
    }
    fireEvent.change(await screen.findByLabelText('Digit 1'), {
      target: { value: TOTP.wrongCode },
    });
    await screen.findByText('Too many tries. Wait 15 minutes and try again.');
  });

  it('someone not set up yet gets the QR code and key first', async () => {
    setScenario('admin-second-step-setup');
    renderAt('/');
    await signIn();
    await screen.findByRole('heading', { name: 'Set up two-step sign-in' });
    screen.getByRole('img', { name: 'QR code to add Skipa to your authenticator app' });
    // The key, in groups of four to type into an app.
    screen.getByText(/^[A-Z2-7]{4}( [A-Z2-7]{4}){7}$/);
    fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: '604912' } });
    await screen.findByRole('heading', { name: 'Overview' });
  });

  it('a reload part-way returns to the second step, not the dashboard', async () => {
    setScenario('admin-second-step');
    renderAt('/');
    await signIn();
    await screen.findByRole('heading', { name: 'Enter your authenticator code' });
    cleanup();
    // A new tab or reload: the session reads fine, but every admin call answers AUTH-009.
    const { router } = renderAt('/disputes');
    await screen.findByRole('heading', { name: 'Enter your authenticator code' });
    expect(router.state.location.pathname).toBe('/sign-in');
    fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: '604912' } });
    await screen.findByRole('heading', { name: 'Refunds and disputes' });
  });

  it('“Sign out and use a different email” starts again', async () => {
    setScenario('admin-second-step');
    renderAt('/');
    await signIn();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Sign out and use a different email' }),
    );
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.getByLabelText<HTMLInputElement>('Work email').value).toBe('');
  });
});

describe('frame (DashNav sidebar-admin)', () => {
  it('opens on Overview with the canvas sections, the bell and the name', async () => {
    renderAt('/');
    await signIn();
    await screen.findByRole('heading', { name: 'Overview' });
    const nav = screen.getByRole('navigation', { name: 'Super admin' });
    const labels = within(nav)
      .getAllByRole('link')
      .map((a) => a.getAttribute('aria-label') ?? a.textContent);
    expect(labels.map((l) => l.replace(/\d+$/, ''))).toEqual([
      'Overview',
      'Stores',
      'Onboarding',
      'Shoppers',
      'Transactions',
      'Refunds and disputes',
      'Reconciliation',
      'Loss and exit checks',
      'Analytics',
      'Errors and monitoring',
      'Alerts',
      'Support',
      'Branding',
      'Loyalty',
      'Billing',
      'Configuration',
      'Users and roles',
      'Audit log',
    ]);
    // Four open platform alerts in the mocks (one more is acknowledged).
    await screen.findByRole('button', { name: 'Alerts, 4 need action' });
    screen.getByText('All stores');
    screen.getByText('Tolu Adebayo');
  });

  it('marks the current section and moves between sections', async () => {
    renderAt('/');
    await signIn();
    await screen.findByRole('heading', { name: 'Overview' });
    const link = (href: string) => {
      const a = screen.getAllByRole('link').find((l) => l.getAttribute('href') === href);
      if (a === undefined) throw new Error(`no link to ${href}`);
      return a;
    };
    expect(link('/').getAttribute('aria-current')).toBe('page');
    fireEvent.click(link('/disputes'));
    await screen.findByRole('heading', { name: 'Refunds and disputes' });
    expect(link('/disputes').getAttribute('aria-current')).toBe('page');
  });

  it('the bell opens the alert centre', async () => {
    const { router } = renderAt('/');
    await signIn();
    fireEvent.click(await screen.findByRole('button', { name: 'Alerts, 4 need action' }));
    await screen.findByRole('heading', { name: 'Alerts' });
    expect(router.state.location.pathname).toBe('/alerts');
  });

  it('sends dashboard_viewed with the screen and role on every screen', async () => {
    renderAt('/');
    await signIn();
    await screen.findByRole('heading', { name: 'Overview' });
    fireEvent.click(screen.getByRole('link', { name: 'Billing' }));
    await screen.findByRole('heading', { name: 'Billing' });
    await tracker.flush();
    const viewed = events.flatMap((b) => b.events).filter((e) => e.name === 'dashboard_viewed');
    expect(viewed.map((e) => e.properties)).toEqual([
      { screen: 'overview', role: 'super_admin' },
      { screen: 'billing', role: 'super_admin' },
    ]);
  });

  it('an unknown section is a not-found page, not a blank screen', async () => {
    renderAt('/');
    await signIn();
    await screen.findByRole('heading', { name: 'Overview' });
    cleanup();
    renderAt('/no-such-section');
    await screen.findByRole('heading', { name: 'This aisle is empty' });
    fireEvent.click(screen.getByRole('button', { name: 'Back to the overview' }));
    await screen.findByRole('heading', { name: 'Overview' });
  });

  it('sign out (name menu) returns to sign-in', async () => {
    const { router } = renderAt('/');
    await signIn();
    openMenu(await screen.findByRole('button', { name: /account menu/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
    await screen.findByRole('heading', { name: 'Sign in' });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sign-in');
    });
    // Signing out yourself is not "you were signed out".
    expect(screen.queryByText('You were signed out')).toBeNull();
  });

  it('a session the server ended returns to sign-in and says why', async () => {
    const { router, queryClient } = renderAt('/disputes');
    await signIn();
    await screen.findByRole('heading', { name: 'Refunds and disputes' });
    // 30 minutes idle: the server forgets the session and the next call says AUTH-001.
    resetState();
    await queryClient
      .query({ queryKey: ['probe'], queryFn: () => unwrap(api.GET('/v1/auth/session')) })
      .catch(() => undefined);
    await screen.findByText('You were signed out');
    screen.getByText('30 minutes without activity. Sign in again to carry on.');
    expect(router.state.location.pathname).toBe('/sign-in');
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
    await screen.findByRole('heading', { name: 'Overview' });
    expect(screen.queryByRole('navigation', { name: 'Super admin' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open the menu' }));
    const menu = await screen.findByRole('dialog', { name: 'Super admin' });
    fireEvent.click(within(menu).getByRole('link', { name: 'Stores' }));
    await screen.findByRole('heading', { name: 'Stores' });
    expect(router.state.location.pathname).toBe('/stores');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});
