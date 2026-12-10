// Monitoring for the Skipa team (PRD 14, ER-01, ER-02, ER-09, ER-11):
// - the Errors screen: counts per code and store from error_events, with a GlitchTip link;
// - Service health: API, database, queue, Paystack breaker, POS connections, SMS, email, Telegram;
// - the Sentry tunnel: the web apps' error envelopes are checked against our own DSNs, scrubbed
//   again, indexed by code and forwarded to GlitchTip, so browsers never call a third party.
import { ERRORS, isErrorCode } from '@skipa/contracts/errors';
import { parseWatDate, startOfWatDay, TimeError, watDate } from '@skipa/domain/time';

import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { installedErrorIndex, type ErrorIndex } from '../../platform/error-index.ts';
import type { Logger } from '../../platform/logger.ts';
import { scrub, scrubText } from '../../platform/redact.ts';
import * as repo from './repo.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAYS = 7;
const MAX_DAYS = 366;
const MAX_ROWS = 200;
/** ER-12: the session error rate above which the Errors screen raises it. */
const ERROR_RATE_ALERT_PCT = 2;
/** Envelope items the web apps send; anything else (attachments, replays, traces) is dropped. */
const FORWARDED_ITEMS = new Set(['event', 'session', 'sessions', 'client_report']);
const WEB_APPS = new Set(['shopper', 'exit', 'store', 'admin']);
const FORWARD_TIMEOUT_MS = 5_000;

export type Forward = (url: string, body: Buffer) => Promise<{ status: number }>;

/** POST the envelope to GlitchTip's envelope endpoint. */
export const httpForward: Forward = async (url, body) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-sentry-envelope' },
    body: new Uint8Array(body),
    signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
  });
  await response.body?.cancel();
  return { status: response.status };
};

export interface ServiceHealth {
  service: string;
  status: 'ok' | 'warn' | 'bad';
  detail?: string;
}

export interface MonitoringDeps {
  db: Database;
  logger: Logger;
  release: string;
  /** The Paystack breaker (NF-05). */
  breaker: {
    state(): Promise<{ available: boolean; open: boolean; mode: string; reason: string | null }>;
  };
  /** The web apps' DSNs the tunnel forwards to (SENTRY_FRONTEND_DSNS). */
  frontendDsns: readonly string[];
  /** GlitchTip web address with the organisation slug (GLITCHTIP_URL). */
  glitchtipUrl?: string | undefined;
  /** Grafana's web address (GRAFANA_URL), for links to a request in the logs. */
  grafanaUrl?: string | undefined;
  /** The error index for tunnelled errors; defaults to the one installed in this process. */
  errorIndex?: ErrorIndex | undefined;
  forward?: Forward;
  /** Platform alerts for the backup watch (SYS-004, SYS-005); without it the watch only logs. */
  alerts?: BackupAlerts | undefined;
  now?: (() => Date) | undefined;
}

export interface BackupAlerts {
  raiseAlertIn(
    tx: Tx,
    alert: {
      scope: 'platform';
      organisationId: null;
      branchId: null;
      severity: 'critical' | 'high';
      code: string;
      title: string;
      body: string;
      linkPath: string;
      dedupeKey: string;
    },
    now?: Date,
  ): Promise<void>;
  resolveAlertIn(tx: Tx, dedupeKey: string, now?: Date): Promise<void>;
}

/** AD §12.6: WAL archive age > 10 min is critical; last backup > 26 h is high. */
export const WAL_ALERT_SECONDS = 600;
export const BACKUP_ALERT_HOURS = 26;
const WAL_KEY = 'platform:SYS-004';
const BACKUP_KEY = 'platform:SYS-005:backup';
const DRILL_KEY = 'platform:SYS-005:drill';

