// In-memory state shared by the handlers: orders move pending → paid/failed over (fake-able) time,
// sign-ins last for the tab, and a small bus feeds the SSE stream. `resetState()` gives tests and
// `mocks:validate` a clean start.
import { addKobo, kobo, multiplyKobo } from '@skipa/domain/money';
import { canInvite, surfaceForRole } from '@skipa/domain/rbac';

import { resetLoss } from './analytics.ts';
import { adminBranches, platformOn, resetAdmin } from './admin.ts';
import { resetAudit } from './audit.ts';
import { resetExports } from './exports.ts';
import { resetLoyalty } from './loyalty.ts';
import { resetConfig } from './platformConfig.ts';
import { resetPeople } from './people.ts';
import { resetStoreShoppers } from './shoppers.ts';
import { resetBranding, shopperBrand } from './branding.ts';
import { resetCatalogue } from './catalogue.ts';
import { apiError, resetIdempotency, setRequestGate } from './http.ts';
import { resetSales } from './receipts.ts';
import { resetMoney } from './money.ts';
import { resetTeam } from './team.ts';
import { resetOps } from './ops.ts';
import { resetRecon } from './recon.ts';
import { resetSettings } from './settings.ts';
import { getScenario } from './scenarios.ts';
import {
  BRANCHES,
  branchById,
  CATALOGUE_CATEGORIES,
  fixtures,
  HEAD_OFFICE,
  productById,
  SHOPPER,
  STAFF,
  REFUND_HEAD_OFFICE_KOBO,
  seedStoreAlerts,
  seedStoreDisputes,
  seedStoreFaqs,
  seedStoreRefunds,
  seedStoreStaff,
  seedStoreTickets,
  FIRST_REPLY_MINUTES,
  type SeedStoreTicket,
  type SeedDispute,
  type SeedFaq,
  type SeedStaffMember,
  type StoreAlert,
  type Surface,
} from './seed.ts';

type Nullable<T, K extends keyof T> = Omit<T, K> & { [P in K]: string | null };
type Order = Nullable<
  typeof fixtures.orderPending,
  'paidAt' | 'exitValidUntil' | 'receiptId' | 'pendingSince'
> & {
  status: string;
  pendingTooLong: boolean;
};
type Refund = Omit<
  typeof fixtures.refund,
  'paymentMethod' | 'paidAt' | 'recordedByName' | 'declineReason' | 'note' | 'ticketId'
> & {
  status: string;
  note: string | null;
  declineReason: string | null;
  paymentMethod: string | null;
  paidAt: string | null;
  recordedByName: string | null;
  ticketId: string | null;
};
type Receipt = Omit<typeof fixtures.receipt, 'exit' | 'rating' | 'refund'> & {
  exit: Nullable<typeof fixtures.receipt.exit, 'usedAt'>;
  rating: number | null;
  refund: Refund | null;
};
type OrderItem = (typeof fixtures.orderPending.items)[number];

type Shopper = {
  id: string;
  name: string;
  phoneMasked: string;
  email: string | null;
  avatar: 'tomi' | 'mimi' | 'ata' | 'lubo' | 'sardi';
  emailReceipts: boolean;
  starsTotal: number;
  marketingConsent: boolean;
};

export type OtpPurpose = 'shopper_register' | 'shopper_sign_in' | 'staff_sign_in' | 'admin_sign_in';

interface Challenge {
  surface: Surface;
  destination: string;
  purpose: OtpPurpose;
  failures: number;
}

/** Wrong codes allowed per challenge before AUTH-004 (contract: 5 attempts per challenge). */
export const MAX_CODE_ATTEMPTS = 5;

export const PAYMENT_SETTLE_MS = 4_000;
export const PENDING_TOO_LONG_MS = 120_000;
const EXIT_WINDOW_MS = 30 * 60_000;

export interface RealtimeMessage {
  id: string;
  channel: string;
  type: string;
  at: string;
  data: Record<string, unknown>;
}

type Listener = (event: RealtimeMessage) => void;

interface State {
  orders: Map<string, Order>;
  receipts: Map<string, Receipt>;
  challenges: Map<string, Challenge>;
  signedIn: Set<Surface>;
  /** Who is signed in to the store dashboard: the manager (Bisi) or head office (Femi). */
  storeUser: StoreUser;
  /** Dashboard and email alerts for the organisation (AD-05), by ID. */
  storeAlerts: Map<string, StoreAlert>;
  /** Branches switched off from the dashboard (SD-03): branch ID → by whom and why. */
  switchedOff: Map<string, { at: string; by: string; reason: string }>;
  /** Registration tokens from verifyOtp(shopper_register) → the phone they verified. */
  registrations: Map<string, string>;
  /** The signed-in shopper (registration or sign-in), changed by updateMe. */
  shopper: Shopper;
  orderSeq: number;
  /** Refund requests, by ID; `refundRequests` maps clientRequestId → refund ID (replays). */
  refunds: Map<string, Refund>;
  refundRequests: Map<string, string>;
  /** Every refund the store dashboard sees (seeded and requested here), by ID, with its branch. */
  storeRefunds: Map<string, { refund: Refund; branchId: string }>;
  /** Other shoppers' tickets in the store inbox (seeded), and every ticket's store-only details. */
  storeTickets: Map<string, MockTicket>;
  ticketMeta: Map<string, SeedStoreTicket['meta']>;
  /** Chargebacks (PY-09), by ID, with their branch. */
  disputes: Map<string, SeedDispute>;
  /** Ratings given, by receipt (SH-24). */
  ratings: Map<string, { score: number; comment?: string }>;
  /** Receipts emailed (SH-21): receipt ID → address. */
  emailed: Map<string, string>;
  /** Support tickets opened in this tab, their messages, and replays by client ID. */
  tickets: Map<string, MockTicket>;
  messages: Map<string, MockMessage[]>;
  clientIds: Map<string, string>;
  /** Check-ins in this tab: session → branch, so orders are placed where the shopper is. */
  sessions: Map<string, string>;
  /** Exit checks opened in this tab (F4), and when the exit checker's shift began. */
  exitChecks: Map<string, MockExitCheck>;
  shiftStartedAt: string | null;
  /** Exit mismatches a manager marked resolved (EX-06), by check ID. */
  mismatchResolutions: Map<string, MismatchResolution>;
  /** The organisation's staff (RB-03), by ID; removed people stay so they can be invited back. */
  staff: Map<string, MockStaffMember>;
  /** Each organisation's FAQs (HP-02), by FAQ ID, in the order they were added. */
  faqs: Map<string, SeedFaq>;
  /** Not-found and not-included scans the phones reported (by clientEventId: replays are harmless). */
  unknownBarcodes: Map<string, UnknownBarcode>;
  listeners: Set<Listener>;
  timers: Set<ReturnType<typeof setTimeout>>;
}

/** Ticket numbers handed out in this tab (T-LK-1043, …). */
let ticketSeq = 1042;

/** The tab's own store sign-in, kept while a "view as store" runs (see the request gate). */
let beforeView: { signedIn: boolean; user: StoreUser } | null = null;

const state: State = {
  orders: new Map(),
  receipts: new Map(),
  challenges: new Map(),
  signedIn: new Set(),
  storeUser: STAFF.store,
  storeAlerts: new Map(),
  switchedOff: new Map(),
  registrations: new Map(),
  shopper: { ...SHOPPER },
  orderSeq: 4815,
  unknownBarcodes: new Map(),
  sessions: new Map(),
  refunds: new Map(),
  refundRequests: new Map(),
  storeRefunds: new Map(),
  disputes: new Map(),
  storeTickets: new Map(),
  ticketMeta: new Map(),
  ratings: new Map(),
  emailed: new Map(),
  tickets: new Map(),
  messages: new Map(),
  clientIds: new Map(),
  listeners: new Set(),
  timers: new Set(),
  exitChecks: new Map(),
  shiftStartedAt: null,
  mismatchResolutions: new Map(),
  staff: new Map(),
  faqs: new Map(),
};

/** Each person's signed-in devices, made from their `activeSessions` count when first asked for. */
const staffSessions = new Map<string, MockStaffSession[]>();

/** Switch-offs that have ended in this tab, by branch. */
const lastSwitches = new Map<
  string,
  { offAt: string; onAt: string | null; byName: string; reason: string }
