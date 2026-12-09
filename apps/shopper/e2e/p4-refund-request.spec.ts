// Journey P4: a refund request (canvas Proto-P4, brief §2 and §7 F3, SH-22, SH-32, AD-07). A guest
// shops, pays and walks out, then finds two debits on their statement. From Profile → Receipts they
// open the receipt and ask for the whole order back ("Charged twice"). The store reviews it,
// approves it, then pays the shopper back itself and records it (the mocks' dev hook stands in for
// the manager at the dashboard; P7 drives that side). The status screen follows each step, with
// no Skipa fee reversal and no card details asked for. axe runs on every screen.
import { expect, test, type Page } from '@playwright/test';

import { fakeCamera, show } from './fake-camera.ts';
import { checkA11y, exitAtTheDoor, expectEvents, recordEvents, startAsGuest } from './journey.ts';

/** The manager's step at the dashboard: approve the refund, or record paying it back. */
async function storeActs(page: Page, refundId: string, step: 'approve' | 'pay'): Promise<void> {
  const done = await page.evaluate(
    ([id, s]) =>
      (
        window as Window & {
          __skipaMocks?: { storeActsOnRefund: (r: string, s: 'approve' | 'pay') => boolean };
        }
      ).__skipaMocks?.storeActsOnRefund(id, s) ?? false,
    [refundId, step] as const,
  );
  expect(done).toBe(true);
}

test('P4: refund request, store reviewing, approved, paid back by the store', async ({ page }) => {
  test.setTimeout(90_000);
  const events = recordEvents(page);
  await page.addInitScript(fakeCamera);
  // The status screen checks for news every 30 s; the page's clock moves that on.
  await page.clock.install();

  // Before: a visit paid for and through the exit.
  await startAsGuest(page);
  await show(page, '6150000100010');
  await page.getByText('Added: Parboiled rice 5 kg').waitFor({ timeout: 10_000 });
  await show(page, null);
  await page.getByRole('button', { name: 'Open your cart', exact: true }).click();
  await page.getByRole('button', { name: /^Pay ₦/ }).click();
  await page.getByRole('button', { name: /^Pay ₦[\d,.]+ by card$/ }).click();
  await page
    .getByRole('dialog', { name: 'Paystack (mock)' })
    .getByRole('button', { name: 'Pay', exact: true })
    .click();
  await page.getByRole('heading', { name: 'Payment confirmed' }).waitFor({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Show my receipt' }).click();
  await page.waitForURL(/\/receipts\/[^/]+$/);
  const receiptId = new URL(page.url()).pathname.split('/').pop() ?? '';
  await exitAtTheDoor(page, receiptId);
  await page.getByRole('heading', { name: 'You’re all done' }).waitFor({ timeout: 15_000 });
  await page.getByRole('radio', { name: '4 of 5, Good' }).check();
  await page.getByRole('button', { name: 'Send rating' }).click();
  await page.getByText('Thanks for your rating').waitFor();
  await page.getByRole('button', { name: 'Go to Skipa home' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  // Skipa home's welcome tour offers itself on the first open (D-22).
  await page
    .getByRole('dialog', { name: 'Welcome to Skipa' })
    .getByRole('button', { name: 'Not now' })
    .click();

  // 1. Receipts, from Profile (a guest's are the ones on this phone).
  await page.getByRole('link', { name: 'Profile' }).click();
  await page.getByRole('link', { name: 'Receipts on this phone' }).click();
  await page.getByRole('heading', { name: 'Receipts' }).waitFor();
  const row = page.locator(`a[href="/receipts/${receiptId}"]`);
  await row.waitFor();
  await checkA11y(page, '06 receipts');
  await row.click();

  // 2. Receipt detail, in the store's brand (D-13): the way to a refund.
  await page.waitForURL(`**/receipts/${receiptId}`);
  const ask = page.getByRole('link', { name: 'Request a refund' });
  await ask.waitFor();
  await checkA11y(page, '06 receipt detail');
  await ask.click();

  // 3. The whole order (Q04), a reason, and how the money comes back: from the store, no card details.
  await page.getByRole('heading', { name: 'Request a refund' }).waitFor();
  await expect(page.getByText(/^Whole order · /)).toBeVisible();
  await expect(
    page.getByText(/The store will pay you back directly.*Don’t share card details or PINs/),
  ).toBeVisible();
  await expect(page.getByText(/fee/i)).toHaveCount(0);
  await page.getByRole('radio', { name: 'Charged twice' }).check();
  await page.getByLabel('Tell the store more').fill('Two debits on my statement');
  await checkA11y(page, '07.1 request refund');
  await page.getByRole('button', { name: 'Send request' }).click();

  // 4. Sent: the store is reviewing.
  await page.waitForURL(/\/refunds\/[^/]+$/);
  const refundId = new URL(page.url()).pathname.split('/').pop() ?? '';
  await page.getByRole('heading', { name: 'Request sent' }).waitFor();
  await expect(page.getByText('Store reviewing')).toBeVisible();
  await checkA11y(page, '07.2 store reviewing');

  // 5. The manager approves it; the screen shows it at its next check.
  await storeActs(page, refundId, 'approve');
  await page.clock.fastForward('00:31');
  await page.getByRole('heading', { name: 'Refund approved' }).waitFor();
  await expect(
    page.getByText(/approved ₦[\d,.]+\. The store will pay you back directly/),
  ).toBeVisible();
  await checkA11y(page, '07.3 approved');

  // 6. The store pays the shopper back itself (AD-07) and a manager records it: "Paid".
  await storeActs(page, refundId, 'pay');
  await page.clock.fastForward('00:31');
  await page.getByRole('heading', { name: 'Refund paid by the store' }).waitFor();
  await expect(page.getByText(/was paid back by the store in cash on/)).toBeVisible();
  await expect(page.getByText(/Recorded by Bisi Kalu/)).toBeVisible();
  await expect(page.getByText(/fee/i)).toHaveCount(0);
  await checkA11y(page, '07.3 paid back');

  // The refund is server-side (refund_requested, refund_resolved); the visit's own events still
  // arrive with nothing personal in them.
  await expectEvents(events, ['qr_code_scanned', 'product_scanned', 'checkout_started']);
});
