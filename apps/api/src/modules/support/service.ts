// Help and support (PRD 9.2, HP-01–15, SH-27, AD §6.12).
//
// The help chat answers from FAQs (platform FAQs everywhere, a store's own FAQs inside that store,
// HP-15) and, for payment questions about the shopper's own order, from that order's real state
// (HP-04). When it is unsure, or the topic is payment, refund or exit, it offers "Message store
// support" (HP-05, HP-07). A ticket carries a snapshot of the order and payment so the store does
// not have to ask (HP-08); it reaches the branch inbox at once over the stream (9.3 AC). Store
// replies reach the shopper's Support tab and, if we have an address, their email. A ticket with no
// first reply in time is escalated to head office (HP-12); a platform fault goes to Skipa (HP-13).
import {
  isLate,
  isPaymentQuestion,
  MATCH_THRESHOLD,
  paymentAnswer,
  STORE_STATUSES,
  statusAfterShopperMessage,
  statusAfterStoreReply,
  synonymGroups,
  type TicketCategory,
  type TicketStatus,
} from '@skipa/domain/support';
import { formatWatTime, parseWatDate, startOfWatDay, type WatDate } from '@skipa/domain/time';

import type { ServerAnalytics } from '../analytics/service.ts';
import type { IdentityService } from '../identity/service.ts';
import type { NotificationsService } from '../notifications/service.ts';
import type { PaymentsService } from '../payments/service.ts';
import type { ReceiptsService } from '../receipts/service.ts';
import type { RefundsService } from '../refunds/service.ts';
import type { TenancyService } from '../tenancy/service.ts';
import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import { maskEmail } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { uuidv7 } from '../../platform/ids.ts';
import type { Logger } from '../../platform/logger.ts';
import { publish } from '../../platform/realtime.ts';
import { questionKey, scrubQuestion } from './question-scrub.ts';
import * as repo from './repo.ts';

const DAY_MS = 86_400_000;
/** AD §7.6: a guest's contact email is kept 90 days after the ticket is resolved. */
const CONTACT_KEEP_DAYS = 90;
const SUGGESTED = 6;
const DEFAULT_PAGE = 25;
const MAX_PAGE = 50;
const STATUSES = new Set<TicketStatus>(['new', 'in_progress', 'waiting_for_shopper', 'resolved']);
/** HP-07: these topics always offer "Message store support" first. */
const SUPPORT_TOPICS =
  /\b(pay|paid|payment|charge|charged|debit|debited|refund|exit|receipt|gate|leave|left)\b/i;

export interface SupportDeps {
  db: Database;
  tenancy: TenancyService;
  identity: IdentityService;
  payments: PaymentsService;
  receipts: ReceiptsService;
  refunds: RefundsService;
  notifications: NotificationsService;
  analytics: ServerAnalytics;
  logger: Logger;
  storeAppUrl: string;
  shopperAppUrl: string;
  now?: () => Date;
}

export interface ShopperCaller {
  deviceId?: string | undefined;
  shopperId?: string | undefined;
  appVersion?: string | undefined;
}

/** Who reads or writes a ticket: the shopper (device or account) or staff. */
export type TicketActor =
  { kind: 'shopper'; caller: ShopperCaller } | { kind: 'staff'; user: StaffIdentity };

export interface FaqInput {
  question: string;
  answer: string;
  keywords?: string[] | undefined;
  screens?: string[] | undefined;
  orderStates?: string[] | undefined;
  offerSupport?: boolean | undefined;
  active?: boolean | undefined;
  topic?: string | null | undefined;
  /** Store FAQs (gap 26): replaces every branch answer; omitted leaves them as they are. */
  branchAnswers?: { branchId: string; answer: string }[] | undefined;
}

type FaqTopic = 'payment' | 'refund' | 'wrong_price' | 'exit' | 'app' | 'account' | 'other';

const noTicket = () => new AppError('SYS-404', { message: 'no such ticket' });
const noFaq = () => new AppError('SYS-404', { message: 'no such FAQ' });
const iso = (v: Date | string | null) => (v === null ? null : new Date(v).toISOString());

export class SupportService {
  private readonly deps: SupportDeps;
  private readonly now: () => Date;

  constructor(deps: SupportDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
  }

  // ---- help chat (HP-01–05, HP-15) --------------------------------------------------------------

  /** GET /v1/help/faqs: suggested questions for this screen (and order state). */
  async suggested(
    caller: ShopperCaller,
    query: {
      screen?: string | undefined;
      branchId?: string | undefined;
      orderId?: string | undefined;
    },
  ) {
    return this.deps.db.withPlatformTx(async (tx) => {
      const organisationId = await this.organisationOfBranch(tx, query.branchId);
      const order = await this.ownOrderIn(tx, caller, query.orderId);
      const ids = await repo.suggested(tx, {
        organisationId,
        screen: query.screen,
        orderState: order?.order.status ?? null,
        limit: SUGGESTED,
      });
      const rows = await Promise.all(ids.map((id) => repo.faqById(tx, id)));
      const found = rows.filter((r): r is repo.FaqRow => r !== undefined);
      // Gap 26: at a branch with its own answer, that answer.
      const branchId = query.branchId;
      return Promise.all(
        found.map(async (r) => {
          const own =
            branchId === undefined ? undefined : await repo.branchAnswer(tx, r.id, branchId);
          return { ...toFaq(r), ...(own !== undefined && { answer: own }) };
        }),
      );
    });
  }

