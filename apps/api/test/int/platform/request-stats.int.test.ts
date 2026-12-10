// Per-minute request counts for the SYS-006 watch: a flush adds to the minute's row, so two
// flushes (or two API processes) never overwrite each other.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import pino from 'pino';
import { RequestStats } from '../../../src/platform/request-stats.ts';

const pool = new pg.Pool({ connectionString: inject('db').platformUrl, max: 2 });
let now = new Date('2026-12-10T10:00:30Z');
const silent = pino({ level: 'silent' });

beforeAll(async () => {
  await pool.query('DELETE FROM http_minute_stats');
});
afterAll(async () => {
  await pool.query('DELETE FROM http_minute_stats');
  await pool.end();
});

describe('RequestStats', () => {
  it('writes finished minutes, adds to an existing row, and flushes everything on stop', async () => {
    const stats = new RequestStats({ pool, logger: silent, now: () => now });
    for (const status of [200, 200, 503, 404]) stats.record(status);
    await stats.flush();
    expect(
      (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM http_minute_stats')).rows[0]
        ?.n,
    ).toBe(0);

    now = new Date('2026-12-10T10:01:05Z');
    stats.record(500);
    await stats.flush(); // 10:00 is finished; 10:01 is not
    stats.record(200);
    await stats.stop();
    await new RequestStats({ pool, logger: silent, now: () => now }).flush(true); // nothing recorded: no write

    const other = new RequestStats({ pool, logger: silent, now: () => now });
    other.record(200);
    await other.stop();

    const rows = await pool.query<{ minute: Date; requests: number; errors_5xx: number }>(
      'SELECT minute, sum(requests)::int AS requests, sum(errors_5xx)::int AS errors_5xx FROM http_minute_stats GROUP BY 1 ORDER BY 1',
    );
    expect(rows.rows.map((r) => [r.minute.toISOString(), r.requests, r.errors_5xx])).toEqual([
      ['2026-12-10T10:00:00.000Z', 4, 1],
      ['2026-12-10T10:01:00.000Z', 3, 1],
    ]);
  });
});
