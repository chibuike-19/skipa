// Exports (SD-05), as apps/api exports/service.ts and repo.ts: a store asks for one of its datasets
// as CSV; the file is built in the background (here: on the second status check) and its link works
// for 24 hours. Rows come from the same mock state the dashboard lists, with the API's columns.
import { watDate, watDateTime } from '@skipa/domain/time';

import { exitLog } from './handlers/store.ts';
import { storeSales } from './receipts.ts';
import { recon } from './recon.ts';
import { storeAudit } from './audit.ts';
import { branchById, BRANCHES, HEAD_OFFICE, ORG, STAFF } from './seed.ts';
import { storeRefunds, storeSupport } from './state.ts';

export const STORE_DATASETS = [
  'receipts',
  'exit_checks',
  'refunds',
  'disputes',
  'support_tickets',
  'reconciliation',
  'audit_log',
  'shoppers',
] as const;
export const HEAD_OFFICE_ONLY = new Set(['audit_log', 'shoppers']);
export const PLATFORM_ONLY = new Set(['transactions', 'stores']);

export interface ExportScope {
  branchIds: readonly string[];
  from: string | null;
  to: string | null;
  /** A Skipa team export (SA-07): every store, or the one in organisationId. */
  platform?: { organisationId: string | null };
}

type Cell = string | number;
interface Dataset {
  columns: readonly string[];
  rows: (scope: ExportScope) => Cell[][];
}

const at = (iso: string | null) => (iso === null ? '' : watDateTime(new Date(iso)));
const naira = (kobo: number) => {
  const whole = Math.trunc(kobo / 100);
  return `${String(whole)}.${String(Math.abs(kobo) % 100).padStart(2, '0')}`;
};
const branchName = (id: string | null) =>
  id === null ? '' : (branchById(id)?.branch.branchName ?? '');
/** Within the scope's WAT dates (inclusive). */
const inRange = (scope: ExportScope, iso: string | null) => {
  if (iso === null) return scope.from === null && scope.to === null;
  const day = watDate(new Date(iso));
  return (scope.from === null || day >= scope.from) && (scope.to === null || day <= scope.to);
};