  /** POST /v1/help/match (HP-01, HP-04, HP-05). */
  async match(
    caller: ShopperCaller,
    input: {
      query: string;
      screen: string;
      branchId?: string | null | undefined;
      orderId?: string | null | undefined;
    },
  ) {
    const text = input.query.trim();
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const organisationId = await this.organisationOfBranch(tx, input.branchId ?? undefined);
      const order = await this.ownOrderIn(tx, caller, input.orderId ?? undefined);
      const answer = await this.answerIn(tx, organisationId, text, order, input.branchId ?? null);
      // HP-15: at a store, keep how the question went for the store's FAQ page; the words only
      // when nothing matched, scrubbed first (lead, 7 Dec 2026).
      if (organisationId === null || text === '') return { ...answer, questionId: null };
      const questionId = await repo.insertHelpQuestion(tx, {
        organisationId,
        branchId: input.branchId ?? null,
        deviceId: caller.deviceId ?? null,
        faqId: answer.faqId,
        matched: answer.matched,
        questionScrubbed: answer.matched ? null : scrubQuestion(text) || null,
        now,
      });
      return { ...answer, questionId };
    });
  }

  /** POST /v1/help/questions/{questionId}/feedback: the asking device says whether it helped. */
  async questionFeedback(caller: ShopperCaller, questionId: string, helped: boolean) {
    const deviceId = caller.deviceId;
    if (deviceId === undefined)
      throw new AppError('AUTH-001', { message: 'device token required' });
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      const owner = await repo.helpQuestionOwner(tx, questionId);
      if (owner?.device_id !== deviceId)
        throw new AppError('SYS-404', { message: 'no such question' });
      if (!owner.matched)
        throw new AppError('SYS-409', { message: 'only an answered question can be rated' });
      // A second answer from the same phone is ignored: the first one counts.
      await repo.recordHelped(tx, { id: questionId, deviceId, helped, now });
    });
  }

  /** POST /v1/store/faqs/match: how the help chat would answer, without recording anything. */
  async testMatch(actor: StaffIdentity, input: { query: string }) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005');
    return this.deps.db.withPlatformTx(async (tx) => ({
      ...(await this.answerIn(tx, organisationId, input.query.trim(), undefined)),
      questionId: null,
    }));
  }

  /** GET /v1/store/faqs/unmatched: questions no answer matched, most asked first (HP-15). */
  async unmatched(
    actor: StaffIdentity,
    query: { from?: string | undefined; branchId?: string | undefined },
  ) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005');
    const now = this.now();
    let since = new Date(now.getTime() - 7 * DAY_MS);
    if (query.from !== undefined && query.from !== '') {
      let day: WatDate;
      try {
        day = parseWatDate(query.from);
      } catch {
        throw new AppError('SYS-400', {
          message: 'from is YYYY-MM-DD',
          details: { field: 'from' },
        });
      }
      since = new Date(Math.max(startOfWatDay(day).getTime(), now.getTime() - 30 * DAY_MS));
    }
    return this.deps.db.withPlatformTx(async (tx) => {
      const branchIds =
        query.branchId === undefined && actor.role === 'head_office_admin'
          ? null
          : await this.branchesOf(tx, actor, query.branchId);
      const rows = await repo.unmatchedQuestions(tx, { organisationId, branchIds, since });
      const groups = new Map<string, { question: string; count: number; lastAskedAt: Date }>();
      for (const r of rows) {
        const key = questionKey(r.question);
        const g = groups.get(key);
        if (g) g.count++;
        else groups.set(key, { question: r.question, count: 1, lastAskedAt: r.askedAt });
      }
      return {
        from: since.toISOString(),
        data: [...groups.values()]
          .sort((a, b) => b.count - a.count || b.lastAskedAt.getTime() - a.lastAskedAt.getTime())
          .slice(0, 50)
          .map((g) => ({ ...g, lastAskedAt: g.lastAskedAt.toISOString() })),
      };
    });
  }

  /** The answer the help chat gives (HP-04, HP-15), shared by the shopper app and the store test. */
  private async answerIn(
    tx: Tx,
    organisationId: string | null,
    text: string,
    order: Awaited<ReturnType<SupportService['ownOrderIn']>>,
    branchId: string | null = null,
  ) {
    const groups = synonymGroups(text, await repo.synonyms(tx)).map((alts) =>
      alts.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' or '),
    );
    const best =
      text === '' || groups.length === 0
        ? undefined
        : (await repo.match(tx, { organisationId, query: text, groups, limit: 1 }))[0];
    const confidence = best ? Math.round(Math.max(best.coverage, best.similarity) * 100) / 100 : 0;
    const faq = best && confidence >= MATCH_THRESHOLD ? await repo.faqById(tx, best.id) : undefined;
    const topicNeedsSupport = SUPPORT_TOPICS.test(text) || (faq?.offerSupport ?? false);

    // HP-04: a payment question about the shopper's own order is answered from its real state.
    if (order && (isPaymentQuestion(text) || faq?.offerSupport === true)) {
      const receipt = await this.deps.receipts.receiptOfOrderIn(tx, order.order.id);
      return {
        matched: true,
        faqId: faq?.id ?? null,
        answer: paymentAnswer(order.order.status, receipt?.receiptNumber ?? null),
        confidence: Math.max(confidence, 0.9),
        offerSupport: true,
        paymentState: order.order.status,
      };
    }
    if (!faq)
      return {
        matched: false,
        faqId: null,
        answer: null,
        confidence,
        offerSupport: true,
        paymentState: order ? order.order.status : null,
      };
    const own = branchId === null ? undefined : await repo.branchAnswer(tx, faq.id, branchId);
    return {
      matched: true,
      faqId: faq.id,
      answer: own ?? faq.answer,
      confidence,
      offerSupport: topicNeedsSupport,
      paymentState: order ? order.order.status : null,
    };
  }

  // ---- shopper tickets (HP-07–09, HP-14, SH-27) --------------------------------------------------

  /** POST /v1/support/tickets: once per clientRequestId (the phone's outbox). */
  async create(
    caller: ShopperCaller,
    input: {
      branchId: string;
      orderId?: string | null | undefined;
      category: TicketCategory;
      message: string;
      guestEmail?: string | undefined;
      chatTranscript?: { from: 'shopper' | 'bot'; text: string }[] | undefined;
      recentRequestIds?: string[] | undefined;
      clientRequestId: string;
    },
  ) {
    const body = input.message.trim();
    if (body === '')
      throw new AppError('SYS-400', {
        message: 'the message is empty',
        details: { field: 'message' },
      });
    const now = this.now();
    const id = await this.deps.db.withPlatformTx(async (tx) => {
      const earlier = await repo.ticketByClientRequest(tx, input.clientRequestId);
      if (earlier) {
        if (!this.ownsTicket(earlier, caller))
          throw new AppError('SYS-409', { message: 'clientRequestId already used' });
        return earlier.id;
      }
      const branch = await this.deps.tenancy.branchIn(tx, input.branchId);
      if (!branch) throw new AppError('SYS-404', { message: 'no such branch' });
      let orderContext: Awaited<ReturnType<PaymentsService['orderContextIn']>>;
      if (input.orderId) {
        orderContext = await this.ownOrderIn(tx, caller, input.orderId);
        if (!orderContext || orderContext.order.branchId !== input.branchId)
          throw new AppError('SYS-404', { message: 'no such order at this branch' });
      }
      const receipt = orderContext
        ? await this.deps.receipts.receiptOfOrderIn(tx, orderContext.order.id)
        : undefined;
      const refund = orderContext
        ? await this.deps.refunds.refundForOrderIn(tx, orderContext.order.id)
        : null;
      // HP-08: what the store needs to answer without asking. No contact details here.
      const context = {
        capturedAt: now.toISOString(),
        category: input.category,
        appVersion: caller.appVersion ?? null,
        deviceId: caller.deviceId ?? null,
        registered: caller.shopperId !== undefined,
        order: orderContext
          ? {
              orderNumber: orderContext.order.orderNumber,
              status: orderContext.order.status,
              totalKobo: orderContext.order.totalKobo,
              itemCount: orderContext.order.itemCount,
              paidAt: orderContext.order.paidAt?.toISOString() ?? null,
              receiptNumber: receipt?.receiptNumber ?? null,
              payments: orderContext.attempts,
              refund:
                refund === null ? null : { status: refund.status, amountKobo: refund.amountKobo },
            }
          : null,
        chatTranscript: (input.chatTranscript ?? []).slice(-30),
        recentRequestIds: (input.recentRequestIds ?? []).slice(-20),
      };
      const contactId =
        input.guestEmail === undefined
          ? null
          : await this.deps.identity.saveContactEmailIn(
              tx,
              {
                email: input.guestEmail,
                deviceId: caller.deviceId ?? null,
                purpose: 'support_reply',
                expiresAt: new Date(now.getTime() + CONTACT_KEEP_DAYS * DAY_MS),
              },
              now,
            );
      const minutes = await this.deps.tenancy.supportFirstReplyMinutesIn(
        tx,
        input.branchId,
        branch.organisationId,
      );
      const ticketId = uuidv7(now.getTime());
      const number = await repo.nextTicketNumber(tx, input.branchId);
      const inserted = await repo.insertTicket(tx, {
        id: ticketId,
        organisationId: branch.organisationId,
        branchId: input.branchId,
        ticketNumber: `T-${branch.code}-${String(number).padStart(5, '0')}`,
        orderId: orderContext?.order.id ?? null,
        shopperId: caller.shopperId ?? null,
        deviceId: caller.deviceId ?? null,
        guestContactId: contactId,
        category: input.category,
        contextSnapshot: context,
        firstReplyDueAt: new Date(now.getTime() + minutes * 60_000),
        clientRequestId: input.clientRequestId,
        now,
      });
      if (inserted === undefined)
        throw new AppError('SYS-410', { message: 'ticket being created' });
      await repo.insertMessage(tx, {
        id: uuidv7(now.getTime()),
        ticketId,
        organisationId: branch.organisationId,
        authorType: 'shopper',
        authorId: caller.shopperId ?? null,
        body,
        internalNote: false,
        clientMessageId: null,
        now,
      });
      const ticket = await this.mustLoad(tx, ticketId);
      await this.toStoreIn(tx, ticket, 'ticket.updated');
      await this.deps.analytics.track(
        tx,
        'support_ticket_created',
        {
          app: 'shopper',
          ...(caller.appVersion !== undefined && { appVersion: caller.appVersion }),
          deviceId: caller.deviceId ?? null,
          shopperId: caller.shopperId ?? null,
          organisationId: branch.organisationId,
          branchId: input.branchId,
        },
        { category: input.category, order_state: orderContext?.order.status ?? null },
      );
      return ticketId;
    });
    return this.view(id, false);
  }

  /** GET /v1/me/support/tickets (SH-27): every store, newest first. */
  async listMine(
    caller: ShopperCaller,
    query: { cursor?: string | undefined; limit?: number | undefined },
  ) {
    return this.page(
      {
        owner: { deviceId: caller.deviceId ?? null, shopperId: caller.shopperId ?? null },
        ...(query.cursor !== undefined && { before: decodeCursor(query.cursor) }),
        limit: Math.min(Math.max(query.limit ?? DEFAULT_PAGE, 1), MAX_PAGE),
      },
      false,
    );
  }

  /** GET /v1/support/tickets/{id}/messages: shoppers never see internal notes. */
  async messages(actor: TicketActor, ticketId: string) {
    return this.deps.db.withPlatformTx(async (tx) => {
      const ticket = await repo.ticketById(tx, ticketId);
      if (!ticket || !this.canSee(actor, ticket)) throw noTicket();
      const rows = await repo.messages(tx, ticketId, actor.kind === 'staff');
      return rows.map((m) => toMessage(m, actor.kind === 'staff'));
    });
  }

  /** POST /v1/support/tickets/{id}/messages (HP-11): idempotent per clientMessageId. */
  async postMessage(
    actor: TicketActor,
    ticketId: string,
    input: { body: string; clientMessageId: string; internalNote?: boolean | undefined },
  ) {
    const body = input.body.trim();
    if (body === '')
      throw new AppError('SYS-400', {
        message: 'the message is empty',
        details: { field: 'body' },
      });
    const internal = input.internalNote === true;
    if (internal && actor.kind !== 'staff')
      throw new AppError('SYS-400', {
        message: 'internal notes are for the store',
        details: { field: 'internalNote' },
      });
    const now = this.now();
    const messageId = await this.deps.db.withPlatformTx(async (tx) => {
      const ticket = await repo.lockTicket(tx, ticketId);
      if (!ticket || !this.canSee(actor, ticket)) throw noTicket();
      const earlier = await repo.messageByClientId(tx, input.clientMessageId);
      if (earlier) {
        if (earlier.ticketId !== ticket.id)
          throw new AppError('SYS-409', { message: 'clientMessageId already used' });
        return earlier.id;
      }
      const id = uuidv7(now.getTime());
      const authorType: repo.AuthorType =
        actor.kind === 'shopper'
          ? 'shopper'
          : actor.user.role === 'super_admin'
            ? 'skipa'
            : 'store';
      await repo.insertMessage(tx, {
        id,
        ticketId: ticket.id,
        organisationId: ticket.organisationId,
        authorType,
        authorId: actor.kind === 'shopper' ? (actor.caller.shopperId ?? null) : actor.user.id,
        body,
        internalNote: internal,
        clientMessageId: input.clientMessageId,
        now,
      });
      if (actor.kind === 'shopper') {
        const status = statusAfterShopperMessage(ticket.status);
        if (status !== ticket.status)
          await repo.updateTicket(
            tx,
            ticket.id,
            { status, ...(ticket.status === 'resolved' && { resolvedAt: null }) },
            now,
          );
        else await repo.updateTicket(tx, ticket.id, {}, now);
        await this.toStoreIn(tx, await this.mustLoad(tx, ticket.id), 'ticket.updated');
      } else if (!internal) {
        await repo.updateTicket(
          tx,
          ticket.id,
          {
            status: statusAfterStoreReply(ticket.status),
            ...(ticket.firstRepliedAt === null && { firstRepliedAt: now }),
          },
          now,
        );
        // The store has answered: "has no reply yet" no longer needs action.
        await this.deps.notifications.resolveAlertIn(tx, `SUPP-004:${ticket.id}`, now);
        const updated = await this.mustLoad(tx, ticket.id);
        await this.toShopperIn(tx, updated, 'ticket.message', {
          ticketId: ticket.id,
          messageId: id,
        });
        await this.toStoreIn(tx, updated, 'ticket.updated');
        await this.emailShopperIn(tx, updated, body, now);
      }
      return id;
    });
    const row = await this.deps.db.withPlatformTx((tx) => repo.message(tx, messageId));
    if (!row) throw new Error(`message ${messageId} missing`);
    return toMessage(row, actor.kind === 'staff');
  }

  /** POST /v1/support/tickets/{id}/rating (HP-14): after resolution, by the shopper. */
  async rate(caller: ShopperCaller, ticketId: string, score: number) {
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      const ticket = await repo.lockTicket(tx, ticketId);
      if (!ticket || !this.ownsTicket(ticket, caller)) throw noTicket();
      if (ticket.status !== 'resolved')
        throw new AppError('SYS-409', {
          message: 'rate a ticket once it is resolved',
          details: { status: ticket.status },
        });
      await repo.updateTicket(tx, ticket.id, { rating: score }, now);
    });
  }

  // ---- store inbox (HP-08, HP-10–13) ------------------------------------------------------------

  /** GET /v1/store/support/tickets: the actor's branches (head office: all). */
  async inbox(
    actor: StaffIdentity,
    query: {
      branchId?: string | undefined;
      status?: string | undefined;
      late?: boolean | undefined;
      cursor?: string | undefined;
    },
  ) {
    const statuses = parseStatuses(query.status);
    const branchIds = await this.deps.db.withPlatformTx((tx) =>
      this.branchesOf(tx, actor, query.branchId),
    );
    if (branchIds.length === 0) return { data: [], nextCursor: null };
    return this.page(
      {
        branchIds,
        ...(statuses && { statuses }),
        ...(query.late === true && { lateAt: this.now() }),
        ...(query.cursor !== undefined && { before: decodeCursor(query.cursor) }),
        limit: DEFAULT_PAGE,
      },
      true,
    );
  }

  /** GET /v1/store/support/tickets/{id}: with the HP-08 snapshot. */
  async inboxTicket(actor: StaffIdentity, ticketId: string) {
    await this.deps.db.withPlatformTx(async (tx) => {
      const ticket = await repo.ticketById(tx, ticketId);
      if (!ticket || !this.canSee({ kind: 'staff', user: actor }, ticket)) throw noTicket();
    });
    return this.view(ticketId, true);
  }

  /** PATCH /v1/store/support/tickets/{id}: in progress, waiting for the shopper, resolved. */
  async setStatus(actor: StaffIdentity, ticketId: string, status: TicketStatus) {
    if (!STORE_STATUSES.includes(status))
      throw new AppError('SYS-400', { message: 'unknown status', details: { field: 'status' } });
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      const ticket = await repo.lockTicket(tx, ticketId);
      if (!ticket || !this.canSee({ kind: 'staff', user: actor }, ticket)) throw noTicket();
      if (ticket.status === status) return;
      await repo.updateTicket(
        tx,
        ticket.id,
        { status, resolvedAt: status === 'resolved' ? now : null },
        now,
      );
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        organisationId: ticket.organisationId,
        branchId: ticket.branchId,
        action: 'ticket.status',
        targetType: 'support_ticket',
        targetId: ticket.id,
        before: { status: ticket.status },
        after: { status },
        reason: null,
        requestId: currentRequestId() ?? null,
      });
      if (status === 'resolved') {
        // Nothing left to act on: the late-reply alert and, for Skipa, the escalation.
        await this.deps.notifications.resolveAlertIn(tx, `SUPP-004:${ticket.id}`, now);
        await this.deps.notifications.resolveAlertIn(tx, `SUPP-002:${ticket.id}`, now);
        if (ticket.guestContactId !== null)
          await this.deps.identity.setContactExpiryIn(
            tx,
            ticket.guestContactId,
            new Date(now.getTime() + CONTACT_KEEP_DAYS * DAY_MS),
          );
        await this.deps.analytics.track(
          tx,
          'support_ticket_resolved',
          {
            app: 'store',
            userId: actor.id,
            organisationId: ticket.organisationId,
            branchId: ticket.branchId,
          },
          {
            first_reply_s:
              ticket.firstRepliedAt === null
                ? null
                : Math.round((ticket.firstRepliedAt.getTime() - ticket.createdAt.getTime()) / 1000),
            resolve_s: Math.round((now.getTime() - ticket.createdAt.getTime()) / 1000),
          },
        );
      }
      const updated = await this.mustLoad(tx, ticket.id);
      await this.toShopperIn(tx, updated, 'ticket.updated', { ticketId: ticket.id, status });
      await this.toStoreIn(tx, updated, 'ticket.updated');
    });
    return this.view(ticketId, true);
  }

  /** POST /v1/store/support/tickets/{id}/escalate (HP-13): a platform fault, to Skipa. */
  async escalate(
    actor: StaffIdentity,
    ticketId: string,
    input: { reason?: string | undefined; note?: string | undefined } = {},
  ) {
    const reason = input.reason?.trim() || null;
    const note = input.note?.trim() || null;
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      const ticket = await repo.lockTicket(tx, ticketId);
      if (!ticket || !this.canSee({ kind: 'staff', user: actor }, ticket)) throw noTicket();
      if (ticket.escalatedToPlatformAt !== null) return;
      await repo.updateTicket(tx, ticket.id, { escalatedToPlatformAt: now }, now);
      await repo.insertMessage(tx, {
        id: uuidv7(now.getTime()),
        ticketId: ticket.id,
        organisationId: ticket.organisationId,
        authorType: 'system',
        authorId: null,
        body: [
          `${actor.name} asked Skipa to look into this.`,
          ...(reason !== null ? [`What went wrong: ${reason}`] : []),
          ...(note !== null ? [`Note for Skipa: ${note}`] : []),
        ].join('\n'),
        internalNote: true,
        clientMessageId: null,
        now,
      });
      await this.deps.notifications.raiseAlertIn(
        tx,
        {
          scope: 'platform',
          organisationId: ticket.organisationId,
          branchId: ticket.branchId,
          severity: 'high',
          code: 'SUPP-002',
          title: `Store escalated ${ticket.ticketNumber} to Skipa`,
          body: [
            `${ticket.category} · escalated by ${actor.role.replace('_', ' ')}`,
            ...(reason !== null ? [reason] : []),
            ...(note !== null ? [note] : []),
          ].join('\n'),
          linkPath: `/support/${ticket.id}`,
          dedupeKey: `SUPP-002:${ticket.id}`,
        },
        now,
      );
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        organisationId: ticket.organisationId,
        branchId: ticket.branchId,
        action: 'ticket.escalate',
        targetType: 'support_ticket',
        targetId: ticket.id,
        before: null,
        after: { escalatedToPlatformAt: now.toISOString(), note },
        reason,
        requestId: currentRequestId() ?? null,
      });
    });
    return this.view(ticketId, true);
  }

  /** support.sla_watch (every 5 min): no first reply in time, branch open → head office (HP-12). */
  async watchFirstReplies() {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      let escalated = 0;
      for (const ticket of await repo.lateNotEscalated(tx, now)) {
        if (!isLate(ticket, now)) continue;
        if (!(await this.deps.tenancy.branchOpenNowIn(tx, ticket.branchId, now))) continue;
        await repo.updateTicket(tx, ticket.id, { escalatedToHeadOfficeAt: now }, now);
        const branch = await this.deps.tenancy.branchIn(tx, ticket.branchId);
        await this.deps.notifications.raiseAlertIn(
          tx,
          {
            scope: 'organisation',
            organisationId: ticket.organisationId,
            branchId: ticket.branchId,
            severity: 'store',
            code: 'SUPP-004',
            title: `${ticket.ticketNumber} has no reply yet`,
            body: `${branch?.name ?? 'Branch'} · first reply was due at ${ticket.firstReplyDueAt.toISOString()}`,
            linkPath: `/support/${ticket.id}`,
            dedupeKey: `SUPP-004:${ticket.id}`,
          },
          now,
        );
        for (const h of await this.deps.identity.headOfficeAdminsIn(tx, ticket.organisationId))
          await this.deps.notifications.sendAlertEmail(tx, {
            to: h.email,
            destinationMasked: maskEmail(h.email),
            templateKey: 'ticket_late',
            priority: 'normal',
            params: {
              name: h.name,
              ticketNumber: ticket.ticketNumber,
              branchName: branch?.name ?? 'your branch',
              link: `${this.deps.storeAppUrl.replace(/\/$/, '')}/support/${ticket.id}`,
            },
            recipient: { type: 'user', id: h.id },
            organisationId: ticket.organisationId,
            related: { type: 'support_ticket', id: ticket.id },
          });
        escalated++;
      }
      if (escalated > 0)
        this.deps.logger.warn(
          { event: 'support.first_reply_late', code: 'SUPP-004', escalated },
          'support tickets without a first reply',
        );
      return escalated;
    });
  }

  // ---- super admin (HP-13, 11.1) ----------------------------------------------------------------

  /** GET /v1/admin/support/tickets. */
  async listAll(query: { escalated?: boolean | undefined; cursor?: string | undefined }) {
    return this.page(
      {
        ...(query.escalated !== undefined && { escalated: query.escalated }),
        ...(query.cursor !== undefined && { before: decodeCursor(query.cursor) }),
        limit: DEFAULT_PAGE,
      },
      true,
    );
  }

  // ---- FAQs (HP-02; platform FAQs by the super admin) -------------------------------------------

  async listFaqs(organisationId: string | null) {
    const since = new Date(this.now().getTime() - 30 * DAY_MS);
    const { rows, usage } = await this.deps.db.withPlatformTx(async (tx) => ({
      rows: await repo.faqsOf(tx, organisationId),
      // HP-15: how often each answer was shown in 30 days and whether it helped: at this store,
      // or at every store for the super admin's platform list (gap 98).
      usage:
        organisationId === null
          ? await repo.faqUsageAll(tx, since)
          : await repo.faqUsage(tx, organisationId, since),
    }));
    const branchAnswers =
      organisationId === null
        ? undefined
        : await this.deps.db.withPlatformTx((tx) =>
            repo.branchAnswersOf(
              tx,
              rows.map((r) => r.id),
            ),
          );
    return rows.map((r) => {
      const u = usage.get(r.id);
      return {
        ...toFaq(r),
        ...(branchAnswers && { branchAnswers: branchAnswers.get(r.id) ?? [] }),
        askedCount: u?.asked ?? 0,
        helpedPct: u && u.rated > 0 ? Math.round((u.helped * 100) / u.rated) : null,
        ...(organisationId === null && {
          notHelpedCount: u && 'not_helped' in u ? u.not_helped : 0,
        }),
      };
    });
  }

  /**
   * GET /v1/admin/support/summary (gap 98): open and escalated tickets now; over 30 days the
   * median first reply and the share of help chat questions the answer solved (the shopper said
   * it helped).
   */
  async adminSummary() {
    const since = new Date(this.now().getTime() - 30 * DAY_MS);
    const f = await this.deps.db.withPlatformTx((tx) => repo.supportFigures(tx, since));
    return {
      from: since.toISOString(),
      open: f?.open ?? 0,
      escalated: f?.escalated ?? 0,
      medianFirstReplyMinutes:
        f === undefined || f.median_first_reply_minutes === null
          ? null
          : Math.round(Number(f.median_first_reply_minutes)),
      questions: f?.questions ?? 0,
      chatbotSolvedPct:
        f && f.questions > 0 ? Math.round((f.solved * 1000) / f.questions) / 10 : null,
    };
  }

  /**
   * GET /v1/admin/support/tickets/{id} (gap 98): any store's ticket with its HP-08 snapshot and the
   * whole thread, internal notes included, for the Skipa team (HP-13).
   */
  async adminTicket(ticketId: string) {
    const exists = await this.deps.db.withPlatformTx((tx) => repo.ticketById(tx, ticketId));
    if (!exists) throw noTicket();
    const ticket = await this.view(ticketId, true);
    const messages = await this.deps.db.withPlatformTx(async (tx) =>
      (await repo.messages(tx, ticketId, true)).map((m) => toMessage(m, true)),
    );
    return { ticket, messages };
  }

  /** Store FAQs: the actor's organisation. Platform FAQs: `organisationId` null (super admin). */
  async saveFaq(
    actor: StaffIdentity,
    organisationId: string | null,
    faqId: string | null,
    input: FaqInput,
  ) {
    const values = faqValues(input);
    const branchAnswers =
      input.branchAnswers === undefined ? undefined : branchAnswerValues(input.branchAnswers);
    if (organisationId === null && branchAnswers !== undefined && branchAnswers.length > 0)
      throw new AppError('SYS-400', {
        message: 'only a store’s FAQs have branch answers',
        details: { field: 'branchAnswers' },
      });
    const now = this.now();
    const id = await this.deps.db.withPlatformTx(async (tx) => {
      let before: (repo.FaqRow & { branchAnswers?: unknown }) | undefined;
      let id = faqId;
      if (id === null) {
        id = uuidv7(now.getTime());
        await repo.insertFaq(tx, { ...values, id, organisationId, updatedBy: actor.id, now });
      } else {
        const row = await repo.faqById(tx, id);
        if (!row || row.organisationId !== organisationId) throw noFaq();
        before =
          organisationId === null
            ? row
            : { ...row, branchAnswers: (await repo.branchAnswersOf(tx, [id])).get(id) ?? [] };
        await repo.updateFaq(tx, id, { ...values, updatedBy: actor.id }, now);
      }
      if (organisationId !== null && branchAnswers !== undefined) {
        for (const a of branchAnswers) {
          const branch = await this.deps.tenancy.branchIn(tx, a.branchId);
          if (branch?.organisationId !== organisationId)
            throw new AppError('SYS-400', {
              message: 'a branch answer names a branch that is not this store’s',
              details: { field: 'branchAnswers' },
            });
        }
        await repo.setBranchAnswers(tx, { id, organisationId }, branchAnswers, actor.id, now);
      }
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        organisationId,
        branchId: null,
        action: faqId === null ? 'faq.create' : 'faq.update',
        targetType: 'faq',
        targetId: id,
        before: before ?? null,
        after: branchAnswers === undefined ? values : { ...values, branchAnswers },
        reason: null,
        requestId: currentRequestId() ?? null,
      });
      return id;
    });
    return this.deps.db.withPlatformTx(async (tx) => {
      const row = await repo.faqById(tx, id);
      if (!row) throw noFaq();
      if (organisationId === null) return toFaq(row);
      return { ...toFaq(row), branchAnswers: (await repo.branchAnswersOf(tx, [id])).get(id) ?? [] };
    });
  }

  async deleteFaq(actor: StaffIdentity, organisationId: string, faqId: string) {
    await this.deps.db.withPlatformTx(async (tx) => {
      const before = await repo.faqById(tx, faqId);
      if (!before || before.organisationId !== organisationId) throw noFaq();
      await repo.deleteFaq(tx, faqId);
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        organisationId,
        branchId: null,
        action: 'faq.delete',
        targetType: 'faq',
        targetId: faqId,
        before,
        after: null,
        reason: null,
        requestId: currentRequestId() ?? null,
      });
    });
  }

  // ---- helpers ----------------------------------------------------------------------------------

  private ownsTicket(ticket: repo.TicketRow, caller: ShopperCaller) {
    return (
      (caller.deviceId !== undefined && ticket.deviceId === caller.deviceId) ||
      (caller.shopperId !== undefined && ticket.shopperId === caller.shopperId)
    );
  }

  private canSee(actor: TicketActor, ticket: repo.TicketRow) {
    if (actor.kind === 'shopper') return this.ownsTicket(ticket, actor.caller);
    const user = actor.user;
    if (user.role === 'super_admin') return true;
    return (
      user.organisationId === ticket.organisationId &&
      (user.role === 'head_office_admin' ||
        (user.role === 'store_manager' && user.branchIds.includes(ticket.branchId)))
    );
  }

  /** The caller's own order (device or account); anything else is ignored (no leaks). */
  private async ownOrderIn(tx: Tx, caller: ShopperCaller, orderId: string | undefined) {
    if (orderId === undefined) return undefined;
    const context = await this.deps.payments.orderContextIn(tx, orderId);
    if (!context) return undefined;
    const { order } = context;
    const owns =
      (caller.deviceId !== undefined && order.deviceId === caller.deviceId) ||
      (caller.shopperId !== undefined && order.shopperId === caller.shopperId);
    return owns ? context : undefined;
  }

  private async organisationOfBranch(tx: Tx, branchId: string | undefined) {
    if (branchId === undefined) return null;
    return (await this.deps.tenancy.branchIn(tx, branchId))?.organisationId ?? null;
  }

  private async branchesOf(tx: Tx, actor: StaffIdentity, branchId: string | undefined) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005', { message: 'no organisation' });
    if (branchId !== undefined) {
      const branch = await this.deps.tenancy.branchIn(tx, branchId);
      const allowed =
        branch?.organisationId === organisationId &&
        (actor.role === 'head_office_admin' || actor.branchIds.includes(branchId));
      if (!allowed) throw new AppError('AUTH-005', { message: 'no access to this branch' });
      return [branchId];
    }
    if (actor.role === 'head_office_admin')
      return this.deps.tenancy.branchIdsOfOrganisationIn(tx, organisationId);
    return [...actor.branchIds];
  }

  private async mustLoad(tx: Tx, id: string) {
    const row = await repo.ticketById(tx, id);
    if (!row) throw new Error(`ticket ${id} missing`);
    return row;
  }

  private async page(filter: Parameters<typeof repo.listTickets>[1], forStore: boolean) {
    const { rows, labels } = await this.deps.db.withPlatformTx(async (tx) => {
      const found = await repo.listTickets(tx, filter);
      return { rows: found, labels: forStore ? await this.labelsIn(tx, found) : undefined };
    });
    const page = rows.slice(0, filter.limit);
    const last = page.at(-1);
    return {
      data: page.map((r) => toTicket(r, forStore, labels)),
      nextCursor:
        rows.length > filter.limit && last
          ? Buffer.from(
              JSON.stringify({ t: new Date(last.created_at).toISOString(), i: last.id }),
            ).toString('base64url')
          : null,
    };
  }

  private async view(ticketId: string, forStore: boolean) {
    const found = await this.deps.db.withPlatformTx(async (tx) => {
      const row = await repo.ticketView(tx, ticketId);
      if (!row) return undefined;
      return { row, labels: forStore ? await this.labelsIn(tx, [row]) : undefined };
    });
    if (!found) throw noTicket();
    return toTicket(found.row, forStore, found.labels);
  }

  /** Shopper labels for store staff (lead, 7 Dec 2026), by ticket id. */
  private async labelsIn(tx: Tx, rows: readonly repo.TicketListRow[]) {
    const labels = new Map<string, string>();
    for (const organisationId of new Set(rows.map((r) => r.organisation_id))) {
      const mine = rows.filter((r) => r.organisation_id === organisationId);
      const labelOf = await this.deps.identity.storeShopperLabelsIn(
        tx,
        organisationId,
        mine.map((r) => r.shopper_id),
      );
      for (const r of mine) labels.set(r.id, labelOf(r.shopper_id));
    }
    return labels;
  }

  /** 9.3 AC: the branch inbox hears within seconds (branch and organisation streams). */
  private async toStoreIn(tx: Tx, ticket: repo.TicketRow, type: 'ticket.updated') {
    const data = { ticketId: ticket.id, status: ticket.status };
    await publish(tx.$client, `branch:${ticket.branchId}`, type, data);
    await publish(tx.$client, `org:${ticket.organisationId}`, type, data);
  }

  private async toShopperIn(
    tx: Tx,
    ticket: repo.TicketRow,
    type: 'ticket.message' | 'ticket.updated',
    data: Record<string, string>,
  ) {
    if (ticket.deviceId !== null)
      await publish(tx.$client, `device:${ticket.deviceId}`, type, data);
    if (ticket.shopperId !== null)
      await publish(tx.$client, `shopper:${ticket.shopperId}`, type, data);
  }

  /** AD §6.9: a store reply also goes by email when we have an address (account, else guest's). */
  private async emailShopperIn(tx: Tx, ticket: repo.TicketRow, reply: string, now: Date) {
    let email: string | null = null;
    if (ticket.shopperId !== null)
      email = (await this.deps.identity.receiptEmailIn(tx, ticket.shopperId))?.email ?? null;
    if (email === null && ticket.guestContactId !== null)
      email = await this.deps.identity.contactEmailIn(tx, ticket.guestContactId, now);
    if (email === null) return;
    const branch = await this.deps.tenancy.branchIn(tx, ticket.branchId);
    const view = await repo.ticketView(tx, ticket.id);
    const brand = await this.deps.tenancy.brandFor(
      tx,
      ticket.organisationId,
      view?.store_name ?? undefined,
    );
    await this.deps.notifications.sendEmail(tx, {
      to: email,
      destinationMasked: maskEmail(email),
      templateKey: 'support_reply',
      priority: 'normal',
      params: {
        storeName: view?.store_name ?? 'The store',
        branchName: branch?.name ?? '',
        ticketNumber: ticket.ticketNumber,
        reply: reply.length > 1_000 ? `${reply.slice(0, 1_000)}…` : reply,
        link: `${this.deps.shopperAppUrl.replace(/\/$/, '')}/support/${ticket.id}`,
      },
      extras: {
        brand: { name: brand.displayName, primary: brand.primary, onPrimary: brand.onPrimary },
        replyAt: formatWatTime(now),
      },
      recipient:
        ticket.shopperId !== null
          ? { type: 'shopper', id: ticket.shopperId }
          : { type: 'guest', id: null },
      organisationId: ticket.organisationId,
      related: { type: 'support_ticket', id: ticket.id },
    });
  }
}

