// Payment confirmation (PY-02–04, IR-01, IR-02; AD §6.4, §6.6). An order becomes Paid only when
// Paystack's verify endpoint says `success` with the attempt's amount, NGN, the same reference and
// the store's subaccount. Webhooks, the polling jobs, the sweep and the phone's nudge all end here,
// and every path is idempotent: the order and attempt are locked and their state decides.
//
// Paid happens in one transaction: attempt success, order Paid, receipt, exit plan, POS sale
// posting, session ended, and the real-time events (delivered at commit).
import type { PaystackApi, VerifiedTransaction } from '../../integrations/paystack/types.ts';
import type { ServerAnalytics } from '../analytics/service.ts';
import type { ExitService } from '../exit/service.ts';
import type { NotificationsService } from '../notifications/service.ts';
import type { PosService } from '../pos/service.ts';
import type { ReceiptsService } from '../receipts/service.ts';
import type { ShoppingService } from '../shopping/service.ts';
import type { TenancyService } from '../tenancy/service.ts';
import { currentRequestId } from '../../platform/context.ts';
import type { Database, Tx } from '../../platform/db.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Enqueuer } from '../../platform/queue.ts';
import { publish } from '../../platform/realtime.ts';
import * as repo from './repo.ts';

export interface ConfirmDeps {
  db: Database;
  queue: Enqueuer;
  paystack: PaystackApi;
  tenancy: TenancyService;
  receipts: ReceiptsService;
  exit: ExitService;
  pos: PosService;
  shopping: ShoppingService;
  notifications: NotificationsService;
  analytics: ServerAnalytics;
  logger: Logger;
  now: () => Date;
}

export type Outcome =
  'paid' | 'already_paid' | 'pending' | 'failed' | 'abandoned' | 'mismatch' | 'stray' | 'unknown';

/** Paystack shows "abandoned" while the shopper is still on its page; it is final after this. */
const ABANDONED_FINAL_MS = 30 * 60_000;
const EXPIRE_MS = 24 * 3_600_000;
/** Order statuses in which a paid order already exists: another charge is a stray (IR-02). */
const ALREADY_PAID: ReadonlySet<repo.OrderStatus> = new Set([
  'paid',
  'exited',
  'refund_requested',
  'awaiting_head_office',
  'disputed',
  'chargeback_won',
  'chargeback_lost',
]);
const TENDERS = new Set(['card', 'bank_transfer', 'ussd']);

const actorOf = (via: repo.VerifiedVia) =>
  via === 'webhook'
    ? ({ type: 'paystack', id: null } as const)
    : via === 'client_nudge'
      ? ({ type: 'shopper', id: null } as const)
      : ({ type: 'job', id: null } as const);

export class PaymentConfirmations {
  private readonly deps: ConfirmDeps;

  constructor(deps: ConfirmDeps) {
    this.deps = deps;
  }

  /** The verify delays after initialise (PY-03): +10 s, +30 s, +2 min, +10 min. */
  async scheduleVerifies(tx: Tx, attemptId: string) {
    for (const seconds of [10, 30, 120, 600])
      await this.deps.queue.enqueue(
        tx,
        'payments.verify',
        { attemptId },
        { startAfter: seconds, singletonKey: `${attemptId}:${String(seconds)}` },
      );
  }

  /** payments.verify: verify one attempt if it is still open. */
  async verifyAttempt(attemptId: string, via: repo.VerifiedVia = 'poll'): Promise<Outcome> {
    const attempt = await this.deps.db.withPlatformTx((tx) => repo.attemptById(tx, attemptId));
    if (!attempt) return 'unknown';
    if (attempt.status !== 'initialized' && attempt.status !== 'pending') return 'already_paid';
    return this.verifyReference(attempt.reference, via);
  }

  /**
   * Ask Paystack about a reference and apply the answer. Paystack errors propagate (the job
   * retries); the database is only touched once the answer is in hand.
   */
  async verifyReference(reference: string, via: repo.VerifiedVia): Promise<Outcome> {
    const attempt = await this.deps.db.withPlatformTx((tx) =>
      repo.attemptByReference(tx, reference),
    );
    if (!attempt) {
      this.deps.logger.warn(
        { event: 'payments.unknown_reference', reference },
        'Paystack reference not found',
      );
      return 'unknown';
    }
    if (attempt.status === 'success') return 'already_paid';
    const verified = await this.deps.paystack.verify(reference);
    return this.deps.db.withPlatformTx((tx) =>
      this.apply(tx, attempt.orderId, reference, verified, via),
    );
  }

