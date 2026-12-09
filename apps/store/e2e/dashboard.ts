// Shared by the store dashboard journeys (brief §6.3, H1): sign-in on the mocks, axe on a screen and
// the events a page sends.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** The seeded people (packages/mocks seed): a Lekki store manager and head office. */
export const BISI = {
  id: '0193a1f2-0000-7000-8000-00000000c002',
  email: 'bisi.kalu@adunnimart.example',
};
export const HEAD_OFFICE = {
  id: '0193a1f2-0000-7000-8000-00000000c004',
  email: 'femi.o@adunnimart.example',
};
const CODE = '482913';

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
  // A dialog fading in reads as low contrast part way: check the screen once what moves has
  // settled (endless ones, like the live dot, never do).
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity,
      ),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .exclude('[data-mock-toolbar]')
    // A colour field's sample shows an unreadable draft colour on purpose (BR-04).
    .exclude('[data-contrast-sample]')
    .analyze();
  const bad = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(
      (v) => `${v.id} (${v.impact ?? ''}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
    );
  expect(bad, `axe on ${screen}`).toEqual([]);
}

/**
 * Signs in with a work email and the emailed code, past the dashboard tour (it has its own test),
 * and waits for the Live view. The mocks' session lives in the page: move on with the sidebar.
 */
export async function signIn(page: Page, who: { id: string; email: string }): Promise<void> {
  await page.addInitScript((id) => {
    localStorage.setItem(`skipa.tour.dashboard.${id}`, 'completed');
  }, who.id);
  await page.goto('/');
  await page.addStyleTag({ content: '[data-mock-toolbar] { display: none !important; }' });
  await page.getByLabel('Work email').fill(who.email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Digit 1').click();
  await page.keyboard.type(CODE);
  await page.getByRole('heading', { name: 'Live view' }).waitFor();
}

/** A sidebar link (DashNav). */
export async function goTo(page: Page, name: string): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Store dashboard' })
    .getByRole('link', { name })
    .click();
}

/** Waits until every named event has been sent, then checks none carries personal data (AN-06). */
export async function expectEvents(events: SentEvent[], names: string[]): Promise<void> {
  await expect
    .poll(() => names.filter((name) => !events.some((e) => e.name === name)), { timeout: 15_000 })
    .toEqual([]);
  const personal = /phone|email|name$|latitude|longitude|lat$|lng$|card/i;
  for (const e of events)
    for (const key of Object.keys(e.properties ?? {}))
      expect(personal.test(key), `${e.name}.${key}`).toBe(false);
}
