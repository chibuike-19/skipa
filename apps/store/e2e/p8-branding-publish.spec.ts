// Journey P8: head office publishes branding (canvas Proto-P8, brief §6.3 and §9, BR-01–05). Femi
// Ogunleye opens the draft with its live preview, picks a primary colour white text can't be read
// on, and is blocked from publishing (BR-04) with the nearest readable shade suggested. Using that
// shade and saving lets the draft go live at both branches. The preview renders the real shopper
// screens with the draft colours. axe runs on every screen; branding_published is the server's.
import { expect, test } from '@playwright/test';

import { checkA11y, expectEvents, goTo, HEAD_OFFICE, recordEvents, signIn } from './dashboard.ts';

test('P8: an unreadable colour is blocked, the suggested shade is used, then published', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const events = recordEvents(page);
  await signIn(page, HEAD_OFFICE);

  // 1. The draft, against the live version, with the live preview in the store's brand.
  await goTo(page, 'Branding');
  await page.getByRole('heading', { name: 'Branding' }).waitFor();
  const primary = page.getByLabel('Primary', { exact: true });
  await primary.waitFor();
  const preview = page.getByRole('figure', { name: /Live preview/ });
  await expect(preview).toBeVisible();
  await expect(page.getByText('Readable. You can publish #7A1F4A.')).toBeVisible();
  await checkA11y(page, 'B10 draft open');

  // 2. A colour white text can't be read on: publishing is blocked, with a suggested shade.
  await primary.fill('#f2c94c');
  await page.getByText('Draft can’t be published: fix 1 colour').waitFor();
  await expect(
    page.getByText('White text on #F2C94C is hard to read. You can’t publish until this is fixed.'),
  ).toBeVisible();
  await expect(page.getByText(/^The nearest readable shade is #[0-9A-F]{6} /)).toBeVisible();
  // The preview keeps the published colours while the draft can't be read.
  await expect(
    page.getByText('Live preview · showing the published colours until the draft is readable'),
  ).toBeVisible();
  const publish = page.getByRole('button', { name: 'Publish to both branches' });
  await expect(publish).toBeDisabled();
  await checkA11y(page, 'B10 unreadable colour blocked');

  // 3. The suggested shade, saved: the preview shows the draft and publishing opens up.
  await page.getByRole('button', { name: 'Use this shade' }).click();
  await expect(primary).not.toHaveValue('#f2c94c');
  await expect(page.getByText('Live preview · draft, as shoppers will see it')).toBeVisible();
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page
    .getByText('Draft saved. Shoppers still see the published version until you publish.')
    .waitFor();
  await expect(publish).toBeEnabled();
  await checkA11y(page, 'B10 suggested shade applied');

  // 4. Published to both branches.
  await publish.click();
  await page.getByText('Published. Version 4 is live at both branches.').waitFor();
  await page.getByText(/^Published · version 4 is live at both branches · /).waitFor();
  await expect(publish).toBeDisabled();
  await checkA11y(page, 'B10 published');

  await expectEvents(events, ['dashboard_viewed']);
});
