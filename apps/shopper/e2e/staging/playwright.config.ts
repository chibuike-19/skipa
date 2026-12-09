import { defineConfig, devices } from '@playwright/test';

// Shopper journeys on staging (brief §6.1 and §12, H1): the deployed app at shop-staging.skipa.ng
// with the real API, seed data and Paystack test mode. Run nightly and by hand
// (`pnpm test:e2e:staging`); the API there only allows that origin, so there's no local server.
export default defineConfig({
  testDir: '.',
  forbidOnly: !!process.env.CI,
  // One shopper at a time: the runs share the staging branch and its seeded catalogue.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [
        ['github'],
        ['html', { open: 'never', outputFolder: '../../dist/playwright-staging-report' }],
      ]
    : 'list',
  outputDir: '../../dist/test-results-staging',
  use: {
    baseURL: process.env.STAGING_SHOP_URL ?? 'https://shop-staging.skipa.ng',
    ...devices['Pixel 7'],
    permissions: ['camera'],
    trace: 'retain-on-failure',
  },
});
