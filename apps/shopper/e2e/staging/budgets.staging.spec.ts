// Shopper budgets measured on staging (brief §12, H1), from the CDN and API the phones use, with
// the network and CPU emulated: Lighthouse CI checks the same budgets on every PR against a local
// build; this checks the deployed one. Real phones are the device lab's (docs/perf-log.md).
import { expect, test, type Page } from '@playwright/test';

import { ENTRANCE } from './visit.ts';

/** 3G as the brief defines it (1.6 Mbps down, 150 ms round trip) and the CPU slowed 4×. */
async function slowPhone(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
}

/** From the entrance QR to the store's first screen (the intro, or the scanner on a return). */
async function loadToStore(page: Page): Promise<number> {
  const t0 = Date.now();
  await page.goto(ENTRANCE);
  await page.getByText('Lekki Phase 1').first().waitFor({ timeout: 30_000 });
  return Date.now() - t0;
}

test('first load on 3G with the CPU slowed 4×: under 4 s, cached under 1.5 s', async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  await slowPhone(page);
  const cold = await loadToStore(page);
  // Once the service worker has installed (precaching the app), the next visit is the cached load.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const cached = await loadToStore(page);
  info.annotations.push(
    { type: 'first load (3G, 4× CPU)', description: `${String(cold)} ms` },
    { type: 'cached load (3G, 4× CPU)', description: `${String(cached)} ms` },
  );
  expect(cold, 'first load').toBeLessThan(4_000);
  expect(cached, 'cached load').toBeLessThan(1_500);
});

test('the store’s branding images come to under 200 KB', async ({ page }, info) => {
  await page.goto(ENTRANCE);
  await page.getByRole('button', { name: 'Start shopping' }).waitFor();
  // The logo and cover are in the page with the intro (they may still be loading).
  await expect(page.locator('img[src]').first()).toBeAttached();
  const srcs = await page.evaluate(() =>
    [...document.images].map((i) => i.src).filter((s) => s !== ''),
  );
  let total = 0;
  for (const src of srcs) {
    const res = await page.request.get(src);
    expect(res.status(), `branding image ${src}`).toBe(200);
    total += (await res.body()).length;
  }
  info.annotations.push({
    type: 'branding images',
    description: `${String(Math.round(total / 1024))} KB in ${String(srcs.length)} files`,
  });
  expect(total).toBeLessThan(200 * 1024);
});