function parseStatuses(status: string | undefined) {
  if (status === undefined || status === '') return undefined;
  const list = status.split(',').map((s) => s.trim());
  if (list.some((s) => !STATUSES.has(s as TicketStatus)))
    throw new AppError('SYS-400', { message: 'unknown status', details: { field: 'status' } });
  return list;
}

function faqValues(input: FaqInput): repo.FaqValues {
  const question = input.question.trim();
  const answer = input.answer.trim();
  if (question.length < 3 || question.length > 300)
    throw new AppError('SYS-400', {
      message: 'question must be 3–300 characters',
      details: { field: 'question' },
    });
  if (answer.length < 3 || answer.length > 2_000)
    throw new AppError('SYS-400', {
      message: 'answer must be 3–2,000 characters',
      details: { field: 'answer' },
    });
  const clean = (list: string[] | undefined) =>
    [...new Set((list ?? []).map((x) => x.trim().toLowerCase()).filter((x) => x !== ''))].slice(
      0,
      30,
    );
  return {
    question,
    answer,
    keywords: clean(input.keywords),
    screens: clean(input.screens),
    orderStates: clean(input.orderStates),
    offerSupport: input.offerSupport ?? false,
    active: input.active ?? true,
    topic: input.topic ?? null,
  };
}

/** Branch answers as given (gap 26): trimmed, 3–2,000 characters, each branch once, at most 50. */
function branchAnswerValues(list: { branchId: string; answer: string }[]) {
  if (list.length > 50)
    throw new AppError('SYS-400', {
      message: 'at most 50 branch answers',
      details: { field: 'branchAnswers' },
    });
  const seen = new Set<string>();
  return list.map((a) => {
    const answer = a.answer.trim();
    if (answer.length < 3 || answer.length > 2_000)
      throw new AppError('SYS-400', {
        message: 'a branch answer must be 3–2,000 characters',
        details: { field: 'branchAnswers' },
      });
    if (seen.has(a.branchId))
      throw new AppError('SYS-400', {
        message: 'one answer per branch',
        details: { field: 'branchAnswers' },
      });
    seen.add(a.branchId);
    return { branchId: a.branchId, answer };
  });
}