>();

/** Questions asked in the help chat (help_questions), seeded in resetState. */
const helpQuestions: HelpQuestion[] = [];

export function resetState(): void {
  for (const t of state.timers) clearTimeout(t);
  state.timers.clear();
  beforeView = null;
  state.orders = new Map<string, Order>([[fixtures.orderPending.id, { ...fixtures.orderPending }]]);
  state.receipts = new Map<string, Receipt>([
    [fixtures.receipt.id, structuredClone(fixtures.receipt)],
  ]);
  state.challenges.clear();
  state.signedIn.clear();
  state.storeUser = STAFF.store;
  state.storeAlerts = new Map(seedStoreAlerts().map((a) => [a.id, a]));
  state.switchedOff.clear();
  state.registrations.clear();
  state.shopper = { ...SHOPPER };
  state.orderSeq = 4815;
  state.unknownBarcodes.clear();
  state.sessions.clear();
  state.refunds.clear();
  state.refundRequests.clear();
  state.storeRefunds = new Map(seedStoreRefunds().map((r) => [r.refund.id, r]));
  state.mismatchResolutions.clear();
  state.disputes = new Map(seedStoreDisputes().map((d) => [d.dispute.id, d]));
  state.ratings.clear();
  state.emailed.clear();
  state.tickets.clear();
  state.messages.clear();
  {
    const seeds = seedStoreTickets();
    state.storeTickets = new Map(seeds.map((t) => [t.ticket.id, { ...t.ticket }]));
    state.ticketMeta = new Map(seeds.map((t) => [t.ticket.id, structuredClone(t.meta)]));
    for (const t of seeds) state.messages.set(t.ticket.id, [...t.messages]);
  }
  state.clientIds.clear();
  state.exitChecks.clear();
  state.shiftStartedAt = null;
  state.faqs = new Map(seedStoreFaqs().map((f) => [f.faq.id, structuredClone(f)]));
  helpQuestions.length = 0;
  helpQuestions.push(...seedHelpQuestions());
  state.staff = new Map(seedStoreStaff().map((m) => [m.id, { ...m, branchIds: [...m.branchIds] }]));
  staffSessions.clear();
  lastSwitches.clear();
  ticketSeq = 1042;
  resetCatalogue();
  resetSettings();
  resetBranding();
  resetLoss();
  resetExports();
  resetStoreShoppers();
  resetPeople();
  resetAudit();
  resetSales();
  resetRecon();
  resetMoney();
  resetIdempotency();
  resetAdmin();
  resetConfig();
  resetLoyalty();
  resetTeam();
  resetOps();
}
resetState();

// ---------- realtime bus ----------

export function subscribe(listener: Listener): () => void {
  state.listeners.add(listener);
  return () => state.listeners.delete(listener);
}

/** To a branch's dashboard and its organisation's head office (AD §6.11 channels). */
export function publishToBranch(
  branchId: string,
  type: string,
  data: Record<string, unknown>,
): void {
  publish(`branch:${branchId}`, type, data);
  const org = branchById(branchId)?.branch.organisationId;
  if (org !== undefined) publish(`org:${org}`, type, data);
}

/**
 * The phone in this tab: its `device:<id>` and `shopper:<id>` channels (AD §6.11). The mocks have
 * one shopper, so a stream on either hears everything meant for them.
 */
export const OWN_CHANNEL = 'own';

export function publish(channel: string, type: string, data: Record<string, unknown>): void {
  const event: RealtimeMessage = {
    id: crypto.randomUUID(),
    channel,
    type,
    at: new Date().toISOString(),
    data,
  };
  for (const l of state.listeners) l(event);
}

// ---------- sign-in ----------

/** The signed-in organisation's plan; the `paid-plan` scenario puts Adunni Mart on the paid plan. */
export const storePlan = (user: { plan: 'pilot' | 'paid' }): 'pilot' | 'paid' =>
  getScenario() === 'paid-plan' ? 'paid' : user.plan;

/** The dashboard user: a manager or head office (a Skipa team member viewing as head office). */
export type StoreUser = typeof STAFF.store | typeof HEAD_OFFICE;

/** The token the admin mock's startViewAs gives: `mock-view-as.<organisationId>.<branchId|all>`. */
export const viewAsToken = (organisationId: string, branchId: string | null): string =>
  `mock-view-as.${organisationId}.${branchId ?? 'all'}`;
const VIEW_AS = /^Bearer mock-view-as\.([0-9a-f-]{36})\.([0-9a-f-]{36}|all)$/i;
const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// SA-03: a view-as session acts as the store's head office (one branch if chosen) and every write
// is refused before any route. The mocks hold one store's data (Adunni Mart's head office).

setRequestGate((request) => {
  if (request.headers.get('X-Skipa-Client')?.split('/')[0] !== 'store') return null;
  const m = VIEW_AS.exec(request.headers.get('Authorization') ?? '');
  if (m === null) {
    // Back to the tab's own session: whatever it was before the view.
    if (beforeView !== null) {
      if (!beforeView.signedIn) state.signedIn.delete('store');
      state.storeUser = beforeView.user;
      beforeView = null;
    }
    return null;
  }
  if (WRITES.has(request.method)) return apiError('AUTH-008', 'view as store is read-only');
  beforeView ??= { signedIn: state.signedIn.has('store'), user: state.storeUser };
  const branch = m[2] ?? 'all';
  state.signedIn.add('store');
  state.storeUser = {
    ...HEAD_OFFICE,
    id: STAFF.admin.id,
    name: STAFF.admin.name,
    email: STAFF.admin.email,
    branchIds: branch === 'all' ? HEAD_OFFICE.branchIds : [branch],
    // Head office's shape with the Skipa team member's name: the handlers read it as head office.
  } as unknown as typeof HEAD_OFFICE;
  return null;
});

export const auth = {
  startChallenge(surface: Surface, destination: string, purpose: OtpPurpose): string {
    const id = crypto.randomUUID();
    state.challenges.set(id, { surface, destination, purpose, failures: 0 });
    return id;
  },
  challenge: (id: string) => state.challenges.get(id),
  /** A correct code works once. */
  spendChallenge: (id: string) => state.challenges.delete(id),
  /** Counts a wrong code; true once the challenge is locked (AUTH-004). */
  failAttempt(id: string): boolean {
    const c = state.challenges.get(id);
    if (c === undefined) return false;
    c.failures += 1;
    return c.failures >= MAX_CODE_ATTEMPTS;
  },
  isLocked: (id: string) => (state.challenges.get(id)?.failures ?? 0) >= MAX_CODE_ATTEMPTS,
  startRegistration(phone: string): string {
    const token = `reg.${crypto.randomUUID()}`;
    state.registrations.set(token, phone);
    return token;
  },
  /** Completes registration: the phone becomes a signed-in shopper with these details. */
  completeRegistration(
    token: string,
    details: { name: string; email?: string; emailReceipts?: boolean; marketingConsent: boolean },
  ): boolean {
    const phone = state.registrations.get(token);
    if (phone === undefined) return false;
    state.registrations.delete(token);
    state.shopper = {
      ...SHOPPER,
      name: details.name,
      phoneMasked: `+234 *** *** ${phone.slice(-4)}`,
      email: details.email ?? null,
      emailReceipts: details.emailReceipts ?? details.email !== undefined,
      marketingConsent: details.marketingConsent,
      avatar: 'tomi',
      starsTotal: 2,
    };
    state.signedIn.add('shopper');
    return true;
  },
  shopper: (): Shopper => state.shopper,
  updateShopper(patch: Partial<Shopper>): Shopper {
    state.shopper = { ...state.shopper, ...patch };
    return state.shopper;
  },
  signIn: (surface: Surface, destination?: string) => {
    state.signedIn.add(surface);
    if (surface === 'store')
      state.storeUser =
        destination?.toLowerCase() === HEAD_OFFICE.email ? HEAD_OFFICE : STAFF.store;
    // An exit checker's shift starts when they sign in (RB-06, EX-06).
    if (surface === 'exit') {
      state.shiftStartedAt = new Date().toISOString();
      state.exitChecks.clear();
    }
  },
  signOut: (surface: Surface) => state.signedIn.delete(surface),
  isSignedIn: (surface: Surface) => state.signedIn.has(surface),
  /** The dashboard user (only meaningful while the store surface is signed in). */
  storeUser: () => state.storeUser,
};

