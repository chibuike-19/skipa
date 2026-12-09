import { defineConfig, devices } from '@playwright/test';

// Exit mode journeys against the dev server with mocks (brief §6.2, H1): the store's phone and the
// tablet layout (Exit-TAB, 834 × 1194). Receipts are typed, as a checker does when a QR won't read,
// so no camera is needed; the scanner's own pipeline is the shopper's and is tested there.
export default defineConfig({
  testDir: '.',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never', outputFolder: '../dist/playwright-report' }]]
    : 'list',
  outputDir: '../dist/test-results',
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    {
      name: 'tablet',
      use: { ...devices['Galaxy Tab S4'], viewport: { width: 834, height: 1194 } },
    },
  ],
  use: { baseURL: 'http://localhost:5191' },
  webServer: {
    command: 'pnpm exec vite --port 5191 --strictPort',
    cwd: '..',
    url: 'http://localhost:5191',
    env: { VITE_USE_MOCKS: 'true', VITE_API_URL: 'https://api.test.skipa.example' },
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
