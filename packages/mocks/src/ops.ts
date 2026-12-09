// Errors and service health for the super admin (SA-Errors: ER-09, ER-11), as apps/api
// monitoring/service.ts answers listErrors and getServiceHealth. Errors are grouped by code and
// store over a window (`from`, the last 7 days by default, at most 366 days back), newest first,
// with the catalogue's meaning as the message. The seed follows the canvas: a PAY-007 spike at
// Harbour Grocers while Paystack is slow, Ikeja's POS failing, and the everyday low ones.
//
// Gaps 96–97: each row's most common browser, its store's ID and whether it was resolved (and seen
// again in a later release); the figures (sessions and the error rate per release, events by
// browser), the newest event of a code, and marking a code resolved in a release.
import { ERRORS, type ErrorCode } from '@skipa/contracts/errors';
import { parseWatDate, startOfWatDay, TimeError } from '@skipa/domain/time';

import { ORG } from './seed.ts';

const BODES = '0193a1f2-0000-7000-8000-00000000000c';
const STORE_NAMES: Record<string, string> = {
  [ORG.adunni]: 'Adunni Mart',
  [ORG.harbour]: 'Harbour Grocers',
  [BODES]: 'Bode’s Supermarket',
};

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const DEFAULT_DAYS = 7;
const MAX_DAYS = 366;
const GLITCHTIP = 'https://errors.skipa.example/skipa';

type Severity = 'critical' | 'high' | 'medium' | 'low';

interface SeedError {
  code: ErrorCode;
  organisationId: string | null;
  severity: Severity;
  release: string;
  /** The browser most events came from; null for the API's own errors. */
  browser: string | null;
  /** [minutes ago, events then]. */
  hits: [number, number][];
}

const SEED: SeedError[] = [
  {
    code: 'PAY-007',
    organisationId: ORG.harbour,
    severity: 'critical',
    release: 'shopper@1.4.2',
    browser: 'Chrome 119',
    hits: [
      [1, 61],
      [5, 88],
      [9, 63],
      [3 * 24 * 60, 4],
    ],
  },
  {
    code: 'POS-010',
    organisationId: ORG.adunni,
    severity: 'high',
    release: 'api@1.4.2',
    browser: null,
    hits: [
      [4, 9],
      [42, 8],
    ],
  },
  {
    code: 'SCAN-002',
    organisationId: BODES,
    severity: 'medium',
    release: 'shopper@1.4.2',
    browser: 'Chrome 119',
    hits: [
      [6, 31],
      [180, 21],
      [2 * 24 * 60, 40],
    ],
  },
  {
    code: 'NOTIF-002',
    organisationId: null,
    severity: 'medium',
    release: 'api@1.4.2',
    browser: null,
    hits: [[22, 9]],
  },
  {
    code: 'AUTH-003',
    organisationId: null,
    severity: 'low',
    release: 'shopper@1.4.2',
    browser: 'Safari 17',
    hits: [
      [30, 31],
      [26 * 60, 44],
    ],
  },
  {
    code: 'EXIT-004',
    organisationId: ORG.adunni,
    severity: 'low',
    release: 'exit@1.4.1',
    browser: 'Chrome 120',
    hits: [[100, 2]],
  },
  {
    code: 'SCAN-002',
    organisationId: ORG.adunni,
    severity: 'medium',
    release: 'shopper@1.4.1',
    browser: 'Opera Mini 74',
    hits: [[5 * 24 * 60, 12]],
  },
  {
    code: 'SYS-500',
    organisationId: null,
    severity: 'high',
    release: 'api@1.4.1',
    browser: null,
    hits: [[20 * 24 * 60, 3]],
  },
];

export interface ErrorSummary {
  code: string;
  message: string;
  severity: Severity;
  count: number;
  storeName: string | null;
  lastSeenAt: string;
  release: string;
  glitchtipUrl: string | null;
  browser: string | null;
  organisationId: string | null;
  resolution: { release: string; reopened: boolean; resolvedAt: string } | null;
}

export type OpsFailure = { field: string; message: string };

const bad = (field: string, message: string): OpsFailure => ({ field, message });

