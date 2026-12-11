// Text the API or the domain package supplies (metric tooltips, flag descriptions, emails, alerts,
// error messages) never carries the planning documents' codes: requirement and decision IDs
// (CS-06, AD-05) or section numbers (8.4). Comments may. Error references people quote to support
// (EXIT-004, SYS-400) have longer prefixes and are fine. The apps have the same test.
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it } from 'vitest';

const root = join(import.meta.dirname, '../../..');
const files = ['apps/api/src', 'packages/domain/src'].flatMap((dir) =>
  globSync(`${dir}/**/*.ts`, { cwd: root }).filter((f) => !f.endsWith('.test.ts')),
);

// A bracketed number right after a word is a call, such as SQL's percentile_cont(0.5).
const CODE = /\b[A-Z]{1,2}-\d{1,2}\b|(?<!\w)\(\d{1,2}\.\d{1,2}\)|\b(?:AD|PRD) \d|§/;

/** Comments blanked, keeping line numbers. */
const withoutComments = (source: string): string =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/(^|\s)\/\/.*$/gm, '$1');

it('no document codes in the text the API supplies', () => {
  expect(files).toContain('packages/domain/src/reports.ts');
  const found = files.flatMap((file) =>
    withoutComments(readFileSync(join(root, file), 'utf8'))
      .split('\n')
      .flatMap((line, i) => (CODE.test(line) ? [`${file}:${String(i + 1)} ${line.trim()}`] : [])),
  );
  expect(found).toEqual([]);
});
