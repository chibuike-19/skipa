// Store · Receipts (SD-Receipts, SD-02, SD-05, CS-01), as apps/api transactions/service.ts: the
// person's branches only (head office: the organisation), newest first; `q` matches the start of a
// receipt number, order number or Paystack reference; status and channel are exact; amounts in
// kobo; dates are WAT days; a cursor pages. A receipt's trace adds its order, payment, POS posting,
// exit checks, refund, chargebacks, payout and timeline. Stores never see the shopper's phone.
import { applyBps, kobo } from '@skipa/domain/money';
import { addWatDays, parseWatDate, startOfWatDay, TimeError, watDate } from '@skipa/domain/time';

import { apiError, json, mock, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import { storeSales, type MockSale } from '../receipts.ts';
import { branchById, BRANCHES, HEAD_OFFICE, STAFF } from '../seed.ts';

const IK_BRANCH = BRANCHES[1]?.branch.branchId ?? '';
const VI_BRANCH = BRANCHES[2]?.branch.branchId ?? '';
import { auth, storeRefunds } from '../state.ts';

const AS_STORE = { 'X-Skipa-Client': 'store/0.0.0' };
const MANAGER = { surface: 'store', email: STAFF.store.email } as const;
const HEAD = { surface: 'store', email: HEAD_OFFICE.email } as const;
const IKEJA = BRANCHES[1]?.branch.branchId ?? '';
const PAGE = 50;
const MAX_LIMIT = 100;
const EXIT_WINDOW_MS = 30 * 60_000;

/** The API's timeline labels (transactions/service.ts STATUS_LABEL). */
const LABEL = {
  created: 'Order created',
  pending: 'Payment started',
  paid: 'Paid',
  exited: 'Walked out',
  refund_requested: 'Refund requested',
  awaiting_head_office: 'Refund waiting for head office',
  refunded: 'Refunded',
  disputed: 'Chargeback opened',
  chargeback_won: 'Chargeback won',
  chargeback_lost: 'Chargeback lost',
} as const;

const CHANNEL = { card: 'Card', transfer: 'Bank transfer', ussd: 'USSD' } as const;

type User = typeof STAFF.store | typeof HEAD_OFFICE;

function user(): User | Response {
  if (!auth.isSignedIn('store')) return apiError('AUTH-001');
  return auth.storeUser();
}

const branchesOf = (u: User): string[] =>
  BRANCHES.filter(
    (b) =>
      b.branch.organisationId === u.organisationId &&
      (u.role === 'head_office_admin' ||
        (u.branchIds as readonly string[]).includes(b.branch.branchId)),
  ).map((b) => b.branch.branchId);

/** The sale's refund and chargeback as they stand now (the refunds screen may have changed them). */
function linked(sale: MockSale) {
  const branches = [sale.branchId];
  const refund = storeRefunds.list(branches).find((r) => r.receiptNumber === sale.receiptNumber);
  const disputes = storeRefunds.disputes(branches).filter((d) => d.orderId === sale.orderId);
  return { refund, disputes };
}

/** The order status the API would hold: chargebacks, then refunds, then the exit. */
function statusOf(sale: MockSale): string {
  const { refund, disputes } = linked(sale);
  const d = disputes[0];
  if (d !== undefined)
    return d.status === 'won'
      ? 'chargeback_won'
      : d.status === 'lost' || d.status === 'accepted'
        ? 'chargeback_lost'
        : 'disputed';
  if (refund !== undefined && refund.status !== 'declined')
    return refund.status === 'paid'
      ? 'refunded'
      : refund.status === 'awaiting_head_office'
        ? 'awaiting_head_office'
        : 'refund_requested';
  const exit = sale.exitChecks[0];
  return exit !== undefined && (exit.result === 'clear' || exit.result === 'match')
    ? 'exited'
    : 'paid';
}

const flagged = (sale: MockSale) => sale.exitChecks.some((e) => e.decision === 'flagged');

/** Paystack's fee in the mock: 1.5% capped at ₦2,000. */
const feeOf = (total: number) => Math.min(applyBps(kobo(total), 150), 200_000);

/**
 * The shopper as store staff see them (batch 2): a name for one who shares their profile with the
 * store, else the masked number, or Guest. Made up from the receipt number in the mocks; the
 * masked number's last 4 digits are what a 4-digit search matches (batch 11).
 */
const NAMES = ['Ngozi A.', 'Tunde B.', 'Halima S.', 'Kemi O.'] as const;
function shopperOf(sale: MockSale): { label: string; last4: string | null } {
  const n = Number(sale.receiptNumber.replace(/\D/g, ''));
  if (n % 3 === 0) return { label: 'Guest', last4: null };
  const last4 = String(1000 + ((n * 37) % 9000)).slice(-4);
  if (n % 3 === 1) return { label: `Shopper · 803 *** ${last4}`, last4 };
  return { label: NAMES[n % NAMES.length] ?? 'Guest', last4 };
}

/** The latest exit check's result; `waiting` for a flagged basket not checked yet. */
function exitResultOf(sale: MockSale) {
  const latest = sale.exitChecks[0];
  if (latest === undefined) return null;
  return latest.result ?? 'waiting';
}

/** The store list's row: the shared fields plus the order, the exit result and the shopper. */
export function storeListItem(sale: MockSale) {
  return {
    ...listItem(sale),
    orderId: sale.orderId,
    exitResult: exitResultOf(sale),
    shopperLabel: shopperOf(sale).label,
  };
}

/** An amount in naira ("8950", "₦8,950", "8950.50") as kobo, or null. */
function nairaOf(q: string): number | null {
  const t = q.replace(/[₦,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** The Ikeja till has been failing since 19:02 (SA-Overview): its recent sales are queued. */
const IKEJA_FAILING_SINCE_MS = 6 * 60 * 60_000;
/** Stores whose POS takes an end-of-day file (posMode file): Harbour's Victoria Island and Bode's. */
const FILE_BRANCHES = new Set([VI_BRANCH]);

/** The POS posting the API would hold for a sale (gap 82): file stores export, Ikeja is failing. */
export function postingOf(sale: MockSale): {
  status: 'posted' | 'failed' | 'exported';
  attempts: number;
} {
  if (FILE_BRANCHES.has(sale.branchId)) return { status: 'exported', attempts: 1 };
  if (sale.branchId === IK_BRANCH && Date.now() - Date.parse(sale.paidAt) < IKEJA_FAILING_SINCE_MS)
    return { status: 'failed', attempts: 5 };
  return { status: 'posted', attempts: 1 };
}

/** Charged twice: a second Paystack payment for the order, as the shopper's refund says (gap 82). */
const chargedTwice = (sale: MockSale): boolean => linked(sale).refund?.reason === 'charged_twice';

/** Minutes from check-in to the order (gap 83): a few per item, as baskets take. */
const cartMinutes = (sale: MockSale): number => 4 + sale.itemCount + (sale.itemCount % 5);

export function listItem(sale: MockSale) {
  const posting = postingOf(sale);
  return {
    orderId: sale.orderId,
    paymentState: chargedTwice(sale) ? ('charged_twice' as const) : ('confirmed' as const),
    posPostingStatus: posting.status,
    posAttempts: posting.attempts,
    id: sale.receiptId,
    receiptNumber: sale.receiptNumber,
    storeName: branchById(sale.branchId)?.branch.brand.displayName ?? '',
    branchName: sale.branchName,
    issuedAt: sale.paidAt,
    totalKobo: sale.totalKobo,
    status: statusOf(sale),
    itemCount: sale.itemCount,
    channel: sale.channel,
    flagged: flagged(sale),
    phoneMasked: null,
  };
}

export function trace(sale: MockSale) {
  const { refund, disputes } = linked(sale);
  const status = statusOf(sale);
  const exit = sale.exitChecks.find((e) => e.result === 'clear' || e.result === 'match');
  const fee = feeOf(sale.totalKobo);
  const paidDay = watDate(new Date(sale.paidAt));
  const settled = paidDay < watDate(new Date());
  const validUntil = new Date(Date.parse(sale.paidAt) + EXIT_WINDOW_MS).toISOString();
  const at = (iso: string, seconds: number) =>
    new Date(Date.parse(iso) + seconds * 1000).toISOString();

  const posting = postingOf(sale);
  const requestId = `req_${sale.orderId.slice(-12)}`;
  const timeline: { at: string; label: string; actor: string; requestId?: string | null }[] = [
    { at: sale.createdAt, label: LABEL.created, actor: 'Shopper' },
    { at: at(sale.paidAt, -9), label: LABEL.pending, actor: 'Shopper' },
    { at: sale.paidAt, label: LABEL.paid, actor: 'Paystack' },
  ];
  if (exit !== undefined)
    timeline.push({
      at: exit.completedAt ?? exit.startedAt,
      label: LABEL.exited,
      actor: exit.checkerName,
    });
  if (refund !== undefined) {
    timeline.push({ at: refund.createdAt, label: LABEL.refund_requested, actor: 'Shopper' });
    if (refund.needsHeadOffice)
      timeline.push({
        at: at(refund.createdAt, 60),
        label: LABEL.awaiting_head_office,
        actor: 'Store manager',
      });
    if (refund.status === 'paid' && refund.paidAt !== null)
      timeline.push({
        at: refund.paidAt,
        label: LABEL.refunded,
        actor: refund.recordedByName ?? 'Store manager',
      });
  }
  for (const d of disputes) {
    timeline.push({ at: at(sale.paidAt, 2 * 86_400), label: LABEL.disputed, actor: 'Card issuer' });
    if (d.status === 'won' || d.status === 'lost' || d.status === 'accepted')
      timeline.push({
        at: d.dueAt,
        label: d.status === 'won' ? LABEL.chargeback_won : LABEL.chargeback_lost,
        actor: 'Paystack',
      });
  }
  timeline.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  // Each step's own request; the shopper's carry the order's request ID (gap 83).
  timeline.forEach((step, i) => {
    step.requestId =
      i === 0 ? requestId : `req_${sale.orderId.slice(-8)}${String(i).padStart(4, '0')}`;
  });
  const minutes = cartMinutes(sale);

  const brand = branchById(sale.branchId)?.branch.brand;
  return {
    receipt: {
      id: sale.receiptId,
      receiptNumber: sale.receiptNumber,
      orderId: sale.orderId,
      store: brand ?? {},
      branchName: sale.branchName,
      issuedAt: sale.paidAt,
      items: sale.items,
      itemCount: sale.itemCount,
      totalKobo: sale.totalKobo,
      paymentMethod: CHANNEL[sale.channel],
      cardLast4: sale.cardLast4,
      exit: {
        status:
          status === 'refunded'
            ? 'refunded'
            : exit !== undefined
              ? 'used'
              : Date.now() > Date.parse(validUntil)
                ? 'expired'
                : 'valid',
        validUntil,
        usedAt: exit?.completedAt ?? null,
        // The exit code is the shopper's; the dashboard never gets it.
        qrPayload: null,
      },
      refund: refund ?? null,
      rating: null,
      ratingPrompt: false,
    },
    order: {
      id: sale.orderId,
      orderNumber: sale.orderNumber,
      status,
      branchId: sale.branchId,
      items: sale.items,
      itemCount: sale.itemCount,
      totalKobo: sale.totalKobo,
      createdAt: sale.createdAt,
      paidAt: sale.paidAt,
      exitValidUntil: validUntil,
      receiptId: sale.receiptId,
      pendingSince: null,
      pendingTooLong: false,
    },
    requestId,
    checkIn: {
      at: at(sale.createdAt, -minutes * 60),
      branchName: sale.branchName,
      entryPoint: 'store_qr',
      device: 'web · chrome',
      appVersion: '1.4.2',
    },
    cart: { items: sale.itemCount, minutes },
    timeline,
    payment: {
      reference: sale.reference,
      channel: sale.channel,
      amountKobo: sale.totalKobo,
      paystackFeesKobo: fee,
      // Pilot stores pay no Skipa fee (D-21).
      skipaFeeKobo: 0,
      cardBin: sale.cardBin,
      cardLast4: sale.cardLast4,
    },
    exitChecks: sale.exitChecks,
    posPosting:
      posting.status === 'failed'
        ? { status: 'failed', posReference: null, postedAt: null }
        : posting.status === 'exported'
          ? { status: 'exported', posReference: null, postedAt: null }
          : { status: 'posted', posReference: sale.posReference, postedAt: at(sale.paidAt, 2) },
    refund: refund ?? null,
    disputes: disputes.map((d) => ({
      ...d,
      // Paystack's dispute ID, and when the bank decided (gap 83).
      reference: `DSP_${d.id.slice(-6)}`,
      resolvedAt:
        d.status === 'won' || d.status === 'lost' || d.status === 'accepted' ? d.dueAt : null,
    })),
    payout: settled
      ? {
          date: addWatDays(paidDay, 1),
          payoutKobo: sale.totalKobo - fee,
          // The day's settlement: every sale of the branch that day, less Paystack's fees.
          batchKobo: storeSales
            .all()
            .filter((s) => s.branchId === sale.branchId && watDate(new Date(s.paidAt)) === paidDay)
            .reduce((n, s) => n + s.totalKobo - feeOf(s.totalKobo), 0),
          settledOn: addWatDays(paidDay, 1),
        }
      : null,
  };
}

function bad(field: string): Response {
  return apiError('SYS-400', `${field} is not valid`, {}, { field });
}

/**
 * A page of sales in scope, filtered as transactions/service.ts filter(): `q` matches the start of a
 * receipt number, order number or Paystack reference; dates are WAT days; a cursor pages.
 */
export function salesPage(url: URL, inScope: (sale: MockSale) => boolean, store = false): Response {
  const p = (k: string) => {
    const v = url.searchParams.get(k);
    return v === null || v.trim() === '' ? null : v.trim();
  };
  const day = (field: string, next: boolean): Date | null | 'bad' => {
    const v = p(field);
    if (v === null) return null;
    try {
      const d = parseWatDate(v);
      return startOfWatDay(next ? addWatDays(d, 1) : d);
    } catch (e) {
      if (e instanceof TimeError) return 'bad';
      throw e;
    }
  };
  const amount = (field: string): number | null | 'bad' => {
    const v = p(field);
    if (v === null) return null;
    const n = Number(v);
    return Number.isSafeInteger(n) && n >= 0 ? n : 'bad';
  };
  const from = day('from', false);
  const to = day('to', true);
  const min = amount('minKobo');
  const max = amount('maxKobo');
  if (from === 'bad') return bad('from');
  if (to === 'bad') return bad('to');
  if (min === 'bad') return bad('minKobo');
  if (max === 'bad') return bad('maxKobo');
  const limitText = p('limit');
  const limit = limitText === null ? PAGE : Number(limitText);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) return bad('limit');
  const cursor = p('cursor');
  const offset = cursor === null ? 0 : /^o\d+$/.test(cursor) ? Number(cursor.slice(1)) : -1;
  if (offset < 0) return bad('cursor');
  if (getScenario() === 'empty-states') return json({ data: [], nextCursor: null });

  const q = p('q')?.toLowerCase() ?? null;
  const qKobo = q === null ? null : nairaOf(q);
  const qLast4 = q !== null && /^\d{4}$/.test(q) ? q : null;
  const status = p('status');
  const channel = p('channel');
  const matching = storeSales
    .all()
    .filter(inScope)
    .filter(
      (s) =>
        q === null ||
        s.receiptNumber.toLowerCase().startsWith(q) ||
        s.orderNumber.toLowerCase().startsWith(q) ||
        s.reference.toLowerCase().startsWith(q) ||
        // An amount against the order total, and 4 digits against the masked number (batch 11).
        (qKobo !== null && s.totalKobo === qKobo) ||
        (qLast4 !== null && shopperOf(s).last4 === qLast4),
    )
    // The API's filter says bank_transfer for a transfer.
    .filter(
      (s) =>
        channel === null ||
        s.channel === channel ||
        (channel === 'bank_transfer' && s.channel === 'transfer'),
    )
    .filter((s) => min === null || s.totalKobo >= min)
    .filter((s) => max === null || s.totalKobo <= max)
    .filter((s) => from === null || Date.parse(s.paidAt) >= from.getTime())
    .filter((s) => to === null || Date.parse(s.paidAt) < to.getTime());
  const rows = (store ? matching.map(storeListItem) : matching.map(listItem)).filter(
    (r) => status === null || r.status === status,
  );
  const data = rows.slice(offset, offset + limit);
  return json({
    data,
    nextCursor: offset + limit < rows.length ? `o${offset + limit}` : null,
    // The store list's first page counts every receipt the filters match (batch 2).
    ...(store && offset === 0
      ? { totals: { count: rows.length, totalKobo: rows.reduce((t, r) => t + r.totalKobo, 0) } }
      : {}),
  });
}

export const receiptsMocks: MockDefinition[] = [
  mock(
    'listReceipts',
    ({ url }) => {
      const u = user();
      if (u instanceof Response) return u;
      const p = (k: string) => {
        const v = url.searchParams.get(k);
        return v === null || v.trim() === '' ? null : v.trim();
      };
      let branches = branchesOf(u);
      const branchId = p('branchId');
      if (branchId !== null) {
        if (!branches.includes(branchId)) return apiError('AUTH-005', 'not your branch');
        branches = [branchId];
      }
      return salesPage(
        url,
        (s) => s.organisationId === u.organisationId && branches.includes(s.branchId),
        true,
      );
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD, query: { status: 'refund_requested', limit: '5' } },
      {
        headers: AS_STORE,
        signIn: HEAD,
        query: { q: 'lk-048', channel: 'card', from: '2026-01-01' },
      },
      { headers: AS_STORE, signIn: MANAGER, query: { q: '₦8,950' } },
      { headers: AS_STORE, signIn: MANAGER, query: { q: '1180' } },
      { headers: AS_STORE, signIn: MANAGER, query: { branchId: IKEJA } },
      { headers: AS_STORE, signIn: MANAGER, query: { from: 'yesterday' } },
      {},
    ],
  ),
  mock(
    'getReceiptTrace',
    ({ params }) => {
      const u = user();
      if (u instanceof Response) return u;
      const sale = storeSales.byReceiptId(params.receiptId ?? '');
      if (
        sale === undefined ||
        sale.organisationId !== u.organisationId ||
        !branchesOf(u).includes(sale.branchId)
      )
        return apiError('SYS-404', 'no such receipt');
      return json(trace(sale) as never);
    },
    [
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { receiptId: '0193a1f2-7777-7000-8000-000000000001' },
      },
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { receiptId: '0193a1f2-7777-7000-8000-000000000118' },
      },
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { receiptId: '0193a1f2-7777-7000-8000-000000000122' },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { receiptId: '0193a1f2-7777-7000-8000-000000000199' },
      },
    ],
  ),
];
