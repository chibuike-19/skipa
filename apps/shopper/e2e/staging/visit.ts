// Shared by the staging journeys: a guest's visit to the seeded Lekki branch, a typed barcode and
// a card payment through Paystack's test checkout ("Success").
import { expect, type Page } from '@playwright/test';

import { fakeCamera } from '../fake-camera.ts';
import { checkA11y } from '../journey.ts';

/** The seeded branch's main entrance (apps/api seed: QR-<branch>-ENT-01). */
export const ENTRANCE = '/q/QR-LK-ENT-01';
/** A seeded product sold through Skipa (Malt drink 33 cl, ₦400). Its printed check digit isn't
 * valid EAN-13, so the camera won't read it; it's typed, as a shopper would with a smudged label. */
export const MALT = { barcode: '6156000231187', name: 'Malt drink 33 cl' };

/** Entrance QR → intro → guest → camera explained, past the store tour; the scanner is ready. */
export async function startAsGuest(page: Page, a11y = false): Promise<void> {
  // A camera feed for the scanner (nothing in view: items are typed).
  await page.addInitScript(fakeCamera);
  await page.goto(ENTRANCE);
  const start = page.getByRole('button', { name: 'Start shopping' });
  await start.waitFor();
  if (a11y) await checkA11y(page, '01 first-visit intro (staging)');
  await start.click();
  const guest = page.getByRole('button', { name: 'Continue as guest' });
  await guest.waitFor();
  if (a11y) await checkA11y(page, '02 guest or register (staging)');
  await guest.click();
  await page.getByRole('button', { name: 'Allow camera' }).click();
  const skip = page.getByRole('button', { name: 'Skip tour' });
  await skip.click({ timeout: 5_000 }).catch(() => undefined);
  await page.getByText('Point at a barcode. Hold still.').waitFor();
}

/** "Type the barcode" on the scanner; waits for the item to be added. */
export async function typeBarcode(page: Page, item: { barcode: string; name: string }) {
  await page.getByRole('button', { name: 'Type the barcode' }).click();
  const dialog = page.getByRole('dialog', { name: 'Type the barcode' });
  await dialog.getByLabel('Barcode number').fill(item.barcode);
  await dialog.getByRole('button', { name: 'Add item' }).click();
  await page.getByText(`Added: ${item.name}`).waitFor({ timeout: 15_000 });
}

/**
 * Cart → Pay → card → Paystack's test checkout → "Success". Returns how long the server took to
 * say Paid after Paystack handed back (the shopper sees "Confirming" meanwhile, never a success).
 */
export async function payByCard(page: Page, a11y = false): Promise<number> {
  await page.getByRole('button', { name: 'Open your cart', exact: true }).click();
  await page.getByRole('heading', { name: 'Your cart' }).waitFor();
  if (a11y) await checkA11y(page, '03 cart (staging)');
  await page.getByRole('button', { name: /^Pay ₦/ }).click();
  const card = page.getByRole('button', { name: /^Pay ₦[\d,.]+ by card$/ });
  await card.waitFor();
  if (a11y) await checkA11y(page, '04 choose how to pay (staging)');
  await card.click();
  const paystack = page.frameLocator('iframe[src*="checkout.paystack.com"]');
  await paystack.getByText('Success', { exact: true }).click({ timeout: 30_000 });
  await paystack.getByRole('button', { name: /^Pay NGN/ }).click();
  const handedBack = Date.now();
  await page.getByRole('heading', { name: 'Payment confirmed' }).waitFor({ timeout: 60_000 });
  const ms = Date.now() - handedBack;
  if (a11y) await checkA11y(page, '04 payment confirmed (staging)');
  await page.getByRole('button', { name: 'Show my receipt' }).click();
  await page.waitForURL(/\/receipts\/[^/]+$/);
  await page.getByText('Paid · valid for exit').waitFor();
  await expect(page.getByRole('img', { name: /^Exit code for receipt/ })).toBeVisible();
  return ms;
}
