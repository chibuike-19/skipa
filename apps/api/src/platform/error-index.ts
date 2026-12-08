// The error index behind the super admin Errors screen (ER-11, AD §10.1): every catalogue code
// logged at warn or above (API and worker), and every coded error the web apps report through the
// GlitchTip tunnel, becomes a row in error_events, sampled to one row per code, store and minute
// per process. GlitchTip keeps the full detail; this table only powers counts and trends.
//
// The logger feeds it (logger.ts calls noteLoggedCode), so no call site has to remember. Writes
// are fire-and-forget on the platform pool: the index must never slow or fail a request.
import { ERRORS, isErrorCode, type ErrorCode } from '@skipa/contracts/errors';
import type pg from 'pg';

import { currentContext } from './context.ts';

export type ErrorApp = 'api' | 'worker' | 'shopper' | 'exit' | 'store' | 'admin';
type IndexSeverity = 'critical' | 'high' | 'medium' | 'low';

export interface ErrorOccurrence {
  code: ErrorCode;
  app: ErrorApp;
  release?: string | null | undefined;
  environment?: string | null | undefined;
  organisationId?: string | null | undefined;
  branchId?: string | null | undefined;
  routeOrScreen?: string | null | undefined;
  browser?: string | null | undefined;
  requestId?: string | null | undefined;
  /** The signed-in role, e.g. store_manager (gap 97). */
  role?: string | null | undefined;
  /** Operating system and device, e.g. "Android 14 · Pixel 7" (gap 97). */
  device?: string | null | undefined;
}

/** error_events.severity has no 'warning' or 'store': warning → medium, store alerts → low. */
export function indexSeverity(code: ErrorCode): IndexSeverity {
  const severity = ERRORS[code].severity;
  if (severity === 'warning') return 'medium';
  if (severity === 'store') return 'low';
  return severity;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (v: string | null | undefined) =>
  v !== null && v !== undefined && UUID.test(v) ? v : null;
const clip = (v: string | null | undefined, n: number) =>
  v === null || v === undefined || v === '' ? null : v.slice(0, n);

export class ErrorIndex {
  private readonly pool: pg.Pool;
  private readonly app: ErrorApp;
  private readonly release: string;
  private readonly environment: string;
  private readonly now: () => Date;
  private minute = -1;
  private readonly seen = new Set<string>();
  /** Writes in flight (tests await them). */
  private readonly pending = new Set<Promise<void>>();

  constructor(deps: {
    pool: pg.Pool;
    app: 'api' | 'worker';
    release: string;
    environment: string;
    now?: () => Date;
  }) {
    this.pool = deps.pool;
    this.app = deps.app;
    this.release = deps.release;
    this.environment = deps.environment;
    this.now = deps.now ?? (() => new Date());
  }

  /** True when this occurrence was written (the first of its code, store and minute here). */
  record(occurrence: ErrorOccurrence): boolean {
    const at = this.now();
    const minute = Math.floor(at.getTime() / 60_000);
    if (minute !== this.minute) {
      this.minute = minute;
      this.seen.clear();
    }
    const organisationId = uuidOrNull(occurrence.organisationId);
    const key = `${occurrence.app}|${occurrence.code}|${organisationId ?? ''}`;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    const write = this.pool
      .query(
        `INSERT INTO error_events (code, severity, app, release, environment, organisation_id,
           branch_id, route_or_screen, browser, request_id, occurred_at, role, device)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          occurrence.code,
          indexSeverity(occurrence.code),
          occurrence.app,
          clip(occurrence.release, 120) ?? this.release,
          clip(occurrence.environment, 40) ?? this.environment,
          organisationId,
          uuidOrNull(occurrence.branchId),
          clip(occurrence.routeOrScreen, 200),
          clip(occurrence.browser, 80),
          clip(occurrence.requestId, 64),
          at.toISOString(),
          clip(occurrence.role, 40),
          clip(occurrence.device, 80),
        ],
      )
      .then(
        () => undefined,
        // Never logged with a code: that would feed this index again.
        (error: unknown) => {
          process.stderr.write(
            `error index write failed: ${error instanceof Error ? error.message : String(error)}\n`,
          );
        },
      );
    this.pending.add(write);
    void write.finally(() => this.pending.delete(write));
    return true;
  }

  /** A code logged by this process (API or worker), with the request context of the log line. */
  recordLogged(code: ErrorCode) {
    const ctx = currentContext();
    return this.record({
      code,
      app: this.app,
      organisationId: ctx?.organisationId,
      branchId: ctx?.branchId,
      routeOrScreen: ctx?.route,
      requestId: ctx?.requestId,
      role: ctx?.role,
    });
  }

  async flush() {
    await Promise.all([...this.pending]);
  }
}

let installed: ErrorIndex | undefined;

/** server.ts and worker.ts install the process's index once the database pool exists. */
export function installErrorIndex(index: ErrorIndex | undefined) {
  installed = index;
}

/** The index installed in this process, if any (the tunnel indexes web-app errors with it). */
export function installedErrorIndex() {
  return installed;
}

const WARN = 40;

/** Called by the logger for every line: a catalogue `code` at warn or above is indexed. */
export function noteLoggedCode(fields: unknown, level: number) {
  if (installed === undefined || level < WARN) return;
  if (fields === null || typeof fields !== 'object') return;
  const code = (fields as { code?: unknown }).code;
  if (typeof code !== 'string' || !isErrorCode(code)) return;
  installed.recordLogged(code);
}
