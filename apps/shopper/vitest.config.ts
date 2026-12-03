import { defineConfig } from 'vitest/config';

import { rootDefaults } from '@skipa/config/vitest';

// The page URL is the API's test origin so requests are same-origin: happy-dom would otherwise
// send a CORS preflight, which the mocks don't answer (same set-up as the staff apps).
export default defineConfig({
  test: {
    ...rootDefaults,
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    // Room for a few 5 s waits (src/test/setup.ts) inside one test on a slow runner.
    testTimeout: 20_000,
    environment: 'happy-dom',
    env: { VITE_API_URL: 'https://api.test.skipa.example' },
    environmentOptions: { happyDOM: { url: 'https://api.test.skipa.example/' } },
  },
});