function parseFrom(text: string | null, now: Date): Date | OpsFailure {
  let from: Date;
  const t = text?.trim() ?? '';
  if (t === '') from = new Date(now.getTime() - DEFAULT_DAYS * DAY);
  else if (/^\d{4}-\d{2}-\d{2}$/.test(t))
    try {
      from = startOfWatDay(parseWatDate(t));
    } catch (error) {
      if (error instanceof TimeError) return bad('from', 'from is a date like 2026-12-01');
      throw error;
    }
  else {
    from = new Date(t);
    if (Number.isNaN(from.getTime())) return bad('from', 'from is a date or an ISO time');
  }
  if (now.getTime() - from.getTime() > MAX_DAYS * DAY) return bad('from', 'at most 366 days back');
  return from;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** listErrors: code × store over the window, newest first; the problem field on a bad filter. */
export function errorSummaries(
  query: {
    from: string | null;
    module: string | null;
    organisationId: string | null;
    release: string | null;
    browser?: string | null;
  },
  options: { empty?: boolean; now?: Date } = {},
): ErrorSummary[] | OpsFailure {
  const now = options.now ?? new Date();
  const from = parseFrom(query.from, now);
  if ('field' in from) return from;
  const module = query.module?.trim().toUpperCase() || null;
  if (module !== null && !/^[A-Z]{3,6}$/.test(module))
    return bad('module', 'module is a code prefix such as PAY or EXIT');
  const organisationId = query.organisationId?.trim() || null;
  if (organisationId !== null && !UUID.test(organisationId))
    return bad('organisationId', 'organisationId is an id');
  const release = query.release?.trim() || null;
  const browser = query.browser?.trim().toLowerCase() || null;
  if (options.empty === true) return [];
  const rows: ErrorSummary[] = [];
  for (const e of SEED) {
    if (module !== null && !e.code.startsWith(`${module}-`)) continue;
    if (organisationId !== null && e.organisationId !== organisationId) continue;
    if (release !== null && e.release !== release) continue;
    if (browser !== null && e.browser?.toLowerCase() !== browser) continue;
    const seen = e.hits
      .map(([ago, n]) => ({ at: now.getTime() - ago * MINUTE, n }))
      .filter((h) => h.at >= from.getTime());
    if (seen.length === 0) continue;
    rows.push({
      code: e.code,
      message: ERRORS[e.code].meaning,
      severity: e.severity,
      count: seen.reduce((n, h) => n + h.n, 0),
      storeName: e.organisationId === null ? null : (STORE_NAMES[e.organisationId] ?? null),
      lastSeenAt: new Date(Math.max(...seen.map((h) => h.at))).toISOString(),
      release: e.release,
      glitchtipUrl: `${GLITCHTIP}/issues?query=${encodeURIComponent(`code:${e.code}`)}`,
      browser: e.browser,
      organisationId: e.organisationId,
      resolution: resolutionOf(e.code, e, now),
    });
  }
  return rows.sort(
    (a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt) || a.code.localeCompare(b.code),
  );
}

export interface ServiceHealth {
  service: string;
  status: 'ok' | 'warn' | 'bad';
  detail?: string;
}

/** getServiceHealth, in the API's order and words; Paystack slow and Ikeja's POS failing. */
export function serviceHealth(): ServiceHealth[] {
  return [
    { service: 'api', status: 'ok', detail: 'api@1.4.2' },
    { service: 'database', status: 'ok', detail: '4 ms' },
    {
      service: 'queue',
      status: 'ok',
      detail: '3 waiting, oldest waiting 12 s; 0 failed in the last hour',
    },
    { service: 'paystack', status: 'warn', detail: 'forced on by the Skipa team' },
    { service: 'pos', status: 'bad', detail: '3 live, 1 failing, 0 testing' },
    { service: 'sms', status: 'ok', detail: '97% delivered of 64 in 30 min' },
    {
      service: 'email',
      status: 'ok',
      detail: '212 sent today, 0 held by the daily budget, 0 failed',
    },
    {
      service: 'telegram',
      status: 'ok',
      detail: '6 alerts sent, 0 failed (email fallback) in 24 h',
    },
  ];
}

// ---------- gaps 96–97: figures, one event, resolving ----------

const APP_OF: Record<string, string> = {
  shopper: 'Shopper web app',
  store: 'Store dashboard',
  exit: 'Exit mode',
  admin: 'Super admin',
  api: 'API',
};

/** Web app releases with their sessions over the last 7 days (client_sessions), newest first. */
const RELEASES: {
  release: string;
  daysAgo: number;
  sessions: number;
  withError: number;
}[] = [
  { release: 'shopper@1.4.2', daysAgo: 18, sessions: 4_210, withError: 51 },
  { release: 'store@1.4.2', daysAgo: 18, sessions: 880, withError: 4 },
  { release: 'shopper@1.4.1', daysAgo: 33, sessions: 2_020, withError: 12 },
  { release: 'exit@1.4.1', daysAgo: 33, sessions: 310, withError: 2 },
];

const pct = (part: number, whole: number): number | null =>
  whole === 0 ? null : Math.round((part * 1000) / whole) / 10;

/** getErrorsSummary: sessions and the error rate over the window, per release, and by browser. */
export function errorsOverview(
  fromText: string | null,
  options: { empty?: boolean; now?: Date } = {},
) {
  const now = options.now ?? new Date();
  const from = parseFrom(fromText, now);
  if ('field' in from) return from;
  const share =
    options.empty === true ? 0 : Math.min(1, (now.getTime() - from.getTime()) / (7 * DAY));
  const rows = errorSummaries(
    { from: fromText, module: null, organisationId: null, release: null },
    {
      ...options,
      now,
    },
  );
  const list = 'field' in rows ? [] : rows;
  const releases = RELEASES.map((r) => {
    const sessions = Math.round(r.sessions * share);
    const withError = Math.round(r.withError * share);
    return {
      release: r.release,
      firstSeenAt: new Date(now.getTime() - r.daysAgo * DAY).toISOString(),
      sessions,
      sessionsWithError: withError,
      errorRatePct: pct(withError, sessions),
      events: list.filter((x) => x.release === r.release).reduce((n, x) => n + x.count, 0),
    };
  });
  const sessions = releases.reduce((n, r) => n + r.sessions, 0);
  const sessionsWithError = releases.reduce((n, r) => n + r.sessionsWithError, 0);
  const browsers = new Map<string, number>();
  for (const x of list)
    if (x.browser !== null) browsers.set(x.browser, (browsers.get(x.browser) ?? 0) + x.count);
  return {
    from: from.toISOString(),
    sessions,
    sessionsWithError,
    errorRatePct: pct(sessionsWithError, sessions),
    errorRateAlertPct: 2,
    // Null until the uptime monitor is set up (lead, 8 Dec 2026).
    uptime30dPct: null,
    releases,
    byBrowser: [...browsers]
      .map(([browser, events]) => ({ browser, events }))
      .sort((a, b) => b.events - a.events || a.browser.localeCompare(b.browser)),
  };
}

interface Resolution {
  release: string;
  note: string | null;
  resolvedAt: string;
  resolvedByName: string | null;
}

/** A resolution as kept: a seeded one is dated relative to the caller's clock, like the events. */
interface Kept extends Omit<Resolution, 'resolvedAt'> {
  resolvedAt: string | { agoMs: number };
}

const dated = (k: Kept, now: Date): Resolution => ({
  ...k,
  resolvedAt:
    typeof k.resolvedAt === 'string'
      ? k.resolvedAt
      : new Date(now.getTime() - k.resolvedAt.agoMs).toISOString(),
});

/** error_resolutions, newest per code. SCAN-002 was fixed in 1.4.1 and came back in 1.4.2. */
const resolutions = new Map<string, Kept>();

export function resetOps(): void {
  resolutions.clear();
  resolutions.set('SCAN-002', {
    release: 'shopper@1.4.1',
    note: 'Catalogue sync now retries barcodes with a leading zero.',
    // 4 days before "now", so it always sits between the 1.4.1 and 1.4.2 events.
    resolvedAt: { agoMs: 4 * DAY },
    resolvedByName: 'Tolu Adebayo',
  });
}
resetOps();

/** Reopened: seen after it was resolved, in another release. */
function resolutionOf(code: string, e: SeedError, now: Date): ErrorSummary['resolution'] {
  const kept = resolutions.get(code);
  if (kept === undefined) return null;
  const r = dated(kept, now);
  const after = SEED.filter((x) => x.code === code).some(
    (x) =>
      x.release !== r.release &&
      x.hits.some(([ago]) => now.getTime() - ago * MINUTE > Date.parse(r.resolvedAt)),
  );
  return {
    release: r.release,
    resolvedAt: r.resolvedAt,
    reopened: after && e.release !== r.release,
  };
}

const BRANCH_OF: Record<string, string> = {
  [ORG.harbour]: 'Victoria Island',
  [ORG.adunni]: 'Ikeja GRA',
  [BODES]: 'Wuse 2',
};

/** What the web apps' tags and contexts say about the newest event of each code. */
const EVENT_DETAIL: Partial<
  Record<ErrorCode, { screen: string; device: string | null; role: string | null }>
> = {
  'PAY-007': {
    screen: 'Pay / Confirming payment',
    device: 'Android 13 · Tecno Spark 10',
    role: 'shopper',
  },
  'POS-010': { screen: 'POST /v1/internal/pos/sales', device: null, role: 'system' },
  'SCAN-002': { screen: 'Scan', device: 'Android 12 · Samsung A14', role: 'shopper' },
  'AUTH-003': { screen: 'Sign in / Code', device: 'iOS 17 · iPhone 11', role: 'guest' },
  'EXIT-004': {
    screen: 'Exit / Scan receipt',
    device: 'Android 11 · Exit phone EX-02',
    role: 'exit_checker',
  },
};

const GRAFANA = 'https://grafana.skipa.example/explore';
const grafana = (query: string) =>
  `${GRAFANA}?left=${encodeURIComponent(JSON.stringify({ queries: [{ expr: query }] }))}`;

/** getLatestError: the newest indexed event of a code (at a store); null when there is none. */
export function latestEvent(code: string, organisationId: string | null, now = new Date()) {
  const candidates = SEED.filter(
    (e) => e.code === code && (organisationId === null || e.organisationId === organisationId),
  )
    .map((e) => ({ e, ago: Math.min(...e.hits.map(([a]) => a)) }))
    .sort((a, b) => a.ago - b.ago);
  const first = candidates[0];
  if (first === undefined) return null;
  const { e, ago } = first;
  const detail = EVENT_DETAIL[e.code];
  const requestId = `req-${e.code.toLowerCase()}-91c044ad`;
  const r = resolutions.get(code);
  return {
    id: `0193a1f2-eeee-7000-8000-${String(SEED.indexOf(e) + 1).padStart(12, '0')}`,
    code: e.code,
    message: ERRORS[e.code].meaning,
    severity: e.severity,
    app: APP_OF[e.release.split('@')[0] ?? ''] ?? e.release,
    release: e.release,
    environment: 'production',
    occurredAt: new Date(now.getTime() - ago * MINUTE).toISOString(),
    storeName: e.organisationId === null ? null : (STORE_NAMES[e.organisationId] ?? null),
    branchName: e.organisationId === null ? null : (BRANCH_OF[e.organisationId] ?? null),
    screen: detail?.screen ?? null,
    browser: e.browser,
    device: detail?.device ?? null,
    role: detail?.role ?? null,
    requestId,
    glitchtipUrl: `${GLITCHTIP}/issues?query=${encodeURIComponent(`code:${e.code}`)}`,
    logsUrl: grafana(`{app="api"} |= "${requestId}"`),
    paystackLogsUrl: e.code.startsWith('PAY-')
      ? grafana(`{app="api", component="paystack"} |= "${requestId}"`)
      : null,
    resolution: r === undefined ? null : dated(r, now),
  };
}

/** resolveError: 'unknown' for a code the catalogue doesn't have; the field when the body breaks. */
export function resolveError(
  code: string,
  body: { release?: unknown; note?: unknown },
  byName: string,
): Resolution | 'unknown' | OpsFailure {
  if (!(code in ERRORS)) return 'unknown';
  const release = typeof body.release === 'string' ? body.release.trim() : '';
  if (release.length < 1 || release.length > 120) return bad('release', 'release is required');
  if (body.note !== undefined && body.note !== null && typeof body.note !== 'string')
    return bad('note', 'note is text');
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (note.length > 500) return bad('note', 'note is at most 500 characters');
  const r: Resolution = {
    release,
    note: note === '' ? null : note,
    resolvedAt: new Date().toISOString(),
    resolvedByName: byName,
  };
  resolutions.set(code, r);
  return r;
}