/** Why WAL archiving is behind, or null when it keeps up (or archiving is off). */
export function walProblem(a: repo.ArchiverState): string | null {
  if (a.archive_mode !== 'on' && a.archive_mode !== 'always') return null;
  if (a.failing_seconds !== null && a.failing_seconds >= WAL_ALERT_SECONDS)
    return `WAL archiving has been failing for ${String(Math.round(a.failing_seconds / 60))} min`;
  if (a.archived_age_seconds === null)
    return a.failing_seconds !== null ? 'no WAL segment has ever been archived' : null;
  if ((a.segments_behind ?? 0) > 0 && a.archived_age_seconds >= WAL_ALERT_SECONDS)
    return `the last WAL segment archived ${String(Math.round(a.archived_age_seconds / 60))} min ago; ${String(a.segments_behind)} waiting`;
  return null;
}

/** Why backups need attention, or null. Only once a first backup has been recorded. */
export function backupProblem(b: repo.BackupState): string | null {
  if (b.last_ok_backup_hours === null)
    return b.last_backup_failed ? 'the first backup failed' : null;
  if (b.last_ok_backup_hours >= BACKUP_ALERT_HOURS)
    return `the last good backup finished ${String(Math.round(b.last_ok_backup_hours))} h ago`;
  if (b.last_backup_failed) return 'the latest backup failed (an older one is still good)';
  return null;
}

/** AD §10.5: payment success < 80% over 10 minutes, with at least 10 attempts decided. */
export function paymentProblem(o: repo.OpsState): string | null {
  if (o.attempts_done < 10) return null;
  const rate = o.attempts_succeeded / o.attempts_done;
  if (rate >= 0.8) return null;
  return `${String(Math.round(rate * 100))}% of ${String(o.attempts_done)} payments succeeded in the last 10 min`;
}

/** The invariant: a receipt is only ever issued for an order with a successful attempt. */
export function receiptProblem(o: repo.OpsState): string | null {
  if (o.receipts_unpaid === 0) return null;
  return `${String(o.receipts_unpaid)} receipt(s) in the last day without a successful payment, e.g. ${o.receipt_example ?? '?'}`;
}

/** AD §10.5: API 5xx > 5% for 5 minutes; at least 100 requests so a quiet night is not noise. */
export function errorRateProblem(o: repo.OpsState): string | null {
  if (o.requests < 100 || o.errors_5xx / o.requests <= 0.05) return null;
  return `${String(o.errors_5xx)} of ${String(o.requests)} API requests answered 5xx in the last 5 min`;
}

/** AD §10.5: disk > 90%, from the host's timer (infra/host/disk-check.sh). */
export function diskProblem(o: repo.OpsState): string | null {
  if (o.disk_used_pct === null || o.disk_used_pct <= 90) return null;
  return `disk ${String(o.disk_used_pct)}% used (${o.disk_detail ?? ''})`.replace(' ()', '');
}

/** The nightly restore drill (NF-04): failed, slower than the 1 h RTO, or not run for 2 days. */
export function drillProblem(b: repo.BackupState): string | null {
  if (b.last_drill_hours === null) return null;
  if (b.last_drill_ok === false) return 'the last restore drill failed';
  if ((b.last_drill_minutes ?? 0) > 60)
    return `the last restore drill took ${String(b.last_drill_minutes)} min (RTO 1 h)`;
  if (b.last_drill_hours >= 50)
    return `no restore drill for ${String(Math.round(b.last_drill_hours))} h`;
  return null;
}

