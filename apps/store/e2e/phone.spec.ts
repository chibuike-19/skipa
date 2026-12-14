// The store dashboard on a small phone (360 × 740): a manager away from the desk signs in, opens
// every page from the menu, and decides a refund. Nothing on a page may run off the side of the
// screen, and axe runs on each. The canvas has no phone boards for the dashboards.
import { expect, test, type Page } from '@playwright/test';

import { BISI, checkA11y, HEAD_OFFICE, signIn } from './dashboard.ts';

test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

const PAGES = [
  ['Receipts', 'Receipts'],
  ['Exit checks', 'Exit check log'],
  ['Refunds and disputes', 'Refunds and disputes'],
  ['Support inbox', 'Support inbox'],
  ['Analytics', 'Analytics'],
  ['Reconciliation', 'Reconciliation'],
  ['Catalogue', 'Catalogue'],
  ['Shoppers and stars', 'Shoppers and stars'],
  ['FAQs', 'FAQs'],
  ['Staff', 'Staff'],
  ['Branding', 'Branding'],
  ['Settings', 'Settings'],
  ['Data and privacy', 'Data and privacy'],
] as const;

async function checkFits(page: Page, screen: string): Promise<void> {
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over, `${screen} runs ${String(over)} px off the side`).toBeLessThanOrEqual(0);
}

async function openPage(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Open the menu' }).tap();
  await page.getByRole('dialog').getByRole('link', { name }).tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('every page fits a phone and is reached from the menu', async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, HEAD_OFFICE);
  await checkFits(page, 'Live view');
  await checkA11y(page, 'Live view on a phone');
  await page.getByRole('button', { name: 'Open the menu' }).tap();
  await page.getByRole('dialog').waitFor();
  await checkA11y(page, 'the menu on a phone');
  await page.keyboard.press('Escape');

  for (const [link, heading] of PAGES) {
    await openPage(page, link);
    await page.getByRole('heading', { level: 1, name: heading }).waitFor();
    await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
    await expect(page.getByRole('status', { name: /^Loading/ })).toHaveCount(0);
    await checkFits(page, heading);
    await checkA11y(page, `${heading} on a phone`);
  }
});

test('a manager approves a refund from a phone', async ({ page }) => {
  await signIn(page, HEAD_OFFICE);
  await openPage(page, 'Refunds and disputes');
  await page.getByRole('button', { name: 'Approve' }).first().tap();
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  await dialog.waitFor();
  await checkA11y(page, 'the refund dialog on a phone');
  // The dialog is taller than the screen: its button is reached by scrolling inside it.
  await dialog.getByRole('button', { name: /^Approve/ }).tap();
  await expect(dialog).toHaveCount(0);
});

test('every step of the tour keeps its card on the screen', async ({ page }) => {
  // Someone who has taken the tour takes it again from the name menu.
  await signIn(page, BISI);
  await page.getByRole('button', { name: /account menu/ }).tap();
  await page.getByRole('menuitem', { name: 'Take the tour again' }).tap();
  const card = page.getByRole('dialog');
  for (let step = 1; step <= 6; step++) {
    await expect(card).toContainText(`${String(step)} of 6`);
    const next = card.getByRole('button', { name: step === 6 ? 'Finish' : 'Next' });
    await expect(card).toBeInViewport({ ratio: 1 });
    await next.tap();
  }
  await expect(card).toHaveCount(0);
});