// ---------- store dashboard (F5) ----------

/**
 * Skipa is off at this branch: switched off from the dashboard or by Skipa (one branch or the
 * whole platform, SA-05), or the scenario (Lekki).
 */
export function branchSwitchedOff(branchId: string): boolean {
  if (!platformOn() || state.switchedOff.has(branchId)) return true;
  return getScenario() === 'branch-switched-off' && branchById(branchId)?.code === 'LK';
}

export const branchSwitch = {
  /** Who switched a branch off, when and why (the scenario's Lekki: 44 minutes ago). */
  info(branchId: string): { at: string; by: string; reason: string } | null {
    const off = state.switchedOff.get(branchId);
    if (off !== undefined) return off;
    if (!branchSwitchedOff(branchId)) return null;
    return {
      at: new Date(Date.now() - 44 * 60_000).toISOString(),
      by: STAFF.store.name,
      reason: 'POS down at the tills',
    };
  },
  off(branchId: string, by: string, reason: string): void {
    if (!state.switchedOff.has(branchId))
      state.switchedOff.set(branchId, { at: new Date().toISOString(), by, reason });
    publishToBranch(branchId, 'branch.status', { branchId });
  },
  /**
   * The last time the branch was switched off (from the audit log in the API): while it's off,
   * this one, still open; otherwise the last that ended. Lekki's is the canvas's 14 Nov, 18:02.
   */
  last(
    branchId: string,
  ): { offAt: string; onAt: string | null; byName: string; reason: string } | null {
    const off = branchSwitch.info(branchId);
    if (off !== null) return { offAt: off.at, onAt: null, byName: off.by, reason: off.reason };
    const ended = lastSwitches.get(branchId);
    if (ended !== undefined) return ended;
    if (branchById(branchId)?.code !== 'LK') return null;
    const offAt = new Date(Date.now() - 24 * 86_400_000);
    offAt.setUTCHours(17, 2, 0, 0);
    return {
      offAt: offAt.toISOString(),
      onAt: new Date(offAt.getTime() + 38 * 60_000).toISOString(),
      byName: STAFF.store.name,
      reason: 'POS down',
    };
  },
  on(branchId: string): void {
    const off = state.switchedOff.get(branchId);
    if (off !== undefined)
      lastSwitches.set(branchId, {
        offAt: off.at,
        onAt: new Date().toISOString(),
        byName: off.by,
        reason: off.reason,
      });
    state.switchedOff.delete(branchId);
    publishToBranch(branchId, 'branch.status', { branchId });
  },
};

export const storeAlerts = {
  /** Alerts in the user's branches (organisation-wide ones have no branch), newest first. */
  list(branchIds: readonly string[]): StoreAlert[] {
    return [...state.storeAlerts.values()]
      .filter((a) => a.branchId === null || branchIds.includes(a.branchId))
      .sort((a, b) => Date.parse(b.firstSeenAt) - Date.parse(a.firstSeenAt));
  },
  get: (id: string): StoreAlert | undefined => state.storeAlerts.get(id),
};

// ---------- support (HP-01–14) ----------

export interface MockTicket {
  id: string;
  ticketNumber: string;
  status: 'new' | 'in_progress' | 'waiting_for_shopper' | 'resolved';
  category: string;
  branchId: string;
  storeName: string;
  orderId: string | null;
  lastMessageAt: string;
  unreadForShopper: boolean;
  createdAt: string;
  resolvedAt: string | null;
  rating: number | null;
}

export interface MockMessage {
  id: string;
  authorType: 'shopper' | 'store' | 'skipa' | 'bot' | 'system';
  authorName?: string;
  body: string;
  /** Store-only notes; the shopper never sees them. */
  internalNote?: boolean;
  createdAt: string;
}

export function createTicket(input: {
  branchId: string;
  storeName: string;
  code: string;
  orderId: string | null;
  category: string;
  message: string;
  clientRequestId: string;
}): MockTicket {
  const replay = state.clientIds.get(input.clientRequestId);
  const existing = replay === undefined ? undefined : state.tickets.get(replay);
  if (existing !== undefined) return existing;
  ticketSeq += 1;
  const now = new Date().toISOString();
  const ticket: MockTicket = {
    id: crypto.randomUUID(),
    ticketNumber: `T-${input.code}-${String(ticketSeq)}`,
    status: 'new',
    category: input.category,
    branchId: input.branchId,
    storeName: input.storeName,
    orderId: input.orderId,
    lastMessageAt: now,
    unreadForShopper: false,
    createdAt: now,
    resolvedAt: null,
    rating: null,
  };
  state.tickets.set(ticket.id, ticket);
  state.clientIds.set(input.clientRequestId, ticket.id);
  const receipt = [...state.receipts.values()].find((r) => r.orderId === input.orderId);
  const order = input.orderId === null ? undefined : state.orders.get(input.orderId);
  state.ticketMeta.set(ticket.id, {
    context: {
      capturedAt: now,
      category: input.category,
      registered: true,
      order:
        order === undefined
          ? null
          : {
              orderNumber: order.orderNumber,
              status: order.status,
              totalKobo: order.totalKobo,
              paidAt: order.paidAt,
              receiptNumber: receipt?.receiptNumber ?? null,
            },
    },
    firstReplyDueAt: new Date(Date.parse(now) + FIRST_REPLY_MINUTES * 60_000).toISOString(),
    firstRepliedAt: null,
    escalatedAt: null,
  });
  publishToBranch(input.branchId, 'ticket.updated', { ticketId: ticket.id });
  state.messages.set(ticket.id, [
    { id: crypto.randomUUID(), authorType: 'shopper', body: input.message, createdAt: now },
  ]);
  return ticket;
}

export const ticketsOpened = (): MockTicket[] => [...state.tickets.values()];
export const getTicket = (id: string): MockTicket | undefined => state.tickets.get(id);
export const ticketMessages = (id: string): MockMessage[] | undefined => state.messages.get(id);

