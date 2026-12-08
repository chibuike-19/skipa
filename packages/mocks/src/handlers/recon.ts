// Store · Reconciliation (SD-Recon), as apps/api recon/service.ts and pos/service.ts: managers and
// head office read; only head office resolves an item (recon.resolve). A manager sees their
// branches; head office the organisation, and the payout (a whole-store figure) only without a
// branch filter.
import { addWatDays, parseWatDate, TimeError, watDate, type WatDate } from '@skipa/domain/time';
import { HttpResponse } from 'msw';

import {
  apiError,
  empty,
  json,
  mock,
  newRequestId,
  readJson,
  type MockDefinition,
} from '../http.ts';
import { storeCatalogue, WEIGHTS_JOB_MS } from '../catalogue.ts';
import { getScenario } from '../scenarios.ts';
import { recon, RETRYABLE, type MockPosFile, type MockReconItem } from '../recon.ts';
import { branchById, BRANCHES, HEAD_OFFICE, STAFF } from '../seed.ts';
import { auth } from '../state.ts';

const AS_STORE = { 'X-Skipa-Client': 'store/0.0.0' };
const MANAGER = { surface: 'store', email: STAFF.store.email } as const;
const HEAD = { surface: 'store', email: HEAD_OFFICE.email } as const;
const LEKKI = BRANCHES[0]?.branch.branchId ?? '';
const IKEJA = BRANCHES[1]?.branch.branchId ?? '';
const DEFAULT_DAYS = 14;
const PAGE = 50;
/** Seeded rows (recon.ts). */
const IK_POS_MISSING = '0193a1f2-8888-7000-8000-000000000001';
const LK_PRICE = '0193a1f2-8888-7000-8000-000000000003';
const RESOLVED = '0193a1f2-8888-7000-8000-000000000005';
const IK_SALES_FILE = '0193a1f2-6767-7000-8000-000000000001';
const PRODUCTS_FILE = '0193a1f2-6767-7000-8000-000000000004';

type User = typeof STAFF.store | typeof HEAD_OFFICE;

function user(): User | Response {
  if (!auth.isSignedIn('store')) return apiError('AUTH-001');
  return auth.storeUser();
}

const head = (u: User) => u.role === 'head_office_admin';
const mine = (u: User) => u.branchIds as readonly string[];

function day(field: string, value: string | null): WatDate | null | Response {
  if (value === null || value === '') return null;
  try {
    return parseWatDate(value);
  } catch (e) {
    if (e instanceof TimeError)
      return apiError('SYS-400', `${field} must be a date like 2026-12-01`, {}, { field });
    throw e;
  }
}

/** Items a person may see: head office all; managers their branches' (recon/service.ts). */
const visible = (u: User, i: MockReconItem) =>
  i.organisationId === u.organisationId &&
  (head(u) || (i.branchId !== null && mine(u).includes(i.branchId)));

function itemOut(i: MockReconItem) {
  return {
    id: i.id,
    subjectType: i.subjectType,
    subjectId: i.subjectId,
    reference: i.reference,
    amountKobo: i.amountKobo,
    cause: i.cause,
    detail: i.detail,
    status: i.status,
    receiptOk: i.receiptOk,
    posOk: i.posOk,
    paystackOk: i.paystackOk,
    liability: i.liability,
    branchId: i.branchId,
    branchName: i.branchId === null ? null : (branchById(i.branchId)?.branch.branchName ?? null),
    businessDate: i.businessDate,
  };
}

function fileOut(f: MockPosFile) {
  return {
    id: f.id,
    kind: f.kind,
    direction: f.direction,
    businessDate: f.businessDate,
    status: f.status,
    rowCount: f.rowCount,
    createdAt: f.createdAt,
    downloadUrl: null,
  };
}

const visibleFile = (u: User, f: MockPosFile) =>
  f.organisationId === u.organisationId &&
  (head(u) || f.branchId === null || mine(u).includes(f.branchId));

