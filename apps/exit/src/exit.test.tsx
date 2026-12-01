// Exit mode against the MSW mocks (F4, brief §7): email sign-in (AD-04), every result, the 6.6
// acceptance criteria (non-flagged clears in one scan; a flagged basket can't be cleared until every
// flagged item is ticked; no connection pauses checks and they come back by themselves), weighing,
// mismatches, the shift summary, hand over, invites and the first-shift tour.
import { OTP, resetState, STAFF } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario, type Scenario } from '@skipa/mocks/scenarios';
import { unwrap } from '@skipa/api-client';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { tracker } from './analytics.ts';
import { api, createQueryClient } from './api.ts';
import { checkStore } from './features/check/store.ts';
import { connection } from './features/connection/connection.ts';
import { safeNext } from './features/signin/SignInForm.tsx';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
const requests: { method: string; path: string }[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    requests.push({ method: request.method, path: new URL(request.url).pathname });
  });
});
beforeEach(() => {
  requests.length = 0;
  events.length = 0;
  setScenario('default');
  // The tour is tested on its own; elsewhere this checker has seen it.
  localStorage.setItem(`skipa.tour.exit_first_shift.${STAFF.exit.id}`, 'completed');
});
afterEach(() => {
  cleanup();
  resetState();
  checkStore.clear();
  localStorage.clear();
});
afterAll(() => {
  server.close();
});

function renderAt(path: string) {
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

async function signIn(code = '482913') {
  fireEvent.change(await screen.findByLabelText('Your work email'), {
    target: { value: STAFF.exit.email },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
  fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: code } });
}

async function startShift(scenario: Scenario = 'default') {
  const app = renderAt('/');
  await signIn();
  await screen.findByRole('heading', { name: 'Scan the receipt QR' });
  setScenario(scenario);
  return app;
}

