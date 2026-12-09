// Journey P3: payment pending, then confirmed (canvas Proto-P3, brief §2 and §7 F3, SH-19, PAY-007).
// The payment truth comes from the server: after Paystack hands back, the shopper sees
// "Confirming" and never a success state. After 2 minutes the copy says not to pay again, and the
// receipt appears only when the server says Paid. The mocks' payment-pending-long scenario keeps
// the order pending; the page's clock is moved on 2 minutes; then Paystack's late answer arrives
// (the mocks' dev hook, as the webhook would). axe runs on every screen.
import { expect, test } from '@playwright/test';

import { fakeCamera, show } from './fake-camera.ts';
import {
  checkA11y,
  expectEvents,
  paystackConfirmsLate,
  recordEvents,
  startAsGuest,
} from './journey.ts';

test('P3: payment stays pending, says not to pay again after 2 min, then confirms', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const events = recordEvents(page);
  await page.addInitScript(fakeCamera);
  // The page's clock, so the 2 minutes pass in a moment. It runs on in real time until moved.
  await page.clock.install();

  await startAsGuest(page, '?scenario=payment-pending-long');
  await show(page, '6150000100010');
  await page.getByText('Added: Parboiled rice 5 kg').waitFor({ timeout: 10_000 });
  await show(page, null);
  await page.getByRole('button', { name: 'Open your cart', exact: true }).click();
  await page.getByRole('button', { name: /^Pay ₦/ }).click();

  // 1. Choose card.
  const payByCard = page.getByRole('button', { name: /^Pay ₦[\d,.]+ by card$/ });
  await payByCard.waitFor();
  await checkA11y(page, '04.1 choose how to pay');
  await payByCard.click();

  // 2–3. Paystack opens and the shopper pays there.
  await page
    .getByRole('dialog', { name: 'Paystack (mock)' })
    .getByRole('button', { name: 'Pay', exact: true })
    .click();

  // 4. Confirming: never "paid" from Paystack's callback, and nothing to pay again with.
  await page.getByRole('heading', { name: 'Confirming your payment' }).waitFor();
  await page.waitForURL(/\/orders\/[^/]+\/confirming$/);
  const orderId = new URL(page.url()).pathname.split('/')[2] ?? '';
  await expect(page.getByRole('heading', { name: 'Payment confirmed' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Pay ₦/ })).toHaveCount(0);
  // The state is announced to screen readers as it changes (brief §13).
  await expect(
    page.locator('[aria-live="polite"]').filter({ hasText: 'Confirming your payment' }),
  ).toBeVisible();
  await checkA11y(page, '04.3 confirming');

  // 5. Two minutes on, still pending: "Don't pay again; we're still checking" (PAY-007).
  await page.clock.fastForward('02:05');
  await page.getByRole('heading', { name: 'This is taking longer than usual' }).waitFor();
  await expect(page.getByText(/Don’t pay again; we’re still checking/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Payment confirmed' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Pay ₦|^Try again$/ })).toHaveCount(0);
  await checkA11y(page, '04.4 taking longer');

  // 6. Paystack's answer arrives late; the server says Paid, and only then the receipt.
  await paystackConfirmsLate(page, orderId);
  await page.getByRole('heading', { name: 'Payment confirmed' }).waitFor({ timeout: 15_000 });
  await checkA11y(page, '04.5 confirmed');
  await page.getByRole('button', { name: 'Show my receipt' }).click();
  await page.getByText('Paid · valid for exit').waitFor();
  await expect(page.getByRole('img', { name: /^Exit code for receipt/ })).toBeVisible();

  await expectEvents(events, ['checkout_started']);
});
