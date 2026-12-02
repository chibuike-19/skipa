// Kept in its own file: runValidation() starts and closes its own MSW server.
import { expect, it } from 'vitest';

import { runValidation } from '../scripts/validate.ts';

it('every mock response in every built scenario matches api/openapi.v1.yaml (mocks:validate)', async () => {
  const report = await runValidation();
  expect(report.failures).toEqual([]);
  expect(report.mocked).toBeGreaterThanOrEqual(21);
  // ~4,200 sequential requests: 4 s on a laptop, 20–30 s on a shared CI runner while turbo runs
  // the other packages' tests (30 s was hit on main on 2 Dec 2026).
}, 120_000);