const DATASETS: Record<string, Dataset> = {
  receipts: {
    columns: [
      'receipt_number',
      'store',
      'branch',
      'issued_at_wat',
      'status',
      'items',
      'total_naira',
      'channel',
      'payment_reference',
      'exit_flagged',
    ],
    rows: (s) =>
      storeSales
        .all()
        .filter((x) => s.branchIds.includes(x.branchId) && inRange(s, x.paidAt))
        .map((x) => [
          x.receiptNumber,
          branchById(x.branchId)?.branch.storeName ?? '',
          x.branchName,
          at(x.paidAt),
          'paid',
          x.itemCount,
          naira(x.totalKobo),
          x.channel,
          x.reference,
          x.exitChecks.some((c) => c.decision === 'flagged') ? 'yes' : 'no',
        ]),
  },
  exit_checks: {
    columns: [
      'completed_at_wat',
      'branch',
      'receipt_number',
      'decision',
      'result',
      'random_check',
      'checker',
      'duration_s',
    ],
    rows: (s) =>
      exitLog()
        .map((r) => r.check)
        .filter((c) => s.branchIds.includes(c.branchId) && inRange(s, c.completedAt))
        .map((c) => [
          at(c.completedAt),
          branchName(c.branchId),
          c.receiptNumber ?? '',
          c.decision,
          c.result ?? '',
          c.randomCheck ? 'yes' : 'no',
          c.checkerName,
          c.durationMs === null ? 0 : Math.round(c.durationMs / 1000),
        ]),
  },
  refunds: {
    columns: [
      'requested_at_wat',
      'branch',
      'receipt_number',
      'reason',
      'amount_naira',
      'status',
      'method',
      'paid_at_wat',
      'liability',
    ],
    rows: (s) =>
      s.branchIds.flatMap((b) =>
        storeRefunds
          .list([b])
          .filter((r) => inRange(s, r.createdAt))
          .map((r) => [
            at(r.createdAt),
            branchName(b),
            r.receiptNumber,
            r.reason,
            naira(r.amountKobo),
            r.status,
            r.paymentMethod ?? '',
            at(r.paidAt ?? null),
            'store',
          ]),
      ),
  },
  disputes: {
    columns: [
      'opened_at_wat',
      'receipt_number',
      'amount_naira',
      'status',
      'due_at_wat',
      'liability',
    ],
    rows: (s) =>
      storeRefunds
        .disputes(s.branchIds)
        .filter((d) => inRange(s, d.dueAt))
        .map((d) => [
          at(d.dueAt),
          d.orderNumber,
          naira(d.amountKobo),
          d.status,
          at(d.dueAt),
          d.liability,
        ]),
  },
  support_tickets: {
    columns: [
      'ticket_number',
      'branch',
      'category',
      'status',
      'opened_at_wat',
      'first_reply_at_wat',
      'resolved_at_wat',
    ],
    rows: (s) =>
      storeSupport
        .list(s.branchIds)
        .filter((t) => inRange(s, t.createdAt))
        .map((t) => [
          t.ticketNumber,
          branchName(t.branchId),
          t.category,
          t.status,
          at(t.createdAt),
          at(storeSupport.get(t.id)?.meta.firstRepliedAt ?? null),
          at(t.resolvedAt),
        ]),
  },
  reconciliation: {
    columns: [
      'business_date',
      'branch',
      'subject',
      'cause',
      'detail',
      'status',
      'resolution_reason',
    ],
    rows: (s) =>
      recon
        .items()
        .filter(
          (i) =>
            (i.branchId === null || s.branchIds.includes(i.branchId)) &&
            (s.from === null || i.businessDate >= s.from) &&
            (s.to === null || i.businessDate <= s.to),
        )
        .map((i) => [
          i.businessDate,
          branchName(i.branchId),
          i.subjectType,
          i.cause,
          i.detail,
          i.status,
          i.resolvedReason ?? '',
        ]),
  },
  audit_log: {
    columns: ['occurred_at_wat', 'actor', 'role', 'action', 'target_type', 'target_id', 'reason'],
    rows: (s) => {
      const filter = {
        action: null,
        from: s.from === null ? null : new Date(`${s.from}T00:00:00+01:00`).toISOString(),
        to: null,
      };
      return (
        s.platform === undefined
          ? storeAudit.list(ORG.adunni, filter)
          : storeAudit.platformList({ ...filter, organisationId: s.platform.organisationId })
      )
        .filter((a) => s.to === null || at(a.occurredAt).slice(0, 10) <= s.to)
        .map((a) => [
          at(a.occurredAt),
          a.actorName,
          a.actorRole,
          a.action,
          a.targetType,
          a.targetId ?? '',
          a.reason ?? '',
        ]);
    },
  },
  shoppers: {
    columns: ['shopper_ref', 'visits', 'stars', 'last_visit_at_wat'],
    rows: () => [],
  },
};

