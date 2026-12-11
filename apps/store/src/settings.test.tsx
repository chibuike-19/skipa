// Settings against the MSW mocks (SD-Settings): switch-off per branch with press and hold; head
// office changes flagging rules, random checks, limits and payment channels with a reason, checked
// first by the API's ranges; managers read them; each person's alert channels, with critical ones
// locked on; and entrance QR codes with downloadable signs.
import { HEAD_OFFICE, resetState, STAFF } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { HOLD_MS } from '@skipa/ui';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from './api.ts';
import { branchStatus } from './features/live/switch.tsx';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
const requests: { method: string; path: string; body: unknown }[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    const path = new URL(request.url).pathname;
    void request
      .clone()
      .text()
      .then((text) => {
        requests.push({
          method: request.method,
          path,
          body: text === '' ? undefined : (JSON.parse(text) as unknown),
        });
      });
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
  server.resetHandlers();
  resetState();
  branchStatus.clear();
  localStorage.clear();
});
afterAll(() => {
  server.close();
});

const LEKKI = STAFF.store.branchIds[0];
const IKEJA = HEAD_OFFICE.branchIds[1];

type Tab = 'flagging' | 'limits' | 'notifications' | 'qr';

async function openSettings(tab: Tab | null, email: string = STAFF.store.email) {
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
  await router.navigate({ to: '/settings', search: tab === null ? {} : { tab } });
  await screen.findByRole('heading', { name: 'Settings' });
  return router;
}

const sent = (method: string, suffix: string) =>
  requests.filter((r) => r.method === method && r.path.endsWith(suffix));