export function addMessage(
  ticketId: string,
  message: Omit<MockMessage, 'id' | 'createdAt'>,
  clientMessageId?: string,
): MockMessage | undefined {
  const list = state.messages.get(ticketId) ?? [];
  if (clientMessageId !== undefined) {
    const replay = state.clientIds.get(clientMessageId);
    const prior = list.find((m) => m.id === replay);
    if (prior !== undefined) return prior;
  }
  const m: MockMessage = {
    ...message,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  state.messages.set(ticketId, [...list, m]);
  if (clientMessageId !== undefined) state.clientIds.set(clientMessageId, m.id);
  const t = state.tickets.get(ticketId);
  if (t !== undefined) {
    t.lastMessageAt = m.createdAt;
    if (message.authorType === 'store') {
      t.unreadForShopper = true;
      t.status = 'waiting_for_shopper';
    } else if (t.status === 'resolved' || t.status === 'waiting_for_shopper')
      t.status = 'in_progress';
  }
  publish(OWN_CHANNEL, 'ticket.message', { ticketId, messageId: m.id });
  return m;
}

/** The store's reply (`ticket-replied`, or a test): Bisi answers, optionally closing the ticket. */
export function storeReplies(ticketId: string, body: string, resolve = false): void {
  addMessage(ticketId, { authorType: 'store', authorName: 'Bisi K.', body });
  const t = state.tickets.get(ticketId);
  if (t !== undefined && resolve) {
    t.status = 'resolved';
    t.resolvedAt = new Date().toISOString();
    publish(OWN_CHANNEL, 'ticket.updated', { ticketId, status: 'resolved' });
  }
}

export function later(ms: number, run: () => void): void {
  const timer = setTimeout(() => {
    state.timers.delete(timer);
    run();
  }, ms);
  state.timers.add(timer);
}

export function rateTicket(id: string, score: number): boolean {
  const t = state.tickets.get(id);
  if (t === undefined) return false;
  t.rating = score;
  return true;
}

// ---------- shopping sessions ----------

export function recordSession(sessionId: string, branchId: string): void {
  state.sessions.set(sessionId, branchId);
}

export const sessionBranch = (sessionId: string): string | undefined =>
  state.sessions.get(sessionId);

// ---------- unknown barcodes (SH-12, SH-13) ----------

export interface UnknownBarcode {
  clientEventId: string;
  barcode: string;
  reason: 'not_found' | 'category_off' | 'till_only' | 'price_stale' | 'missing_weight';
  typed: boolean;
  scannedAt: string;
}

export function recordUnknownBarcodes(items: readonly UnknownBarcode[]): void {
  for (const item of items) state.unknownBarcodes.set(item.clientEventId, item);
}

export const reportedUnknownBarcodes = (): UnknownBarcode[] => [...state.unknownBarcodes.values()];

// ---------- orders and payments ----------

interface LineInput {
  productId: string;
  quantity: number;
}

export type CreateOrderResult =
  { ok: true; order: Order } | { ok: false; reason: 'unknown_product' | 'not_sellable' };

export function createOrder(
  sessionBranchId: string,
  lines: LineInput[],
  /** The price the API charges for line `index` (scenarios change it). */
  unitPrice: (productId: string, index: number, catalogue: number) => number = (_p, _i, c) => c,
): CreateOrderResult {
  const items: OrderItem[] = [];
  for (const [index, line] of lines.entries()) {
    const product = productById(line.productId);
    if (product === undefined) return { ok: false, reason: 'unknown_product' };
    if (product.status !== 'available') return { ok: false, reason: 'not_sellable' };
    const category = CATALOGUE_CATEGORIES.find((c) => c.id === product.categoryId);
    const unit = kobo(unitPrice(product.id, index, product.priceKobo));
    items.push({
      id: crypto.randomUUID(),
      name: product.name,
      barcode: product.barcode,
      quantity: line.quantity,
      unitPriceKobo: unit,
      lineTotalKobo: multiplyKobo(unit, line.quantity),
      categoryName: category?.name ?? '',
    });
  }
  const code = branchById(sessionBranchId)?.code ?? 'LK';
  state.orderSeq += 1;
  const order: Order = {
    id: crypto.randomUUID(),
    orderNumber: `SKP-${code}-${String(state.orderSeq).padStart(5, '0')}`,
    status: 'created',
    branchId: sessionBranchId,
    items,
    itemCount: items.reduce((n, i) => n + i.quantity, 0),
    totalKobo: addKobo(...items.map((i) => kobo(i.lineTotalKobo))),
    createdAt: new Date().toISOString(),
    paidAt: null,
    exitValidUntil: null,
    receiptId: null,
    pendingSince: null,
    pendingTooLong: false,
  };
  state.orders.set(order.id, order);
  return { ok: true, order };
}

export function getOrder(id: string): Order | undefined {
  const order = state.orders.get(id);
  if (order !== undefined) progress(order);
  return order;
}

/** Paystack popup opened: the order is pending until the (mock) server verifies it. */
export function startPayment(order: Order): void {
  if (order.status === 'created' || order.status === 'failed') {
    order.status = 'pending';
    order.pendingSince = new Date().toISOString();
    order.pendingTooLong = false;
  }
  const timer = setTimeout(() => {
    state.timers.delete(timer);
    progress(order);
  }, PAYMENT_SETTLE_MS);
  state.timers.add(timer);
}

/** Server-side truth for the order, by scenario and elapsed time. Only this ever marks it Paid. */
function progress(order: Order): void {
  if (order.status !== 'pending' || order.pendingSince === null) return;
  const waited = Date.now() - Date.parse(order.pendingSince);
  const scenario = getScenario();
  if (scenario === 'payment-pending-long') {
    order.pendingTooLong = waited >= PENDING_TOO_LONG_MS;
    return;
  }
  if (waited < PAYMENT_SETTLE_MS) return;
  if (scenario === 'payment-failed') {
    order.status = 'failed';
    publish(`order:${order.id}`, 'order.updated', { orderId: order.id, status: order.status });
    return;
  }
  markPaid(order);
}

/**
 * Paystack's late answer (journey P3): the bank confirms an order that has been pending, whatever
 * the scenario, as the API would on the webhook or verify. False when the order isn't pending.
 */
export function settlePayment(orderId: string): boolean {
  const order = state.orders.get(orderId);
  if (order?.status !== 'pending') return false;
  markPaid(order);
  return true;
}

function markPaid(order: Order): void {
  const now = new Date();
  order.status = 'paid';
  order.paidAt = now.toISOString();
  order.exitValidUntil = new Date(now.getTime() + EXIT_WINDOW_MS).toISOString();
  const receipt = issueReceipt(order, now);
  order.receiptId = receipt.id;
  publish(`order:${order.id}`, 'order.updated', { orderId: order.id, status: order.status });
  publish(`order:${order.id}`, 'receipt.issued', { orderId: order.id, receiptId: receipt.id });
  // The dashboard of that branch (and head office) hears it too (SD-01).
  publishToBranch(order.branchId, 'receipt.issued', { orderId: order.id, receiptId: receipt.id });
}

function issueReceipt(order: Order, at: Date): Receipt {
  const branch = branchById(order.branchId);
  const id = crypto.randomUUID();
  const receipt: Receipt = {
    ...structuredClone(fixtures.receipt),
    id,
    receiptNumber: order.orderNumber.replace(/^SKP-/, ''),
    orderId: order.id,
    // The brand live when it was issued: a publish in the dashboard shows on later receipts.
    store: branch === undefined ? fixtures.receipt.store : shopperBrand(branch),
    branchName: branch?.branch.branchName ?? fixtures.receipt.branchName,
    issuedAt: at.toISOString(),
    items: order.items,
    itemCount: order.itemCount,
    totalKobo: order.totalKobo,
    exit: {
      ...fixtures.receipt.exit,
      // Each receipt has its own code, so the exit app's lookup finds this one (AD §6.5 format).
      qrPayload: mockExitToken(id),
      validUntil: new Date(at.getTime() + EXIT_WINDOW_MS).toISOString(),
    },
  };
  state.receipts.set(receipt.id, receipt);
  return receipt;
}

export function getReceipt(id: string): Receipt | undefined {
  return state.receipts.get(id);
}

/** A receipt's exit code in the API's format, `v1.<kid>.<payload>.<signature>` (AD §6.5). */
function mockExitToken(receiptId: string): string {
  const payload = btoa(JSON.stringify({ j: receiptId, b: 'lk' })).replace(/=+$/, '');
  return `v1.k1.${payload.replace(/\+/g, '-').replace(/\//g, '_')}.bW9jaw`;
}

/** The receipt whose exit code this is: the fixture's, or one paid in this tab. */
export function receiptByExitCode(qrPayload: string): Receipt | undefined {
  for (const r of state.receipts.values()) if (r.exit.qrPayload === qrPayload) return r;
  return undefined;
}

/** The receipt with this number (typed at the exit). */
export function receiptByNumber(receiptNumber: string): Receipt | undefined {
  for (const r of state.receipts.values()) if (r.receiptNumber === receiptNumber) return r;
  return undefined;
}

// ---------- exit checks (F4, EX-01–07) ----------

export interface MockExitCheck {
  id: string;
  decision: 'clear' | 'flagged' | 'invalid';
  receiptNumber: string | null;
  randomCheck: boolean;
  expectedWeightGrams: number | null;
  weightRange: { min: number; max: number } | null;
  /** Order item ID → whether it must be ticked (6.5). Every line after a failed weigh (EX-04). */
  items: Map<string, boolean>;
  result: 'clear' | 'match' | 'mismatch' | 'invalid' | null;
  flagReasons: string[];
  actualWeightGrams: number | null;
  notes: string | null;
  startedAt: string;
  completedAt: string | null;
  /** The lookup's answer, served again by getExitCheck while the check is open (a reload). */
  answer: object;
}

export interface MismatchResolution {
  at: string;
  byName: string;
  note: string;
}

export const mismatches = {
  resolution: (checkId: string): MismatchResolution | undefined =>
    state.mismatchResolutions.get(checkId),
  /** As the API does: kept once, its EXIT-006 alert closes and the branch's pages refresh. */
  resolve(checkId: string, branchId: string, byName: string, note: string): boolean {
    if (state.mismatchResolutions.has(checkId)) return false;
    state.mismatchResolutions.set(checkId, { at: new Date().toISOString(), byName, note });
    for (const alert of state.storeAlerts.values())
      if (alert.code === 'EXIT-006' && alert.linkPath?.endsWith(checkId) === true)
        alert.status = 'resolved';
    publishToBranch(branchId, 'exit.check_recorded', { checkId });
    return true;
  },
};

export const exitChecks = {
  add(check: MockExitCheck): void {
    state.exitChecks.set(check.id, check);
  },
  get: (id: string): MockExitCheck | undefined => state.exitChecks.get(id),
  all: (): MockExitCheck[] => [...state.exitChecks.values()],
  shiftStartedAt: (): string => state.shiftStartedAt ?? new Date().toISOString(),
  /** Hand over (RB-06): this checker's shift ends; the next one starts with a clean count. */
  endShift(): void {
    state.exitChecks.clear();
    state.shiftStartedAt = null;
  },
};

/** The exit device cleared this receipt (EX-01): the code is used and the visit is over. */
export function exitReceipt(id: string): Receipt | undefined {
  const receipt = state.receipts.get(id);
  if (receipt === undefined || receipt.exit.status === 'used') return receipt;
  receipt.exit = { ...receipt.exit, status: 'used', usedAt: new Date().toISOString() };
  receipt.ratingPrompt = receipt.rating === null;
  const order = state.orders.get(receipt.orderId);
  if (order !== undefined) order.status = 'exited';
  publish(`order:${receipt.orderId}`, 'exit.check_recorded', {
    orderId: receipt.orderId,
    receiptId: id,
  });
  return receipt;
}

export function rateReceipt(id: string, rating: { score: number; comment?: string }): boolean {
  const receipt = state.receipts.get(id);
  if (receipt === undefined) return false;
  state.ratings.set(id, rating);
  receipt.rating = rating.score;
  receipt.ratingPrompt = false;
  return true;
}

export const ratingFor = (id: string) => state.ratings.get(id);

/** Tests: the shopper's "Did this help?" on the latest question asked at a store (null: not said). */
export const lastHelpFeedback = (): boolean | null | undefined => helpQuestions.at(-1)?.helped;

export function emailReceipt(id: string, to: string): boolean {
  if (!state.receipts.has(id)) return false;
  state.emailed.set(id, to);
  return true;
}

export const emailedTo = (id: string): string | undefined => state.emailed.get(id);

export interface RefundRequestInput {
  reason: string;
  note?: string;
  clientRequestId: string;
  contactEmail?: string;
}

/** A whole-order refund request (SH-22); the same clientRequestId returns the same refund. */
export function requestRefund(
  receiptId: string,
  input: RefundRequestInput,
): Refund | 'exists' | undefined {
  const receipt = state.receipts.get(receiptId);
  if (receipt === undefined) return undefined;
  const replay = state.refundRequests.get(input.clientRequestId);
  if (replay !== undefined) return state.refunds.get(replay);
  if (receipt.refund !== null) return 'exists';
  const refund: Refund = {
    id: crypto.randomUUID(),
    orderId: receipt.orderId,
    receiptNumber: receipt.receiptNumber,
    amountKobo: receipt.totalKobo,
    // Above the branch limit it goes straight to head office (PY-08), as the API does.
    status: receipt.totalKobo > REFUND_HEAD_OFFICE_KOBO ? 'awaiting_head_office' : 'requested',
    reason: input.reason,
    note: input.note ?? null,
    createdAt: new Date().toISOString(),
    needsHeadOffice: receipt.totalKobo > REFUND_HEAD_OFFICE_KOBO,
    declineReason: null,
    paymentMethod: null,
    paidAt: null,
    recordedByName: null,
    ticketId: null,
  };
  // Every refund request opens a conversation with the store (SH-32), listed in Support.
  const order = state.orders.get(receipt.orderId);
  const seed = branchById(order?.branchId ?? '');
  if (seed !== undefined)
    refund.ticketId = createTicket({
      branchId: seed.branch.branchId,
      storeName: `${seed.branch.storeName} ${seed.branch.branchName}`,
      code: seed.code,
      orderId: receipt.orderId,
      category: 'refund',
      message: input.note ?? `Refund requested: ${input.reason.replace(/_/g, ' ')}`,
      clientRequestId: input.clientRequestId,
    }).id;
  state.refunds.set(refund.id, refund);
  state.refundRequests.set(input.clientRequestId, refund.id);
  // The same object: the store's decisions show in the shopper's refund status.
  if (order !== undefined) {
    state.storeRefunds.set(refund.id, { refund, branchId: order.branchId });
    publishToBranch(order.branchId, 'refund.updated', { refundId: refund.id });
  }
  receipt.refund = refund;
  return refund;
}

export const getRefund = (id: string): Refund | undefined => state.refunds.get(id);

/** The store dashboard's refunds (SD-Refunds) and chargebacks; changes reach the branch's channel. */
export const storeRefunds = {
  /** In these branches, newest first (the API's order). */
  list(branchIds: readonly string[]): Refund[] {
    return [...state.storeRefunds.values()]
      .filter((r) => branchIds.includes(r.branchId))
      .map((r) => r.refund)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },
  get: (id: string) => state.storeRefunds.get(id),
  /**
   * After a change: tell the branch, and close the alert about it once it is dealt with
   * (PAY-021 when head office has decided, PAY-022 when the payment is recorded).
   */
  changed(id: string): void {
    const entry = state.storeRefunds.get(id);
    if (entry === undefined) return;
    const { refund, branchId } = entry;
    const done: Record<string, boolean> = {
      'PAY-021': refund.status !== 'awaiting_head_office',
      'PAY-022': refund.status === 'paid' || refund.status === 'declined',
    };
    for (const alert of state.storeAlerts.values())
      if (
        done[alert.code] === true &&
        `${alert.title} ${alert.body}`.includes(refund.receiptNumber)
      )
        alert.status = 'resolved';
    publishToBranch(branchId, 'refund.updated', { refundId: id });
  },
  /**
   * A refund the store starts (HP-11): one per order. The store asking is the store deciding, so it
   * is approved, unless it is above the limit and the person isn't head office (as the API does).
   */
  create(input: {
    headOffice: boolean;
    orderId: string;
    branchId: string;
    receiptNumber: string;
    amountKobo: number;
    reason: string;
    note: string | null;
  }): Refund | 'exists' {
    for (const r of state.storeRefunds.values())
      if (r.refund.orderId === input.orderId) return 'exists';
    const above = input.amountKobo > REFUND_HEAD_OFFICE_KOBO;
    const refund: Refund = {
      id: crypto.randomUUID(),
      orderId: input.orderId,
      receiptNumber: input.receiptNumber,
      amountKobo: input.amountKobo,
      status: above && !input.headOffice ? 'awaiting_head_office' : 'approved',
      reason: input.reason,
      note: input.note,
      createdAt: new Date().toISOString(),
      needsHeadOffice: above,
      declineReason: null,
      paymentMethod: null,
      paidAt: null,
      recordedByName: null,
      ticketId: null,
    };
    state.storeRefunds.set(refund.id, { refund, branchId: input.branchId });
    publishToBranch(input.branchId, 'refund.updated', { refundId: refund.id });
    return refund;
  },
  disputeBranch: (id: string): string => state.disputes.get(id)?.branchId ?? '',
  disputes(branchIds: readonly string[]): SeedDispute['dispute'][] {
    return [...state.disputes.values()]
      .filter((d) => branchIds.includes(d.branchId))
      .map((d) => d.dispute)
      .sort((a, b) => Date.parse(b.dueAt) - Date.parse(a.dueAt));
  },
};

/**
 * What the store does with a shopper's refund, for journeys in the browser (P4): a manager
 * approves it, then records paying the shopper back in cash (AD-07). Only the next step applies.
 */
export function storeActsOnRefund(refundId: string, step: 'approve' | 'pay'): boolean {
  const refund = state.storeRefunds.get(refundId)?.refund;
  if (refund === undefined) return false;
  if (step === 'approve') {
    if (refund.status !== 'requested' && refund.status !== 'awaiting_head_office') return false;
    Object.assign(refund, { status: 'approved', approvedAt: new Date().toISOString() });
  } else {
    if (refund.status !== 'approved') return false;
    Object.assign(refund, {
      status: 'paid',
      paymentMethod: 'cash',
      paidAt: new Date().toISOString(),
      recordedByName: 'Bisi Kalu',
    });
  }
  storeRefunds.changed(refundId);
  return true;
}

/** Receipts issued in this tab (paid orders), as ReceiptListItem rows. */
export function issuedReceipts() {
  return [...state.receipts.values()]
    .filter((r) => r.id !== fixtures.receipt.id)
    .map((r) => ({
      id: r.id,
      receiptNumber: r.receiptNumber,
      storeName: r.store.displayName,
      branchName: r.branchName,
      issuedAt: r.issuedAt,
      totalKobo: r.totalKobo,
      status: 'paid',
      itemCount: r.itemCount,
    }));
}

// ---------- the store's support inbox (HP-08–13) ----------

/** The inbox's view of tickets: the shopper's own from this tab and the seeded ones. */
export const storeSupport = {
  list(branchIds: readonly string[]): MockTicket[] {
    return [...state.tickets.values(), ...state.storeTickets.values()]
      .filter((t) => branchIds.includes(t.branchId))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },
  get(id: string): { ticket: MockTicket; meta: SeedStoreTicket['meta'] } | undefined {
    const ticket = state.tickets.get(id) ?? state.storeTickets.get(id);
    const meta = state.ticketMeta.get(id);
    return ticket === undefined || meta === undefined ? undefined : { ticket, meta };
  },
  /** A staff message: replies move a new ticket into progress (statusAfterStoreReply); notes don't. */
  message(
    id: string,
    input: { name: string; body: string; internal: boolean },
    clientMessageId: string,
  ): MockMessage | undefined {
    const found = storeSupport.get(id);
    if (found === undefined) return undefined;
    const list = state.messages.get(id) ?? [];
    const replay = state.clientIds.get(clientMessageId);
    const prior = list.find((m) => m.id === replay);
    if (prior !== undefined) return prior;
    const m: MockMessage = {
      id: crypto.randomUUID(),
      authorType: 'store',
      authorName: input.name,
      body: input.body,
      internalNote: input.internal,
      createdAt: new Date().toISOString(),
    };
    state.messages.set(id, [...list, m]);
    state.clientIds.set(clientMessageId, m.id);
    const { ticket, meta } = found;
    if (!input.internal) {
      if (ticket.status === 'new') ticket.status = 'in_progress';
      ticket.unreadForShopper = true;
      ticket.lastMessageAt = m.createdAt;
      meta.firstRepliedAt ??= m.createdAt;
      publish(OWN_CHANNEL, 'ticket.message', { ticketId: id, messageId: m.id });
    }
    publishToBranch(ticket.branchId, 'ticket.updated', { ticketId: id });
    return m;
  },
  setStatus(id: string, status: MockTicket['status']): MockTicket | undefined {
    const found = storeSupport.get(id);
    if (found === undefined) return undefined;
    const { ticket } = found;
    ticket.status = status;
    ticket.resolvedAt = status === 'resolved' ? new Date().toISOString() : null;
    if (status === 'resolved')
      for (const alert of state.storeAlerts.values())
        if (alert.code === 'SUPP-004' && alert.branchId === ticket.branchId)
          alert.status = 'resolved';
    publish(OWN_CHANNEL, 'ticket.updated', { ticketId: id, status });
    publishToBranch(ticket.branchId, 'ticket.updated', { ticketId: id });
    return ticket;
  },
  /** The super admin's view (HP-13, 11.1): every store's tickets, newest first; escalated ones
   *  are those a store sent to Skipa as a platform fault. */
  all(escalated: boolean | null): MockTicket[] {
    return [...state.tickets.values(), ...state.storeTickets.values()]
      .filter((t) => {
        if (escalated === null) return true;
        const at = state.ticketMeta.get(t.id)?.escalatedAt ?? null;
        return escalated ? at !== null : at === null;
      })
      .sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id),
      );
  },
  /** HP-13: once per ticket; a system note says who asked. */
  escalate(
    id: string,
    by: string,
    said: { reason: string; note: string } = { reason: '', note: '' },
  ): MockTicket | undefined {
    const found = storeSupport.get(id);
    if (found === undefined) return undefined;
    const { ticket, meta } = found;
    if (meta.escalatedAt === null) {
      meta.escalatedAt = new Date().toISOString();
      const list = state.messages.get(id) ?? [];
      state.messages.set(id, [
        ...list,
        {
          id: crypto.randomUUID(),
          authorType: 'system',
          body: [
            `${by} asked Skipa to look into this.`,
            ...(said.reason === '' ? [] : [`What went wrong: ${said.reason}.`]),
            ...(said.note === '' ? [] : [`Note: ${said.note}`]),
          ].join(' '),
          internalNote: true,
          createdAt: meta.escalatedAt,
        },
      ]);
      publishToBranch(ticket.branchId, 'ticket.updated', { ticketId: id });
    }
    return ticket;
  },
};