function bad(field: string, message: string) {
  return new AppError('SYS-400', { message, details: { field } });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class MonitoringService {
  private readonly deps: MonitoringDeps;
  private readonly targets: Map<string, string>;

  constructor(deps: MonitoringDeps) {
    this.deps = deps;
    // DSN → GlitchTip envelope URL (https://host[/prefix]/api/<project>/envelope/).
    this.targets = new Map();
    for (const dsn of deps.frontendDsns) {
      const url = new URL(dsn);
      const segments = url.pathname.split('/').filter((s) => s !== '');
      const project = segments.pop();
      if (project === undefined) continue;
      const prefix = segments.length > 0 ? `/${segments.join('/')}` : '';
      this.targets.set(dsn, `${url.origin}${prefix}/api/${project}/envelope/`);
    }
  }

  private now() {
    return this.deps.now?.() ?? new Date();
  }

  // ---- GET /v1/admin/errors (ER-11) ------------------------------------------------------------

  async listErrors(query: {
    from?: string | undefined;
    module?: string | undefined;
    organisationId?: string | undefined;
    release?: string | undefined;
    browser?: string | undefined;
  }) {
    const now = this.now();
    const from = this.parseFrom(query.from, now);
    const module = query.module?.trim().toUpperCase() || null;
    if (module !== null && !/^[A-Z]{3,6}$/.test(module))
      throw bad('module', 'module is a code prefix such as PAY or EXIT');
    const organisationId = query.organisationId?.trim() || null;
    if (organisationId !== null && !UUID.test(organisationId))
      throw bad('organisationId', 'organisationId is an id');
    const release = query.release?.trim() || null;
    const browser = query.browser?.trim().slice(0, 40) || null;
    const rows = await this.deps.db.withPlatformTx((tx) =>
      repo.errorSummaries(tx, { from, module, organisationId, release, browser }, MAX_ROWS),
    );
    return rows.map((r) => ({
      code: r.code,
      message: isErrorCode(r.code) ? ERRORS[r.code].meaning : r.code,
      severity: r.severity,
      count: r.count,
      storeName: r.store_name,
      lastSeenAt: r.last_seen_at.toISOString(),
      release: r.release,
      glitchtipUrl: r.glitchtip_url ?? this.issuesLink(r.code),
      organisationId: r.organisation_id,
      browser: r.browser,
      // Gap 97: resolved in a release; back when it was seen after that in another release.
      resolution:
        r.resolved_at === null
          ? null
          : {
              release: r.resolved_release ?? '',
              resolvedAt: r.resolved_at.toISOString(),
              reopened: r.last_seen_at > r.resolved_at && r.release !== r.resolved_release,
            },
    }));
  }

  /**
   * GET /v1/admin/errors/summary (gap 96, ER-12): the web apps' session error rate (alert above
   * 2%), per release so a release's change shows, errors by browser, and uptime (null until the
   * uptime monitor is set up; lead, 8 Dec 2026).
   */
  async errorsSummary(query: { from?: string | undefined }) {
    const from = this.parseFrom(query.from, this.now());
    const { sessions, events } = await this.deps.db.withPlatformTx(async (tx) => ({
      sessions: await repo.sessionFigures(tx, from),
      events: await repo.eventFigures(tx, from),
    }));
    const pct = (part: number, whole: number) =>
      whole === 0 ? null : Math.round((part * 1000) / whole) / 10;
    const total = sessions.reduce((n, r) => n + r.sessions, 0);
    const errored = sessions.reduce((n, r) => n + r.errored, 0);
    const eventsOf = new Map(events.byRelease.map((r) => [r.release, r.events]));
    return {
      from: from.toISOString(),
      sessions: total,
      sessionsWithError: errored,
      errorRatePct: pct(errored, total),
      errorRateAlertPct: ERROR_RATE_ALERT_PCT,
      uptime30dPct: null,
      releases: sessions.slice(0, 10).map((r) => ({
        release: r.release,
        firstSeenAt: r.first_seen.toISOString(),
        sessions: r.sessions,
        sessionsWithError: r.errored,
        errorRatePct: pct(r.errored, r.sessions),
        events: eventsOf.get(r.release) ?? 0,
      })),
      byBrowser: events.byBrowser,
    };
  }

  /**
   * GET /v1/admin/errors/{code}/latest (gap 97): the newest indexed event of a code, scrubbed, with
   * links to it in GlitchTip and to its request in the API's logs (Grafana). The steps before it
   * (breadcrumbs) stay in GlitchTip (lead, 8 Dec 2026).
   */
  async latestError(code: string, query: { organisationId?: string | undefined }) {
    const organisationId = query.organisationId?.trim() || null;
    if (organisationId !== null && !UUID.test(organisationId))
      throw bad('organisationId', 'organisationId is an id');
    return this.deps.db.withPlatformTx(async (tx) => {
      const e = await repo.latestEvent(tx, code, organisationId);
      if (!e) throw new AppError('SYS-404', { message: `no ${code} errors indexed` });
      const resolution = await repo.latestResolution(tx, code);
      const requestId =
        e.request_id !== null && /^[A-Za-z0-9._:-]{1,64}$/.test(e.request_id) ? e.request_id : null;
      return {
        id: e.id,
        code: e.code,
        message: isErrorCode(e.code) ? ERRORS[e.code].meaning : e.code,
        severity: e.severity,
        app: e.app,
        release: e.release,
        environment: e.environment,
        occurredAt: new Date(e.occurred_at).toISOString(),
        storeName: e.store_name,
        branchName: e.branch_name,
        screen: e.route_or_screen,
        browser: e.browser,
        device: e.device,
        role: e.role,
        requestId,
        glitchtipUrl: e.glitchtip_url ?? this.issuesLink(e.code),
        logsUrl:
          requestId === null ? null : this.logsLink(`{service=~"api|worker"} |= "${requestId}"`),
        paystackLogsUrl:
          requestId === null
            ? null
            : this.logsLink(`{service="api"} |= "${requestId}" | json | event="paystack.call"`),
        resolution:
          resolution === undefined
            ? null
            : {
                release: resolution.release,
                note: resolution.note,
                resolvedAt: new Date(resolution.resolved_at).toISOString(),
                resolvedByName: resolution.by_name,
              },
      };
    });
  }

  /**
   * POST /v1/admin/errors/{code}/resolve (gap 97): fixed in a release. A new entry each time
   * (append-only), audited; the list shows it back if it is seen again in another release.
   */
  async resolveError(
    actor: StaffIdentity,
    code: string,
    input: { release: string; note?: string | null | undefined },
  ) {
    if (!isErrorCode(code)) throw new AppError('SYS-404', { message: `no error code ${code}` });
    const release = input.release.trim();
    if (release.length === 0 || release.length > 120)
      throw bad('release', 'release is 1–120 characters');
    const note = input.note?.trim() || null;
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      await repo.insertResolution(tx, { code, release, note, by: actor.id, now });
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'error.resolve',
        targetType: 'error_code',
        after: { code, release },
        reason: note,
        requestId: currentRequestId() ?? null,
      });
    });
    return this.latestErrorOrResolution(code);
  }

  private async latestErrorOrResolution(code: string) {
    try {
      return await this.latestError(code, {});
    } catch (error) {
      if (error instanceof AppError && error.code === 'SYS-404') return null;
      throw error;
    }
  }

  private logsLink(expr: string) {
    const base = this.deps.grafanaUrl;
    if (base === undefined) return null;
    const left = {
      datasource: 'loki',
      queries: [{ refId: 'A', expr }],
      range: { from: 'now-30d', to: 'now' },
    };
    return `${base.replace(/\/+$/, '')}/explore?left=${encodeURIComponent(JSON.stringify(left))}`;
  }

  /** `from` is a WAT date (2026-12-01) or an ISO time; default the last 7 days, at most 366. */
  private parseFrom(text: string | undefined, now: Date) {
    let from: Date;
    if (text === undefined || text.trim() === '')
      from = new Date(now.getTime() - DEFAULT_DAYS * DAY_MS);
    else if (/^\d{4}-\d{2}-\d{2}$/.test(text.trim()))
      try {
        from = startOfWatDay(parseWatDate(text.trim()));
      } catch (error) {
        if (error instanceof TimeError) throw bad('from', 'from is a date like 2026-12-01');
        throw error;
      }
    else {
      from = new Date(text);
      if (Number.isNaN(from.getTime())) throw bad('from', 'from is a date or an ISO time');
    }
    if (now.getTime() - from.getTime() > MAX_DAYS * DAY_MS)
      throw bad('from', 'at most 366 days back');
    return from;
  }

  private issuesLink(code: string) {
    const base = this.deps.glitchtipUrl;
    if (base === undefined) return null;
    return `${base.replace(/\/+$/, '')}/issues?query=${encodeURIComponent(`code:${code}`)}`;
  }

  // ---- monitoring.backup_watch (AD §10.5, §12.6), every 5 minutes --------------------------------

  async backupWatch() {
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      const wal = walProblem(await repo.archiverState(tx, now));
      const backups = await repo.backupState(tx, now);
      await this.flag(tx, now, WAL_KEY, wal, {
        severity: 'critical',
        code: 'SYS-004',
        title: 'Backups: WAL archive behind (RPO at risk)',
      });
      await this.flag(tx, now, BACKUP_KEY, backupProblem(backups), {
        severity: 'high',
        code: 'SYS-005',
        title: 'Backups: last backup overdue or failed',
      });
      await this.flag(tx, now, DRILL_KEY, drillProblem(backups), {
        severity: 'high',
        code: 'SYS-005',
        title: 'Backups: restore drill failed or overdue',
      });
    });
  }

  // ---- monitoring.critical_watch (AD §10.5), every minute -----------------------------------------

  async criticalWatch() {
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      const o = await repo.opsState(tx, now);
      await this.flag(tx, now, 'platform:PAY-013', paymentProblem(o), {
        severity: 'critical',
        code: 'PAY-013',
        title: 'Payments: success rate below 80%',
      });
      await this.flag(tx, now, 'platform:PAY-014', receiptProblem(o), {
        severity: 'critical',
        code: 'PAY-014',
        title: 'Payments: a receipt without a successful payment',
      });
      await this.flag(tx, now, 'platform:SYS-006', errorRateProblem(o), {
        severity: 'critical',
        code: 'SYS-006',
        title: 'API: more than 5% of requests failing',
      });
      await this.flag(tx, now, 'platform:SYS-007', diskProblem(o), {
        severity: 'critical',
        code: 'SYS-007',
        title: 'Server: disk over 90% full',
      });
      if (now.getUTCMinutes() === 0) await repo.purgeRequestStats(tx, now);
    });
  }

  private async flag(
    tx: Tx,
    now: Date,
    dedupeKey: string,
    problem: string | null,
    alert: { severity: 'critical' | 'high'; code: string; title: string },
  ) {
    if (problem === null) {
      await this.deps.alerts?.resolveAlertIn(tx, dedupeKey, now);
      return;
    }
    this.deps.logger.error(
      { event: 'monitoring.backup_problem', code: alert.code, problem },
      alert.title,
    );
    await this.deps.alerts?.raiseAlertIn(
      tx,
      {
        scope: 'platform',
        organisationId: null,
        branchId: null,
        ...alert,
        body: problem,
        linkPath: `/errors/${alert.code}`,
        dedupeKey,
      },
      now,
    );
  }

  // ---- GET /v1/admin/health (ER-09) ------------------------------------------------------------

  async serviceHealth(): Promise<ServiceHealth[]> {
    const now = this.now();
    const out: ServiceHealth[] = [{ service: 'api', status: 'ok', detail: this.deps.release }];
    const started = performance.now();
    try {
      const data = await this.deps.db.withPlatformTx(async (tx) => ({
        queue: await repo.queueState(tx, now),
        pos: await repo.posState(tx),
        sms: await repo.smsState(tx, now),
        email: await repo.emailState(tx, startOfWatDay(watDate(now))),
        telegram: await repo.telegramState(tx, now),
        archiver: await repo.archiverState(tx, now),
        backups: await repo.backupState(tx, now),
      }));
      const ms = Math.round(performance.now() - started);
      out.push({
        service: 'database',
        status: ms > 1_000 ? 'warn' : 'ok',
        detail: `${String(ms)} ms`,
      });
      out.push(this.queue(data.queue));
      out.push(await this.paystack());
      out.push(this.pos(data.pos));
      out.push(this.sms(data.sms));
      out.push(this.email(data.email));
      out.push(this.telegram(data.telegram));
      out.push(this.backups(data.archiver, data.backups));
    } catch (error) {
      this.deps.logger.error(
        { event: 'monitoring.health_failed', code: 'SYS-001', err: error },
        'health check could not read the database',
      );
      out.push({ service: 'database', status: 'bad', detail: 'not reachable' });
    }
    return out;
  }

  private queue(q: {
    backlog: number;
    oldest_seconds: number | null;
    failed: number;
  }): ServiceHealth {
    // AD §10.5: backlog > 500 for 10 minutes is high (SYS-002).
    const status = q.backlog > 500 ? 'bad' : q.backlog > 100 || q.failed > 0 ? 'warn' : 'ok';
    const oldest =
      q.oldest_seconds === null ? '' : `, oldest waiting ${String(q.oldest_seconds)} s`;
    return {
      service: 'queue',
      status,
      detail: `${String(q.backlog)} waiting${oldest}; ${String(q.failed)} failed in the last hour`,
    };
  }

  private async paystack(): Promise<ServiceHealth> {
    const s = await this.deps.breaker.state();
    if (s.mode === 'forced_unavailable')
      return { service: 'paystack', status: 'bad', detail: 'switched off by the Skipa team' };
    if (s.mode === 'forced_available')
      return { service: 'paystack', status: 'warn', detail: 'forced on by the Skipa team' };
    if (s.open)
      return { service: 'paystack', status: 'bad', detail: s.reason ?? 'breaker open (PAY-001)' };
    return { service: 'paystack', status: 'ok', detail: 'payments available' };
  }

  private pos(counts: Record<string, number>): ServiceHealth {
    const failing = counts.failing ?? 0;
    const live = counts.live ?? 0;
    return {
      service: 'pos',
      status: failing > 0 ? 'bad' : 'ok',
      detail: `${String(live)} live, ${String(failing)} failing, ${String(counts.testing ?? 0)} testing`,
    };
  }

  private sms(s: { total: number; delivered: number; failed: number }): ServiceHealth {
    if (s.total === 0) return { service: 'sms', status: 'ok', detail: 'no codes sent in 30 min' };
    const rate = s.delivered / s.total;
    // AD §10.5: delivery below 90% over 30 minutes is high (NOTIF-002).
    return {
      service: 'sms',
      status: rate < 0.9 ? (rate < 0.5 ? 'bad' : 'warn') : 'ok',
      detail: `${String(Math.round(rate * 100))}% delivered of ${String(s.total)} in 30 min`,
    };
  }

  private email(e: { sent: number; held: number; failed: number }): ServiceHealth {
    return {
      service: 'email',
      status: e.held > 0 || e.failed > 0 ? 'warn' : 'ok',
      detail: `${String(e.sent)} sent today, ${String(e.held)} held by the daily budget, ${String(e.failed)} failed`,
    };
  }

  private telegram(t: { sent: number; failed: number }): ServiceHealth {
    return {
      service: 'telegram',
      status: t.failed > 0 ? 'bad' : 'ok',
      detail: `${String(t.sent)} alerts sent, ${String(t.failed)} failed (email fallback) in 24 h`,
    };
  }

  private backups(a: repo.ArchiverState, b: repo.BackupState): ServiceHealth {
    if (a.archive_mode !== 'on' && a.archive_mode !== 'always')
      return { service: 'backups', status: 'warn', detail: 'WAL archiving is off' };
    const wal = walProblem(a);
    const backup = backupProblem(b);
    const drill = drillProblem(b);
    const last =
      b.last_ok_backup_hours === null
        ? 'no backup yet'
        : `last backup ${String(Math.round(b.last_ok_backup_hours))} h ago`;
    const drilled =
      b.last_drill_minutes === null
        ? 'no drill yet'
        : `last drill ${String(b.last_drill_minutes)} min`;
    return {
      service: 'backups',
      status: wal !== null ? 'bad' : backup !== null || drill !== null ? 'warn' : 'ok',
      detail: wal ?? backup ?? drill ?? `${last}; ${drilled}`,
    };
  }

  // ---- POST /v1/monitoring/tunnel (ER-01, ER-02) -----------------------------------------------

  /**
   * Accepts a Sentry envelope from a web app. Envelopes for any DSN other than our own are dropped
   * (no open relay); events are scrubbed again and coded ones indexed. Always answers 200 so the
   * SDK neither retries nor learns why something was dropped.
   */
  async tunnel(body: Buffer) {
    const envelope = parseEnvelope(body);
    if (!envelope) return this.dropped('malformed');
    const dsn = typeof envelope.header.dsn === 'string' ? envelope.header.dsn : '';
    const target = this.targets.get(dsn);
    if (target === undefined) return this.dropped('unknown_dsn');

    const items: Buffer[] = [];
    for (const item of envelope.items) {
      const type = typeof item.header.type === 'string' ? item.header.type : '';
      if (!FORWARDED_ITEMS.has(type)) continue;
      let payload = item.payload;
      if (type === 'session') await this.countSession(payload);
      if (type === 'event') {
        let event: Record<string, unknown>;
        try {
          event = JSON.parse(payload.toString('utf8')) as Record<string, unknown>;
        } catch {
          continue;
        }
        const clean = withRuntime(scrub(event) as Record<string, unknown>, event);
        this.indexEvent(clean);
        payload = Buffer.from(JSON.stringify(clean));
      }
      // The payload is re-serialised, so its old byte length no longer applies.
      const header = { ...item.header };
      delete header.length;
      items.push(Buffer.from(`${JSON.stringify(header)}\n`), payload, Buffer.from('\n'));
    }
    if (items.length === 0) return this.dropped('no_items');
    const out = Buffer.concat([Buffer.from(`${JSON.stringify(envelope.header)}\n`), ...items]);
    try {
      const forward = this.deps.forward ?? httpForward;
      const { status } = await forward(target, out);
      if (status >= 400)
        this.deps.logger.warn(
          { event: 'monitoring.tunnel_rejected', status },
          'GlitchTip refused a tunnelled envelope',
        );
    } catch (error) {
      this.deps.logger.warn(
        { event: 'monitoring.tunnel_failed', code: 'SYS-003', err: error },
        'could not forward an envelope to GlitchTip',
      );
    }
    return { forwarded: true as const };
  }

  /**
   * A web app session update (gap 96, ER-12): counted once by the SDK's random session id, with
   * its release, and marked errored once it reports an error or a crash. Never fails the tunnel.
   */
  private async countSession(payload: Buffer) {
    let session: {
      sid?: unknown;
      init?: unknown;
      status?: unknown;
      errors?: unknown;
      attrs?: unknown;
    };
    try {
      session = JSON.parse(payload.toString('utf8')) as typeof session;
    } catch {
      return;
    }
    const sid = typeof session.sid === 'string' ? session.sid.slice(0, 64) : '';
    const attrs = (session.attrs ?? {}) as { release?: unknown };
    const release = typeof attrs.release === 'string' ? attrs.release.slice(0, 120) : '';
    if (sid === '' || release === '') return;
    const errored =
      (typeof session.errors === 'number' && session.errors > 0) ||
      session.status === 'crashed' ||
      session.status === 'abnormal';
    try {
      await this.deps.db.withPlatformTx((tx) =>
        repo.upsertClientSession(tx, { sid, release, errored, now: this.now() }),
      );
    } catch (error) {
      this.deps.logger.warn(
        { event: 'monitoring.session_count_failed', err: error },
        'could not count a web app session',
      );
    }
  }

  private dropped(reason: string) {
    this.deps.logger.info(
      { event: 'monitoring.tunnel_dropped', reason },
      'tunnel envelope dropped',
    );
    return { forwarded: false as const };
  }

  /** A web app's event with a catalogue code (reportApiError tags it error_code). */
  private indexEvent(event: Record<string, unknown>) {
    const index = this.deps.errorIndex ?? installedErrorIndex();
    if (index === undefined) return;
    const tags = (event.tags ?? {}) as Record<string, unknown>;
    const code = typeof tags.error_code === 'string' ? tags.error_code : undefined;
    const app = typeof tags.app === 'string' ? tags.app : undefined;
    if (code === undefined || !isErrorCode(code) || app === undefined || !WEB_APPS.has(app)) return;
    const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
    const contexts = (event.contexts ?? {}) as {
      browser?: { name?: unknown; version?: unknown };
      os?: { name?: unknown; version?: unknown };
      device?: { model?: unknown; family?: unknown };
    };
    const browser = contexts.browser;
    const os = [text(contexts.os?.name), text(contexts.os?.version)].filter(Boolean).join(' ');
    const model = text(contexts.device?.model) ?? text(contexts.device?.family);
    const device = [os, model].filter(Boolean).join(' · ');
    const request = (event.request ?? {}) as { url?: unknown };
    let screen = text(event.transaction);
    const url = text(request.url);
    if (screen === undefined && url !== undefined)
      try {
        screen = new URL(url).pathname;
      } catch {
        screen = undefined;
      }
    index.record({
      code,
      app: app as 'shopper' | 'exit' | 'store' | 'admin',
      release: text(event.release),
      environment: text(event.environment),
      routeOrScreen: screen === undefined ? undefined : scrubText(screen),
      browser: [text(browser?.name), text(browser?.version)].filter(Boolean).join(' ') || undefined,
      requestId: text(tags.request_id),
      role: text(tags.role),
      device: device || undefined,
    });
  }
}

