// Journeys on staging (brief §6.1, H1), as a guest: the parts of P1, P4 and P5 that need no
// member of staff. The exit, the store's decision and its reply need a staff sign-in, which
// staging can't automate yet (emailed codes to seeded addresses; see docs/progress/frontend.md).
// Each run leaves a paid order, a refund request and a ticket at the seeded Lekki branch.
import { expect, test } from '@playwright/test';

import { checkA11y, expectEvents, recordEvents } from '../journey.ts';
import { MALT, payByCard, startAsGuest, typeBarcode } from './visit.ts';

test('P1 on staging: entrance QR, scan, pay with Paystack test mode, receipt', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const events = recordEvents(page);
  await startAsGuest(page, true);
  await checkA11y(page, '03 scanner ready (staging)');
  await typeBarcode(page, MALT);
  await checkA11y(page, '03 item added (staging)');
  const confirmMs = await payByCard(page, true);
  info.annotations.push({
    type: 'payment confirmed after',
    description: `${String(confirmMs)} ms`,
  });
  await expect(page.getByText(/^Card ••••\d{4}$/)).toBeVisible();
  await checkA11y(page, '05 receipt and exit QR (staging)');
  await expectEvents(events, [
    'qr_code_scanned',
    'web_app_loaded',
    'continued_as_guest',
    'cart_item_added',
    'checkout_started',
  ]);
});

test('P4 on staging: a guest asks for a refund from the receipt', async ({ page }) => {
  test.setTimeout(120_000);
  await startAsGuest(page);
  await typeBarcode(page, MALT);
  await payByCard(page);

  await page.getByRole('link', { name: 'Request a refund' }).click();
  await page.getByRole('heading', { name: 'Request a refund' }).waitFor();
  await expect(page.getByText(/^Whole order · /)).toBeVisible();
  await expect(page.getByText(/fee/i)).toHaveCount(0);
  await page.getByRole('radio', { name: 'Charged twice' }).check();
  await page.getByLabel('Tell the store more').fill('Staging journey: two debits.');
  await checkA11y(page, '07.1 request refund (staging)');
  await page.getByRole('button', { name: 'Send request' }).click();
  await page.waitForURL(/\/refunds\/[^/]+$/);
  await page.getByRole('heading', { name: 'Request sent' }).waitFor();
  await expect(page.getByText('Store reviewing')).toBeVisible();
  await checkA11y(page, '07.2 request sent (staging)');
});

test('P5 on staging: help answers from the store’s FAQs, then a guest messages the store', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await startAsGuest(page);
  await page
    .getByRole('button', { name: /Need help\?/ })
    .first()
    .click();
  const help = page.getByRole('dialog', { name: 'Help' });
  const suggested = help.getByRole('button', { name: 'How Skipa works' });
  await suggested.waitFor();
  await checkA11y(page, '08.1 need help (staging)');
  await suggested.click();
  await help.getByText(/Scan the QR code at the store entrance/).waitFor();
  await checkA11y(page, '08.2 answer (staging)');
  await help.getByRole('button', { name: 'That helped' }).click();

  // A question the FAQs don't cover: it says so rather than guess, and offers the store's team.
  await help.getByLabel('Ask a question').fill('Do you have parking for lorries overnight?');
  await help.getByRole('button', { name: 'Send question' }).click();
  await help.getByText(/I’m not sure about that one/).waitFor({ timeout: 15_000 });
  await checkA11y(page, '08.3 not sure (staging)');
  await help.getByRole('button', { name: 'Message store support' }).click();
  await help.getByRole('heading', { name: /^Message .+ support$/ }).waitFor();
  await expect(help.getByText(/SMS|text you|Phone number/i)).toHaveCount(0);
  await help.getByLabel(/What’s wrong/).fill('Staging journey: can I return an item tomorrow?');
  await checkA11y(page, '08.4 message the store (staging)');
  await help.getByRole('button', { name: 'Send to store' }).click();
  await help.getByRole('heading', { name: 'Message sent' }).waitFor();
  await expect(help.getByText(/^Ticket T-LK-\d+$/)).toBeVisible();
  await checkA11y(page, '08.5 sent (staging)');
});