/** The receipt for an order paid in this tab, as the store refunds it. */
export function receiptsByOrder(
  orderId: string,
): { branchId: string; receiptNumber: string; totalKobo: number } | undefined {
  const receipt = [...state.receipts.values()].find((r) => r.orderId === orderId);
  const order = state.orders.get(orderId);
  if (receipt === undefined || order === undefined) return undefined;
  return {
    branchId: order.branchId,
    receiptNumber: receipt.receiptNumber,
    totalKobo: receipt.totalKobo,
  };
}

// ---------- staff and roles (RB-01, RB-03, RB-04) ----------
// The API's rules (identity/staff-service.ts): managers see and manage exit checkers and managers
// who share one of their branches; head office manages everyone in the organisation. Nobody changes
// or removes themselves; every change needs a reason and signs the person out.

export type MockStaffMember = Omit<SeedStaffMember, 'status'> & {
  status: SeedStaffMember['status'] | 'removed';
};
type StaffRole = SeedStaffMember['role'];
type Actor = typeof STAFF.store | typeof HEAD_OFFICE;

/** The failure the API would answer: a code and, for SYS-400, the field and reason. */
export type StaffFailure =
  { code: 'SYS-404' | 'AUTH-005' } | { code: 'SYS-400'; field: string; reason: string };