  private async apply(
    tx: Tx,
    orderId: string,
    reference: string,
    verified: VerifiedTransaction | undefined,
    via: repo.VerifiedVia,
  ): Promise<Outcome> {
    const now = this.deps.now();
    const order = await repo.lockOrder(tx, orderId);
    const attempt = await repo.lockAttemptByReference(tx, reference);
    if (!order || !attempt) return 'unknown';
    await repo.countVerify(tx, attempt.id);
    if (attempt.status === 'success') return 'already_paid';
    const age = now.getTime() - attempt.createdAt.getTime();

    if (!verified) return 'pending'; // Paystack has not seen it (the page never opened)
    switch (verified.status) {
      case 'success':
        return this.success(tx, order, attempt, verified, via, now);
      case 'failed':
      case 'reversed':
        await repo.closeAttempt(tx, attempt.id, 'failed', verified.gatewayResponse, via, now);
        await this.failIfNothingOpen(tx, order, attempt, via, verified.gatewayResponse, now);
        return 'failed';
      case 'abandoned':
        if (age < ABANDONED_FINAL_MS) return 'pending';
        await repo.closeAttempt(tx, attempt.id, 'abandoned', 'abandoned', via, now);
        await this.failIfNothingOpen(tx, order, attempt, via, 'abandoned', now);
        return 'abandoned';
      default:
        return 'pending';
    }
  }

