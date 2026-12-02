// Orders and payment attempts (PRD 8, PY-01, PY-11, PY-12, CS-01–03; AD §6.4, §6.6).
//
// An order is created from the phone's cart after the server re-checks every price, limit and
// product; it keeps a snapshot of each line (DM-02). Paying starts a Paystack transaction on the
// store's subaccount with Skipa's fee as transaction_charge and the store bearing Paystack's fee.
// The order only becomes Paid when the server verifies the payment with Paystack (SKP-17).
import { DISPUTABLE_ORDER_STATUSES } from '@skipa/domain/disputes';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

import { applyBps, kobo } from '@skipa/domain/money';

import type { PaystackApi } from '../../integrations/paystack/types.ts';
import type { ServerAnalytics } from '../analytics/service.ts';
import type { CatalogueService } from '../catalogue/service.ts';
import type { ExitService } from '../exit/service.ts';
import type { NotificationsService } from '../notifications/service.ts';
import type { PosService } from '../pos/service.ts';
import type { ReceiptsService } from '../receipts/service.ts';
import type { ShoppingService } from '../shopping/service.ts';
import type { TenancyService } from '../tenancy/service.ts';
import { currentRequestId } from '../../platform/context.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { uuidv7 } from '../../platform/ids.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Enqueuer } from '../../platform/queue.ts';
import { publish } from '../../platform/realtime.ts';
import { MonitoredPaystack, PaymentsAvailability } from './availability.ts';
import { PaymentConfirmations } from './confirm.ts';
import * as repo from './repo.ts';

export interface PaymentsDeps {
  db: Database;
  tenancy: TenancyService;
  catalogue: CatalogueService;
  shopping: ShoppingService;
  analytics: ServerAnalytics;
  queue: Enqueuer;
  receipts: ReceiptsService;
  exit: ExitService;
  pos: PosService;
  notifications: NotificationsService;
  paystack: PaystackApi;
  logger: Logger;
  /** Where Paystack's redirect checkout returns to (Q09). */
  callbackUrl: string;
  /** Domain of the pseudonymous per-order customer email (AD §6.6). */
  paymentEmailDomain: string;
  now?: () => Date;
}

const DISPUTE_STATES = new Set(['disputed', 'chargeback_won', 'chargeback_lost']);

export interface Caller {
  deviceId?: string | undefined;
  shopperId?: string | undefined;
  appVersion?: string | undefined;
}

export interface OrderInput {
  sessionId: string;
  items: { productId: string; quantity: number; expectedUnitPriceKobo?: number | undefined }[];
  channel: repo.Channel;
}

const MAX_ORDER_LINES = 100;
/** A pending attempt younger than this is handed back instead of starting a second charge. */
const REUSE_ATTEMPT_MS = 30 * 60_000;
/** An attempt still being initialised (another request is talking to Paystack). */
const INITIALISING_MS = 60_000;
/** SH-19, PAY-007: after this long pending the phone says "don't pay again, we're checking". */
export const PENDING_TOO_LONG_MS = 2 * 60_000;
/** Orders that can (still) be paid: a new attempt or a retry after a failure (AD §6.4). */
const PAYABLE: ReadonlySet<repo.OrderStatus> = new Set(['created', 'pending', 'failed']);

type BlockReason = 'till_only' | 'category_off' | 'price_updating' | 'not_ready';

interface SaleLine {
  productId: string;
  barcode: string | null;
  name: string;
  categoryId: string | null;
  categoryName: string;
  checkLevel: string;
  extraChecks: boolean;
  weightGrams: number;
  unitPriceKobo: number;
  quantity: number;
  lineTotalKobo: number;
}

const noOrder = () => new AppError('SYS-404', { message: 'no such order' });

function invalid(field: string, reason: string, message: string) {
  return new AppError('SYS-400', { message, details: { field, reason } });
}

/** Paystack's hosted checkout page for an access code (Q09 redirect fallback). */
const checkoutUrl = (accessCode: string) => `https://checkout.paystack.com/${accessCode}`;

export class PaymentsService {
  /** Chargebacks (PY-09): attached once the disputes module exists. */
  disputes: { syncDispute(paystackDisputeId: number): Promise<unknown> } | undefined;

  private readonly deps: PaymentsDeps;
  private readonly now: () => Date;
  readonly confirmations: PaymentConfirmations;
  readonly availability: PaymentsAvailability;
  /** Every Paystack call goes through this, so the breaker sees its outcome (NF-05). */
  private readonly paystack: PaystackApi;