const failure = (field: string, reason: string): StaffFailure => ({
  code: 'SYS-400',
  field,
  reason,
});

const ORG_BRANCHES: readonly string[] = HEAD_OFFICE.branchIds;
const isHeadOffice = (actor: Actor): boolean => actor.role === 'head_office_admin';
const copy = (m: MockStaffMember): MockStaffMember => ({ ...m, branchIds: [...m.branchIds] });

/** A signed-in device (contract `SessionInfo`). */
export interface MockStaffSession {
  id: string;
  surface: string;
  createdAt: string;
  lastSeenAt: string;
  userAgent: string | null;
  current: boolean;
}

const DEVICES: Partial<Record<string, string[]>> = {
  store: [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Mobile/15E148 Safari/604.1',
  ],
  exit: ['Mozilla/5.0 (Linux; Android 14; SM-A155F) Chrome/131.0 Mobile Safari/537.36'],
};

function sessionsOf(m: MockStaffMember, actorId: string): MockStaffSession[] {
  let list = staffSessions.get(m.id);
  if (list === undefined || list.length !== m.activeSessions) {
    const surface = surfaceForRole(m.role);
    const seen = Date.parse(m.lastSignInAt ?? new Date().toISOString());
    const devices = DEVICES[surface] ?? [];
    list = Array.from({ length: m.activeSessions }, (_, i) => ({
      id: `0193a1f2-0000-7000-8000-${m.id.slice(-8)}${String(i).padStart(4, '0')}`,
      surface,
      createdAt: new Date(seen - (3 + i * 20) * 3_600_000).toISOString(),
      lastSeenAt: new Date(seen - i * 47 * 60_000).toISOString(),
      userAgent: devices.length === 0 ? null : (devices[i % devices.length] ?? null),
      current: false,
    }));
    staffSessions.set(m.id, list);
  }
  return list.map((x, i) => ({ ...x, current: m.id === actorId && i === 0 }));
}

function target(actor: Actor, id: string): MockStaffMember | StaffFailure {
  const m = state.staff.get(id);
  if (m === undefined || m.status === 'removed') return { code: 'SYS-404' };
  if (!isHeadOffice(actor)) {
    const mine: readonly string[] = actor.branchIds;
    if (!m.branchIds.some((b) => mine.includes(b)) || !canInvite(actor.role, m.role))
      return { code: 'SYS-404' };
  }
  return m;
}

