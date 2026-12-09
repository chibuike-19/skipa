// Journey P6: an exit check, every result (canvas Proto-P6, brief §6.2 and §7 F4, EX-01–07, 6.6 AC).
// Chidi O. signs in with his work email (AD-04) and checks one receipt after another. The server
// decides each result; the mocks' scenario says which comes next (switched through their dev hook,
// with no reload, as the session lives in the page). Clear lets the shopper through in one scan; a
// flagged basket can't be cleared until every flagged item is ticked; a large basket is weighed;
// a random check ticks every line; a weight out of tolerance becomes a full check and a mismatch;
// a used receipt is invalid. Results use fixed colours with an icon, a large word and a reason, and
// never animate (NF-30). axe runs on every screen. Runs at phone and tablet size (Exit-TAB).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const CHIDI = { id: '0193a1f2-0000-7000-8000-00000000c001', email: 'chidi.o@adunnimart.example' };
const CODE = '482913';

async function checkA11y(page: Page, screen: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .exclude('[data-mock-toolbar]')
    .analyze();
  const bad = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(bad, `axe on ${screen}`).toEqual([]);
}

/** What the server will answer next (the mocks' scenario), without a reload. */
async function nextAnswer(page: Page, scenario: string): Promise<void> {
  const ok = await page.evaluate(
    (s) =>
      (
        window as Window & { __skipaMocks?: { setScenario: (x: string) => boolean } }
      ).__skipaMocks?.setScenario(s) ?? false,
    scenario,
  );
  expect(ok).toBe(true);
}

async function typeReceipt(page: Page, number: string): Promise<void> {
  await page.getByRole('button', { name: 'Type receipt number' }).click();
  const dialog = page.getByRole('dialog', { name: 'Type the receipt number' });
  await dialog.getByLabel('Receipt number').fill(number);
  await dialog.getByRole('button', { name: 'Check receipt' }).click();
}

/** Weighs on the keypad: digits and the decimal point. */
async function weigh(page: Page, kg: string): Promise<void> {
  await page.getByRole('button', { name: 'Enter weight' }).click();
  for (const k of kg)
    await page.getByRole('button', { name: k === '.' ? 'Decimal point' : k, exact: true }).click();
  await page.getByRole('button', { name: 'Check weight' }).click();
}

/** Results never animate (NF-30): nothing on the page is mid-transition or animating. */
async function expectStill(page: Page): Promise<void> {
  const moving = await page.evaluate(() => document.getAnimations().length);
  expect(moving).toBe(0);
}

/** Ticks every item as the checker does, by tapping its row (the box is drawn over the input). */
async function tickAll(page: Page): Promise<void> {
  for (const box of await page.getByRole('checkbox').all()) {
    const row = box.locator('xpath=ancestor::label[1]');
    if ((await row.count()) > 0) await row.click();
    else await box.check();
    await expect(box).toBeChecked();
  }
}

const ready = (page: Page) => page.getByRole('heading', { name: 'Scan the receipt QR' });