  constructor(deps: PaymentsDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
    this.availability = new PaymentsAvailability({ ...deps, now: this.now });
    this.paystack = new MonitoredPaystack(deps.paystack, this.availability);
    this.confirmations = new PaymentConfirmations({
      ...deps,
      paystack: this.paystack,
      now: this.now,
    });
  }

  private owns(order: { deviceId: string; shopperId: string | null }, caller: Caller) {
    return (
      (caller.deviceId !== undefined && order.deviceId === caller.deviceId) ||
      (caller.shopperId !== undefined && order.shopperId === caller.shopperId)
    );
  }

  // ---- create (PY-01, SH-16, CS-01, CS-03) -------------------------------------------------------

  async createOrder(caller: Caller, idempotencyKey: string, input: OrderInput) {
    const deviceId = caller.deviceId;
    if (deviceId === undefined)
      throw new AppError('AUTH-001', { message: 'device token required' });
    if (input.items.length === 0) throw invalid('items', 'empty', 'the cart is empty');
    if (input.items.length > MAX_ORDER_LINES)
      throw invalid('items', 'too_many', `an order has at most ${String(MAX_ORDER_LINES)} lines`);
    // The shopper pays the price they saw; without it the server cannot tell them it changed.
    if (input.items.some((i) => i.expectedUnitPriceKobo === undefined))
      throw invalid(
        'expectedUnitPriceKobo',
        'required',
        'every line needs the price the shopper saw',
      );

    // The same request again (after a lost response) gets the same order (CS-03).
    const earlier = await this.deps.db.withPlatformTx((tx) =>
      repo.orderByDeviceKey(tx, deviceId, idempotencyKey),
    );
    if (earlier) return this.view(earlier);

    const session = await this.deps.shopping.sessionForOrder(caller, input.sessionId);
    await this.availability.assertAvailable();
    const terms = await this.deps.tenancy.paymentTerms(session.branchId);
    if (!terms.channels[input.channel])
      throw new AppError('PAY-003', {
        message: `${input.channel} is switched off at this branch`,
        details: { channel: input.channel },
      });

    const wanted = new Map<string, { quantity: number; expected: number }>();
    for (const item of input.items) {
      const line = wanted.get(item.productId);
      wanted.set(item.productId, {
        quantity: (line?.quantity ?? 0) + item.quantity,
        expected: line?.expected ?? (item.expectedUnitPriceKobo as number),
      });
    }
    const sale = new Map(
      (await this.deps.catalogue.saleLines(session.branchId, [...wanted.keys()])).map((s) => [
        s.productId,
        s,
      ]),
    );

    const blocked: { productId: string; reason: BlockReason }[] = [];
    const priceChanges: { productId: string; oldPriceKobo: number; newPriceKobo: number }[] = [];
    const lines: SaleLine[] = [];
    for (const [productId, { quantity, expected }] of wanted) {
      const s = sale.get(productId);
      if (
        !s ||
        s.status !== 'available' ||
        s.weightGrams === null ||
        s.categoryName === null ||
        s.checkLevel === null
      ) {
        const status = s?.status ?? 'not_ready';
        blocked.push({
          productId,
          reason: status === 'available' ? 'not_ready' : status,
        });
        continue;
      }
      if (expected !== s.priceKobo)
        priceChanges.push({ productId, oldPriceKobo: expected, newPriceKobo: s.priceKobo });
      lines.push({
        productId,
        barcode: s.barcode,
        name: s.name,
        categoryId: s.categoryId,
        categoryName: s.categoryName,
        checkLevel: s.checkLevel,
        extraChecks: s.extraChecks,
        weightGrams: s.weightGrams,
        unitPriceKobo: s.priceKobo,
        quantity,
        lineTotalKobo: s.priceKobo * quantity,
      });
    }
    // CART-006: nothing is charged at a price the shopper did not see, or for an item they
    // cannot take through Skipa. The phone shows the changes and asks again.
    if (blocked.length > 0 || priceChanges.length > 0)
      throw new AppError('CART-006', {
        message: 'the cart changed since the phone priced it',
        details: { priceChanges, blocked },
      });

    const itemCount = lines.reduce((n, l) => n + l.quantity, 0);
    const totalKobo = lines.reduce((n, l) => n + l.lineTotalKobo, 0);
    if (totalKobo > terms.maxValueKobo || itemCount > terms.maxItems)
      throw new AppError('CART-004', {
        message: 'the cart is over the branch limit',
        details: {
          limit: totalKobo > terms.maxValueKobo ? 'value' : 'items',
          maxValueKobo: terms.maxValueKobo,
          maxItems: terms.maxItems,
          totalKobo,
          itemCount,
        },
      });
    const feeKobo = applyBps(kobo(totalKobo), terms.feeBps);

    const now = this.now();
    const order = await this.deps.db.withPlatformTx(async (tx) => {
      const id = uuidv7(now.getTime());
      const number = await repo.nextOrderNumber(tx, session.branchId);
      const inserted = await repo.insertOrder(tx, {
        id,
        organisationId: session.organisationId,
        branchId: session.branchId,
        sessionId: session.id,
        deviceId,
        shopperId: caller.shopperId ?? session.shopperId,
        orderNumber: `SKP-${terms.branchCode}-${String(number).padStart(5, '0')}`,
        itemCount,
        totalKobo,
        platformFeeBps: terms.feeBps,
        platformFeeKobo: feeKobo,
        idempotencyKey,
        now,
      });
      if (!inserted) return undefined; // a parallel request with the same key won
      await repo.insertOrderItems(
        tx,
        lines.map((l) => ({ ...l, orderId: id, organisationId: session.organisationId })),
      );
      await repo.setStatus(
        tx,
        { id, organisationId: session.organisationId, status: null },
        'created',
        { type: 'shopper', id: caller.shopperId ?? null },
        currentRequestId() ?? null,
        now,
      );
      return repo.orderById(tx, id);
    });
    const result =
      order ??
      (await this.deps.db.withPlatformTx((tx) =>
        repo.orderByDeviceKey(tx, deviceId, idempotencyKey),
      ));
    if (!result) throw new Error('order missing after insert');
    return this.view(result);
  }