function checkBranches(
  actor: Actor,
  role: StaffRole,
  ids: readonly string[],
): string[] | StaffFailure {
  const unique = [...new Set(ids)];
  if (role === 'head_office_admin')
    return unique.length > 0 ? failure('branchIds', 'not_allowed') : [];
  if (role === 'exit_checker' && unique.length !== 1) return failure('branchIds', 'exactly_one');
  if (unique.length === 0) return failure('branchIds', 'required');
  const allowed: readonly string[] = isHeadOffice(actor) ? ORG_BRANCHES : actor.branchIds;
  if (unique.some((b) => !allowed.includes(b))) return { code: 'AUTH-005' };
  return unique.sort();
}

const KNOWN_ELSEWHERE = new Set<string>([STAFF.admin.email]);

// The API answers SYS-400 no_pending_invite to a resend or cancel without a pending invite, but the
// contract lists no 400 for either (progress log gap), so the mock answers 404.
export const storeStaff = {
  /** Adunni Mart's whole team, for the super admin's user list (removed people left out). */
  all(): MockStaffMember[] {
    return [...state.staff.values()].filter((m) => m.status !== 'removed').map(copy);
  },
  list(actor: Actor): MockStaffMember[] {
    const mine: readonly string[] = actor.branchIds;
    return [...state.staff.values()]
      .filter((m) => m.status !== 'removed')
      .filter((m) => isHeadOffice(actor) || m.branchIds.some((b) => mine.includes(b)))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(copy);
  },
  invite(
    actor: Actor,
    input: { name: string; email: string; role: StaffRole; branchIds: string[] },
  ): MockStaffMember | StaffFailure {
    if (!canInvite(actor.role, input.role)) return { code: 'AUTH-005' };
    const name = input.name.trim();
    if (name.length < 2 || name.length > 80) return failure('name', 'length');
    const email = input.email.trim().toLowerCase();
    const branchIds = checkBranches(actor, input.role, input.branchIds);
    if (!Array.isArray(branchIds)) return branchIds;
    const existing = [...state.staff.values()].find((m) => m.email === email);
    if (KNOWN_ELSEWHERE.has(email)) return failure('email', 'already_registered');
    if (existing !== undefined && existing.status !== 'removed')
      return failure(
        'email',
        existing.status === 'pending' ? 'already_invited' : 'already_registered',
      );
    const member: MockStaffMember = {
      id: existing?.id ?? crypto.randomUUID(),
      name,
      email,
      role: input.role,
      status: 'pending',
      branchIds,
      invitedAt: new Date().toISOString(),
      lastSignInAt: existing?.lastSignInAt ?? null,
      activeSessions: 0,
    };
    state.staff.set(member.id, member);
    return copy(member);
  },
  resend(actor: Actor, id: string): StaffFailure | null {
    const m = target(actor, id);
    if ('code' in m) return m;
    // As the API: SYS-400 with reason no_pending_invite (the contract lists the 400, gap 21).
    if (m.status !== 'pending') return failure('userId', 'no_pending_invite');
    m.invitedAt = new Date().toISOString();
    return null;
  },
  cancel(actor: Actor, id: string): StaffFailure | null {
    const m = target(actor, id);
    if ('code' in m) return m;
    // As the API: SYS-400 with reason no_pending_invite (the contract lists the 400, gap 21).
    if (m.status !== 'pending') return failure('userId', 'no_pending_invite');
    m.status = 'removed';
    return null;
  },
  update(
    actor: Actor,
    id: string,
    patch: {
      status?: 'active' | 'suspended';
      role?: StaffRole;
      branchIds?: string[];
      reason: string;
    },
  ): MockStaffMember | StaffFailure {
    if (patch.reason.trim().length < 3) return failure('reason', 'required');
    if (id === actor.id) return { code: 'AUTH-005' };
    const m = target(actor, id);
    if ('code' in m) return m;
    if (patch.role !== undefined && !canInvite(actor.role, patch.role)) return { code: 'AUTH-005' };
    if (patch.status !== undefined && m.status === 'pending') return failure('status', 'pending');
    const role = patch.role ?? m.role;
    const before = JSON.stringify([m.status, m.role, m.branchIds]);
    if (patch.branchIds !== undefined || patch.role !== undefined) {
      const wanted = patch.branchIds ?? (role === 'head_office_admin' ? [] : m.branchIds);
      const branchIds = checkBranches(actor, role, wanted);
      if (!Array.isArray(branchIds)) return branchIds;
      m.branchIds = branchIds;
    }
    m.role = role;
    if (patch.status !== undefined) m.status = patch.status;
    // Immediate effect: access changed, so their sessions end.
    if (JSON.stringify([m.status, m.role, m.branchIds]) !== before) m.activeSessions = 0;
    return copy(m);
  },
  remove(actor: Actor, id: string): StaffFailure | null {
    if (id === actor.id) return { code: 'AUTH-005' };
    const m = target(actor, id);
    if ('code' in m) return m;
    m.status = 'removed';
    m.activeSessions = 0;
    return null;
  },
  /** The person's signed-in devices, most recently seen first. */
  sessions(actor: Actor, id: string): MockStaffSession[] | StaffFailure {
    const m = id === actor.id ? state.staff.get(id) : target(actor, id);
    if (m === undefined) return { code: 'SYS-404' };
    if ('code' in m) return m;
    return sessionsOf(m, actor.id);
  },
  /** Sign one device out (revoked as ended_by_manager); the person stays active. */
  endSession(actor: Actor, id: string, sessionId: string): StaffFailure | null {
    if (id === actor.id) return { code: 'AUTH-005' };
    const m = target(actor, id);
    if ('code' in m) return m;
    const list = sessionsOf(m, actor.id);
    const at = list.findIndex((x) => x.id === sessionId);
    if (at < 0) return { code: 'SYS-404' };
    staffSessions.set(
      m.id,
      list.filter((x) => x.id !== sessionId),
    );
    m.activeSessions -= 1;
    return null;
  },
};

// ---------- store FAQs (HP-02) ----------
// The API's rules (support/service.ts faqValues, repo.suggested): question 3–300 characters, answer
// 3–2,000; keywords, screens and order states trimmed, lower-cased, without repeats, at most 30.
// Suggestions: active ones, for this screen (none set means every screen), and only for an order in
// one of the listed states when any are set.

export type MockFaq = SeedFaq['faq'];
export interface FaqInput {
  question: string;
  answer: string;
  keywords?: string[];
  screens?: string[];
  orderStates?: string[];
  offerSupport?: boolean;
  active?: boolean;
  topic?: MockFaq['topic'];
  branchAnswers?: { branchId?: unknown; answer?: unknown }[];
}

/**
 * A question asked in the help chat at a store (help_questions): which answer matched, or none.
 * Text is kept only for unmatched ones, scrubbed (question-scrub.ts). Never the shopper.
 */
export interface HelpQuestion {
  id: string;
  organisationId: string;
  branchId: string;
  faqId: string | null;
  text: string | null;
  askedAt: string;
  deviceId: string | null;
  helped: boolean | null;
}

/** What question-scrub.ts removes: emails, links, and numbers of 7 digits or more; 300 at most. */
export const scrubQuestion = (text: string): string =>
  text
    .replace(/\S+@\S+/g, '')
    .replace(/https?:\/\/\S+|www\.\S+/gi, '')
    .replace(/(?:\d[\s-]?){7,}/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);

/** The canvas's unmatched questions this week at Adunni Mart ("gas cylinders" 6, "parking" 4). */
function seedHelpQuestions(): HelpQuestion[] {
  const lk = fixtures.checkIn.branch.branchId;
  const ik = BRANCHES.find((b) => b.code === 'IK')?.branch.branchId ?? lk;
  const org = fixtures.checkIn.branch.organisationId;
  const asked: [string, string, number, number][] = [
    ['Do you sell gas cylinders?', lk, 4, 2],
    ['do you sell gas cylinders', ik, 2, 30],
    ['Is there parking?', lk, 3, 5],
    ['is there parking', ik, 1, 50],
    ['Can I use my loyalty card?', lk, 2, 26],
    ['Do you have a pharmacy?', lk, 1, 70],
    // Older than a week: only in a 30-day view.
    ['Do you sell gas cylinders?', lk, 3, 24 * 12],
  ];
  const out: HelpQuestion[] = [];
  let n = 0;
  for (const [text, branchId, times, hoursAgo] of asked)
    for (let i = 0; i < times; i++) {
      n += 1;
      out.push({
        id: `0193a1f2-4444-7000-8000-${String(n).padStart(12, '0')}`,
        organisationId: org,
        branchId,
        faqId: null,
        text,
        askedAt: new Date(Date.now() - (hoursAgo + i * 3) * 3_600_000).toISOString(),
        deviceId: null,
        helped: null,
      });
    }
  return out;
}

