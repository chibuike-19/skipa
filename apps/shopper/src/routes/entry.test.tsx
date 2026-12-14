// Store entry (SH-F01, SH-F02) on the mocks: check-in states, first visit → guest, returning
// welcome, registration with consent, sign-in on a new phone (and with no account), and code lock-out.
import { MAX_CODE_ATTEMPTS } from '@skipa/mocks';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { recordVisit } from '../lib/visits.ts';
import {
  OTP,
  renderAt,
  sent,
  sentEvents,
  signInSeededShopper,
  setupMockApi,
} from '../test/harness.tsx';

const server = setupMockApi();

const LEKKI = '/q/QR-ADU-LKI-01';

async function typeCode(code: string) {
  fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: code } });
}

describe('check-in', () => {
  it('first visit: intro in the store brand → guest or register → continue as guest', async () => {
    const { router } = renderAt(LEKKI);
    await screen.findByRole('heading', {
      name: 'Skip the queue at Adunni Mart Lekki. Scan, pay and walk out.',
    });
    expect(document.querySelector('[data-brand="store"]')).not.toBeNull();
    const checkIn = sent.find((r) => r.url.endsWith('/v1/check-ins'));
    expect(JSON.parse(checkIn?.body ?? '{}')).toEqual({
      qrCode: 'QR-ADU-LKI-01',
      entryPoint: 'store_qr',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Start shopping' }));
    await screen.findByRole('heading', { name: 'How would you like to shop?' });
    fireEvent.click(screen.getByRole('button', { name: 'Continue as guest' }));
    await screen.findByRole('heading', { name: 'Use your camera to scan' });
    expect(router.state.location.pathname).toMatch(/^\/s\/[0-9a-f-]+\/scan$/);
    const events = await sentEvents();
    expect(events).toContainEqual(
      expect.objectContaining({
        name: 'qr_code_scanned',
        properties: { qr_location: 'entrance', entry_point: 'store_qr' },
      }),
    );
    expect(events).toContainEqual(expect.objectContaining({ name: 'continued_as_guest' }));
    // The visit is remembered for Skipa home's shortcut (D-15).
    renderAt('/');
    expect(await screen.findAllByText('Continue at Adunni Mart Lekki Phase 1')).toHaveLength(1);
  });

  it('checks in without waiting for the profile, and shows the screen once both are back', async () => {
    // Hold GET /v1/me: on 3G each round trip counts, so the check-in goes out alongside it (H1).
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      // Returning nothing falls through to the mocks' own /v1/me.
      http.get('*/v1/me', async () => {
        await held;
      }),
    );
    renderAt(LEKKI);
    await waitFor(() => {
      expect(sent.some((r) => r.url.endsWith('/v1/check-ins'))).toBe(true);
    });
    // Still loading: a returning shopper must not see the guest's screen first.
    expect(screen.queryByRole('button', { name: 'Start shopping' })).toBeNull();
    release();
    await screen.findByRole('button', { name: 'Start shopping' });
  });

  it('too many phones registering from one address says wait, not sign in, then works (SYS-429)', async () => {
    let refuse = true;
    server.use(
      http.post('*/v1/devices', () => {
        if (!refuse) return undefined;
        return HttpResponse.json(
          {
            error: {
              code: 'SYS-429',
              message: 'too many requests',
              userMessage: 'Too many requests. Wait a moment and try again.',
              requestId: '91c0-44ad',
            },
          },
          { status: 429 },
        );
      }),
    );
    renderAt(LEKKI);
    await screen.findByRole('heading', { name: 'Please wait' });
    expect(screen.getByText('Too many requests. Wait a moment and try again.')).toBeTruthy();
    // No check-in went out without a device.
    expect(sent.some((r) => r.url.endsWith('/v1/check-ins'))).toBe(false);
    refuse = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('button', { name: 'Start shopping' });
  });

  it('a returning guest gets the welcome, not the intro', async () => {
    recordVisit({
      branchId: '0193a1f2-0000-7000-8000-0000000000a1',
      organisationId: '0193a1f2-0000-7000-8000-00000000000a',
      storeName: 'Adunni Mart',
      branchName: 'Lekki Phase 1',
      logoUrl: null,
      at: '2026-11-09T10:00:00Z',
    });
    renderAt(LEKKI);
    await screen.findByRole('heading', { name: 'Good to see you again' });
    expect(screen.getByRole('button', { name: 'Register (30 seconds)' })).toBeTruthy();
  });

  it('a returning registered shopper is welcomed by name and can switch store (D-14)', async () => {
    await signInSeededShopper();
    recordVisit({
      branchId: '0193a1f2-0000-7000-8000-0000000000a1',
      organisationId: '0193a1f2-0000-7000-8000-00000000000a',
      storeName: 'Adunni Mart',
      branchName: 'Lekki Phase 1',
      logoUrl: null,
      at: '2026-11-09T10:00:00Z',
    });
    renderAt(LEKKI);
    await screen.findByRole('heading', { name: 'Welcome back, Ada' });
    fireEvent.click(await screen.findByRole('button', { name: 'Switch store' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Harbour Grocers/ }));
    expect(await sentEvents()).toContainEqual(
      expect.objectContaining({
        name: 'store_switched',
        properties: {
          from_org: '0193a1f2-0000-7000-8000-00000000000a',
          to_org: '0193a1f2-0000-7000-8000-00000000000b',
        },
      }),
    );
  });

  it('a switched-off branch sends shoppers to the tills (SH-02)', async () => {
    renderAt(LEKKI, 'branch-switched-off');
    await screen.findByRole('heading', { name: 'Skipa is switched off here today' });
    expect(screen.getByText('Customer service desk by the main entrance')).toBeTruthy();
  });

  it('payments unavailable: pay at the till (NF-05)', async () => {
    renderAt(LEKKI, 'payments-unavailable');
    await screen.findByRole('heading', { name: 'Please use the tills today' });
    expect(screen.getByText(/Nothing has been charged/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check again' })).toBeTruthy();
  });

  it('refuses a code that isn’t a Skipa entrance QR', async () => {
    renderAt('/q/not-a-code');
    await screen.findByRole('heading', { name: 'That isn’t a Skipa store code' });
    expect(sent.some((r) => r.url.endsWith('/v1/check-ins'))).toBe(false);
  });

  it('shows the reference when the server fails (ER-08)', async () => {
    renderAt(LEKKI, 'server-error');
    // Server faults are retried twice with backoff before the error screen shows.
    await screen.findByText(/Reference/, {}, { timeout: 15_000 });
  }, 20_000);
});

describe('registration (SH-06, SH-07)', () => {
  it('details → code → consent → registered, with marketing unticked', async () => {
    renderAt(LEKKI);
    fireEvent.click(await screen.findByRole('button', { name: 'Start shopping' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Register' }));
    await screen.findByRole('heading', { name: 'Your details' });

    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await screen.findByText('Enter your name as you’d like stores to see it.');
    expect(screen.getByText('Enter a Nigerian mobile number, like 803 123 4567.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Ngozi Adeyemi' } });
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '0803 123 4567' } });
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'ngozi@mail.example' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));

    await screen.findByRole('heading', { name: 'Check your phone' });
    expect(screen.getByText('+234 803 123 4567')).toBeTruthy();
    const otp = sent.find((r) => r.url.endsWith('/v1/auth/otp'));
    expect(JSON.parse(otp?.body ?? '{}')).toEqual({
      destination: '+2348031234567',
      purpose: 'shopper_register',
    });

    await typeCode(OTP.wrongCode);
    await screen.findByText('That code isn’t right. Check the SMS and try again. 4 tries left.');
    await typeCode('482160');

    await screen.findByRole('heading', { name: 'Your data, your choice' });
    expect(screen.getByText(/Adunni Mart keeps your name, phone and receipts/)).toBeTruthy();
    const offers = screen.getByRole('checkbox', { name: /Send me offers from Adunni Mart/ });
    expect(offers.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Create my account' }));
    await screen.findByText('Tick this to register. You can still shop as a guest.');
    fireEvent.click(screen.getByRole('checkbox', { name: /I agree to the privacy notice/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Create my account' }));

    await screen.findByRole('heading', { name: 'You’re registered, Ngozi' });
    const reg = sent.find((r) => r.url.endsWith('/v1/auth/register'));
    expect(JSON.parse(reg?.body ?? '{}')).toMatchObject({
      name: 'Ngozi Adeyemi',
      email: 'ngozi@mail.example',
      emailReceipts: true,
      marketingConsent: false,
      claimGuestStars: true,
      privacyNoticeVersion: expect.any(String) as string,
    });
    expect(await sentEvents()).toContainEqual(
      expect.objectContaining({ name: 'registration_started', properties: { entry: 'store' } }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Start scanning' }));
    await screen.findByRole('heading', { name: 'Use your camera to scan' });
  });

  it('an expired code says so and offers a new one (AUTH-003)', async () => {
    renderAt('/register');
    fireEvent.change(await screen.findByLabelText('Full name'), { target: { value: 'Ngozi A' } });
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '8031234567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await typeCode(OTP.expiredCode);
    await screen.findByText('That code has expired. Send a new one.');
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeTruthy();
  });

  it(`locks after ${String(MAX_CODE_ATTEMPTS)} wrong codes and offers guest shopping (AUTH-004)`, async () => {
    renderAt('/register');
    fireEvent.change(await screen.findByLabelText('Full name'), { target: { value: 'Ngozi A' } });
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '8031234567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) {
      await typeCode(OTP.wrongCode);
      await waitFor(() => {
        expect(sent.filter((r) => r.url.endsWith('/v1/auth/otp/verify')).length).toBe(i + 1);
      });
    }
    await screen.findByText('Too many tries');
    expect(screen.getByRole('button', { name: /New code in 1[45]:\d\d/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Shop as guest' })).toBeTruthy();
  });
});

describe('sign in on a new phone (SH-08)', () => {
  it('phone → code → signed in at Skipa home', async () => {
    renderAt('/sign-in');
    fireEvent.change(await screen.findByLabelText('Phone number'), {
      target: { value: '0803 000 4471' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await typeCode('123456');
    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Ada$/ });
  });

  describe('a number with no account (SYS-404)', () => {
    const SESSION = '0193a1f2-4444-7000-8000-000000000001';

    async function noAccount(path: string) {
      const app = renderAt(path);
      fireEvent.change(await screen.findByLabelText('Phone number'), {
        target: { value: '0809 999 0000' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
      await typeCode('123456');
      const title = await screen.findByRole('heading', { name: 'No account with this number' });
      return { ...app, title };
    }

    it('says so instead of calling the code wrong, and the used-up code field is gone', async () => {
      const { title } = await noAccount('/sign-in');
      expect(document.activeElement).toBe(title);
      expect(
        screen.getByText(
          '+234 809 999 0000 isn’t registered with Skipa. You may have signed up with a different number.',
        ),
      ).toBeTruthy();
      expect(screen.queryByLabelText('Digit 1')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Verify' })).toBeNull();
      expect(screen.queryByRole('button', { name: /Resend code|Send a new code/ })).toBeNull();
    });

    it('a wrong code says only that: never that there is no account', async () => {
      renderAt('/sign-in');
      fireEvent.change(await screen.findByLabelText('Phone number'), {
        target: { value: '0809 999 0000' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
      await typeCode(OTP.wrongCode);
      await screen.findByText(/That code isn’t right/);
      expect(screen.queryByText('No account with this number')).toBeNull();
    });

    it('“Use a different number” goes back to the phone step, and another number signs in', async () => {
      await noAccount('/sign-in');
      fireEvent.click(screen.getByRole('button', { name: 'Use a different number' }));
      fireEvent.change(await screen.findByLabelText('Phone number'), {
        target: { value: '0803 000 4471' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
      await typeCode('123456');
      await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Ada$/ });
    });

    it('“Create an account” keeps the store session and carries the number outside the URL', async () => {
      const { router } = await noAccount(`/sign-in?session=${SESSION}`);
      fireEvent.click(screen.getByRole('button', { name: 'Create an account' }));
      await screen.findByRole('heading', { name: 'Your details' });
      expect(router.state.location.pathname).toBe('/register');
      expect(router.state.location.search).toEqual({ session: SESSION });
      expect(router.state.location.href).not.toMatch(/809|9990000/);
      expect(screen.getByLabelText<HTMLInputElement>('Phone number').value).toBe('0809 999 0000');
    });

    it('“Continue as guest” goes back to the store, or to Skipa home', async () => {
      const inStore = await noAccount(`/sign-in?session=${SESSION}`);
      fireEvent.click(screen.getByRole('button', { name: 'Continue as guest' }));
      await waitFor(() => {
        expect(inStore.router.state.location.pathname).toBe(`/s/${SESSION}/scan`);
      });
      cleanup();
      const home = await noAccount('/sign-in');
      fireEvent.click(screen.getByRole('button', { name: 'Continue as guest' }));
      await waitFor(() => {
        expect(home.router.state.location.pathname).toBe('/');
      });
    });
  });
});
