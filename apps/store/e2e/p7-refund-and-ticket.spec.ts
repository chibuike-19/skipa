// Journey P7: a store manager approves a refund and answers a ticket (canvas Proto-P7, brief §6.3
// and §7 F5, PY-07–10, HP-08–11, AD-07, AD-08). Bisi Kalu, the Lekki manager, starts at the Live
// view's Needs action, approves a refund within her limit (no fee reversal anywhere), records the
// store paying a shopper back (the "Record refund payment" panel AD-07 added), then answers a
// shopper in the support inbox and escalates a platform fault to Skipa while staying the shopper's
// contact. axe runs on every screen; dashboard_viewed arrives with nothing personal.
import { expect, test } from '@playwright/test';

import { BISI, checkA11y, expectEvents, goTo, recordEvents, signIn } from './dashboard.ts';

test('P7: approve a refund, record a payment, answer and escalate a ticket', async ({ page }) => {
  test.setTimeout(90_000);
  const events = recordEvents(page);
  await signIn(page, BISI);

  // 1. Live view: Needs action, oldest first, each with its next step.
  const needs = page.getByRole('region', { name: /Needs action/ });
  await needs.getByText('Mismatch at exit · SKP-LK-04821').waitFor();
  await checkA11y(page, 'B02 live view');

  // 2. Refund requests: the branch's, oldest first.
  await goTo(page, 'Refunds and disputes');
  await page.getByRole('heading', { name: 'Refunds and disputes' }).waitFor();
  const row = page.getByRole('row').filter({ hasText: 'LK-04818' });
  await row.waitFor();
  await expect(page.getByRole('row').filter({ hasText: 'IK-01902' })).toHaveCount(0);
  await checkA11y(page, 'B05 refunds to decide');

  // 3. Confirm approval: within her limit; the store pays the shopper back; no fee line (AD-08).
  await row.getByRole('button', { name: 'Approve' }).click();
  const approve = page.getByRole('alertdialog', { name: 'Approve a full refund of ₦12,450?' });
  await expect(approve.getByText('Within your limit')).toBeVisible();
  await expect(approve.getByText(/pays the shopper back directly/)).toBeVisible();
  await expect(approve.getByText(/fee/i)).toHaveCount(0);
  await checkA11y(page, 'B05 confirm approval');
  await approve.getByRole('button', { name: 'Approve ₦12,450 refund' }).click();
  await page
    .getByText(
      'Refund approved for LK-04818. Pay the shopper back, then record it under To record.',
    )
    .waitFor();

  // 4. To record: the store paid a shopper back in cash; a manager records it (AD-07).
  await page.getByRole('tab', { name: /To record/ }).click();
  const toRecord = page.getByRole('row').filter({ hasText: 'LK-04815' });
  await expect(toRecord).toContainText('Approved · to pay back');
  await toRecord.getByRole('button', { name: 'Record payment' }).click();
  const panel = page.getByRole('dialog', { name: 'Record refund payment' });
  await expect(panel.getByText(/Record how the store paid ₦9,300 back/)).toBeVisible();
  await expect(panel.getByRole('radio', { name: 'Cash' })).toBeChecked();
  await checkA11y(page, 'B05 record refund payment');
  await panel.getByRole('button', { name: 'Record payment' }).click();
  await page.getByText('Refund payment recorded for LK-04815.').waitFor();

  // 5. Support inbox: new tickets first.
  await goTo(page, 'Support inbox');
  await page.getByRole('heading', { name: 'Support inbox' }).waitFor();
  const ticket = page.getByRole('link', { name: 'T-LK-1049' });
  await ticket.waitFor();
  await checkA11y(page, 'B06 support inbox');
  await ticket.click();

  // 6. Reply to the shopper, with what Skipa attached alongside.
  await page.getByRole('list', { name: 'Conversation' }).waitFor();
  await expect(page.getByRole('region', { name: 'Attached automatically' })).toContainText(
    'SKP-LK-04823',
  );
  await checkA11y(page, 'B06 ticket');
  await page
    .getByLabel('Message', { exact: true })
    .fill('We can see it confirming. Give it a minute, please.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByText('Reply sent.').waitFor();
  await expect(
    page
      .getByRole('list', { name: 'Conversation' })
      .getByText('We can see it confirming. Give it a minute, please.'),
  ).toBeVisible();

  // 7. Escalate a platform fault to Skipa; the store stays the shopper's contact.
  await page.getByRole('button', { name: 'Escalate to Skipa (platform fault)' }).click();
  const escalate = page.getByRole('alertdialog', { name: 'Escalate T-LK-1049 to Skipa?' });
  await escalate.getByLabel('What went wrong').selectOption({ label: 'Charged twice' });
  await escalate.getByLabel(/Note for Skipa/).fill('Paystack shows two charges at 14:12.');
  await checkA11y(page, 'B06 escalate');
  await escalate.getByRole('button', { name: 'Escalate' }).click();
  await page.getByText('Sent to Skipa support. You stay the shopper’s contact.').waitFor();
  await page.getByText(/^Escalated to Skipa at \d\d:\d\d\. Skipa replies here\.$/).waitFor();
  await checkA11y(page, 'B06 escalated');

  await expectEvents(events, ['dashboard_viewed']);
  // Events leave in batches, so the last screens' may still be on their way.
  await expect
    .poll(
      () => events.filter((e) => e.name === 'dashboard_viewed').map((e) => e.properties?.screen),
      { timeout: 15_000 },
    )
    .toEqual(expect.arrayContaining(['live', 'refunds', 'support']));
});
