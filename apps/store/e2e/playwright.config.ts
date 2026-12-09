import { defineConfig, devices } from '@playwright/test';

// Store dashboard journeys against the dev server with mocks (brief §6.3, H1), at the canvas's
// desktop size (1440 × 1024).
export default defineConfig({
  testDir: '.',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never', outputFolder: '../dist/playwright-report' }]]
    : 'list',
  outputDir: '../dist/test-results',
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 1024 },
    baseURL: 'http://localhost:5192',
  },
  webServer: {
    command: 'pnpm exec vite --port 5192 --strictPort',
    cwd: '..',
    url: 'http://localhost:5192',
    env: { VITE_USE_MOCKS: 'true', VITE_API_URL: 'https://api.test.skipa.example' },
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
