// Journey P2: a returning shopper with stars (canvas Proto-P2, brief §6.1, H1). Ada Nwosu, the
// seeded registered shopper, signs in on her own phone ("I've used Skipa before", SH-08), starts at
// Skipa home, scans the store's QR and is welcomed back with her stars, shops, pays, and after the
// exit gets today's star and rates the visit. axe runs on every screen; the events arrive with
// nothing personal (AN-06).
import { expect, test } from '@playwright/test';

import { fakeCamera, show } from './fake-camera.ts';
import {
  checkA11y,
  exitAtTheDoor,
  expectEvents,
  hideMockToolbar,
  recordEvents,
} from './journey.ts';

test('P2: returning shopper, welcomed back with stars, pays, earns a star, rates', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const events = recordEvents(page);
  await page.addInitScript(fakeCamera);
  // Her own phone: she has shopped at Adunni Mart Lekki on it before, so the store greets her
  // instead of showing the first-visit intro (01.4 is per phone).
  await page.addInitScript(() => {
    localStorage.setItem(
      'skipa.seenBranches',
      JSON.stringify(['0193a1f2-0000-7000-8000-0000000000a1']),
    );
  });

  // Signs in on this phone with the number she registered (SH-08); the mocks' code is 123456.
  await page.goto('/sign-in');
  await hideMockToolbar(page);
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
  await checkA11y(page, '02.6 sign in');
  await page.getByLabel('Phone number').fill('803 000 4471');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByRole('heading', { name: 'Check your phone' }).waitFor();
  await checkA11y(page, '02 code');
  // Six boxes; typing moves along them, as a shopper (or the SMS autofill) does.
  await page.getByRole('textbox', { name: 'Digit 1' }).click();
  // The sixth digit sends the code by itself (no Verify tap needed).
  await page.keyboard.type('123456');

  // 1. Skipa home, signed in (the Skipa home tour is for first opens; she has used Skipa before).
  await page.waitForURL((url) => url.pathname === '/');
  const notNow = page.getByRole('button', { name: 'Not now' });
  if (await notNow.isVisible().catch(() => false)) await notNow.click();
  await page.getByText(/Ada/).first().waitFor();
  await checkA11y(page, '10.1 Skipa home, registered');

  // 2. Scans the store's QR: welcomed back by name, with her stars at this store.
  // The QR's link opens in the app. A page load would drop the mocks' signed-in session (it lives
  // in the page; on a phone the API's cookie keeps it), so the link is followed in place.
  await page.evaluate(() => {
    history.pushState({}, '', '/q/QR-ADU-LKI-01');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await page.getByRole('heading', { name: /^Welcome back, Ada/ }).waitFor();
  await expect(page.getByText(/^\d+ stars?$/)).toBeVisible();
  await checkA11y(page, '01.5 returning welcome');
  await page.getByRole('button', { name: 'Start scanning' }).click();

  // Camera permission is asked on this phone once; the store tour shows on a first visit only.
  const ready = page.getByText('Point at a barcode. Hold still.');
  const allow = page.getByRole('button', { name: 'Allow camera' });
  await allow.or(ready).first().waitFor();
  if (await allow.isVisible()) await allow.click();
  const skipTour = page.getByRole('button', { name: 'Skip tour' });
  await skipTour.or(ready).first().waitFor();
  if (await skipTour.isVisible()) await skipTour.click();

  // 3. Scan two items; the cart.
  await ready.waitFor();
  for (const [barcode, name] of [
    ['6150000100010', 'Parboiled rice 5 kg'],
    ['6150000100065', 'Evaporated milk 160 g'],
  ] as const) {
    await show(page, barcode);
    await page.getByText(`Added: ${name}`).waitFor({ timeout: 10_000 });
    await show(page, null);
    await page.getByText(`Added: ${name}`).waitFor({ state: 'hidden', timeout: 10_000 });
  }
  await page.getByRole('button', { name: 'Open your cart', exact: true }).click();
  await page.getByRole('heading', { name: 'Your cart' }).waitFor();
  await expect(page.getByText('2 items')).toBeVisible();
  await checkA11y(page, '03 cart');
  await page.getByRole('button', { name: /^Pay ₦/ }).click();

  // 4. Paid: confirmed by the server, never by Paystack's callback.
  await page.getByRole('button', { name: /^Pay ₦[\d,.]+ by card$/ }).click();
  await page
    .getByRole('dialog', { name: 'Paystack (mock)' })
    .getByRole('button', { name: 'Pay', exact: true })
    .click();
  await page.getByRole('heading', { name: 'Payment confirmed' }).waitFor({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Show my receipt' }).click();
  await page.waitForURL(/\/receipts\/[^/]+$/);
  const receiptId = new URL(page.url()).pathname.split('/').pop() ?? '';
  await page.getByText('Paid · valid for exit').waitFor();

  // 5. Through the exit: today's star (registered, ST-01), and she rates the visit 4.
  await exitAtTheDoor(page, receiptId);
  await page.getByRole('heading', { name: 'You’re all done' }).waitFor({ timeout: 15_000 });
  await expect(page.getByText('+1 star for today’s visit')).toBeVisible();
  await expect(page.getByText(/Register in 30 seconds/)).toHaveCount(0);
  await checkA11y(page, '05.4 through the exit, registered');
  await page.getByRole('radio', { name: '4 of 5, Good' }).check();
  await page.getByRole('button', { name: 'Send rating' }).click();

  // 6. Thanks, and home in one tap.
  await page.getByText('Thanks for your rating').waitFor();
  await checkA11y(page, '05.5 rated');
  await page.getByRole('button', { name: 'Go to Skipa home' }).click();
  await page.waitForURL((url) => url.pathname === '/');

  await expectEvents(events, [
    'skipa_home_viewed',
    'qr_code_scanned',
    'web_app_loaded',
    'product_scanned',
    'cart_item_added',
    'checkout_started',
    'rating_submitted',
  ]);
  // A returning shopper isn't asked to choose guest or register.
  expect(events.some((e) => e.name === 'continued_as_guest')).toBe(false);
});
