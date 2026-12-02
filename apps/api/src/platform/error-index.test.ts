import { describe, expect, it } from 'vitest';
import type pg from 'pg';

import { runWithContext } from './context.ts';
import { ErrorIndex, indexSeverity, installErrorIndex, noteLoggedCode } from './error-index.ts';

function fakePool() {
  const calls: unknown[][] = [];
  const pool = {
    query: (_text: string, params: unknown[]) => {
      calls.push(params);
      return Promise.resolve({ rows: [] });
    },
  } as unknown as pg.Pool;
  return { pool, calls };
}

describe('ErrorIndex', () => {
  it('keeps one row per app, code and store each minute', async () => {
    let now = new Date('2026-12-02T10:00:05Z');
    const { pool, calls } = fakePool();
    const index = new ErrorIndex({
      pool,
      app: 'api',
      release: 'r',
      environment: 'test',
      now: () => now,
    });
    const org = '0193a1f2-0000-7000-8000-000000000001';
    expect(index.record({ code: 'PAY-007', app: 'api', organisationId: org })).toBe(true);
    expect(index.record({ code: 'PAY-007', app: 'api', organisationId: org })).toBe(false);
    expect(index.record({ code: 'PAY-007', app: 'api' })).toBe(true);
    expect(index.record({ code: 'PAY-007', app: 'store', organisationId: org })).toBe(true);
    now = new Date('2026-12-02T10:01:00Z');
    expect(index.record({ code: 'PAY-007', app: 'api', organisationId: org })).toBe(true);
    await index.flush();
    expect(calls).toHaveLength(4);
    // warning → medium; non-UUID organisation ids are dropped, not written.
    expect(calls[0]?.[1]).toBe('medium');
    index.record({ code: 'SYS-500', app: 'api', organisationId: 'not-an-id' });
    await index.flush();
    expect(calls[4]?.[5]).toBeNull();
  });

  it('maps catalogue severities onto the table', () => {
    expect(indexSeverity('PAY-010')).toBe('critical');
    expect(indexSeverity('EXIT-004')).toBe('low');
    expect(indexSeverity('PAY-007')).toBe('medium');
  });

  it('indexes logged catalogue codes at warn and above, with the request context', async () => {
    const { pool, calls } = fakePool();
    const index = new ErrorIndex({ pool, app: 'worker', release: 'r', environment: 'test' });
    installErrorIndex(index);
    try {
      runWithContext({ requestId: 'req-1', route: 'job x' }, () => {
        noteLoggedCode({ code: 'RECON-001' }, 50);
        noteLoggedCode({ code: 'POS-010' }, 30); // info: ignored
        noteLoggedCode({ code: 'NOT-A-CODE' }, 50);
        noteLoggedCode('text', 50);
      });
      await index.flush();
      expect(calls).toHaveLength(1);
      expect(calls[0]?.slice(0, 3)).toEqual(['RECON-001', 'high', 'worker']);
      expect(calls[0]?.[7]).toBe('job x');
      expect(calls[0]?.[9]).toBe('req-1');
    } finally {
      installErrorIndex(undefined);
    }
  });
});
