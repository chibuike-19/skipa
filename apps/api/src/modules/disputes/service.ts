// Chargebacks (PRD PY-09, AD §6.4, §6.6, AD-09).
//
// Paystack's dispute webhooks only tell us which dispute changed; its state always comes from
// Paystack's API (brief §10). A new dispute marks the order disputed and queues
// `disputes.respond`, which builds the evidence PDF and contests the chargeback on Paystack with no
// manual step. `disputes.deadline_watch` raises PAY-012 when evidence is late (2 h) and critical
// with under 8 h left. A lost (or accepted) chargeback records what the store owes Skipa
// (`financial_adjustments`), debits Skipa's chargeback reserve, and queues a POS chargeback posting.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  deadlineAlert,
  DISPUTABLE_ORDER_STATUSES,
  dueAt as dueAtFrom,
  isFinal,
  isLoss,
  orderStatusFor,
  reserveEntryProblem,
  statusFromPaystack,
  type DisputeStatus,
} from '@skipa/domain/disputes';
import { formatNaira, kobo } from '@skipa/domain/money';

import type { PaystackApi } from '../../integrations/paystack/types.ts';
import type { ExitService } from '../exit/service.ts';
import type { IdentityService } from '../identity/service.ts';
import type { NotificationsService } from '../notifications/service.ts';
import type { PaymentsService } from '../payments/service.ts';
import type { PosService } from '../pos/service.ts';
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
import type { Enqueuer } from '../../platform/queue.ts';
import { renderEvidencePdf } from './evidence.ts';
import * as repo from './repo.ts';

const PAGE = 25;
const RESERVE_ENTRIES = 50;
const RECEIVABLE_ITEMS = 20;
/** AD §6.6: Telegram when the reserve falls below ₦100,000 (platform setting overrides). */
const DEFAULT_LOW_WATER_KOBO = 10_000_000;
const LOW_WATER_KEY = 'chargebackReserveLowWaterKobo';
const STATUSES = new Set<DisputeStatus>([
  'open',
  'evidence_submitted',
  'awaiting_bank',
  'won',
  'lost',
  'accepted',
]);

export interface DisputesDeps {
  db: Database;
  payments: PaymentsService;
  receipts: ReceiptsService;
  exit: ExitService;
  refunds: RefundsService;
  tenancy: TenancyService;
  identity: IdentityService;
  notifications: NotificationsService;
  pos: PosService;
  paystack: PaystackApi;
  queue: Enqueuer;
  logger: Logger;
  filesDir: string;
  storeAppUrl: string;
  paymentEmailDomain: string;
  now?: () => Date;
}

const naira = (k: number) => formatNaira(kobo(k));
const noDispute = () => new AppError('SYS-404', { message: 'no such dispute' });

export class DisputesService {
  /** Stars taken back (ST-06); attached once the stars module exists. */
  stars:
    | {
        queueReversalIn(
          tx: Tx,
          orderId: string,
          reason: 'refund_reversal' | 'chargeback_reversal',
        ): Promise<void>;
      }
    | undefined;

  private readonly deps: DisputesDeps;
  private readonly now: () => Date;

  constructor(deps: DisputesDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
  }

  // ---- from Paystack ----------------------------------------------------------------------------

