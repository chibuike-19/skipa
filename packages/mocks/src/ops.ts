// Errors and service health for the super admin (SA-Errors: ER-09, ER-11), as apps/api
// monitoring/service.ts answers listErrors and getServiceHealth. Errors are grouped by code and
// store over a window (`from`, the last 7 days by default, at most 366 days back), newest first,
// with the catalogue's meaning as the message. The seed follows the canvas: a PAY-007 spike at
// Harbour Grocers while Paystack is slow, Ikeja's POS failing, and the everyday low ones.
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
  /** [minutes ago, events then]. */
  hits: [number, number][];
}

const SEED: SeedError[] = [
  {
    code: 'PAY-007',
    organisationId: ORG.harbour,
    severity: 'critical',
    release: 'shopper@1.4.2',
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
    hits: [[22, 9]],
  },
  {
    code: 'AUTH-003',
    organisationId: null,
    severity: 'low',
    release: 'shopper@1.4.2',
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
    hits: [[100, 2]],
  },
  {
    code: 'SCAN-002',
    organisationId: ORG.adunni,
    severity: 'medium',
    release: 'shopper@1.4.1',
    hits: [[5 * 24 * 60, 12]],
  },
  {
    code: 'SYS-500',
    organisationId: null,
    severity: 'high',
    release: 'api@1.4.1',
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
  if (options.empty === true) return [];
  const rows: ErrorSummary[] = [];
  for (const e of SEED) {
    if (module !== null && !e.code.startsWith(`${module}-`)) continue;
    if (organisationId !== null && e.organisationId !== organisationId) continue;
    if (release !== null && e.release !== release) continue;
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