  /** Whether the caller may follow this order's events (SSE `order:<id>`). */
  async ownsOrder(caller: Caller, orderId: string): Promise<boolean> {
    const order = await this.deps.db.withPlatformTx((tx) => repo.orderById(tx, orderId));
    return order !== undefined && this.owns(order, caller);
  }

  // ---- exit (EX-01–07): inside the exit check's transaction --------------------------------------

  async orderForExitIn(tx: Tx, orderId: string) {
    const order = await repo.lockOrder(tx, orderId);
    if (!order) return undefined;
    return { ...order, items: await repo.itemsOf(tx, orderId) };
  }

  /** The shopper walked out: Paid → Exited (AD §6.4). Other states keep theirs. */
  async markExitedIn(tx: Tx, order: repo.OrderRow, checkerUserId: string, now: Date) {
    await repo.markExited(tx, order.id, now);
    if (order.status === 'paid')
      await repo.setStatus(
        tx,
        order,
        'exited',
        { type: 'user', id: checkerUserId, reason: 'exit check' },
        currentRequestId() ?? null,
        now,
      );
    await publish(tx.$client, `order:${order.id}`, 'order.updated', {
      orderId: order.id,
      status: order.status === 'paid' ? 'exited' : order.status,
    });
  }

  // ---- refunds (AD §6.4): the refunds module moves the order, payments writes it ------------------

  /** An order, not locked (who owns it, its state). */
  async orderIn(tx: Tx, orderId: string) {
    return repo.orderById(tx, orderId);
  }

  /** The order behind a refund, locked, with its lines (POS refund posting). */
  async orderForRefundIn(tx: Tx, orderId: string) {
    return this.orderForExitIn(tx, orderId);
  }

  /**
   * Order status changes caused by a refund, with history (CS-01) and the shopper's live update.
   * Only the refund transitions of AD §6.4 are accepted.
   */
  async refundStatusIn(
    tx: Tx,
    order: repo.OrderRow,
    to: 'refund_requested' | 'awaiting_head_office' | 'refunded' | 'paid' | 'exited',
    actor: { type: 'shopper' | 'user'; id: string | null; reason: string },
    now: Date,
  ) {
    const allowed: Record<string, readonly string[]> = {
      refund_requested: ['paid', 'exited'],
      awaiting_head_office: ['paid', 'exited'],
      refunded: ['refund_requested', 'awaiting_head_office'],
      paid: ['refund_requested', 'awaiting_head_office'],
      exited: ['refund_requested', 'awaiting_head_office'],
    };
    // A chargeback took over the order (AD §6.4): the refund keeps its own history, the order keeps
    // the dispute's status.
    if (DISPUTE_STATES.has(order.status)) return;
    if (!allowed[to]?.includes(order.status))
      throw new Error(`order ${order.id}: ${order.status} → ${to} is not a refund transition`);
    await repo.setStatus(tx, order, to, actor, currentRequestId() ?? null, now);
    await publish(tx.$client, `order:${order.id}`, 'order.updated', {
      orderId: order.id,
      status: to,
    });
  }