function toFaq(r: repo.FaqRow) {
  return {
    id: r.id,
    question: r.question,
    answer: r.answer,
    keywords: r.keywords,
    screens: r.screens,
    orderStates: r.orderStates,
    offerSupport: r.offerSupport,
    active: r.active,
    topic: r.topic as FaqTopic | null,
  };
}

/** "Hello there…": one line, at most `max` characters. */
function shorten(text: string | null, max: number): string | null {
  if (text === null) return null;
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}

function toTicket(r: repo.TicketListRow, forStore: boolean, labels?: ReadonlyMap<string, string>) {
  return {
    id: r.id,
    ticketNumber: r.ticket_number,
    status: r.status,
    category: r.category,
    branchId: r.branch_id,
    storeName: r.store_name,
    orderId: r.order_id,
    // HP-08: the snapshot is for the store; the shopper sees their own messages instead.
    ...(forStore && { context: (r.context_snapshot ?? {}) as Record<string, unknown> }),
    firstReplyDueAt: new Date(r.first_reply_due_at).toISOString(),
    ...(r.last_message_at !== null && { lastMessageAt: new Date(r.last_message_at).toISOString() }),
    unreadForShopper: r.last_author === 'store' || r.last_author === 'skipa',
    createdAt: new Date(r.created_at).toISOString(),
    resolvedAt: iso(r.resolved_at),
    rating: r.rating,
    ...(r.subject !== null && { subject: shorten(r.subject, 80) ?? '' }),
    lastMessagePreview: shorten(r.last_body, 120),
    firstRepliedAt: iso(r.first_replied_at),
    escalatedAt: iso(r.escalated_to_platform_at),
    escalatedToHeadOfficeAt: iso(r.escalated_to_head_office_at),
    ...(forStore && labels?.has(r.id) === true && { shopperLabel: labels.get(r.id) ?? 'Guest' }),
  };
}

function toMessage(m: repo.MessageRow, forStore: boolean) {
  return {
    id: m.id,
    authorType: m.author_type,
    ...(m.author_name !== null &&
      (forStore || m.author_type !== 'store') && { authorName: m.author_name }),
    body: m.body,
    ...(forStore && { internalNote: m.internal_note }),
    createdAt: new Date(m.created_at).toISOString(),
  };
}

function decodeCursor(cursor: string) {
  try {
    const { t, i } = JSON.parse(Buffer.from(cursor, 'base64url').toString()) as {
      t: string;
      i: string;
    };
    const createdAt = new Date(t);
    if (Number.isNaN(createdAt.getTime()) || !/^[0-9a-f-]{36}$/i.test(i)) throw new Error();
    return { createdAt, id: i };
  } catch {
    throw new AppError('SYS-400', { message: 'invalid cursor', details: { field: 'cursor' } });
  }
}