  private async success(
    tx: Tx,
    order: repo.OrderRow,
    attempt: repo.AttemptRow,
    verified: VerifiedTransaction,
    via: repo.VerifiedVia,
    now: Date,
  ): Promise<Outcome> {
    const charge = {
      transactionId: verified.id,
      channelPaid: verified.channel,
      feesKobo: verified.feesKobo,
      gatewayResponse: verified.gatewayResponse,
      cardBin: verified.card?.bin ?? null,
      cardLast4: verified.card?.last4 ?? null,
      cardBrand: verified.card?.brand ?? null,
      paidAt: verified.paidAt !== null ? new Date(verified.paidAt) : now,
      via,
      now,
    };

    // PY-02: every field must match, or there is no receipt.
    const mismatches = [
      verified.amountKobo !== attempt.amountKobo && 'amount',
      verified.currency !== 'NGN' && 'currency',
      verified.reference !== attempt.reference && 'reference',
      verified.subaccountCode !== attempt.subaccountCode && 'subaccount',
    ].filter((m): m is string => m !== false);
    if (mismatches.length > 0) {
      await repo.recordCharge(tx, attempt.id, {
        ...charge,
        status: 'failed',
        gatewayResponse: `mismatch: ${mismatches.join(', ')}`,
      });
      await this.stray(tx, order, attempt, verified, 'amount_mismatch', now, {
        code: 'PAY-010',
        severity: 'critical',
        title: 'Payment did not match the order',
        detail: mismatches.join(', '),
      });
      await this.failIfNothingOpen(tx, order, attempt, via, 'mismatch', now);
      return 'mismatch';
    }

    if (
      ALREADY_PAID.has(order.status) ||
      order.status === 'refunded' ||
      order.status === 'partially_refunded'
    ) {
      // Money arrived for an order that is already paid (or settled): never a second receipt.
      await repo.recordCharge(tx, attempt.id, { ...charge, status: 'superseded' });
      const cause = !ALREADY_PAID.has(order.status)
        ? 'order_not_payable'
        : attempt.status === 'superseded'
          ? 'superseded_attempt'
          : 'duplicate_charge';
      await this.stray(tx, order, attempt, verified, cause, now, {
        code: 'PAY-011',
        severity: 'high',
        title: 'Second charge for a paid order',
        detail: cause,
      });
      return 'stray';
    }

    // created, pending or failed (a late success, IR-01) → Paid.
    await repo.recordCharge(tx, attempt.id, { ...charge, status: 'success' });
    const others = (await repo.attemptsOf(tx, order.id)).filter(
      (a) => a.id !== attempt.id && (a.status === 'initialized' || a.status === 'pending'),
    );
    await repo.setAttemptStatus(
      tx,
      others.map((a) => a.id),
      'superseded',
      now,
    );

    const terms = await this.deps.tenancy.exitTermsIn(tx, order.branchId, order.organisationId);
    // The exit window runs from when the receipt is issued, so a late confirmation still gives
    // the shopper their full window (SH-23).
    const exitValidUntil = new Date(now.getTime() + terms.exitWindowMinutes * 60_000);
    await repo.markPaid(tx, order.id, { paidAt: charge.paidAt, exitValidUntil, now });
    await repo.setStatus(
      tx,
      order,
      'paid',
      { ...actorOf(via), reason: `verified via ${via}` },
      currentRequestId() ?? null,
      now,
    );

    const items = await repo.itemsOf(tx, order.id);
    const branchCode = await this.deps.tenancy.branchCodeIn(tx, order.branchId);
    const channel = TENDERS.has(verified.channel ?? '')
      ? (verified.channel as repo.Channel)
      : attempt.channel;
    const receipt = await this.deps.receipts.issue(
      tx,
      {
        id: order.id,
        organisationId: order.organisationId,
        branchId: order.branchId,
        branchCode,
        exitValidUntil,
      },
      {
        orderNumber: order.orderNumber,
        reference: attempt.reference,
        amountKobo: verified.amountKobo,
        paidAt: charge.paidAt.toISOString(),
        channel: verified.channel,
        cardBin: charge.cardBin,
        cardLast4: charge.cardLast4,
        items: items.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unitPriceKobo: i.unitPriceKobo,
          lineTotalKobo: i.lineTotalKobo,
        })),
      },
      now,
    );
    const plan = await this.deps.exit.decidePlan(
      tx,
      {
        id: order.id,
        organisationId: order.organisationId,
        branchId: order.branchId,
        deviceId: order.deviceId,
        shopperId: order.shopperId,
        items,
      },
      now,
    );
    await this.deps.pos.queueSaleIn(tx, {
      orderId: order.id,
      organisationId: order.organisationId,
      branchId: order.branchId,
      receiptNumber: receipt.receiptNumber,
      branchCode,
      paidAt: charge.paidAt.toISOString(),
      lines: items.map((i) => ({
        productId: i.productId,
        barcode: i.barcode,
        quantity: i.quantity,
        unitPriceKobo: i.unitPriceKobo,
        lineTotalKobo: i.lineTotalKobo,
      })),
      totalKobo: order.totalKobo,
      tenders: [{ channel, amountKobo: order.totalKobo, reference: attempt.reference }],
    });
    if (order.sessionId !== null) await this.deps.shopping.sessionPaidIn(tx, order.sessionId, now);
    await this.deps.receipts.emailOnPaidIn(tx, receipt.id, order.shopperId);

    const event = { orderId: order.id, status: 'paid', receiptId: receipt.id };
    await publish(tx.$client, `order:${order.id}`, 'order.updated', event);
    await publish(tx.$client, `order:${order.id}`, 'receipt.issued', event);
    await publish(tx.$client, `branch:${order.branchId}`, 'receipt.issued', {
      orderId: order.id,
      receiptId: receipt.id,
      flagged: plan.flagged,
    });

    const context = {
      app: 'shopper' as const,
      deviceId: order.deviceId,
      shopperId: order.shopperId,
      sessionId: order.sessionId,
      organisationId: order.organisationId,
      branchId: order.branchId,
    };
    await this.deps.analytics.track(tx, 'payment_succeeded', context, {
      channel,
      amount_kobo: order.totalKobo,
      time_to_confirm_ms: now.getTime() - attempt.createdAt.getTime(),
      verified_via: via,
    });
    await this.deps.analytics.track(tx, 'receipt_issued', context, {
      receipt_id: receipt.id,
      value_kobo: order.totalKobo,
      item_count: order.itemCount,
      flagged: plan.flagged,
    });
    this.deps.logger.info(
      {
        event: 'payments.paid',
        orderId: order.id,
        reference: attempt.reference,
        via,
        late: order.status === 'failed',
      },
      'order paid',
    );
    return 'paid';
  }

  /** IR-02: money with no Paid order to attach it to. Recorded once per reference, alerted. */
  private async stray(
    tx: Tx,
    order: repo.OrderRow,
    attempt: repo.AttemptRow,
    verified: VerifiedTransaction,
    cause: 'duplicate_charge' | 'superseded_attempt' | 'amount_mismatch' | 'order_not_payable',
    now: Date,
    alert: {
      code: 'PAY-010' | 'PAY-011';
      severity: 'critical' | 'high';
      title: string;
      detail: string;
    },
  ) {
    const recorded = await repo.insertStrayCharge(tx, {
      organisationId: order.organisationId,
      orderId: order.id,
      paymentAttemptId: attempt.id,
      reference: attempt.reference,
      amountKobo: verified.amountKobo,
      cause,
      now,
    });
    if (!recorded) return;
    this.deps.logger.error(
      {
        event: 'payments.stray_charge',
        code: alert.code,
        orderId: order.id,
        reference: attempt.reference,
        cause,
        detail: alert.detail,
      },
      alert.title,
    );
    // The store-initiated refund with Skipa liability (IR-02) arrives with refunds (M4).
    await this.deps.notifications.raiseAlertIn(
      tx,
      {
        scope: 'platform',
        organisationId: order.organisationId,
        branchId: order.branchId,
        severity: alert.severity,
        code: alert.code,
        title: alert.title,
        body: `${order.orderNumber} · ${attempt.reference} · ${alert.detail}`,
        linkPath: `/orders/${order.id}`,
        dedupeKey: `${alert.code}:${attempt.reference}`,
      },
      now,
    );
  }

  /** Pending → Failed once no attempt is left that could still succeed (AD §6.4). */
  private async failIfNothingOpen(
    tx: Tx,
    order: repo.OrderRow,
    attempt: repo.AttemptRow,
    via: repo.VerifiedVia | null,
    reason: string | null,
    now: Date,
  ) {
    if (order.status !== 'pending') return;
    const open = (await repo.attemptsOf(tx, order.id)).filter(
      (a) => a.id !== attempt.id && (a.status === 'initialized' || a.status === 'pending'),
    );
    if (open.length > 0) return;
    await repo.setStatus(
      tx,
      order,
      'failed',
      {
        ...(via === null ? ({ type: 'job', id: null } as const) : actorOf(via)),
        ...(reason !== null && { reason }),
      },
      currentRequestId() ?? null,
      now,
    );
    if (order.sessionId !== null)
      await this.deps.shopping.checkoutFailedIn(tx, order.sessionId, now);
    await publish(tx.$client, `order:${order.id}`, 'order.updated', {
      orderId: order.id,
      status: 'failed',
    });
    await this.deps.analytics.track(
      tx,
      'payment_failed',
      {
        app: 'shopper',
        deviceId: order.deviceId,
        shopperId: order.shopperId,
        sessionId: order.sessionId,
        organisationId: order.organisationId,
        branchId: order.branchId,
      },
      { channel: attempt.channel, amount_kobo: order.totalKobo, reason: reason ?? 'unknown' },
    );
  }

  /**
   * payments.sweep_pending (every 5 min): attempts 10 min–24 h old are verified again; past 24 h
   * they get one last check and then expire (PY-03).
   */
  async sweep() {
    const now = this.deps.now();
    const { due, expired } = await this.deps.db.withPlatformTx(async (tx) => {
      const due = await repo.attemptsToSweep(tx, now);
      for (const a of due)
        await this.deps.queue.enqueue(
          tx,
          'payments.verify',
          { attemptId: a.id },
          { singletonKey: `${a.id}:sweep`, singletonSeconds: 240 },
        );
      return { due, expired: await repo.expiredAttempts(tx, now) };
    });
    let closed = 0;
    for (const a of expired) {
      try {
        const outcome = await this.verifyReference(a.reference, 'poll');
        if (outcome !== 'pending') continue;
      } catch (error) {
        this.deps.logger.warn(
          { event: 'payments.sweep_verify_failed', err: error, reference: a.reference },
          'final verify before expiry failed; trying again next sweep',
        );
        continue;
      }
      await this.deps.db.withPlatformTx(async (tx) => {
        const attempt = await repo.attemptById(tx, a.id);
        if (!attempt) return;
        const order = await repo.lockOrder(tx, attempt.orderId);
        const locked = await repo.lockAttemptByReference(tx, a.reference);
        if (!order || (locked?.status !== 'pending' && locked?.status !== 'initialized')) return;
        if (now.getTime() - locked.createdAt.getTime() < EXPIRE_MS) return;
        await repo.closeAttempt(tx, locked.id, 'abandoned', 'expired after 24 hours', null, now);
        await this.failIfNothingOpen(tx, order, locked, null, 'expired', now);
        closed++;
      });
    }
    if (due.length > 0 || closed > 0)
      this.deps.logger.info(
        { event: 'payments.swept', verifying: due.length, expired: closed },
        'pending payments swept',
      );
    return { verifying: due.length, expired: closed };
  }
}
