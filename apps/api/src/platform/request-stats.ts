// Requests and 5xx answers per minute per API process (AD §10.5: "API 5xx > 5% for 5 min",
// SYS-006), for the worker's watch while there is no Prometheus. Counted in memory and added to
// http_minute_stats once a minute; a lost flush loses one minute of counts, never a request.
import { hostname } from 'node:os';

import type pg from 'pg';

import type { Logger } from './logger.ts';

const MINUTE = 60_000;

export class RequestStats {
  private readonly pool: pg.Pool;
  private readonly logger: Logger;
  private readonly instance = `${hostname()}:${String(process.pid)}`;
  private readonly now: () => Date;
  private readonly counts = new Map<number, { requests: number; errors: number }>();
  private timer: NodeJS.Timeout | undefined;

  constructor(options: { pool: pg.Pool; logger: Logger; now?: () => Date }) {
    this.pool = options.pool;
    this.logger = options.logger;
    this.now = options.now ?? (() => new Date());
  }

  record(status: number) {
    const minute = Math.floor(this.now().getTime() / MINUTE) * MINUTE;
    const c = this.counts.get(minute) ?? { requests: 0, errors: 0 };
    c.requests += 1;
    if (status >= 500) c.errors += 1;
    this.counts.set(minute, c);
  }

  start() {
    this.timer = setInterval(() => void this.flush(), 15_000);
    this.timer.unref();
  }

  /** Writes every finished minute (or all of them, on shutdown). */
  async flush(all = false) {
    const current = Math.floor(this.now().getTime() / MINUTE) * MINUTE;
    const due = [...this.counts].filter(([minute]) => all || minute < current);
    if (due.length === 0) return;
    for (const [minute] of due) this.counts.delete(minute);
    try {
      await this.pool.query(
        `INSERT INTO http_minute_stats (minute, instance, requests, errors_5xx)
         SELECT to_timestamp(m / 1000.0), $1, r, e
           FROM unnest($2::bigint[], $3::int[], $4::int[]) AS t(m, r, e)
         ON CONFLICT (minute, instance) DO UPDATE
           SET requests = http_minute_stats.requests + EXCLUDED.requests,
               errors_5xx = http_minute_stats.errors_5xx + EXCLUDED.errors_5xx`,
        [
          this.instance,
          due.map(([m]) => m),
          due.map(([, c]) => c.requests),
          due.map(([, c]) => c.errors),
        ],
      );
    } catch (error) {
      this.logger.warn({ event: 'request_stats.flush_failed', err: error }, 'request stats lost');
    }
  }

  async stop() {
    if (this.timer) clearInterval(this.timer);
    await this.flush(true);
  }
}