  // ---- support (HP-08) -----------------------------------------------------------------------------

  /** The order and its payment attempts, for a support ticket's snapshot and the help chat. */
  async orderContextIn(tx: Tx, orderId: string) {
    const order = await repo.orderById(tx, orderId);
    if (!order) return undefined;
    const attempts = await repo.attemptsOf(tx, orderId);
    return {
      order,
      attempts: attempts.map((a) => ({
        reference: a.reference,
        channel: a.channel,
        status: a.status,
        amountKobo: a.amountKobo,
        createdAt: a.createdAt.toISOString(),
      })),
    };
  }

  // ---- disputes (PY-09, AD §6.4) -----------------------------------------------------------------

  /** The attempt (and so the order) a Paystack reference belongs to. */
  async attemptByReferenceIn(tx: Tx, reference: string) {
    return repo.attemptByReference(tx, reference);
  }

  /** Order status changes caused by a chargeback, with history and the shopper's live update. */
  async disputeStatusIn(
    tx: Tx,
    order: repo.OrderRow,
    to: 'disputed' | 'chargeback_won' | 'chargeback_lost',
    reason: string,
    now: Date,
  ) {
    if (order.status === to) return;
    const allowed =
      to === 'disputed'
        ? (DISPUTABLE_ORDER_STATUSES as readonly string[]).includes(order.status)
        : order.status === 'disputed';
    if (!allowed)
      throw new Error(`order ${order.id}: ${order.status} → ${to} is not a dispute transition`);
    await repo.setStatus(
      tx,
      order,
      to,
      { type: 'paystack', id: null, reason },
      currentRequestId() ?? null,
      now,
    );
    await publish(tx.$client, `order:${order.id}`, 'order.updated', {
      orderId: order.id,
      status: to,
    });
  }

  // ---- read (SH-18, SH-19) -----------------------------------------------------------------------

  async getOrder(caller: Caller, orderId: string) {
    const order = await this.deps.db.withPlatformTx((tx) => repo.orderById(tx, orderId));
    if (!order || !this.owns(order, caller)) throw noOrder();
    return this.view(order);
  }

  /** The order as staff see it (traces); undefined when there is no such order. */
  async staffOrderView(orderId: string) {
    const order = await this.deps.db.withPlatformTx((tx) => repo.orderById(tx, orderId));
    return order ? this.view(order) : undefined;
  }

