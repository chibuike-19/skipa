// Scan → cart under 1 s (brief §12, SH-10) with the CPU slowed 4×, as Lighthouse does for the
// reference phone. The camera is a canvas showing an EAN-13 drawn from its digits, and the
// built-in BarcodeDetector is removed so the zxing reader runs: the slower path, the one iPhones
// take. The device lab measures the reference phones themselves (brief §12).
import { expect, test } from '@playwright/test';

import { fakeCamera, show } from './fake-camera.ts';

test('scan → cart under 1 s with the CPU slowed 4× (SH-10)', async ({ page }) => {
  await page.addInitScript(fakeCamera);
  await page.goto('/q/QR-ADU-LKI-01');
  await page.waitForLoadState('networkidle');
  // The mocks' dev toolbar sits over the bottom buttons at phone width.
  await page.addStyleTag({ content: '[data-mock-toolbar] { display: none !important; }' });
  await page.getByRole('button', { name: 'Start shopping' }).click();
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await page.getByRole('button', { name: 'Allow camera' }).click();
  // The first-visit tour opens on the scanner; it is tested elsewhere.
  await page.getByRole('button', { name: 'Skip tour' }).click();
  await page.getByText('Point at a barcode. Hold still.').waitFor();

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  const items: [string, string][] = [
    ['6150000100010', 'Parboiled rice 5 kg'],
    ['6150000100058', 'Instant noodles 70 g'],
    ['6150000100065', 'Evaporated milk 160 g'],
    ['6150000100102', 'Bottled water 75 cl'],
  ];
  const times: number[] = [];
  for (const [code, name] of items) {
    const t0 = await show(page, code);
    await page.getByText(`Added: ${name}`).waitFor({ timeout: 10_000 });
    times.push((await page.evaluate(() => performance.now())) - t0);
    await show(page, null);
    // Let the toast go and the repeat guard (1.5 s) pass.
    await page.getByText(`Added: ${name}`).waitFor({ state: 'hidden', timeout: 10_000 });
  }
  test.info().annotations.push({
    type: 'scan → cart, 4× CPU',
    description: times.map((t) => `${String(Math.round(t))} ms`).join(', '),
  });
  for (const t of times) expect(t).toBeLessThan(1_000);
  await expect(page.getByText('4 items')).toBeVisible();
});