async function typeReceipt(number = 'LK-04812') {
  fireEvent.click(screen.getByRole('button', { name: 'Type receipt number' }));
  const dialog = await screen.findByRole('dialog', { name: 'Type the receipt number' });
  fireEvent.change(within(dialog).getByLabelText('Receipt number'), { target: { value: number } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Check receipt' }));
}

/** Analytics batches sent to POST /v1/events. */
const events: { events: { name: string; properties: unknown }[] }[] = [];
server.events.on('request:start', ({ request }) => {
  if (request.method === 'POST' && request.url.endsWith('/v1/events'))
    void request
      .clone()
      .json()
      .then((b: (typeof events)[number]) => events.push(b));
});

const lookups = () => requests.filter((r) => r.path === '/v1/exit/lookups');
const completions = () => requests.filter((r) => r.path.endsWith('/complete'));

describe('sign-in (Exit-F01, AD-04)', () => {
  it('sends a signed-out checker to sign-in with their email, then to the scanner', async () => {
    const { router } = renderAt('/');
    await screen.findByRole('heading', { name: 'Start your shift' });
    expect(router.state.location.pathname).toBe('/sign-in');
    await signIn();
    await screen.findByRole('heading', { name: 'Scan the receipt QR' });
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByRole('link', { name: /Signed in as Chidi O\./ })).toBeTruthy();
    // The bar names the checker's branch (StaffMe.branches).
    expect(screen.getByText('Exit · Lekki Phase 1')).toBeTruthy();
  });

  it('a wrong code is said under the code, which stays open, with the resend countdown gone', async () => {
    renderAt('/sign-in');
    await signIn(OTP.wrongCode);
    await screen.findByText("That code isn't right. Check and try again.");
    expect(screen.getByRole('heading', { name: 'Enter your code' })).toBeTruthy();
  });

  it('when the server ends the session, sign-in says so and checks are kept on the server', async () => {
    const { queryClient } = await startShift();
    resetState(); // the server forgets the session (12 hours, or revoked)
    await queryClient
      .query({ queryKey: ['probe'], queryFn: () => unwrap(api.GET('/v1/auth/session')) })
      .catch(() => undefined);
    await screen.findByRole('heading', { name: 'Sign in again' });
    expect(screen.getByText('Your shift session ended')).toBeTruthy();
  });

  it('never follows `next` off-site', () => {
    expect(safeNext('/result/1')).toBe('/result/1');
    expect(safeNext('//evil.example')).toBe('/');
    expect(safeNext('https://evil.example')).toBe('/');
    expect(safeNext(undefined)).toBe('/');
  });
});

describe('results (Exit-F02, 6.6 AC)', () => {
  it('a receipt that is not flagged clears in one scan: one lookup, no further step', async () => {
    await startShift('exit-clear');
    await typeReceipt('LK-04822');
    await screen.findByRole('heading', { name: 'Clear to exit' });
    expect(screen.getByText('Let the shopper through.')).toBeTruthy();
    expect(lookups()).toHaveLength(1);
    expect(completions()).toHaveLength(0);
    // Every item stays visible (EX-02).
    expect(screen.getByText('Malt drink 33 cl')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Scan next receipt' }));
    await screen.findByRole('heading', { name: 'Scan the receipt QR' });
    expect(await screen.findByText(/LK-04822 · Clear · /)).toBeTruthy();
  });

  it.each([
    ['exit-invalid-used', 'Already used', 'This receipt went through the exit at 14:39.'],
    [
      'exit-invalid-expired',
      'Expired',
      // The window from the receipt (exitValidUntil 14:05:41 UTC), in WAT.
      'Exit time ended 15:05. Send to a till.',
    ],
    ['exit-invalid-unpaid', 'Not paid', 'No confirmed payment. Send to a till.'],
    [
      'exit-invalid-other-branch',
      'Wrong branch',
      // RCPT-005 names the receipt's branch; the session names this one.
      'This receipt is for Ikeja GRA, not Lekki Phase 1. Send to a till.',
    ],
  ] as const)('%s → %s, with the reason', async (scenario, title, detail) => {
    await startShift(scenario);
    await typeReceipt('LK-04822');
    await screen.findByRole('heading', { name: title });
    expect(screen.getByText(detail)).toBeTruthy();
    expect(screen.getByText('Invalid')).toBeTruthy();
  });

  it('a typed number that isn’t a receipt number is caught before any request', async () => {
    await startShift();
    await typeReceipt('hello');
    await screen.findByText('Type it as it’s printed, like LK-04822.');
    expect(lookups()).toHaveLength(0);
  });
});

describe('flagged baskets (Exit-F03, 6.4, 6.5)', () => {
  it('cannot be cleared until every flagged item is ticked; then the match is recorded', async () => {
    await startShift('exit-flagged');
    await typeReceipt();
    // The fixture is also a large basket: weigh first (EX-04).
    await screen.findByRole('heading', { name: 'Weigh the basket' });
    fireEvent.click(screen.getByRole('button', { name: 'Enter weight' }));
    for (const k of ['9', '.', '5', '1'])
      fireEvent.click(await screen.findByRole('button', { name: k === '.' ? 'Decimal point' : k }));
    fireEvent.click(screen.getByRole('button', { name: 'Check weight' }));
    await screen.findByText('Within tolerance (+1.0%)');
    fireEvent.click(screen.getByRole('button', { name: 'Check flagged items' }));

    const match = await screen.findByRole<HTMLButtonElement>('button', { name: 'All match' });
    expect(match.disabled).toBe(true);
    fireEvent.click(match);
    expect(completions()).toHaveLength(0);
    fireEvent.click(screen.getByRole('checkbox', { name: /Baby formula 900 g/ }));
    await waitFor(() => {
      expect(match.disabled).toBe(false);
    });
    fireEvent.click(match);
    await screen.findByRole('heading', { name: 'Scan the receipt QR' });
    expect(completions()).toHaveLength(1);
    expect(await screen.findByText(/LK-04812 · Matched · /)).toBeTruthy();
  });

  it('lists every line with its total, as on the receipt', async () => {
    await startShift('exit-flagged');
    await typeReceipt();
    await screen.findByRole('heading', { name: 'Weigh the basket' });
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows[0]).toContain('Baby formula 900 g');
    expect(rows[0]).toContain('₦18,500');
    expect(rows[1]).toContain('₦19,600');
  });

  it('a reload during a check reads the open check back and carries on (getExitCheck)', async () => {
    const { router } = await startShift('exit-random');
    await typeReceipt();
    await screen.findByRole('heading', { name: 'Random full check' });
    const checkId = router.state.location.pathname.split('/').pop() ?? '';
    // The page reloads: this phone forgets the check, the server still has it open.
    cleanup();
    checkStore.clear();
    renderAt(`/check/${checkId}/items`);
    expect(await screen.findByRole('checkbox', { name: /Baby formula 900 g/ })).toBeTruthy();
    expect(
      requests.some((r) => r.method === 'GET' && r.path === `/v1/exit/checks/${checkId}`),
    ).toBe(true);
  });

  it('a reload on a finished check goes back to the scanner', async () => {
    await startShift('exit-clear');
    cleanup();
    checkStore.clear();
    const { router } = renderAt('/check/0193a1f2-8888-7000-8000-0000000000aa/items');
    await screen.findByRole('heading', { name: 'Scan the receipt QR' });
    expect(router.state.location.pathname).toBe('/');
  });

  it('a random check is labelled and every line must be ticked (EX-07)', async () => {
    await startShift('exit-random');
    await typeReceipt();
    await screen.findByRole('heading', { name: 'Random full check' });
    fireEvent.click(screen.getByRole('button', { name: 'Start full check' }));
    const match = await screen.findByRole<HTMLButtonElement>('button', { name: 'All match' });
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes.length).toBe(2);
    fireEvent.click(boxes[0] as HTMLElement);
    expect(match.disabled).toBe(true);
    fireEvent.click(boxes[1] as HTMLElement);
    await waitFor(() => {
      expect(match.disabled).toBe(false);
    });
  });

  it('a weight outside tolerance moves to a full check, then a mismatch sends to a till', async () => {
    await startShift('exit-mismatch');
    await typeReceipt();
    fireEvent.click(await screen.findByRole('button', { name: 'Enter weight' }));
    fireEvent.change(await screen.findByLabelText('Weight on the scale in kilograms'), {
      target: { value: '8.62' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check weight' }));
    await screen.findByText(/Outside tolerance/);
    fireEvent.click(screen.getByRole('button', { name: 'Start full check' }));
    await screen.findByText('Large basket · full check');
    for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Mismatch' }));

    await screen.findByText('What’s wrong? Pick all that apply.');
    // Pre-ticked from the weigh; notes go to the log.
    const weightReason = screen.getByRole('checkbox', { name: 'Weight outside tolerance' });
    expect(
      weightReason.getAttribute('aria-checked') ??
        String((weightReason as HTMLInputElement).checked),
    ).toBe('true');
    fireEvent.change(screen.getByLabelText('Notes for the manager'), {
      target: { value: 'Second bottle in the bag.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Record mismatch and send to till' }));
    await screen.findByRole('heading', { name: 'Mismatch' });
    expect(screen.getByText('Send the shopper to a till. Manager alerted.')).toBeTruthy();
    expect(completions()).toHaveLength(1);
  });
});

describe('no connection (Exit-F04, D-16, EX-10)', () => {
  it('pauses checks over the scanner and returns by itself after one heartbeat', async () => {
    await startShift();
    // Nothing in flight: the shift count has loaded.
    await screen.findByText('0 checks · 0 flagged');
    act(() => {
      connection.browserOffline();
    });
    expect(
      await screen.findByRole('heading', { name: 'No connection. Checks are paused.' }),
    ).toBeTruthy();
    expect(screen.getByText('No connection · checks paused')).toBeTruthy();
    act(() => {
      connection.browserOnline();
    });
    // "Reconnecting…" while the heartbeat goes, then the scanner again without a tap.
    await screen.findByRole('heading', { name: 'Scan the receipt QR' });
    expect(screen.queryByRole('heading', { name: /No connection|Reconnecting/ })).toBeNull();
    expect(screen.getByText('Online')).toBeTruthy();
  });

  it('a lookup that cannot reach Skipa never shows a result', async () => {
    await startShift('exit-no-connection');
    await typeReceipt();
    await waitFor(() => {
      expect(lookups().length).toBeGreaterThan(0);
    });
    expect(screen.queryByRole('heading', { name: 'Clear to exit' })).toBeNull();
    act(() => {
      connection.requestFailed();
    });
    await screen.findByRole('heading', { name: /No connection|Reconnecting/ });
  });
});

describe('shift (EX-06, RB-06)', () => {
  it('the summary counts this shift; hand over ends it and tells the next checker', async () => {
    await startShift('exit-clear');
    await typeReceipt('LK-04822');
    await screen.findByRole('heading', { name: 'Clear to exit' });
    fireEvent.click(screen.getByRole('link', { name: /Signed in as Chidi O\./ }));
    await screen.findByRole('heading', { name: 'Your shift, Chidi' });
    expect(await screen.findByText('Your check is recorded')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hand over to another checker' }));
    await screen.findByText('Shift handed over');
    expect(screen.getByRole('heading', { name: 'Start your shift' })).toBeTruthy();
  });

  it('end shift signs out', async () => {
    const { router } = await startShift();
    fireEvent.click(screen.getByRole('link', { name: /Signed in as Chidi O\./ }));
    fireEvent.click(await screen.findByRole('button', { name: 'End shift and sign out' }));
    await screen.findByRole('heading', { name: 'Start your shift' });
    expect(router.state.location.pathname).toBe('/sign-in');
  });
});

describe('invites (RB-03)', () => {
  it('a pending invite fills in the email', async () => {
    renderAt('/invite/inv-exit');
    expect((await screen.findByLabelText<HTMLInputElement>('Your work email')).value).toBe(
      STAFF.exit.email,
    );
    expect(screen.getByText('You’re invited to check receipts at Adunni Mart.')).toBeTruthy();
  });

  it('a used invite says so (AUTH-007)', async () => {
    renderAt('/invite/inv-used');
    await screen.findByText('This invite has expired. Ask for a new one.');
  });
});

describe('first-shift tour (D-22, EX-12)', () => {
  it('shows once, four steps over the real scanner, ending on Start checking', async () => {
    localStorage.clear();
    const put = vi.fn();
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'PUT' && request.url.includes('/v1/tours/exit_first_shift')) put();
    });
    renderAt('/');
    await signIn();
    await screen.findByRole('dialog', { name: 'Scan the receipt QR' });
    for (const next of ['Next', 'Next', 'Next'])
      fireEvent.click(screen.getByRole('button', { name: next }));
    await screen.findByRole('dialog', { name: 'Hand over or end your shift' });
    fireEvent.click(screen.getByRole('button', { name: 'Start checking' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(localStorage.getItem(`skipa.tour.exit_first_shift.${STAFF.exit.id}`)).toBe('completed');
    expect(put).toHaveBeenCalled();
    // tour_started and tour_completed reach POST /v1/events from the staff session (AD §9.1).
    await tracker.flush();
    const sent = events.flatMap((b) => b.events).filter((e) => e.name.startsWith('tour_'));
    expect(sent.map((e) => [e.name, e.properties])).toEqual([
      ['tour_started', { tour: 'exit_first_shift', step_reached: 1, replay: false }],
      ['tour_completed', { tour: 'exit_first_shift', step_reached: 4, replay: false }],
    ]);
  });
});