export const reconMocks: MockDefinition[] = [
  mock(
    'listReconDays',
    ({ url }) => {
      const u = user();
      if (u instanceof Response) return u;
      const today = watDate(new Date());
      const to = day('to', url.searchParams.get('to'));
      if (to instanceof Response) return to;
      const end = to ?? today;
      const from = day('from', url.searchParams.get('from'));
      if (from instanceof Response) return from;
      const start = from ?? addWatDays(end, 1 - DEFAULT_DAYS);
      if (start > end) return apiError('SYS-400', 'from is after to', {}, { field: 'from' });
      const branchId = url.searchParams.get('branchId');
      let branches: string[] | null;
      if (branchId !== null && branchId !== '') {
        if (!head(u) && !mine(u).includes(branchId)) return apiError('AUTH-005', 'not your branch');
        branches = [branchId];
      } else branches = head(u) ? null : [...mine(u)];
      if (u.organisationId !== BRANCHES[0]?.branch.organisationId) return json([]);
      const inScope = (b: string | null) =>
        branches === null || (b !== null && branches.includes(b));
      const dates = [...new Set(recon.days().map((d) => d.date))]
        .filter((d) => d >= start && d <= end)
        .sort()
        .reverse();
      return json(
        dates.map((date) => {
          const rows = recon.days().filter((d) => d.date === date && inScope(d.branchId));
          const items = recon.items().filter((i) => i.businessDate === date && inScope(i.branchId));
          const open = items.filter((i) => i.status === 'open').length;
          const report = recon.payout(date);
          const reportStatus = report?.status ?? 'awaiting_payout';
          return {
            date,
            receipts: rows.reduce((n, r) => n + r.receipts, 0),
            salesKobo: rows.reduce((n, r) => n + r.salesKobo, 0),
            posSalesKobo: rows.reduce((n, r) => n + r.posSalesKobo, 0),
            payoutKobo:
              branches === null && report !== undefined && reportStatus !== 'awaiting_payout'
                ? report.payoutKobo
                : null,
            unmatched: open,
            status:
              open > 0
                ? 'mismatch'
                : items.length > 0
                  ? 'resolved'
                  : reportStatus === 'tied'
                    ? 'matched'
                    : 'awaiting_payout',
          };
        }),
      );
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD },
      { headers: AS_STORE, signIn: HEAD, query: { branchId: IKEJA, from: '2026-11-01' } },
      { headers: AS_STORE, signIn: MANAGER, query: { branchId: IKEJA } },
      { headers: AS_STORE, signIn: MANAGER, query: { from: 'last week' } },
    ],
  ),
  mock(
    'getReconSummary',
    ({ url }) => {
      // The last 30 days at the branches in view (gap 44): baskets, and those that never had an
      // unmatched item; this month's Skipa fees for head office (a whole-store figure).
      const u = user();
      if (u instanceof Response) return u;
      const branchId = url.searchParams.get('branchId');
      if (
        branchId !== null &&
        !(head(u)
          ? BRANCHES.some(
              (b) => b.branch.branchId === branchId && b.branch.organisationId === u.organisationId,
            )
          : mine(u).includes(branchId))
      )
        return apiError('AUTH-005', 'not your branch');
      const today = watDate(new Date());
      const from = addWatDays(today, -30);
      const ours = (id: string | null) =>
        id !== null &&
        (branchId === null ? head(u) || mine(u).includes(id) : id === branchId) &&
        branchById(id)?.branch.organisationId === u.organisationId;
      const days = recon.days().filter((d) => d.date >= from && d.date < today && ours(d.branchId));
      const orders =
        getScenario() === 'empty-states' ? 0 : days.reduce((n, d) => n + d.receipts, 0);
      const missed = new Set(
        recon
          .items()
          .filter(
            (i) => i.subjectType !== 'settlement' && i.businessDate >= from && ours(i.branchId),
          )
          .map((i) => i.subjectId),
      ).size;
      const matchedFirstTime = Math.max(orders - missed, 0);
      const month = today.slice(0, 7);
      return json({
        from: new Date(`${from}T00:00:00+01:00`).toISOString(),
        orders,
        matchedFirstTime,
        matchedFirstTimeBps: orders === 0 ? null : Math.floor((matchedFirstTime * 10_000) / orders),
        openItems: recon
          .items()
          .filter((i) => visible(u, i) && i.status === 'open')
          .filter((i) => branchId === null || i.branchId === branchId).length,
        month,
        skipaFeesThisMonthKobo: head(u)
          ? recon
              .payouts()
              .filter((p) => p.date.startsWith(month))
              .reduce((n, p) => n + p.skipaFeeKobo, 0)
          : null,
      });
    },
    [
      { headers: AS_STORE, signIn: HEAD },
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: MANAGER, query: { branchId: IKEJA } },
      { headers: AS_STORE, signIn: HEAD, query: { branchId: LEKKI } },
    ],
  ),

  mock(
    'listReconItems',
    ({ url }) => {
      const u = user();
      if (u instanceof Response) return u;
      const date = day('date', url.searchParams.get('date'));
      if (date instanceof Response) return date;
      const status = url.searchParams.get('status');
      if (status !== null && status !== 'open' && status !== 'resolved')
        return apiError('SYS-400', 'status is open or resolved', {}, { field: 'status' });
      const cursor = url.searchParams.get('cursor');
      const offset = cursor === null ? 0 : /^o\d+$/.test(cursor) ? Number(cursor.slice(1)) : -1;
      if (offset < 0) return apiError('SYS-400', 'bad cursor', {}, { field: 'cursor' });
      const rows = recon
        .items()
        .filter((i) => visible(u, i))
        .filter((i) => date === null || i.businessDate === date)
        .filter((i) => status === null || i.status === status);
      return json({
        data: rows.slice(offset, offset + PAGE).map(itemOut),
        nextCursor: offset + PAGE < rows.length ? `o${offset + PAGE}` : null,
      });
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD, query: { status: 'open' } },
      { headers: AS_STORE, signIn: HEAD, query: { status: 'closed' } },
    ],
  ),
  mock(
    'resolveReconItem',
    async ({ request, params }) => {
      const u = user();
      if (u instanceof Response) return u;
      if (!head(u)) return apiError('AUTH-005', 'missing permission recon.resolve');
      const body = await readJson<{ reason?: string }>(request);
      const reason = body?.reason?.trim() ?? '';
      if (reason.length < 10)
        return apiError(
          'SYS-400',
          'give a reason of at least 10 characters',
          {},
          { field: 'reason' },
        );
      const found = recon.item(params.itemId ?? '');
      if (found === undefined || !visible(u, found)) return apiError('SYS-404', 'no such item');
      if (found.status !== 'open') return apiError('SYS-409', 'this item is already resolved');
      const resolved = recon.resolve(found.id, reason);
      return resolved === undefined ? apiError('SYS-404') : json(itemOut(resolved));
    },
    [
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { itemId: LK_PRICE },
        body: { reason: 'Shopper refunded the ₦1,200 difference at the desk.' },
      },
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { itemId: RESOLVED },
        body: { reason: 'Paid in the next settlement.' },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { itemId: LK_PRICE },
        body: { reason: 'Shopper refunded the difference.' },
      },
    ],
  ),
  mock(
    'retryPosting',
    ({ params }) => {
      const u = user();
      if (u instanceof Response) return u;
      const found = recon.item(params.itemId ?? '');
      if (found === undefined || !visible(u, found)) return apiError('SYS-404', 'no such item');
      if (found.status !== 'open' || !RETRYABLE.has(found.cause))
        return apiError(
          'SYS-409',
          'only open POS items can be retried',
          {},
          { cause: found.cause },
        );
      recon.retry(found.id);
      return empty(202);
    },
    [
      { headers: AS_STORE, signIn: HEAD, params: { itemId: IK_POS_MISSING } },
      { headers: AS_STORE, signIn: HEAD, params: { itemId: LK_PRICE } },
      { headers: AS_STORE, signIn: MANAGER, params: { itemId: IK_POS_MISSING } },
    ],
  ),
  mock(
    'getPayoutReport',
    ({ params }) => {
      const u = user();
      if (u instanceof Response) return u;
      const date = day('date', params.date ?? '');
      if (date instanceof Response) return date;
      const report =
        u.organisationId === BRANCHES[0]?.branch.organisationId && date !== null
          ? recon.payout(date)
          : undefined;
      return report === undefined
        ? apiError('SYS-404', 'no payout report for this day yet')
        : json({ ...report });
    },
    [
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { date: addWatDays(watDate(new Date()), -2) },
      },
      { headers: AS_STORE, signIn: HEAD, params: { date: watDate(new Date()) } },
      { headers: AS_STORE, signIn: HEAD, params: { date: '22 Nov' } },
    ],
  ),
  mock(
    'getShiftClose',
    ({ params, url }) => {
      const u = user();
      if (u instanceof Response) return u;
      const branchId = url.searchParams.get('branchId');
      if (branchId === null || branchId === '')
        return apiError(
          'SYS-400',
          'choose a branch',
          {},
          { field: 'branchId', reason: 'required' },
        );
      const date = day('date', params.date ?? '');
      if (date instanceof Response) return date;
      const branch = BRANCHES.find((b) => b.branch.branchId === branchId);
      if (branch === undefined || branch.branch.organisationId !== u.organisationId)
        return apiError('SYS-404', 'no such branch');
      if (!head(u) && !mine(u).includes(branchId)) return apiError('AUTH-005', 'not your branch');
      const d = recon.days().find((x) => x.date === date && x.branchId === branchId);
      const count = d?.receipts ?? 0;
      const amount = d?.salesKobo ?? 0;
      const card = { count: Math.round(count * 0.64), amountKobo: Math.round(amount * 0.65) };
      const transfer = { count: Math.round(count * 0.27), amountKobo: Math.round(amount * 0.29) };
      return json({
        date,
        branchId,
        sales: { count, amountKobo: amount },
        byChannel: [
          { channel: 'card', ...card },
          { channel: 'transfer', ...transfer },
          {
            channel: 'ussd',
            count: count - card.count - transfer.count,
            amountKobo: amount - card.amountKobo - transfer.amountKobo,
          },
        ],
        refunds: d?.refunds ?? { count: 0, amountKobo: 0 },
        itemsSold: d?.itemsSold ?? 0,
      });
    },
    [
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { date: addWatDays(watDate(new Date()), -1) },
        query: { branchId: LEKKI },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { date: '2026-11-22' },
        query: { branchId: IKEJA },
      },
      { headers: AS_STORE, signIn: HEAD, params: { date: '2026-11-22' } },
    ],
  ),
  mock(
    'getPosHealth',
    () => {
      const u = user();
      if (u instanceof Response) return u;
      const failing = recon.items().some((i) => i.cause === 'pos_missing' && i.status === 'open');
      return json({
        mode: 'api',
        connector: 'mock_pos',
        status: failing ? 'failing' : 'live',
        lastSyncAt: new Date(Date.now() - 3 * 60_000).toISOString(),
        lastSuccessAt: new Date(Date.now() - 3 * 60_000).toISOString(),
        failures24h: failing ? 5 : 0,
        pendingPostings: failing ? 1 : 0,
      });
    },
    [{ headers: AS_STORE, signIn: MANAGER }, {}],
  ),
  mock(
    'listPosFiles',
    () => {
      const u = user();
      if (u instanceof Response) return u;
      return json(
        recon
          .files()
          .filter((f) => visibleFile(u, f))
          .map(fileOut),
      );
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD },
    ],
  ),
  // One file, with its result once processed (gap 32): a weights import's rows applied and
  // refused and the first 20 bad rows; POS files are listed above and carry no result here.
  mock(
    'getPosFile',
    ({ params }) => {
      const u = user();
      if (u instanceof Response) return u;
      const id = params.posFileId ?? '';
      const f = recon.file(id);
      if (f !== undefined && visibleFile(u, f)) return json({ ...fileOut(f), result: null });
      const w = storeCatalogue.weightFile(u, id);
      if (w === undefined) return apiError('SYS-404', 'no such file');
      const done = Date.now() - Date.parse(w.createdAt) >= WEIGHTS_JOB_MS;
      return json({
        id: w.id,
        kind: 'weights',
        direction: 'inbound',
        businessDate: null,
        status: done ? 'processed' : 'received',
        rowCount: w.rowCount,
        createdAt: w.createdAt,
        downloadUrl: null,
        result: done ? { applied: w.applied, rejected: w.rejected, errors: w.errors } : null,
      });
    },
    [
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { posFileId: '0193a1f2-6767-7000-8000-000000000001' },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { posFileId: '0193a1f2-5555-7000-8000-0000000000ff' },
      },
    ],
  ),
  mock(
    'downloadPosFile',
    ({ params }) => {
      const u = user();
      if (u instanceof Response) return u;
      const f = recon.file(params.fileId ?? '');
      if (f === undefined || !visibleFile(u, f)) return apiError('SYS-404', 'no such file');
      // The first download of a generated file is noted.
      if (f.direction === 'outbound' && f.status === 'ready') f.status = 'downloaded';
      const name = `${f.kind}-${f.businessDate ?? 'upload'}.csv`;
      return new HttpResponse(f.csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${name}"`,
          'Cache-Control': 'private, no-store',
          'X-Request-Id': newRequestId(),
        },
      });
    },
    [
      { headers: AS_STORE, signIn: HEAD, params: { fileId: IK_SALES_FILE } },
      { headers: AS_STORE, signIn: MANAGER, params: { fileId: IK_SALES_FILE } },
    ],
  ),
  mock(
    'confirmPosFile',
    ({ params }) => {
      const u = user();
      if (u instanceof Response) return u;
      const f = recon.file(params.fileId ?? '');
      if (f === undefined || !visibleFile(u, f)) return apiError('SYS-404', 'no such file');
      if (f.direction !== 'outbound' || f.kind !== 'sales_refunds')
        return apiError('SYS-409', 'only sales files are confirmed', {}, { kind: f.kind });
      f.status = 'confirmed';
      return empty(204);
    },
    [
      { headers: AS_STORE, signIn: HEAD, params: { fileId: IK_SALES_FILE } },
      { headers: AS_STORE, signIn: HEAD, params: { fileId: PRODUCTS_FILE } },
    ],
  ),
];
