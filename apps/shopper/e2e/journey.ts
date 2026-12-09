// Shared by the shopper journeys (brief §6.1, H1): axe on a screen, the events a page sends, the
// exit checker's scan through the mocks' dev hook, and checks that events carry nothing personal.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export interface SentEvent {
  name: string;
  properties?: Record<string, unknown>;
}

/** Every event the page sends to POST /v1/events, in order. */
export function recordEvents(page: Page): SentEvent[] {
  const sent: SentEvent[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'POST' || new URL(request.url()).pathname !== '/v1/events') return;
    const body = request.postDataJSON() as { events?: SentEvent[] } | null;
    sent.push(...(body?.events ?? []));
  });
  return sent;
}

/** axe on the screen as it is now: WCAG 2.2 AA, no serious or critical issues. */
export async function checkA11y(page: Page, screen: string): Promise<void> {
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

/** The exit checker's scan, from another phone: the mocks' dev-only hook marks the receipt used. */
export async function exitAtTheDoor(page: Page, receiptId: string): Promise<void> {
  const done = await page.evaluate(
    (id) =>
      (
        window as Window & { __skipaMocks?: { exitReceipt: (r: string) => boolean } }
      ).__skipaMocks?.exitReceipt(id) ?? false,
    receiptId,
  );
  expect(done).toBe(true);
}

/** Waits until every named event has been sent, then checks no event carries personal data (AN-06). */
export async function expectEvents(events: SentEvent[], names: string[]): Promise<void> {
  await expect
    .poll(() => names.filter((name) => !events.some((e) => e.name === name)), { timeout: 15_000 })
    .toEqual([]);
  const personal = /phone|email|name$|latitude|longitude|lat$|lng$|card/i;
  for (const e of events)
    for (const key of Object.keys(e.properties ?? {}))
      expect(personal.test(key), `${e.name}.${key}`).toBe(false);
}

/** The mocks' dev toolbar sits over the bottom buttons at phone width. */
export async function hideMockToolbar(page: Page): Promise<void> {
  await page.addStyleTag({ content: '[data-mock-toolbar] { display: none !important; }' });
}

/**
 * From the entrance QR to a ready scanner as a guest: intro, guest, camera, and the first-visit
 * tour skipped. P1 walks these screens with axe; the other journeys start from here.
 */
export async function startAsGuest(page: Page, query = ''): Promise<void> {
  await page.goto(`/q/QR-ADU-LKI-01${query}`);
  await hideMockToolbar(page);
  await page.getByRole('button', { name: 'Start shopping' }).click();
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await page.getByRole('button', { name: 'Allow camera' }).click();
  await page.getByRole('button', { name: 'Skip tour' }).click();
  await page.getByText('Point at a barcode. Hold still.').waitFor();
}

/** Paystack's late answer: the mocks' dev hook confirms a pending order, as the webhook would. */
export async function paystackConfirmsLate(page: Page, orderId: string): Promise<void> {
  const done = await page.evaluate(
    (id) =>
      (
        window as Window & { __skipaMocks?: { settlePayment: (o: string) => boolean } }
      ).__skipaMocks?.settlePayment(id) ?? false,
    orderId,
  );
  expect(done).toBe(true);
}
