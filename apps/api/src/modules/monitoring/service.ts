// Monitoring for the Skipa team (PRD 14, ER-01, ER-02, ER-09, ER-11):
// - the Errors screen: counts per code and store from error_events, with a GlitchTip link;
// - Service health: API, database, queue, Paystack breaker, POS connections, SMS, email, Telegram;
// - the Sentry tunnel: the web apps' error envelopes are checked against our own DSNs, scrubbed
//   again, indexed by code and forwarded to GlitchTip, so browsers never call a third party.
import { ERRORS, isErrorCode } from '@skipa/contracts/errors';
import { parseWatDate, startOfWatDay, TimeError, watDate } from '@skipa/domain/time';

import type { Database } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { installedErrorIndex, type ErrorIndex } from '../../platform/error-index.ts';
import type { Logger } from '../../platform/logger.ts';
import { scrub, scrubText } from '../../platform/redact.ts';
import * as repo from './repo.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAYS = 7;
const MAX_DAYS = 366;
const MAX_ROWS = 200;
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
  /** The error index for tunnelled errors; defaults to the one installed in this process. */
  errorIndex?: ErrorIndex | undefined;
  forward?: Forward;
  now?: (() => Date) | undefined;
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
    const rows = await this.deps.db.withPlatformTx((tx) =>
      repo.errorSummaries(tx, { from, module, organisationId, release }, MAX_ROWS),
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
    }));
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
    const browser = ((event.contexts ?? {}) as { browser?: { name?: unknown; version?: unknown } })
      .browser;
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