test('P6: every exit result, from clear to invalid', async ({ page }) => {
  test.setTimeout(120_000);
  // Chidi has had his first-shift tour (it has its own test).
  await page.addInitScript((id) => {
    localStorage.setItem(`skipa.tour.exit_first_shift.${id}`, 'completed');
  }, CHIDI.id);
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // Start your shift: work email, then the emailed code (AD-04).
  await page.goto('/');
  await page.addStyleTag({ content: '[data-mock-toolbar] { display: none !important; }' });
  await page.getByLabel('Your work email').fill(CHIDI.email);
  await checkA11y(page, '01 start your shift');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Digit 1').click();
  await page.keyboard.type(CODE);

  // 1. Ready to scan.
  await ready(page).waitFor();
  await checkA11y(page, '02 ready to scan');

  // 2. Clear: one scan, no further step (6.6 AC).
  await nextAnswer(page, 'exit-clear');
  await typeReceipt(page, 'LK-04822');
  await page.getByRole('heading', { name: 'Clear to exit' }).waitFor();
  await expect(page.getByText('Let the shopper through.')).toBeVisible();
  await expectStill(page);
  await checkA11y(page, '02 clear');
  await page.getByRole('button', { name: 'Scan next receipt' }).click();
  await ready(page).waitFor();
  await expect(page.getByText(/LK-04822 · Clear · /)).toBeVisible();

  // 3–4. Flagged (also a large basket: weigh first), then every flagged item ticked → matched.
  await nextAnswer(page, 'exit-flagged');
  await typeReceipt(page, 'LK-04812');
  await page.getByRole('heading', { name: 'Weigh the basket' }).waitFor();
  await expectStill(page);
  await checkA11y(page, '03 flagged, weigh first');
  await weigh(page, '9.51');
  await page.getByText('Within tolerance (+1.0%)').waitFor();
  await checkA11y(page, '03 weight within tolerance');
  await page.getByRole('button', { name: 'Check flagged items' }).click();
  const match = page.getByRole('button', { name: 'All match' });
  await expect(match).toBeDisabled();
  await checkA11y(page, '03 flagged checklist');
  await tickAll(page);
  await expect(match).toBeEnabled();
  await match.click();
  await ready(page).waitFor();
  await expect(page.getByText(/LK-04812 · Matched · /)).toBeVisible();

  // 5–6. Large basket only: weigh, within ±3%.
  await nextAnswer(page, 'exit-large-basket');
  await typeReceipt(page, 'LK-04812');
  await page.getByRole('heading', { name: 'Weigh the basket' }).waitFor();
  await weigh(page, '9.51');
  await page.getByText('Within tolerance (+1.0%)').waitFor();
  await checkA11y(page, '06 large basket within tolerance');
  await page.getByRole('button', { name: 'Record match' }).click();
  await ready(page).waitFor();

  // 7. Random full check: labelled, and every line must be ticked (EX-07).
  await nextAnswer(page, 'exit-random');
  await typeReceipt(page, 'LK-04812');
  await page.getByRole('heading', { name: 'Random full check' }).waitFor();
  await expectStill(page);
  await checkA11y(page, '07 random full check');
  await page.getByRole('button', { name: 'Start full check' }).click();
  await expect(match).toBeDisabled();
  await tickAll(page);
  await match.click();
  await ready(page).waitFor();

  // 8–9. A weight out of tolerance: full check, then a mismatch with notes for the manager.
  await nextAnswer(page, 'exit-mismatch');
  await typeReceipt(page, 'LK-04812');
  await page.getByRole('heading', { name: 'Weigh the basket' }).waitFor();
  await weigh(page, '8.62');
  await page.getByText(/Outside tolerance/).waitFor();
  await checkA11y(page, '08 out of tolerance');
  await page.getByRole('button', { name: 'Start full check' }).click();
  await page.getByText('Large basket · full check').waitFor();
  await tickAll(page);
  await page.getByRole('button', { name: 'Mismatch' }).click();
  await page.getByText('What’s wrong? Pick all that apply.').waitFor();
  await expect(page.getByRole('checkbox', { name: 'Weight outside tolerance' })).toBeChecked();
  await page.getByLabel('Notes for the manager').fill('Second bottle in the bag.');
  await checkA11y(page, '09 notes for the manager');
  await page.getByRole('button', { name: 'Record mismatch and send to till' }).click();
  await page.getByRole('heading', { name: 'Mismatch' }).waitFor();
  await expect(page.getByText('Send the shopper to a till. Manager alerted.')).toBeVisible();
  await expectStill(page);
  await checkA11y(page, '09 mismatch');
  await page.getByRole('button', { name: 'Send to till' }).click();
  await ready(page).waitFor();

  // 10. Invalid: already used, with when.
  await nextAnswer(page, 'exit-invalid-used');
  await typeReceipt(page, 'LK-04822');
  await page.getByRole('heading', { name: 'Already used' }).waitFor();
  await expect(page.getByText('Invalid', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('This receipt went through the exit at 14:39.')).toBeVisible();
  await expectStill(page);
  await checkA11y(page, '10 invalid, already used');
});
