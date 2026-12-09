import { defineConfig, devices } from '@playwright/test';

// Shopper journeys against the dev server with mocks (brief §12, §18). The scan timing test feeds
// a drawn barcode through a fake camera, so the real reader, catalogue lookup and cart run.
export default defineConfig({
  testDir: '.',
  // The staging journeys have their own config (staging/playwright.config.ts).
  testIgnore: 'staging/**',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never', outputFolder: '../dist/playwright-report' }]]
    : 'list',
  outputDir: '../dist/test-results',
  use: {
    baseURL: 'http://localhost:5190',
    ...devices['Pixel 7'],
    permissions: ['camera'],
  },
  webServer: {
    command: 'pnpm exec vite --port 5190 --strictPort',
    cwd: '..',
    url: 'http://localhost:5190',
    env: { VITE_USE_MOCKS: 'true', VITE_API_URL: 'https://api.test.skipa.example' },
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