  private async view(order: repo.OrderRow) {
    const { items, attempts } = await this.deps.db.withPlatformTx(async (tx) => ({
      items: await repo.itemsOf(tx, order.id),
      attempts: await repo.attemptsOf(tx, order.id),
    }));
    const open = attempts.filter((a) => a.status === 'initialized' || a.status === 'pending');
    const pendingSince = order.status === 'pending' ? (open.at(-1)?.createdAt ?? null) : null;
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      branchId: order.branchId,
      items: items.map((i) => ({
        id: i.id,
        name: i.name,
        ...(i.barcode !== null && { barcode: i.barcode }),
        quantity: i.quantity,
        unitPriceKobo: i.unitPriceKobo,
        lineTotalKobo: i.lineTotalKobo,
        categoryName: i.categoryName,
      })),
      itemCount: order.itemCount,
      totalKobo: order.totalKobo,
      createdAt: order.createdAt.toISOString(),
      paidAt: order.paidAt?.toISOString() ?? null,
      exitValidUntil: order.exitValidUntil?.toISOString() ?? null,
      receiptId: await this.deps.receipts.receiptIdOf(order.id),
      pendingSince: pendingSince?.toISOString() ?? null,
      pendingTooLong:
        pendingSince !== null &&
        this.now().getTime() - pendingSince.getTime() > PENDING_TOO_LONG_MS,
    };
  }

  // ---- pay (SH-17, PY-01, PY-11, PY-12) ----------------------------------------------------------

  /**
   * Start (or resume) paying an order. A pending attempt on the same channel younger than 30
   * minutes is handed back, so a double tap never opens two live charges; older or other-channel
   * attempts are superseded. The order stays locked while the attempt is chosen, not while
   * Paystack is called.
   */
  async startPayment(
    caller: Caller,
    orderId: string,
    idempotencyKey: string,
    channel: repo.Channel,
  ) {
    const found = await this.deps.db.withPlatformTx((tx) => repo.orderById(tx, orderId));
    if (!found || !this.owns(found, caller)) throw noOrder();
    // NF-05: no new charge that Skipa may not be able to confirm.
    await this.availability.assertAvailable();
    const terms = await this.deps.tenancy.paymentTerms(found.branchId);
    const now = this.now();

    const decision = await this.deps.db.withPlatformTx(async (tx) => {
      const order = await repo.lockOrder(tx, orderId);
      if (!order) throw noOrder();
      const attempts = await repo.attemptsOf(tx, order.id);
      const replay = attempts.find((a) => a.idempotencyKey === idempotencyKey);
      if (replay) return { order, attempt: replay, created: false as const };
      if (!PAYABLE.has(order.status))
        throw new AppError('PAY-004', {
          message: `the order is ${order.status}`,
          details: { status: order.status },
        });
      if (!terms.channels[channel])
        throw new AppError('PAY-003', {
          message: `${channel} is switched off at this branch`,
          details: { channel },
        });
      if (terms.subaccountCode === null) {
        this.deps.logger.error(
          { event: 'payments.no_subaccount', organisationId: order.organisationId },
          'store has no active Paystack subaccount',
        );
        throw new AppError('PAY-002', { message: 'the store cannot take payments yet' });
      }

      const age = (a: repo.AttemptRow) => now.getTime() - a.createdAt.getTime();
      const open = attempts.filter((a) => a.status === 'initialized' || a.status === 'pending');
      const live = open.find(
        (a) => a.channel === channel && a.accessCode !== null && age(a) < REUSE_ATTEMPT_MS,
      );
      if (live) return { order, attempt: live, created: false as const };
      if (open.some((a) => a.status === 'initialized' && age(a) < INITIALISING_MS))
        throw new AppError('SYS-410', { message: 'a payment is already being started' });

      await repo.setAttemptStatus(
        tx,
        open.map((a) => a.id),
        'superseded',
        now,
      );
      const id = uuidv7(now.getTime());
      // Paystack references are unique across Skipa's whole integration, and order numbers only
      // within a branch: a short random tail keeps two stores' "SKP-LK-00001-A1" apart.
      const reference = `${order.orderNumber}-A${String(attempts.length + 1)}-${id.slice(-6).toUpperCase()}`;
      await repo.insertAttempt(tx, {
        id,
        orderId: order.id,
        organisationId: order.organisationId,
        reference,
        idempotencyKey,
        channel,
        amountKobo: order.totalKobo,
        subaccountCode: terms.subaccountCode,
        transactionChargeKobo: order.platformFeeKobo,
        now,
      });
      const attempt = await repo.attemptById(tx, id);
      if (!attempt) throw new Error('attempt missing after insert');
      return { order, attempt, created: true as const, subaccountCode: terms.subaccountCode };
    });

    const { order, attempt } = decision;
    if (!decision.created) {
      if (attempt.accessCode !== null) return this.render(attempt, attempt.accessCode);
      if (attempt.status === 'initialized')
        throw new AppError('SYS-410', { message: 'a payment is already being started' });
      throw new AppError('PAY-002', { message: 'this payment could not be started' });
    }

    let accessCode: string;
    const requestId = currentRequestId();
    try {
      const init = await this.paystack.initialize({
        email: `o-${order.id}@${this.deps.paymentEmailDomain}`,
        amountKobo: attempt.amountKobo,
        reference: attempt.reference,
        subaccount: decision.subaccountCode,
        transactionChargeKobo: order.platformFeeKobo,
        channels: [channel],
        callbackUrl: this.deps.callbackUrl,
        metadata: {
          order_id: order.id,
          attempt_id: attempt.id,
          ...(requestId !== undefined && { request_id: requestId }),
        },
      });
      accessCode = init.accessCode;
    } catch (error) {
      // The attempt keeps its reference, so a retry never reuses one Paystack may have seen.
      await this.deps.db.withPlatformTx((tx) =>
        repo.setAttemptStatus(tx, [attempt.id], 'failed', this.now(), 'initialise failed'),
      );
      this.deps.logger.warn(
        { event: 'payments.initialise_failed', err: error, reference: attempt.reference },
        'Paystack initialise failed',
      );
      throw new AppError('PAY-002', { message: 'Paystack initialise failed' });
    }

    await this.deps.db.withPlatformTx(async (tx) => {
      const current = await repo.lockOrder(tx, order.id);
      await repo.attemptInitialised(tx, attempt.id, accessCode, this.now());
      await this.confirmations.scheduleVerifies(tx, attempt.id);
      if (current && (current.status === 'created' || current.status === 'failed'))
        await repo.setStatus(
          tx,
          current,
          'pending',
          { type: 'shopper', id: caller.shopperId ?? null },
          currentRequestId() ?? null,
          this.now(),
        );
      await this.deps.analytics.track(
        tx,
        'payment_started',
        {
          app: 'shopper',
          ...(caller.appVersion !== undefined && { appVersion: caller.appVersion }),
          deviceId: order.deviceId,
          shopperId: order.shopperId,
          sessionId: order.sessionId,
          organisationId: order.organisationId,
          branchId: order.branchId,
        },
        { channel },
      );
    });
    if (order.sessionId !== null) await this.deps.shopping.beginCheckout(order.sessionId);
    return this.render(attempt, accessCode);
  }

  private render(attempt: repo.AttemptRow, accessCode: string) {
    return {
      attemptId: attempt.id,
      reference: attempt.reference,
      accessCode,
      authorizationUrl: checkoutUrl(accessCode),
      publicKey: this.paystack.publicKey,
      amountKobo: attempt.amountKobo,
    };
  }

  // ---- confirmation entry points (PY-02–04, Q09) --------------------------------------------------

  /**
   * POST /v1/orders/{id}/verify: the phone asks for a check now (after the Paystack popup closes).
   * Never trusted as success on its own: it only makes the server ask Paystack sooner.
   */
  async nudgeVerify(caller: Caller, orderId: string) {
    const order = await this.deps.db.withPlatformTx((tx) => repo.orderById(tx, orderId));
    if (!order || !this.owns(order, caller)) throw noOrder();
    if (order.status === 'pending' || order.status === 'failed') {
      const attempts = await this.deps.db.withPlatformTx((tx) => repo.attemptsOf(tx, order.id));
      const open = attempts.filter((a) => a.status === 'initialized' || a.status === 'pending');
      for (const a of open.slice(-2))
        try {
          await this.confirmations.verifyReference(a.reference, 'client_nudge');
        } catch (error) {
          // The jobs keep checking; the phone keeps waiting.
          this.deps.logger.warn(
            { event: 'payments.nudge_verify_failed', err: error, reference: a.reference },
            'verify on nudge failed',
          );
        }
    }
    const fresh = await this.deps.db.withPlatformTx((tx) => repo.orderById(tx, orderId));
    return this.view(fresh ?? order);
  }

  /**
   * GET /v1/payments/return (Q09 redirect checkout): queue a verify now and send the shopper to
   * the confirming screen. undefined when the reference is not one of ours.
   */
  async paymentReturn(reference: string): Promise<string | undefined> {
    return this.deps.db.withPlatformTx(async (tx) => {
      const attempt = await repo.attemptByReference(tx, reference);
      if (!attempt) return undefined;
      if (attempt.status === 'initialized' || attempt.status === 'pending')
        await this.deps.queue.enqueue(
          tx,
          'payments.verify',
          { attemptId: attempt.id },
          { singletonKey: `${attempt.id}:return`, singletonSeconds: 10 },
        );
      return attempt.orderId;
    });
  }

  /**
   * POST /v1/webhooks/paystack (PY-04, NF-09): HMAC-SHA512 of the raw body with the secret key,
   * compared in constant time. The event is stored once (dedupe key) and processed by a job.
   */
  async receiveWebhook(rawBody: Buffer, signature: string | undefined) {
    const expected = createHmac('sha512', this.paystack.webhookSecret)
      .update(rawBody)
      .digest('hex');
    const given = Buffer.from(signature ?? '', 'utf8');
    if (given.length !== expected.length || !timingSafeEqual(given, Buffer.from(expected))) {
      this.deps.logger.warn(
        { event: 'payments.webhook_rejected', code: 'PAY-009' },
        'Paystack webhook signature invalid',
      );
      throw new AppError('PAY-009', { message: 'invalid webhook signature' });
    }
    let body: { event?: unknown; data?: Record<string, unknown> };
    try {
      body = JSON.parse(rawBody.toString('utf8')) as typeof body;
    } catch {
      throw new AppError('SYS-400', { message: 'webhook body is not JSON' });
    }
    const eventType = typeof body.event === 'string' ? body.event : 'unknown';
    const data = body.data ?? {};
    // Dispute events carry the charge's reference as transaction_reference or transaction.reference.
    const nested = data.transaction as { reference?: unknown } | null | undefined;
    const reference =
      [data.reference, data.transaction_reference, nested?.reference].find(
        (v): v is string => typeof v === 'string',
      ) ?? null;
    const field = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
    const dedupeKey = createHash('sha256')
      .update([eventType, field(data.id), field(data.status), reference ?? ''].join('\u0000'))
      .digest('hex');
    const stored = await this.deps.db.withPlatformTx(async (tx) => {
      const id = await repo.insertEvent(tx, {
        dedupeKey,
        eventType,
        reference,
        payload: scrubWebhook(body),
        requestId: currentRequestId() ?? null,
      });
      if (id !== undefined)
        await this.deps.queue.enqueue(tx, 'payments.process_webhook', { eventId: id });
      return id !== undefined;
    });
    this.deps.logger.info(
      { event: 'payments.webhook', type: eventType, reference, duplicate: !stored },
      'Paystack webhook',
    );
  }

  /** payments.process_webhook: a charge event leads to a verify; others wait for M4 (disputes). */
  async processWebhook(eventId: string) {
    const event = await this.deps.db.withPlatformTx((tx) => repo.eventById(tx, eventId));
    if (!event || event.processedAt !== null) return;
    try {
      if (event.eventType === 'charge.success' && event.reference !== null)
        await this.confirmations.verifyReference(event.reference, 'webhook');
      else if (event.eventType.startsWith('charge.dispute.')) {
        // The webhook only says which dispute; its state always comes from Paystack (brief §10).
        const disputeId = (event.payload as { data?: { id?: unknown } } | null)?.data?.id;
        if (typeof disputeId === 'number' && this.disputes)
          await this.disputes.syncDispute(disputeId);
      }
      await this.deps.db.withPlatformTx((tx) => repo.finishEvent(tx, event.id, null, this.now()));
    } catch (error) {
      this.deps.logger.error(
        { event: 'payments.webhook_failed', code: 'PAY-008', err: error, eventId },
        'Paystack webhook processing failed',
      );
      await this.deps.db.withPlatformTx((tx) =>
        repo.finishEvent(
          tx,
          event.id,
          error instanceof Error ? error.message.slice(0, 500) : 'failed',
          this.now(),
        ),
      );
      throw error;
    }
  }
}

