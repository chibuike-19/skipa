// Journey P1: a guest's first visit, from the entrance QR to the exit (canvas Proto-P1, brief §6.1,
// H1). The real app runs on the mocks in Chrome at phone size: the camera reads a drawn barcode,
// the mock Paystack window pays, and the exit checker's scan is the mocks' hook (it would come from
// another phone). Every screen is checked with axe (no serious or critical issues, brief §13), and
// the events the prototype names are checked to arrive with no personal data (AN-06).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { fakeCamera, show } from './fake-camera.ts';

interface SentEvent {
  name: string;
  properties?: Record<string, unknown>;
}

/** Every event the page sends to POST /v1/events, in order. */
function recordEvents(page: Page): SentEvent[] {
  const sent: SentEvent[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'POST' || new URL(request.url()).pathname !== '/v1/events') return;
    const body = request.postDataJSON() as { events?: SentEvent[] } | null;
    sent.push(...(body?.events ?? []));
  });
  return sent;
}

/** axe on the screen as it is now: WCAG 2.2 AA, no serious or critical issues. */
async function checkA11y(page: Page, screen: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    // The mocks' dev toolbar is not part of the app.
    .exclude('[data-mock-toolbar]')
    .analyze();
  const bad = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(
      (v) => `${v.id} (${v.impact ?? ''}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
    );
  expect(bad, `axe on ${screen}`).toEqual([]);
}

test('P1: guest first visit, scan, pay, receipt, exit, rate, home', async ({ page }) => {
  test.setTimeout(90_000);
  const events = recordEvents(page);
  await page.addInitScript(fakeCamera);

  // 1. Scans the entrance QR; the store loads.
  await page.goto('/q/QR-ADU-LKI-01');
  // The mocks' dev toolbar sits over the bottom buttons at phone width.
  await page.addStyleTag({ content: '[data-mock-toolbar] { display: none !important; }' });

  // 2. First-visit intro.
  const start = page.getByRole('button', { name: 'Start shopping' });
  await start.waitFor();
  await checkA11y(page, '01 first-visit intro');
  await start.click();

  // 3. Guest or register.
  const guest = page.getByRole('button', { name: 'Continue as guest' });
  await guest.waitFor();
  await checkA11y(page, '02 guest or register');
  await guest.click();

  // 4. Camera permission, explained first (01.6).
  const allow = page.getByRole('button', { name: 'Allow camera' });
  await allow.waitFor();
  await checkA11y(page, '01.6 camera permission');
  await allow.click();

  // The first-visit tour (D-22) opens over the scanner; P1 predates it, so it is skipped.
  await page.getByRole('button', { name: 'Skip tour' }).click();

  // 5. Ready to scan.
  await page.getByText('Point at a barcode. Hold still.').waitFor();
  await checkA11y(page, '03 scanner ready');

  // 6. Item added.
  await show(page, '6150000100010');
  await page.getByText('Added: Parboiled rice 5 kg').waitFor({ timeout: 10_000 });
  await checkA11y(page, '03 item added');
  await show(page, null);

  // 7. Cart.
  await page.getByRole('button', { name: 'Open your cart', exact: true }).click();
  await page.getByRole('heading', { name: 'Your cart' }).waitFor();
  await expect(page.getByText('Parboiled rice 5 kg')).toBeVisible();
  await checkA11y(page, '03 cart');
  await page.getByRole('button', { name: /^Pay ₦/ }).click();

  // 8. Choose how to pay.
  const payByCard = page.getByRole('button', { name: /^Pay ₦[\d,.]+ by card$/ });
  await payByCard.waitFor();
  await checkA11y(page, '04 choose how to pay');
  await payByCard.click();

  // 9–10. Paystack, then confirming until the server says Paid (never success from the callback).
  await page
    .getByRole('dialog', { name: 'Paystack (mock)' })
    .getByRole('button', { name: 'Pay', exact: true })
    .click();
  await page.getByRole('heading', { name: 'Payment confirmed' }).waitFor({ timeout: 20_000 });
  await checkA11y(page, '04 payment confirmed');
  await page.getByRole('button', { name: 'Show my receipt' }).click();

  // 11. Receipt and exit QR.
  await page.waitForURL(/\/receipts\/[^/]+$/);
  const receiptId = new URL(page.url()).pathname.split('/').pop() ?? '';
  await page.getByText('Paid · valid for exit').waitFor();
  await expect(page.getByRole('img', { name: /^Exit code for receipt/ })).toBeVisible();
  await checkA11y(page, '05 receipt and exit QR');

  // 12. Through the exit (the checker's scan, from another phone), then rate the visit.
  const exited = await page.evaluate(
    (id) =>
      (
        window as Window & { __skipaMocks?: { exitReceipt: (r: string) => boolean } }
      ).__skipaMocks?.exitReceipt(id) ?? false,
    receiptId,
  );
  expect(exited).toBe(true);
  await page.getByRole('heading', { name: 'You’re all done' }).waitFor({ timeout: 15_000 });
  await checkA11y(page, '05 through the exit');
  await page.getByRole('radio', { name: '4 of 5, Good' }).check();
  await page.getByRole('button', { name: 'Send rating' }).click();
  await page.getByText('Thanks for your rating').waitFor();
  await checkA11y(page, '05 rated');

  // And home, in one tap.
  await page.getByRole('button', { name: 'Go to Skipa home' }).click();
  await page.waitForURL((url) => url.pathname === '/');

  // The events the prototype names, each once at least, and nothing personal in any of them.
  const expected = [
    'qr_code_scanned',
    'web_app_loaded',
    'continued_as_guest',
    'product_scanned',
    'cart_item_added',
    'checkout_started',
    'rating_submitted',
  ];
  await expect
    .poll(() => expected.filter((name) => !events.some((e) => e.name === name)), {
      timeout: 15_000,
    })
    .toEqual([]);
  const personal = /phone|email|name$|latitude|longitude|lat$|lng$|card/i;
  for (const e of events)
    for (const key of Object.keys(e.properties ?? {}))
      expect(personal.test(key), `${e.name}.${key}`).toBe(false);
});