/**
 * scrub() removes every `name` key (shopper names), which would also blank the browser and OS
 * names; those two (name and version only) are put back, as they say nothing about a person.
 */
function withRuntime(clean: Record<string, unknown>, raw: Record<string, unknown>) {
  const rawContexts = raw.contexts;
  if (rawContexts === null || typeof rawContexts !== 'object') return clean;
  const contexts = { ...((clean.contexts ?? {}) as Record<string, unknown>) };
  for (const key of ['browser', 'os'] as const) {
    const value = (rawContexts as Record<string, unknown>)[key];
    if (value === null || typeof value !== 'object') continue;
    const { name, version } = value as { name?: unknown; version?: unknown };
    contexts[key] = {
      ...(typeof name === 'string' && { name: name.slice(0, 40) }),
      ...(typeof version === 'string' && { version: version.slice(0, 40) }),
    };
  }
  return { ...clean, contexts };
}

interface Envelope {
  header: Record<string, unknown>;
  items: { header: Record<string, unknown>; payload: Buffer }[];
}

/**
 * Sentry envelope: a JSON header line, then items of a JSON header line and a payload that is
 * either `length` bytes or runs to the next newline. Returns undefined if anything is off.
 */
export function parseEnvelope(body: Buffer): Envelope | undefined {
  const NL = 0x0a;
  let at = 0;
  const line = () => {
    const end = body.indexOf(NL, at);
    const slice = body.subarray(at, end === -1 ? body.length : end);
    at = end === -1 ? body.length : end + 1;
    return slice;
  };
  const json = (b: Buffer) => {
    try {
      const v: unknown = JSON.parse(b.toString('utf8'));
      return v !== null && typeof v === 'object' && !Array.isArray(v)
        ? (v as Record<string, unknown>)
        : undefined;
    } catch {
      return undefined;
    }
  };
  const header = json(line());
  if (!header) return undefined;
  const items: Envelope['items'] = [];
  while (at < body.length) {
    const raw = line();
    if (raw.length === 0) continue;
    const itemHeader = json(raw);
    if (!itemHeader) return undefined;
    let payload: Buffer;
    if (typeof itemHeader.length === 'number') {
      const length = itemHeader.length;
      if (!Number.isInteger(length) || length < 0 || at + length > body.length) return undefined;
      payload = body.subarray(at, at + length);
      at += length;
      if (body[at] === NL) at += 1;
    } else payload = line();
    items.push({ header: itemHeader, payload });
    if (items.length > 100) return undefined;
  }
  return { header, items };
}