/** As the API's writeCsv: quoted where needed, formula-looking text defused, CRLF lines. */
function csv(rows: readonly (readonly Cell[])[]): string {
  const cell = (value: Cell) => {
    let text = String(value);
    if (/^[=+@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

export interface MockExport {
  id: string;
  /** The store it covers; null for a Skipa team export of every store. */
  organisationId: string | null;
  /** Asked for by the Skipa team (admin surface), not by the store. */
  platform: boolean;
  requestedBy: string;
  /** Who asked, as the list shows them (gap 61). */
  requestedByName: string;
  dataset: string;
  filters: Record<string, string>;
  scope: ExportScope;
  createdAt: string;
  /** Status checks so far: queued, then running, then ready. */
  checks: number;
  fail: boolean;
  readyAt: string | null;
  file: { rowCount: number; body: string } | null;
}

const LINK_MS = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const LK = BRANCHES[0]?.branch.branchId ?? '';
const IK = BRANCHES[1]?.branch.branchId ?? '';
const MUSA = '0193a1f2-0000-7000-8000-00000000c101';

/**
 * Adunni Mart's earlier exports, as on the canvas (Data and privacy › Exports): two still within
 * their 24-hour link, two expired. The row counts are the canvas's; the files hold the mock rows.
 */
function seedExports(): MockExport[] {
  const row = (
    n: number,
    hoursAgo: number,
    by: { id: string; name: string },
    dataset: string,
    filters: Record<string, string>,
    rowCount: number,
  ): MockExport => {
    const createdAt = new Date(Date.now() - hoursAgo * HOUR).toISOString();
    const scope: ExportScope = {
      branchIds: filters.branchId === undefined ? [LK, IK] : [filters.branchId],
      from: filters.from ?? null,
      to: filters.to ?? null,
    };
    return {
      id: `0193a1f2-0000-7000-8000-0000000e1${String(n).padStart(3, '0')}`,
      organisationId: ORG.adunni,
      platform: false,
      requestedBy: by.id,
      requestedByName: by.name,
      dataset,
      filters,
      scope,
      createdAt,
      checks: 2,
      fail: false,
      readyAt: new Date(Date.parse(createdAt) + 40_000).toISOString(),
      // Built at download (body()): the rows read other mock state, not ready at load time.
      file: { rowCount, body: '' },
    };
  };
  const day = (daysAgo: number) => watDate(new Date(Date.now() - daysAgo * 24 * HOUR));
  return [
    row(1, 3, HEAD_OFFICE, 'receipts', { from: day(7), to: day(1) }, 1163),
    row(
      2,
      5,
      { id: MUSA, name: 'Musa Ibrahim' },
      'receipts',
      { from: day(6), to: day(0), branchId: IK },
      286,
    ),
    row(3, 30, STAFF.store, 'exit_checks', { from: day(30), to: day(1), branchId: LK }, 412),
    row(4, 6 * 24, HEAD_OFFICE, 'shoppers', {}, 1062),
  ];
}

let store = new Map<string, MockExport>();

export function resetExports(): void {
  store = new Map(seedExports().map((x) => [x.id, x]));
}

export const storeExports = {
  create(input: Omit<MockExport, 'id' | 'createdAt' | 'checks' | 'readyAt' | 'file'>): MockExport {
    const row: MockExport = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      checks: 0,
      readyAt: null,
      file: null,
    };
    store.set(row.id, row);
    return row;
  },
  get: (id: string): MockExport | undefined => store.get(id),
  /** listStoreExports: the store's own, newest first (Skipa's exports for it aren't listed). */
  list: (organisationId: string): MockExport[] =>
    [...store.values()]
      .filter((x) => !x.platform && x.organisationId === organisationId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  /** One status check: the build moves on a step (exports.build in the API's queue). */
  advance(row: MockExport): void {
    row.checks += 1;
    if (row.checks < 2 || row.file !== null || row.fail) return;
    const dataset = DATASETS[row.dataset];
    if (dataset === undefined) return;
    const rows = dataset.rows(row.scope);
    row.file = { rowCount: rows.length, body: csv([[...dataset.columns], ...rows]) };
    row.readyAt = new Date().toISOString();
  },
  view(row: MockExport, now = new Date()) {
    const expired = row.readyAt !== null && Date.parse(row.readyAt) + LINK_MS <= now.getTime();
    const status = row.fail
      ? row.checks < 2
        ? 'running'
        : 'failed'
      : row.file === null
        ? row.checks === 0
          ? 'queued'
          : 'running'
        : expired
          ? 'expired'
          : 'ready';
    return {
      id: row.id,
      status,
      dataset: row.dataset,
      format: 'csv',
      rowCount: row.file?.rowCount ?? null,
      downloadUrl: status === 'ready' ? `/v1/exports/${row.id}/download` : null,
      createdAt: row.createdAt,
      filters: row.filters,
      completedAt: row.readyAt,
      expiresAt:
        row.readyAt === null ? null : new Date(Date.parse(row.readyAt) + LINK_MS).toISOString(),
    } as const;
  },
  /** The file's text; a seeded export's is built from the mock rows on first download. */
  body(row: MockExport): string {
    if (row.file === null) return '';
    if (row.file.body === '') {
      const dataset = DATASETS[row.dataset];
      row.file.body = csv([[...(dataset?.columns ?? [])], ...(dataset?.rows(row.scope) ?? [])]);
    }
    return row.file.body;
  },
  filename: (row: MockExport) => `skipa-${row.dataset}-${row.createdAt.slice(0, 10)}.csv`,
};