/**
 * The stored copy of a webhook (AD §6.6): no customer email or name, no authorisation code, no
 * account details. Amounts, ids, status, channel, card BIN/last 4 and metadata stay.
 */
export function scrubWebhook(body: { event?: unknown; data?: Record<string, unknown> }) {
  const data = { ...(body.data ?? {}) };
  if (data.customer !== null && typeof data.customer === 'object') {
    const { id, customer_code } = data.customer as Record<string, unknown>;
    data.customer = { id, customer_code };
  }
  if (data.authorization !== null && typeof data.authorization === 'object') {
    const { bin, last4, brand, channel, card_type, bank, country_code } =
      data.authorization as Record<string, unknown>;
    data.authorization = { bin, last4, brand, channel, card_type, bank, country_code };
  }
  for (const key of ['ip_address', 'source']) Reflect.deleteProperty(data, key);
  // Dispute events nest the transaction (with its customer) and free-text messages.
  if (data.transaction !== null && typeof data.transaction === 'object') {
    const { id, reference, amount, currency, status, channel, paid_at } =
      data.transaction as Record<string, unknown>;
    data.transaction = { id, reference, amount, currency, status, channel, paid_at };
  }
  for (const key of ['messages', 'history', 'note', 'evidence', 'attachments'])
    Reflect.deleteProperty(data, key);
  return { event: body.event, data };
}
