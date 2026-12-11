// What people read never carries the planning documents' codes: requirement and decision IDs
// (CS-06, AD-05) or section numbers (11.1). Comments may. Error references people quote to
// support (EXIT-004, SYS-400) have longer prefixes and are fine.
import { expect, it } from 'vitest';

const sources = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.*', '!./*.gen.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

const CODE = /\b[A-Z]{1,2}-\d{1,2}\b|\(\d{1,2}\.\d{1,2}\)|§/;

/** Comments blanked, keeping line numbers. */
const withoutComments = (source: string): string =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/(^|\s)\/\/.*$/gm, '$1');

it('no document codes in the words on screen', () => {
  expect(sources['./i18n/en.ts']).toBeTruthy();
  const found = Object.entries(sources).flatMap(([file, source]) =>
    withoutComments(source)
      .split('\n')
      .flatMap((line, i) => (CODE.test(line) ? [`${file}:${String(i + 1)} ${line.trim()}`] : [])),
  );
  expect(found).toEqual([]);
});