  /**
   * payments.process_webhook for charge.dispute.*: fetch the dispute from Paystack and bring ours
   * up to date. Repeats are harmless: the dispute row is unique per Paystack id and locked.
   */
  async syncDispute(paystackDisputeId: number) {
    const remote = await this.deps.paystack.fetchDispute(paystackDisputeId);
    if (!remote) {
      this.deps.logger.warn(
        { event: 'disputes.unknown_at_paystack', paystackDisputeId },
        'dispute not found at Paystack',
      );
      return undefined;
    }
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      let dispute = await repo.lockByPaystackId(tx, remote.id);
      if (!dispute) {
        const reference = remote.transactionReference;
        const attempt =
          reference === null
            ? undefined
            : await this.deps.payments.attemptByReferenceIn(tx, reference);
        const order = attempt && (await this.deps.payments.orderForRefundIn(tx, attempt.orderId));
        if (!attempt || !order) {
          this.deps.logger.error(
            { event: 'disputes.no_order', code: 'PAY-008', paystackDisputeId, reference },
            'dispute for a transaction Skipa does not know',
          );
          return undefined;
        }
        const status = statusFromPaystack(remote, null);
        const id = uuidv7(now.getTime());
        await repo.insertDispute(tx, {
          id,
          organisationId: order.organisationId,
          orderId: order.id,
          paymentAttemptId: attempt.id,
          paystackDisputeId: remote.id,
          category: remote.category,
          amountKobo: remote.amountKobo > 0 ? remote.amountKobo : order.totalKobo,
          status,
          dueAt: dueAtFrom(remote.dueAt, now),
          now,
        });
        dispute = await repo.lockDispute(tx, id);
        if (!dispute) throw new Error(`dispute ${id} missing after insert`);
        if ((DISPUTABLE_ORDER_STATUSES as readonly string[]).includes(order.status))
          await this.deps.payments.disputeStatusIn(tx, order, 'disputed', 'chargeback raised', now);
        else
          this.deps.logger.warn(
            { event: 'disputes.order_state', orderId: order.id, status: order.status },
            'dispute on an order in an unexpected state',
          );
        this.deps.logger.warn(
          { event: 'disputes.raised', disputeId: id, orderId: order.id, paystackDisputeId },
          'chargeback raised',
        );
        if (status === 'open') {
          await this.deps.queue.enqueue(tx, 'disputes.respond', { disputeId: id });
          await this.tellHeadOfficeIn(tx, dispute, order.orderNumber, order.branchId);
        }
        if (isFinal(status)) await this.finaliseIn(tx, dispute, status, now);
        return id;
      }

      const next = statusFromPaystack(remote, dispute.status);
      const due = dueAtFrom(remote.dueAt, dispute.createdAt);
      if (next === dispute.status && due.getTime() === dispute.dueAt.getTime()) return dispute.id;
      await repo.updateDispute(tx, dispute.id, { status: next, dueAt: due }, now);
      if (next !== dispute.status && isFinal(next)) await this.finaliseIn(tx, dispute, next, now);
      return dispute.id;
    });
  }

  /** Won → chargeback_won. Lost or accepted → chargeback_lost and the money trail (AD-09). */
  private async finaliseIn(tx: Tx, dispute: repo.DisputeRow, status: DisputeStatus, now: Date) {
    await repo.updateDispute(tx, dispute.id, { status, resolvedAt: now }, now);
    for (const stage of ['late', 'critical'])
      await this.deps.notifications.resolveAlertIn(tx, `PAY-012:${dispute.id}:${stage}`, now);
    const order = await this.deps.payments.orderForRefundIn(tx, dispute.orderId);
    if (!order) throw new Error(`dispute ${dispute.id} has no order`);
    if (order.status === 'disputed')
      await this.deps.payments.disputeStatusIn(
        tx,
        order,
        orderStatusFor(status),
        `chargeback ${status}`,
        now,
      );
    this.deps.logger.info(
      { event: 'disputes.resolved', disputeId: dispute.id, status },
      'chargeback resolved',
    );
    if (!isLoss(status)) return;

    // AD-09: the store owes the amount; Skipa's reserve covers it until the store pays.
    if (dispute.liability === 'store')
      await repo.insertAdjustment(tx, {
        organisationId: dispute.organisationId,
        branchId: order.branchId,
        orderId: order.id,
        kind: 'chargeback_receivable',
        amountKobo: dispute.amountKobo,
        reason: `chargeback ${status} on ${order.orderNumber}`,
        referencesId: dispute.id,
        createdBy: null,
        now,
      });
    await repo.insertReserveEntry(tx, {
      entryType: 'chargeback_debit',
      amountKobo: -dispute.amountKobo,
      disputeId: dispute.id,
      note: `chargeback ${status} on ${order.orderNumber}`,
      createdBy: null,
      now,
    });
    // PO-04, PY-10: the chargeback goes to the store's POS like a refund of the whole order.
    const receipt = await this.deps.receipts.receiptOfOrderIn(tx, order.id);
    await this.deps.pos.queueRefundIn(tx, {
      sourceId: dispute.id,
      organisationId: order.organisationId,
      branchId: order.branchId,
      originalReceiptNumber: receipt?.receiptNumber ?? order.orderNumber,
      branchCode: await this.deps.tenancy.branchCodeIn(tx, order.branchId),
      refundedAt: now.toISOString(),
      reason: 'chargeback',
      lines: order.items.map((i) => ({
        productId: i.productId,
        barcode: i.barcode,
        quantity: i.quantity,
        unitPriceKobo: i.unitPriceKobo,
        lineTotalKobo: i.lineTotalKobo,
      })),
      totalKobo: order.totalKobo,
      method: 'chargeback',
    });
    // ST-06: the visit's stars go back.
    await this.stars?.queueReversalIn(tx, order.id, 'chargeback_reversal');
    await this.checkReserveIn(tx, now);
  }

  /** Telegram (via the alert centre) when the reserve falls below its low-water mark. */
  private async checkReserveIn(tx: Tx, now: Date) {
    const balance = await repo.reserveBalance(tx);
    const lowWater = await this.lowWaterIn(tx);
    if (balance >= lowWater) return;
    this.deps.logger.warn(
      { event: 'disputes.reserve_low', balanceKobo: balance, lowWaterKobo: lowWater },
      'chargeback reserve below its low-water mark',
    );
    await this.deps.notifications.raiseAlertIn(
      tx,
      {
        scope: 'platform',
        organisationId: null,
        branchId: null,
        severity: 'high',
        code: 'PAY-012',
        title: 'Chargeback reserve is low',
        body: `Balance ${naira(balance)}, below ${naira(lowWater)}. Top it up.`,
        linkPath: '/billing/chargeback-reserve',
        dedupeKey: 'reserve-low',
      },
      now,
    );
  }

  private async lowWaterIn(tx: Tx) {
    const value = await this.deps.tenancy.platformSettingIn(tx, LOW_WATER_KEY);
    return typeof value === 'number' && Number.isInteger(value) && value >= 0
      ? value
      : DEFAULT_LOW_WATER_KOBO;
  }

  // ---- disputes.respond (PY-09): evidence without manual action ---------------------------------

  /**
   * Build the evidence PDF and contest the chargeback on Paystack. Retried by the queue; each try
   * that gets as far as sending is counted on the dispute, with the last failure (gap 87).
   */
  async respond(disputeId: string) {
    const progress = { sending: false };
    try {
      return await this.respondOnce(disputeId, () => {
        progress.sending = true;
      });
    } catch (error) {
      if (progress.sending) {
        const message = (error instanceof Error ? error.message : String(error))
          .replace(/\p{Cc}/gu, ' ')
          .slice(0, 300);
        await this.deps.db.withPlatformTx((tx) =>
          repo.recordEvidenceAttempt(tx, disputeId, message || 'unknown error', this.now()),
        );
      }
      throw error;
    }
  }

  private async respondOnce(disputeId: string, onSending: () => void) {
    const now = this.now();
    const material = await this.deps.db.withPlatformTx(async (tx) => {
      const dispute = await repo.disputeById(tx, disputeId);
      if (!dispute || dispute.status !== 'open' || dispute.evidenceSubmittedAt !== null)
        return undefined;
      const order = await this.deps.payments.orderIn(tx, dispute.orderId);
      const receipt = await this.deps.receipts.evidenceOfOrderIn(tx, dispute.orderId);
      if (!order || !receipt) throw new Error(`dispute ${disputeId}: no order or receipt`);
      const checks = await this.deps.exit.checksForOrderIn(tx, order.id);
      const refund = await this.deps.refunds.refundForOrderIn(tx, order.id);
      const branchPhone = await this.deps.tenancy.branchPhoneIn(tx, order.branchId);
      return { dispute, order, receipt, checks, refund, branchPhone };
    });
    if (!material) return 'skipped' as const;
    const { dispute, order, receipt, checks, refund } = material;
    const e = receipt.evidence;
    const pdf = await renderEvidencePdf({
      disputeReference: String(dispute.paystackDisputeId),
      storeName: receipt.storeName,
      branchName: receipt.branchName,
      receiptNumber: receipt.receiptNumber,
      orderNumber: e.orderNumber,
      paystackReference: e.reference,
      amountKobo: e.amountKobo,
      paidAt: new Date(e.paidAt),
      channel: e.channel,
      cardBin: e.cardBin,
      cardLast4: e.cardLast4,
      items: e.items,
      exitChecks: checks.map((c) => ({
        at: new Date(c.completedAt ?? c.startedAt),
        checkerName: c.checkerName,
        result: c.result,
        decision: c.decision,
        notes: c.notes,
      })),
      refund:
        refund === null
          ? null
          : {
              status: refund.status,
              amountKobo: refund.amountKobo,
              method: refund.paymentMethod,
              paidAt: refund.paidAt === null ? null : new Date(refund.paidAt),
            },
      generatedAt: now,
    });
    onSending();
    const sha256 = createHash('sha256').update(pdf).digest('hex');
    const filename = `skipa-${receipt.receiptNumber}-${dispute.paystackDisputeId}.pdf`;
    // A copy stays with Skipa (FILES_DIR/evidence) for the dispute's record.
    const dir = join(this.deps.filesDir, 'evidence');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${dispute.id}.pdf`), pdf);

    const paystack = this.deps.paystack;
    const id = dispute.paystackDisputeId;
    const upload = await paystack.disputeUploadUrl(id, filename);
    await paystack.uploadDisputeFile(upload.signedUrl, pdf, 'application/pdf');
    const exited = checks.find((c) => c.result === 'clear' || c.result === 'match');
    // Paystack requires a customer name, email and phone. Skipa sends no personal data (AD §6.6):
    // the order's pseudonymous payment address and the store's own phone.
    const { evidenceId } = await paystack.addDisputeEvidence(id, {
      customerEmail: `o-${order.id}@${this.deps.paymentEmailDomain}`,
      customerName: 'Skipa shopper',
      customerPhone: material.branchPhone ?? '+2340000000000',
      serviceDetails:
        `In-store purchase at ${receipt.storeName}, ${receipt.branchName}: ${e.items.length} item(s), ` +
        `receipt ${receipt.receiptNumber}, paid ${e.paidAt}. Goods collected in person` +
        (exited
          ? ` and checked at the store exit at ${exited.completedAt ?? exited.startedAt}.`
          : '.'),
      deliveryAddress: `${receipt.storeName}, ${receipt.branchName} (collected in store)`,
      deliveryDate: (exited?.completedAt ?? e.paidAt).slice(0, 10),
    });
    await paystack.resolveDispute(id, {
      resolution: 'declined',
      message:
        `The shopper paid for these goods in store with Skipa and collected them. Receipt ` +
        `${receipt.receiptNumber}, items as charged and the exit check are in the attached file.`,
      refundAmountKobo: 0,
      uploadedFilename: upload.fileName,
      evidenceId,
    });

    await this.deps.db.withPlatformTx(async (tx) => {
      const locked = await repo.lockDispute(tx, dispute.id);
      if (!locked || locked.evidenceSubmittedAt !== null) return;
      const files = [
        ...((locked.evidenceFiles as repo.EvidenceFile[] | null) ?? []),
        {
          fileName: upload.fileName,
          sha256,
          bytes: pdf.length,
          evidenceId,
          submittedAt: now.toISOString(),
        },
      ];
      const status: DisputeStatus = locked.status === 'open' ? 'evidence_submitted' : locked.status;
      await repo.updateDispute(
        tx,
        locked.id,
        { status, evidenceSubmittedAt: now, evidenceFiles: files },
        now,
      );
      await repo.recordEvidenceAttempt(tx, locked.id, null, now);
      for (const stage of ['late', 'critical'])
        await this.deps.notifications.resolveAlertIn(tx, `PAY-012:${locked.id}:${stage}`, now);
    });
    this.deps.logger.info(
      { event: 'disputes.evidence_submitted', disputeId: dispute.id, bytes: pdf.length },
      'chargeback evidence submitted',
    );
    return 'submitted' as const;
  }

  /** disputes.deadline_watch (every 15 min): PAY-012 late at 2 h, critical with < 8 h left. */
  async watchDeadlines() {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      let raised = 0;
      for (const d of await repo.openWithoutEvidence(tx)) {
        const stage = deadlineAlert(d, now);
        if (stage === null) continue;
        const hoursLeft = Math.max(0, Math.floor((d.dueAt.getTime() - now.getTime()) / 3_600_000));
        const isNew = await this.deps.notifications.raiseNewAlertIn(
          tx,
          {
            scope: 'platform',
            organisationId: d.organisationId,
            branchId: null,
            severity: stage === 'critical' ? 'critical' : 'high',
            code: 'PAY-012',
            title:
              stage === 'critical'
                ? `Chargeback evidence not sent: ${hoursLeft} h to the deadline`
                : 'Chargeback evidence not sent after 2 hours',
            body: `Dispute ${d.paystackDisputeId} · ${naira(d.amountKobo)}`,
            linkPath: `/disputes/${d.id}`,
            dedupeKey: `PAY-012:${d.id}:${stage}`,
          },
          now,
        );
        if (isNew) {
          raised++;
          this.deps.logger.error(
            { event: 'disputes.evidence_late', code: 'PAY-012', disputeId: d.id, stage, hoursLeft },
            'chargeback evidence not submitted',
          );
        }
      }
      return raised;
    });
  }

  // ---- store (PY-09) ----------------------------------------------------------------------------

  /** GET /v1/store/disputes: the actor's branches (head office: all). */
  async listForStore(
    actor: StaffIdentity,
    query: {
      status?: string | undefined;
      cursor?: string | undefined;
      branchId?: string | undefined;
    },
  ) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005', { message: 'no organisation' });
    return this.deps.db.withPlatformTx(async (tx) => {
      const mine =
        actor.role === 'head_office_admin'
          ? await this.deps.tenancy.branchIdsOfOrganisationIn(tx, organisationId)
          : [...actor.branchIds];
      const one = query.branchId === undefined || query.branchId === '' ? null : query.branchId;
      if (one !== null && !mine.includes(one))
        throw new AppError('AUTH-005', { message: 'not your branch' });
      const branchIds = one === null ? mine : [one];
      if (branchIds.length === 0) return { data: [], nextCursor: null };
      return this.page(tx, { branchIds, status: query.status, cursor: query.cursor });
    });
  }

  /** An order's chargebacks, newest first (traces). */
  async disputesOfOrderIn(tx: Tx, orderId: string) {
    return (await repo.list(tx, { orderId, limit: 20 })).slice(0, 20).map((r) => toView(r));
  }

  // ---- super admin (PY-09, AD-09, 8.4) ----------------------------------------------------------

  /** GET /v1/admin/disputes: every store. */
  async listAll(query: { status?: string | undefined; cursor?: string | undefined }) {
    return this.deps.db.withPlatformTx((tx) => this.page(tx, query));
  }

  /** POST /v1/admin/disputes/{id}/evidence: send the evidence again when automation failed. */
  async resubmit(actor: StaffIdentity, disputeId: string) {
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      const dispute = await repo.lockDispute(tx, disputeId);
      if (!dispute) throw noDispute();
      if (dispute.status !== 'open' || dispute.evidenceSubmittedAt !== null)
        throw new AppError('SYS-409', {
          message: `evidence cannot be sent for a dispute that is ${dispute.status}`,
          details: { status: dispute.status },
        });
      await this.deps.queue.enqueue(tx, 'disputes.respond', { disputeId });
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        organisationId: dispute.organisationId,
        action: 'dispute.resubmit_evidence',
        targetType: 'dispute',
        targetId: dispute.id,
        before: { status: dispute.status },
        after: { queued: true, at: now.toISOString() },
        reason: null,
        requestId: currentRequestId() ?? null,
      });
    });
    return this.view(disputeId);
  }

  /** GET /v1/admin/chargeback-reserve. */
  async reserve() {
    return this.deps.db.withPlatformTx((tx) => this.reserveIn(tx));
  }

  private async reserveIn(tx: Tx) {
    const entries = await repo.reserveEntries(tx, RESERVE_ENTRIES);
    return {
      balanceKobo: await repo.reserveBalance(tx),
      lowWaterMarkKobo: await this.lowWaterIn(tx),
      entries: entries.map((e) => ({
        id: e.id,
        entryType: e.entryType,
        amountKobo: e.amountKobo,
        note: e.note,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }

  /** POST /v1/admin/chargeback-reserve/entries: top-up, recovery or adjustment (CS-04). */
  async addReserveEntry(
    actor: StaffIdentity,
    input: {
      entryType: 'top_up' | 'recovery_credit' | 'adjustment';
      amountKobo: number;
      note: string;
    },
  ) {
    const note = input.note.trim();
    if (note.length < 5)
      throw new AppError('SYS-400', {
        message: 'say what the entry is for',
        details: { field: 'note', reason: 'required' },
      });
    const problem = reserveEntryProblem(input.entryType, input.amountKobo);
    if (problem !== null)
      throw new AppError('SYS-400', {
        message:
          problem === 'must_be_positive' ? 'amount must be positive' : 'amount cannot be zero',
        details: { field: 'amountKobo', reason: problem },
      });
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const before = await repo.reserveBalance(tx);
      await repo.insertReserveEntry(tx, {
        entryType: input.entryType,
        amountKobo: input.amountKobo,
        disputeId: null,
        note,
        createdBy: actor.id,
        now,
      });
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        organisationId: null,
        action: 'reserve.entry',
        targetType: 'chargeback_reserve',
        targetId: null,
        before: { balanceKobo: before },
        after: { balanceKobo: before + input.amountKobo, entryType: input.entryType },
        reason: note,
        requestId: currentRequestId() ?? null,
      });
      const summary = await this.reserveIn(tx);
      if (summary.balanceKobo >= summary.lowWaterMarkKobo)
        await this.deps.notifications.resolveAlertIn(tx, 'reserve-low', now);
      else await this.checkReserveIn(tx, now);
      return summary;
    });
  }

  /**
   * GET /v1/admin/receivables: what each store owes for lost chargebacks (8.4), with the latest
   * chargebacks and payments behind each balance (gap 90).
   */
  async receivables() {
    return this.deps.db.withPlatformTx((tx) => this.receivablesIn(tx));
  }

  private async receivablesIn(tx: Tx, only?: string) {
    const rows = (await repo.receivables(tx)).filter(
      (r) => only === undefined || r.organisation_id === only,
    );
    const items = await repo.receivableItems(
      tx,
      rows.map((r) => r.organisation_id),
      RECEIVABLE_ITEMS,
    );
    return rows.map((r) => ({
      organisationId: r.organisation_id,
      storeName: r.store_name,
      balanceKobo: Number(r.balance_kobo),
      openItems: Number(r.open_items),
      items: items
        .filter((i) => i.organisation_id === r.organisation_id)
        .map((i) => ({
          id: i.id,
          kind: i.kind === 'chargeback_receivable' ? ('chargeback' as const) : ('payment' as const),
          amountKobo: Number(i.amount_kobo),
          reason: i.reason,
          disputeId: i.dispute_id,
          orderNumber: i.order_number,
          createdAt: new Date(i.created_at).toISOString(),
          recordedByName: i.created_by_name,
        })),
    }));
  }

  /**
   * POST /v1/admin/receivables/{organisationId}/payments (gap 90; lead, 8 Dec 2026): a super admin
   * records what the store paid, with a reason. A new entry that lowers the balance, never more
   * than it; a mistake is put right by a new correcting entry, never an edit (CS-04).
   */
  async recordReceivablePayment(
    actor: StaffIdentity,
    organisationId: string,
    input: { amountKobo: number; reason: string },
  ) {
    const reason = input.reason.trim();
    if (reason.length < 10)
      throw new AppError('SYS-400', {
        message: 'give a reason of at least 10 characters',
        details: { field: 'reason' },
      });
    if (!Number.isSafeInteger(input.amountKobo) || input.amountKobo <= 0)
      throw new AppError('SYS-400', {
        message: 'the amount is a whole number of kobo above 0',
        details: { field: 'amountKobo' },
      });
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      await repo.lockReceivable(tx, organisationId);
      const before = await repo.receivableBalance(tx, organisationId);
      if (before <= 0)
        throw new AppError('SYS-409', { message: 'this store owes nothing for chargebacks' });
      if (input.amountKobo > before)
        throw new AppError('SYS-409', {
          message: `the store owes ${naira(before)}; record no more than that`,
          details: { balanceKobo: before },
        });
      await repo.insertAdjustment(tx, {
        organisationId,
        branchId: null,
        orderId: null,
        kind: 'receivable_payment',
        amountKobo: -input.amountKobo,
        reason,
        referencesId: null,
        createdBy: actor.id,
        now,
      });
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        organisationId,
        action: 'receivable.payment',
        targetType: 'organisation',
        targetId: organisationId,
        before: { balanceKobo: before },
        after: { balanceKobo: before - input.amountKobo, paidKobo: input.amountKobo },
        reason,
        requestId: currentRequestId() ?? null,
      });
      // Paid in full, the store leaves the list: its balance is 0.
      const [after] = await this.receivablesIn(tx, organisationId);
      return after ?? { organisationId, balanceKobo: 0, openItems: 0, items: [] };
    });
  }

  // ---- helpers ----------------------------------------------------------------------------------

  private async page(
    tx: Tx,
    query: { branchIds?: string[]; status?: string | undefined; cursor?: string | undefined },
  ) {
    const statuses =
      query.status === undefined || query.status === ''
        ? undefined
        : query.status.split(',').map((s) => s.trim());
    if (statuses?.some((s) => !STATUSES.has(s as DisputeStatus)))
      throw new AppError('SYS-400', { message: 'unknown status', details: { field: 'status' } });
    const rows = await repo.list(tx, {
      ...(query.branchIds && { branchIds: query.branchIds }),
      ...(statuses && { statuses }),
      ...(query.cursor !== undefined && { before: decodeCursor(query.cursor) }),
      limit: PAGE,
    });
    const page = rows.slice(0, PAGE);
    const last = page.at(-1);
    return {
      data: page.map((r) => toView(r)),
      nextCursor:
        rows.length > PAGE && last
          ? Buffer.from(
              JSON.stringify({ t: new Date(last.created_at).toISOString(), i: last.id }),
            ).toString('base64url')
          : null,
    };
  }

  private async view(disputeId: string) {
    const found = await this.deps.db.withPlatformTx(async (tx) => {
      const d = await repo.disputeById(tx, disputeId);
      if (!d) return undefined;
      const order = await this.deps.payments.orderIn(tx, d.orderId);
      return { d, orderNumber: order?.orderNumber };
    });
    if (!found) throw noDispute();
    const { d, orderNumber } = found;
    return {
      id: d.id,
      orderId: d.orderId,
      ...(orderNumber !== undefined && { orderNumber }),
      amountKobo: d.amountKobo,
      status: d.status,
      dueAt: d.dueAt.toISOString(),
      evidenceSubmittedAt: d.evidenceSubmittedAt?.toISOString() ?? null,
      liability: d.liability,
      category: d.category,
    };
  }

  /** AD §6.9: "Chargeback raised" to head office (dashboard + email). */
  private async tellHeadOfficeIn(
    tx: Tx,
    dispute: repo.DisputeRow,
    orderNumber: string,
    branchId: string,
  ) {
    const receipt = await this.deps.receipts.receiptOfOrderIn(tx, dispute.orderId);
    const branch = await this.deps.tenancy.branchIn(tx, branchId);
    for (const h of await this.deps.identity.headOfficeAdminsIn(tx, dispute.organisationId))
      await this.deps.notifications.sendAlertEmail(tx, {
        to: h.email,
        destinationMasked: maskEmail(h.email),
        templateKey: 'chargeback_raised',
        priority: 'normal',
        params: {
          name: h.name,
          amount: naira(dispute.amountKobo),
          receiptNumber: receipt?.receiptNumber ?? orderNumber,
          branchName: branch?.name ?? 'your branch',
          link: `${this.deps.storeAppUrl.replace(/\/$/, '')}/disputes`,
        },
        recipient: { type: 'user', id: h.id },
        organisationId: dispute.organisationId,
        related: { type: 'dispute', id: dispute.id },
      });
  }
}

function toView(r: repo.ListRow) {
  return {
    id: r.id,
    orderId: r.order_id,
    orderNumber: r.order_number,
    amountKobo: Number(r.amount_kobo),
    status: r.status,
    dueAt: new Date(r.due_at).toISOString(),
    evidenceSubmittedAt:
      r.evidence_submitted_at === null ? null : new Date(r.evidence_submitted_at).toISOString(),
    liability: r.liability,
    category: r.category,
    createdAt: new Date(r.created_at).toISOString(),
    organisationId: r.organisation_id,
    storeName: r.store_name,
    branchId: r.branch_id,
    branchName: r.branch_name,
    reference: String(r.paystack_dispute_id),
    resolvedAt: r.resolved_at === null ? null : new Date(r.resolved_at).toISOString(),
    evidenceAttempts: r.evidence_attempts,
    evidenceLastError: r.evidence_last_error,
    evidenceLastAttemptAt:
      r.evidence_last_attempt_at === null
        ? null
        : new Date(r.evidence_last_attempt_at).toISOString(),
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