describe('switch-off (SD-03)', () => {
  it('switches the manager’s branch off with a reason and press and hold, then back on', async () => {
    await openSettings(null);
    const card = await screen.findByRole('region', { name: 'Lekki Phase 1' });
    expect(await within(card).findByText(/^Skipa is on\. \d+ shoppers? in store/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Ikeja GRA' })).toBeNull();
    expect(screen.getByText('What switching off does')).toBeTruthy();

    fireEvent.click(within(card).getByRole('button', { name: 'Switch off Skipa here' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Switch off Skipa at Lekki Phase 1?',
    });
    fireEvent.change(within(dialog).getByLabelText('Reason (required, logged)'), {
      target: { value: 'Internet or Wi-Fi is down' },
    });
    const hold = within(dialog).getByRole('button', { name: 'Hold to switch off' });
    fireEvent.pointerDown(hold);
    await act(() => new Promise((r) => setTimeout(r, HOLD_MS + 100)));
    fireEvent.pointerUp(hold);
    await screen.findByText('Skipa is off at Lekki Phase 1');
    expect(sent('POST', `/branches/${LEKKI}/switch-off`)[0]?.body).toEqual({
      reason: 'Internet or Wi-Fi is down',
    });
    expect(
      within(card).getByText(
        /Switched off by Bisi Kalu at \d\d:\d\d \(Internet or Wi-Fi is down\)/,
      ),
    ).toBeTruthy();

    fireEvent.click(within(card).getByRole('button', { name: 'Switch Skipa back on' }));
    const on = await screen.findByRole('alertdialog', {
      name: 'Switch Skipa back on at Lekki Phase 1?',
    });
    fireEvent.click(within(on).getByRole('button', { name: 'Switch back on' }));
    await screen.findByText('Skipa is back on at Lekki Phase 1');
  });

  it('head office sees every branch, each with when it was last switched off (gap 33)', async () => {
    await openSettings(null, HEAD_OFFICE.email);
    const lekki = await screen.findByRole('region', { name: 'Lekki Phase 1' });
    const ikeja = screen.getByRole('region', { name: 'Ikeja GRA' });
    expect(
      await within(lekki).findByText(
        /^Last switched off \d+ \w{3}, 18:02 by Bisi Kalu \(POS down\) · back on 18:40$/,
      ),
    ).toBeTruthy();
    expect(await within(ikeja).findByText('Never switched off.')).toBeTruthy();
  });
});

describe('flagging rules (6.2, EX-07)', () => {
  it('a manager reads them but cannot change them', async () => {
    await openSettings('flagging');
    await screen.findByText(
      'Head office changes these settings. Ask them if something needs to change.',
    );
    const rule = screen.getByRole('switch', { name: /Item at or above the price threshold/ });
    expect(rule.getAttribute('aria-checked')).toBe('true');
    expect(rule.hasAttribute('disabled')).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Price threshold (₦)').value).toBe('25000');
    expect(screen.queryByRole('button', { name: 'Save changes…' })).toBeNull();
    // Last week's random checks at the branch (gap 34).
    expect(await screen.findByText('Last 7 days at Lekki Phase 1: 37 of 729 (5.1%)')).toBeTruthy();
  });

  it('head office changes rules and the random rate with a reason; ranges are checked first', async () => {
    await openSettings('flagging', HEAD_OFFICE.email);
    // Head office viewing all branches picks one; Ikeja's random rate is 10%.
    fireEvent.change(await screen.findByLabelText('Branch'), { target: { value: IKEJA } });
    const rates = await screen.findByRole('radiogroup', { name: 'Random check rate at Ikeja GRA' });
    expect(within(rates).getByRole('radio', { name: '10%' }).getAttribute('aria-checked')).toBe(
      'true',
    );

    const price = screen.getByLabelText('Price threshold (₦)');
    fireEvent.change(price, { target: { value: '500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes…' }));
    expect(await screen.findByText('Between ₦1,000 and ₦1,000,000.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.change(price, { target: { value: '30,000' } });
    fireEvent.click(screen.getByRole('switch', { name: /Mismatch in the last 90 days/ }));
    fireEvent.click(within(rates).getByRole('radio', { name: '15%' }));
    fireEvent.change(screen.getByLabelText('Weight tolerance (%)'), { target: { value: '2.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes…' }));

    const dialog = await screen.findByRole('dialog', { name: 'Save these changes?' });
    expect(within(dialog).getByText('Price threshold (₦): ₦25,000 → ₦30,000')).toBeTruthy();
    expect(within(dialog).getByText('Random full checks: 10% → 15%')).toBeTruthy();
    expect(within(dialog).getByText('Weight tolerance (%): 3% → 2.5%')).toBeTruthy();
    expect(within(dialog).getByText('Mismatch in the last 90 days: On → Off')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Say why (at least 3 characters).')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Reason for the change'), {
      target: { value: 'Loss went up in November' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await screen.findByText('Settings saved for Ikeja GRA.');
    expect(sent('PATCH', `/branches/${IKEJA}/settings`)[0]?.body).toEqual({
      settings: {
        priceThresholdKobo: 3_000_000,
        rulePreviousMismatchEnabled: false,
        randomCheckRatePct: 15,
        weightToleranceBps: 250,
      },
      reason: 'Loss went up in November',
    });
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>('Price threshold (₦)').value).toBe('30000');
    });
  });
});

describe('limits and payments (5.3, PY-08, PY-11)', () => {
  it('keeps at least one payment channel on; saves a limit change', async () => {
    await openSettings('limits', HEAD_OFFICE.email);
    await screen.findByLabelText('Maximum cart value (₦)');
    // Each channel's last 7 days (gap 35).
    expect(await screen.findByText(/^97% success · 64% of payments · /)).toBeTruthy();
    expect(screen.getByText(/^89% success · 8% of payments · /)).toBeTruthy();
    for (const name of [/^Card/, /^Bank transfer/, /^USSD/])
      fireEvent.click(screen.getByRole('switch', { name }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes…' }));
    expect(await screen.findByText('Keep at least one way to pay switched on.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByRole('switch', { name: /^Card/ }).getAttribute('aria-checked')).toBe('true');

    fireEvent.change(screen.getByLabelText('Maximum cart value (₦)'), {
      target: { value: '200,000' },
    });
    fireEvent.click(screen.getByRole('switch', { name: /^USSD/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save these changes?' });
    fireEvent.change(within(dialog).getByLabelText('Reason for the change'), {
      target: { value: 'USSD sessions keep expiring' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await screen.findByText('Settings saved for Lekki Phase 1.');
    expect(sent('PATCH', `/branches/${LEKKI}/settings`)[0]?.body).toEqual({
      settings: { cartMaxValueKobo: 20_000_000, channelUssdEnabled: false },
      reason: 'USSD sessions keep expiring',
    });
  });
});

describe('notifications (NT-04)', () => {
  it('critical alerts stay on; the rest are the person’s choice', async () => {
    await openSettings('notifications');
    const critical = await screen.findByRole('checkbox', { name: 'POS sync failing by email' });
    expect(critical.getAttribute('aria-checked')).toBe('true');
    expect(critical.hasAttribute('disabled')).toBe(true);
    // Exit phone offline shows on the dashboard only: no email box to mislead.
    expect(
      screen
        .getByRole('checkbox', { name: 'Exit phone offline by dashboard' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(screen.queryByRole('checkbox', { name: 'Exit phone offline by email' })).toBeNull();
    expect(screen.getByText('Dashboard only')).toBeTruthy();
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save my alerts' });
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Daily summary by dashboard' }));
    fireEvent.click(save);
    await screen.findByText('Your alert settings are saved.');
    const body = sent('PUT', '/v1/me/notification-preferences')[0]?.body as {
      alertKey: string;
      inApp: boolean;
      email: boolean;
    }[];
    expect(body.find((r) => r.alertKey === 'daily_summary')).toMatchObject({
      inApp: false,
      email: true,
    });
    expect(body).toHaveLength(12);
    await waitFor(() => {
      expect(
        screen
          .getByRole('checkbox', { name: 'Daily summary by dashboard' })
          .getAttribute('aria-checked'),
      ).toBe('false');
    });
  });
});

describe('QR codes and signs (SD-08)', () => {
  it('lists the branch’s codes, downloads a sign and adds a location', async () => {
    await openSettings('qr');
    const table = await screen.findByRole('table');
    const main = within(table).getByText('Main entrance').closest('tr');
    if (main === null) throw new Error('no main entrance row');
    expect(within(main).getByText('QR-ADU-LKI-01')).toBeTruthy();
    expect(within(main).getByText('610')).toBeTruthy();
    expect(within(main).getByText(/· 4 signs$/)).toBeTruthy();

    // jsdom would navigate to the file's blob: URL; record the download instead.
    const saved: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Download sign for Main entrance' }));
    await screen.findByText('Sign for Main entrance downloaded. Print it on A4.');
    expect(saved).toEqual(['QR-ADU-LKI-01.pdf']);
    click.mockRestore();
    expect(
      sent('GET', '/v1/store/qr-codes/0193a1f2-6666-7000-8000-000000000001/sign.pdf'),
    ).toHaveLength(1);
    await waitFor(() => {
      expect(within(main).getByText(/· 5 signs$/)).toBeTruthy();
    });

    // The sign drawn on screen (gap 37), the first code's at first; looking doesn't count.
    const sign = await screen.findByRole('figure', {
      name: 'Sign for Adunni Mart, Main entrance: scan to shop with your phone',
    });
    expect(within(sign).getByText('Scan to shop with your phone')).toBeTruthy();
    expect(within(sign).getByText('Lekki Phase 1 · Main entrance')).toBeTruthy();
    expect(within(sign).getByRole('img', { name: 'QR code QR-ADU-LKI-01' })).toBeTruthy();
    expect(within(sign).getByText('Powered by Skipa')).toBeTruthy();
    expect(within(main).getByText(/· 5 signs$/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Use 2 to 60 characters.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Where will the sign go?'), {
      target: { value: 'Bakery counter' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByText('QR-LK-COU-01 added. Download its sign to print it.');
    expect(await within(table).findByText('Bakery counter')).toBeTruthy();
    expect(within(table).getByText('Not printed yet')).toBeTruthy();
  });
});

describe('a session that lists no branches', () => {
  it('says so instead of loading for ever, asks for no branch, and recovers on Try again', async () => {
    server.use(
      // Nothing returned before sign-in: the mocks' own handler answers 401.
      http.get('*/v1/auth/session', () =>
        sent('POST', '/otp/verify').length === 0
          ? undefined
          : HttpResponse.json({
              ...HEAD_OFFICE,
              branchIds: [],
              branches: [],
              organisationName: 'Adunni Mart',
            }),
      ),
    );
    const router = await openSettings(null, HEAD_OFFICE.email);
    await screen.findByText('No branches to show');
    for (const tab of ['flagging', 'limits', 'qr'] as const) {
      await act(() => router.navigate({ to: '/settings', search: { tab } }));
      expect(await screen.findByText('No branches to show')).toBeTruthy();
    }
    expect(requests.filter((r) => r.path.includes('/v1/store/branches/'))).toEqual([]);
    // A person's own alerts need no branch.
    await act(() => router.navigate({ to: '/settings', search: { tab: 'notifications' } }));
    await screen.findByRole('button', { name: 'Save my alerts' });

    await act(() => router.navigate({ to: '/settings', search: { tab: 'flagging' } }));
    server.resetHandlers();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await screen.findByRole('radiogroup', { name: 'Random check rate at Lekki Phase 1' });
  });
});