export const helpChat = {
  /** Store which answer a question got (text only when none matched); its ID for "Did this help?". */
  record(input: {
    organisationId: string;
    branchId: string;
    faqId: string | null;
    text: string;
    deviceId: string | null;
  }): string {
    const id = crypto.randomUUID();
    helpQuestions.push({
      id,
      organisationId: input.organisationId,
      branchId: input.branchId,
      faqId: input.faqId,
      text: input.faqId === null ? scrubQuestion(input.text) : null,
      askedAt: new Date().toISOString(),
      deviceId: input.deviceId,
      helped: null,
    });
    if (input.faqId !== null) {
      const f = state.faqs.get(input.faqId);
      if (f !== undefined) f.faq.askedCount += 1;
    }
    return id;
  },
  /** The shopper's "Did this help?": the first answer counts; an unmatched question is a 409. */
  feedback(
    questionId: string,
    deviceId: string | null,
    helped: boolean,
  ): 'ok' | 'not-found' | 'unmatched' {
    const q = helpQuestions.find((x) => x.id === questionId);
    if (q === undefined || q.deviceId !== deviceId) return 'not-found';
    if (q.faqId === null) return 'unmatched';
    if (q.helped !== null) return 'ok';
    q.helped = helped;
    const f = state.faqs.get(q.faqId);
    if (f !== undefined) {
      const yes = Math.round(((f.faq.helpedPct ?? 0) / 100) * answeredOf(f.faq));
      if (!helped) f.faq.notHelpedCount += 1;
      const answered = answeredOf(f.faq) + (helped ? 1 : 0);
      f.faq.helpedPct = Math.round(((yes + (helped ? 1 : 0)) / Math.max(1, answered)) * 100);
    }
    return 'ok';
  },
  /** Unmatched questions since `from`, grouped ignoring case and punctuation, most asked first. */
  unmatched(organisationId: string, branchIds: readonly string[], from: Date) {
    const groups = new Map<string, { question: string; count: number; lastAskedAt: string }>();
    for (const q of helpQuestions) {
      if (q.organisationId !== organisationId || q.faqId !== null || q.text === null) continue;
      if (!branchIds.includes(q.branchId) || Date.parse(q.askedAt) < from.getTime()) continue;
      const key = q.text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, '')
        .replace(/\s+/g, ' ')
        .trim();
      const g = groups.get(key);
      if (g === undefined) groups.set(key, { question: q.text, count: 1, lastAskedAt: q.askedAt });
      else {
        g.count += 1;
        if (q.askedAt > g.lastAskedAt) g.lastAskedAt = q.askedAt;
      }
    }
    return [...groups.values()]
      .sort((a, b) => b.count - a.count || b.lastAskedAt.localeCompare(a.lastAskedAt))
      .slice(0, 50);
  },
};

/** Those who answered "Did this help?": asked × helped share is unknown, so work from notHelped. */
function answeredOf(faq: MockFaq): number {
  if (faq.helpedPct === null) return faq.notHelpedCount;
  const no = 100 - faq.helpedPct;
  return no === 0 ? Math.round(faq.askedCount * 0.6) : Math.round((faq.notHelpedCount * 100) / no);
}

const cleanList = (list: string[] | undefined): string[] =>
  [...new Set((list ?? []).map((x) => x.trim().toLowerCase()).filter((x) => x !== ''))].slice(
    0,
    30,
  );

export const storeFaqs = {
  list(organisationId: string): MockFaq[] {
    return [...state.faqs.values()]
      .filter((f) => f.organisationId === organisationId)
      .map((f) => structuredClone(f.faq));
  },
  /** What the help chat suggests for a branch's store on a screen (repo.suggested). */
  suggested(organisationId: string, screen: string | null, orderState: string | null): MockFaq[] {
    return storeFaqs
      .list(organisationId)
      .filter((f) => f.active)
      .filter((f) => screen === null || f.screens.length === 0 || f.screens.includes(screen))
      .filter(
        (f) =>
          f.orderStates.length === 0 || (orderState !== null && f.orderStates.includes(orderState)),
      );
  },
  /** Create (id null) or replace; the problem field when the input breaks a rule. */
  save(
    organisationId: string,
    id: string | null,
    input: FaqInput,
  ): MockFaq | { field: 'question' | 'answer' | 'branchAnswers' } | 'not-found' {
    const question = input.question.trim();
    const answer = input.answer.trim();
    if (question.length < 3 || question.length > 300) return { field: 'question' };
    if (answer.length < 3 || answer.length > 2000) return { field: 'answer' };
    if (id !== null && state.faqs.get(id)?.organisationId !== organisationId) return 'not-found';
    const before = id === null ? undefined : state.faqs.get(id)?.faq;
    // Branch answers: the store's own branches, each once, 3–2,000 characters; Skipa's refuse them.
    // Left out keeps them; [] removes them.
    let branchAnswers = before?.branchAnswers ?? [];
    if (input.branchAnswers !== undefined) {
      const own = BRANCHES.filter((b) => b.branch.organisationId === organisationId).map(
        (b) => b.branch.branchId,
      );
      const seen = new Set<string>();
      const next: { branchId: string; answer: string }[] = [];
      for (const b of input.branchAnswers) {
        const text = typeof b.answer === 'string' ? b.answer.trim() : '';
        if (
          typeof b.branchId !== 'string' ||
          !own.includes(b.branchId) ||
          seen.has(b.branchId) ||
          text.length < 3 ||
          text.length > 2000
        )
          return { field: 'branchAnswers' };
        seen.add(b.branchId);
        next.push({ branchId: b.branchId, answer: text });
      }
      branchAnswers = next;
    }
    const faq: MockFaq = {
      id: id ?? crypto.randomUUID(),
      question,
      answer,
      keywords: cleanList(input.keywords),
      screens: cleanList(input.screens),
      orderStates: cleanList(input.orderStates),
      offerSupport: input.offerSupport ?? false,
      active: input.active ?? true,
      askedCount: before?.askedCount ?? 0,
      helpedPct: before?.helpedPct ?? null,
      notHelpedCount: before?.notHelpedCount ?? 0,
      topic: input.topic === undefined ? (before?.topic ?? null) : input.topic,
      branchAnswers,
    };
    state.faqs.set(faq.id, { organisationId, faq });
    return structuredClone(faq);
  },
  /** Every FAQ, Skipa's and each store's: the help chat's figures across stores (gap 98). */
  everyone(): MockFaq[] {
    return [...state.faqs.values()].map((f) => structuredClone(f.faq));
  },
  remove(organisationId: string, id: string): boolean {
    if (state.faqs.get(id)?.organisationId !== organisationId) return false;
    state.faqs.delete(id);
    return true;
  },
};

/**
 * listAdminBranches as the API answers it: the store's branches with Skipa's switch at each, and
 * when and why it was switched off (gap 77).
 */
export function adminBranchesNow(organisationId: string) {
  return adminBranches(organisationId)?.map((b) => {
    const off = branchSwitchedOff(b.id) ? branchSwitch.info(b.id) : null;
    return {
      ...b,
      skipaStatus: off === null ? ('on' as const) : ('off' as const),
      switchedOffAt: off?.at ?? null,
      switchedOffReason: off?.reason ?? null,
    };
  });
}

/**
 * A store with its branches live and onboarding (gap 78): live means open and Skipa on there, as
 * the overview counts it.
 */
export function organisationNow<T extends { id: string }>(org: T) {
  const branches = adminBranchesNow(org.id) ?? [];
  return {
    ...org,
    branchesLive: branches.filter((b) => b.status === 'live' && b.skipaStatus === 'on').length,
    branchesOnboarding: branches.filter((b) => b.status === 'onboarding').length,
  };
}
