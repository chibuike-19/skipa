import { defineConfig } from 'vitest/config';

import { projectDefaults, rootDefaults } from '@skipa/config/vitest';

// happy-dom: track() listens for `online` and page visibility.
export default defineConfig({
  test: { ...rootDefaults, ...projectDefaults, environment: 'happy-dom' },
});
