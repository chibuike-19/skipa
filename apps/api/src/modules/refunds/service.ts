// Refunds, recorded (AD-07, AD §6.4, PRD SH-22, SH-32, PY-07, PY-08, PY-10).
//
// The shopper (or the store) asks for the whole order back (Q04: no item or amount choice). The
// store decides: a manager up to the branch's threshold, head office above it (PY-08). The store
// pays the shopper itself, outside Skipa, and a manager records how and when (PY-10). Recording it
// marks the order refunded and queues the refund for the store's POS (PO-04).
//
// Skipa never moves the money: there is no Paystack refund call anywhere, and Skipa's fee is not
// reversed (AD-08).
import { formatNaira, kobo } from '@skipa/domain/money';
import {
  canDecide,
  initialStatus,
  needsHeadOffice,
  orderStatusAfterDecline,
  orderStatusForOpenRefund,
  paymentRecordProblem,
  RECORD_REMINDER_HOURS,
  REFUNDABLE_ORDER_STATUSES,
  type RefundMethod,
  type RefundReason,
} from '@skipa/domain/refunds';
import { formatWatDate, formatWatTime, watDate } from '@skipa/domain/time';

import type { ServerAnalytics } from '../analytics/service.ts';
import type { IdentityService } from '../identity/service.ts';
import type { NotificationsService } from '../notifications/service.ts';
import type { PaymentsService } from '../payments/service.ts';
import type { PosService } from '../pos/service.ts';
import type { ReceiptsService, RefundView } from '../receipts/service.ts';
import type { TenancyService } from '../tenancy/service.ts';
import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import { maskEmail } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { uuidv7 } from '../../platform/ids.ts';
import type { Logger } from '../../platform/logger.ts';
import { publish } from '../../platform/realtime.ts';
import * as repo from './repo.ts';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** AD §7.6: a guest's contact email is kept 90 days after the refund is resolved. */
const CONTACT_KEEP_DAYS = 90;
const DEFAULT_PAGE = 25;
const STATUSES = new Set<repo.RefundStatus>([
  'requested',
  'awaiting_head_office',
  'approved',
  'declined',
  'paid',
]);

const REASON_LABEL: Record<RefundReason, string> = {
  charged_twice: 'Charged twice',
  wrong_price: 'Wrong price',
  item_missing: 'Item missing',
  changed_mind: 'Changed my mind',
  did_not_leave: "Didn't leave with the items",
  other: 'Other',
};
/** The refund email's subject: "Refund approved · ₦7,400 at Adunni Mart" (EM-02–04). */
const STATUS_SUBJECT: Record<'approved' | 'declined' | 'paid', string> = {
  approved: 'Refund approved',
  declined: 'Refund not approved',
  paid: 'Refund paid',
};

const METHOD_LABEL: Record<RefundMethod, string> = {
  cash: 'cash',
  bank_transfer: 'bank transfer',
  card_reversal: 'card reversal',
  other: 'another method',
};

export interface RefundsDeps {
  db: Database;
  tenancy: TenancyService;
  identity: IdentityService;
  receipts: ReceiptsService;
  payments: PaymentsService;
  pos: PosService;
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

type Decision = 'approved' | 'declined' | 'paid';

const noRefund = () => new AppError('SYS-404', { message: 'no such refund' });
const naira = (k: number) => formatNaira(kobo(k));

export class RefundsService {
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

  private readonly deps: RefundsDeps;
  private readonly now: () => Date;

  constructor(deps: RefundsDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
  }

  // ---- shopper (SH-22, SH-32) -------------------------------------------------------------------

  /** POST /v1/receipts/{id}/refund-requests: the whole order (Q04), once per order. */
  async request(
    caller: ShopperCaller,
    receiptId: string,
    input: { reason: RefundReason; note?: string | undefined; contactEmail?: string | undefined },
  ) {
    const now = this.now();
    const id = await this.deps.db.withPlatformTx(async (tx) => {
      const receipt = await this.deps.receipts.ownedIn(tx, caller, receiptId);
      const order = await this.lockRefundableOrder(tx, receipt.order_id);
      const threshold = await this.deps.tenancy.refundThresholdIn(
        tx,
        order.branchId,
        order.organisationId,
      );
      const amountKobo = order.totalKobo;
      const status = initialStatus(amountKobo, threshold);
      const contactDetailId =
        input.contactEmail === undefined
          ? null
          : await this.deps.identity.saveContactEmailIn(
              tx,
              {
                email: input.contactEmail,
                deviceId: caller.deviceId ?? null,
                purpose: 'refund_update',
                expiresAt: new Date(now.getTime() + CONTACT_KEEP_DAYS * DAY_MS),
              },
              now,
            );
      const refundId = uuidv7(now.getTime());
      await repo.insertRefund(tx, {
        id: refundId,
        organisationId: order.organisationId,
        branchId: order.branchId,
        orderId: order.id,
        origin: 'shopper_request',
        requestedByShopperId: caller.shopperId ?? null,
        requestedByDeviceId: caller.deviceId ?? null,
        requestedByUserId: null,
        reason: input.reason,
        note: trimmed(input.note),
        amountKobo,
        status,
        needsHeadOffice: status === 'awaiting_head_office',
        approvedBy: null,
        approvedAt: null,
        headOfficeApprovedBy: null,
        contactDetailId,
        now,
      });
      const actor =
        caller.shopperId !== undefined
          ? ({ type: 'shopper', id: caller.shopperId } as const)
          : ({ type: 'device', id: caller.deviceId ?? null } as const);
      await repo.insertHistory(tx, {
        refundId,
        organisationId: order.organisationId,
        fromStatus: null,
        toStatus: status,
        actorType: actor.type,
        actorId: actor.id,
        note: null,
        now,
      });
      await this.deps.payments.refundStatusIn(
        tx,
        order,
        orderStatusForOpenRefund(status),
        { type: 'shopper', id: caller.shopperId ?? null, reason: 'refund requested' },
        now,
      );
      const refund = await this.mustLoad(tx, refundId);
      await this.tellStoreIn(tx, refund, receipt.receipt_number, threshold);
      await this.publishIn(tx, refund, order);
      await this.deps.analytics.track(
        tx,
        'refund_requested',
        {
          app: 'shopper',
          ...(caller.appVersion !== undefined && { appVersion: caller.appVersion }),
          deviceId: caller.deviceId ?? null,
          shopperId: caller.shopperId ?? null,
          organisationId: order.organisationId,
          branchId: order.branchId,
        },
        {
          reason: input.reason,
          amount_kobo: amountKobo,
          needed_head_office: refund.needsHeadOffice,
        },
      );
      return refundId;
    });
    return this.view(id);
  }

  /** GET /v1/me/refunds/{id}: the paying device or signed-in shopper only; others 404. */
  async getMine(caller: ShopperCaller, refundId: string) {
    const refund = await this.deps.db.withPlatformTx(async (tx) => {
      const row = await repo.refundById(tx, refundId);
      if (!row) return undefined;
      const order = await this.deps.payments.orderIn(tx, row.orderId);
      const owns =
        (caller.deviceId !== undefined &&
          (row.requestedByDeviceId === caller.deviceId || order?.deviceId === caller.deviceId)) ||
        (caller.shopperId !== undefined &&
          (row.requestedByShopperId === caller.shopperId || order?.shopperId === caller.shopperId));
      return owns ? row : undefined;
    });
    if (!refund) throw noRefund();
    return this.view(refund.id);
  }

  /** The order's refund on its receipt (SH-32), inside the receipt's read. */
  async refundForOrderIn(tx: Tx, orderId: string): Promise<RefundView | null> {
    const row = await repo.refundOfOrder(tx, orderId);
    return row ? this.toView(tx, row) : null;
  }

  // ---- store (PY-07, PY-08, PY-10) --------------------------------------------------------------

  /** GET /v1/store/refunds: the actor's branches (head office: all), newest first. */
  async list(
    actor: StaffIdentity,
    query: {
      status?: string | undefined;
      branchId?: string | undefined;
      cursor?: string | undefined;
    },
  ) {
    const statuses =
      query.status === undefined || query.status === ''
        ? undefined
        : query.status.split(',').map((s) => s.trim());
    if (statuses?.some((s) => !STATUSES.has(s as repo.RefundStatus)))
      throw new AppError('SYS-400', { message: 'unknown status', details: { field: 'status' } });
    const before = decodeCursor(query.cursor);
    return this.deps.db.withPlatformTx(async (tx) => {
      const branchIds = await this.branchesOf(tx, actor, query.branchId);
      const rows =
        branchIds.length === 0
          ? []
          : await repo.listForBranches(tx, {
              branchIds,
              statuses: statuses as repo.RefundStatus[] | undefined,
              before,
              limit: DEFAULT_PAGE,
            });
      const page = rows.slice(0, DEFAULT_PAGE);
      const last = page.at(-1);
      // The branch, the shopper as staff may see them, and what Skipa saw (gaps 8–10).
      const context = await repo.storeContext(
        tx,
        page.map((r) => r.id),
      );
      const labelOf = await this.deps.identity.storeShopperLabelsIn(
        tx,
        actor.organisationId ?? '',
        [...context.values()].map((c) => c.shopperId),
      );
      return {
        data: await Promise.all(
          page.map(async (r) => {
            const c = context.get(r.id);
            return {
              ...(await this.toView(tx, r)),
              ...(c && {
                branchName: c.branchName,
                shopperLabel: labelOf(c.shopperId),
                findings: { successfulCharges: c.successfulCharges, exitResult: c.exitResult },
              }),
            };
          }),
        ),
        nextCursor: rows.length > DEFAULT_PAGE && last ? encodeCursor(last) : null,
      };
    });
  }

  /**
   * GET /v1/admin/refunds (gap 86): every store's refunds, newest first, with the store and who
   * pays (Skipa when it is Skipa's fault, 8.4). No shopper label: personal data stays masked.
   */
  async adminList(query: {
    status?: string | undefined;
    liability?: string | undefined;
    organisationId?: string | undefined;
    cursor?: string | undefined;
  }) {
    const statuses =
      query.status === undefined || query.status === ''
        ? undefined
        : query.status.split(',').map((s) => s.trim());
    if (statuses?.some((s) => !STATUSES.has(s as repo.RefundStatus)))
      throw new AppError('SYS-400', { message: 'unknown status', details: { field: 'status' } });
    const before = decodeCursor(query.cursor);
    return this.deps.db.withPlatformTx(async (tx) => {
      const rows = await repo.listAll(tx, {
        organisationId: query.organisationId || undefined,
        statuses: statuses as repo.RefundStatus[] | undefined,
        liability: (query.liability || undefined) as 'store' | 'skipa' | undefined,
        before,
        limit: DEFAULT_PAGE,
      });
      const page = rows.slice(0, DEFAULT_PAGE);
      const last = page.at(-1);
      const names = await repo.storeNames(
        tx,
        page.map((r) => r.id),
      );
      return {
        data: await Promise.all(
          page.map(async (r) => ({
            ...(await this.toView(tx, r)),
            ...names.get(r.id),
            organisationId: r.organisationId,
            liability: r.liability,
          })),
        ),
        nextCursor: rows.length > DEFAULT_PAGE && last ? encodeCursor(last) : null,
      };
    });
  }

  /** POST /v1/store/refunds: the store refunds a whole order itself (e.g. from a ticket). */
  async createForStore(
    actor: StaffIdentity,
    input: { orderId: string; reason: RefundReason; note?: string | undefined },
  ) {
    const now = this.now();
    const id = await this.deps.db.withPlatformTx(async (tx) => {
      const order = await this.lockRefundableOrder(tx, input.orderId, actor);
      const threshold = await this.deps.tenancy.refundThresholdIn(
        tx,
        order.branchId,
        order.organisationId,
      );
      // The store asking is the store deciding, within what this person may approve.
      const aboveThreshold = needsHeadOffice(order.totalKobo, threshold);
      const headOffice = actor.role === 'head_office_admin';
      const status: repo.RefundStatus =
        aboveThreshold && !headOffice ? 'awaiting_head_office' : 'approved';
      const refundId = uuidv7(now.getTime());
      await repo.insertRefund(tx, {
        id: refundId,
        organisationId: order.organisationId,
        branchId: order.branchId,
        orderId: order.id,
        origin: 'store_initiated',
        requestedByShopperId: null,
        requestedByDeviceId: null,
        requestedByUserId: actor.id,
        reason: input.reason,
        note: trimmed(input.note),
        amountKobo: order.totalKobo,
        status,
        needsHeadOffice: aboveThreshold,
        approvedBy: status === 'approved' ? actor.id : null,
        approvedAt: status === 'approved' ? now : null,
        headOfficeApprovedBy: status === 'approved' && aboveThreshold ? actor.id : null,
        contactDetailId: null,
        now,
      });
      await repo.insertHistory(tx, {
        refundId,
        organisationId: order.organisationId,
        fromStatus: null,
        toStatus: status,
        actorType: 'user',
        actorId: actor.id,
        note: 'store initiated',
        now,
      });
      await this.deps.payments.refundStatusIn(
        tx,
        order,
        orderStatusForOpenRefund(status),
        { type: 'user', id: actor.id, reason: 'store refund' },
        now,
      );
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        organisationId: order.organisationId,
        branchId: order.branchId,
        action: 'refund.create',
        targetId: refundId,
        before: null,
        after: { status, amountKobo: order.totalKobo, reason: input.reason },
        reason: trimmed(input.note),
        requestId: currentRequestId() ?? null,
      });
      const refund = await this.mustLoad(tx, refundId);
      const receipt = await this.deps.receipts.receiptOfOrderIn(tx, order.id);
      if (status === 'awaiting_head_office')
        await this.tellStoreIn(tx, refund, receipt?.receiptNumber ?? '', threshold);
      else await this.tellShopperIn(tx, refund, 'approved');
      await this.publishIn(tx, refund, order);
      await this.deps.analytics.track(
        tx,
        'refund_requested',
        {
          app: 'store',
          userId: actor.id,
          organisationId: order.organisationId,
          branchId: order.branchId,
        },
        {
          reason: input.reason,
          amount_kobo: order.totalKobo,
          needed_head_office: aboveThreshold,
        },
      );
      return refundId;
    });
    return this.view(id);
  }

  /** POST /v1/store/refunds/{id}/approve (PY-07, PY-08). */
  async approve(actor: StaffIdentity, refundId: string, note: string | undefined) {
    return this.decide(actor, refundId, 'approved', trimmed(note));
  }

  /** POST /v1/store/refunds/{id}/decline: with a reason the shopper sees. */
  async decline(actor: StaffIdentity, refundId: string, reason: string) {
    const text = reason.trim();
    if (text.length < 5)
      throw new AppError('SYS-400', {
        message: 'a decline needs a reason',
        details: { field: 'reason', reason: 'required' },
      });
    return this.decide(actor, refundId, 'declined', text);
  }

  private async decide(
    actor: StaffIdentity,
    refundId: string,
    to: 'approved' | 'declined',
    text: string | null,
  ) {
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      const refund = await this.lockScoped(tx, actor, refundId);
      if (actor.role !== 'store_manager' && actor.role !== 'head_office_admin')
        throw new AppError('AUTH-005', {
          message: 'store managers and head office decide refunds',
        });
      if (!canDecide(refund.status, actor.role)) {
        if (refund.status === 'awaiting_head_office')
          throw new AppError('PAY-021', { message: 'above the threshold: head office decides' });
        throw new AppError('SYS-409', {
          message: `refund is ${refund.status}`,
          details: { status: refund.status },
        });
      }
      const fromHeadOffice = refund.status === 'awaiting_head_office';
      await repo.updateRefund(
        tx,
        refund.id,
        to === 'approved'
          ? {
              status: 'approved',
              approvedBy: actor.id,
              approvedAt: now,
              ...((fromHeadOffice || actor.role === 'head_office_admin') &&
                refund.needsHeadOffice && { headOfficeApprovedBy: actor.id }),
            }
          : { status: 'declined', declinedBy: actor.id, declineReason: text ?? '' },
        now,
      );
      await repo.insertHistory(tx, {
        refundId: refund.id,
        organisationId: refund.organisationId,
        fromStatus: refund.status,
        toStatus: to,
        actorType: 'user',
        actorId: actor.id,
        note: text,
        now,
      });
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        organisationId: refund.organisationId,
        branchId: refund.branchId,
        action: to === 'approved' ? 'refund.approve' : 'refund.decline',
        targetId: refund.id,
        before: { status: refund.status },
        after: { status: to },
        reason: text,
        requestId: currentRequestId() ?? null,
      });
      const order = await this.deps.payments.orderForRefundIn(tx, refund.orderId);
      if (!order) throw new Error(`refund ${refund.id} has no order`);
      if (to === 'declined') {
        await this.deps.payments.refundStatusIn(
          tx,
          order,
          orderStatusAfterDecline(order.exitedAt !== null),
          { type: 'user', id: actor.id, reason: 'refund declined' },
          now,
        );
        await this.keepContactAfterResolution(tx, refund, now);
        await this.trackResolved(tx, actor, refund, 'declined', null, now);
      }
      if (fromHeadOffice)
        await this.deps.notifications.resolveAlertIn(tx, `PAY-021:${refund.id}`, now);
      const updated = await this.mustLoad(tx, refund.id);
      await this.tellShopperIn(tx, updated, to);
      await this.publishIn(tx, updated, order);
    });
    return this.view(refundId);
  }

  /**
   * POST /v1/store/refunds/{id}/payment (PY-10): the store paid the shopper outside Skipa. Method
   * and date are required, and a reference for bank transfers (PAY-023).
   */
  async recordPayment(
    actor: StaffIdentity,
    refundId: string,
    input: {
      method: RefundMethod;
      paidAt: string;
      reference?: string | undefined;
      note?: string | undefined;
    },
  ) {
    const now = this.now();
    const paidAt = new Date(input.paidAt);
    await this.deps.db.withPlatformTx(async (tx) => {
      const refund = await this.lockScoped(tx, actor, refundId);
      if (refund.status !== 'approved')
        throw new AppError('SYS-409', {
          message:
            refund.status === 'paid'
              ? 'refund payment already recorded'
              : `refund is ${refund.status}: approve it first`,
          details: { status: refund.status },
        });
      const problem = paymentRecordProblem(
        { method: input.method, paidAt, reference: input.reference },
        { requestedAt: refund.createdAt, now },
      );
      if (problem === 'reference_required')
        throw new AppError('PAY-023', {
          message: 'bank transfers need the transfer reference',
          details: { field: 'reference' },
        });
      if (problem !== null)
        throw new AppError('SYS-400', {
          message:
            problem === 'paid_in_future'
              ? 'paidAt is in the future'
              : 'paidAt is before the request',
          details: { field: 'paidAt', reason: problem },
        });
      const reference = trimmed(input.reference);
      await repo.updateRefund(
        tx,
        refund.id,
        {
          status: 'paid',
          paymentMethod: input.method,
          paymentReference: reference,
          paidAt,
          recordedBy: actor.id,
          recordedAt: now,
        },
        now,
      );
      const note = trimmed(input.note);
      await repo.insertHistory(tx, {
        refundId: refund.id,
        organisationId: refund.organisationId,
        fromStatus: 'approved',
        toStatus: 'paid',
        actorType: 'user',
        actorId: actor.id,
        note,
        now,
      });
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        organisationId: refund.organisationId,
        branchId: refund.branchId,
        action: 'refund.record_payment',
        targetId: refund.id,
        before: { status: 'approved' },
        after: { status: 'paid', method: input.method, paidAt: paidAt.toISOString() },
        reason: note,
        requestId: currentRequestId() ?? null,
      });
      const order = await this.deps.payments.orderForRefundIn(tx, refund.orderId);
      if (!order) throw new Error(`refund ${refund.id} has no order`);
      await this.deps.payments.refundStatusIn(
        tx,
        order,
        'refunded',
        { type: 'user', id: actor.id, reason: 'refund paid by the store' },
        now,
      );
      // PO-04: the refund goes to the store's POS as the whole order, as sold.
      const receipt = await this.deps.receipts.receiptOfOrderIn(tx, order.id);
      await this.deps.pos.queueRefundIn(tx, {
        sourceId: refund.id,
        organisationId: order.organisationId,
        branchId: order.branchId,
        originalReceiptNumber: receipt?.receiptNumber ?? order.orderNumber,
        branchCode: await this.deps.tenancy.branchCodeIn(tx, order.branchId),
        refundedAt: paidAt.toISOString(),
        reason: 'refund',
        lines: order.items.map((i) => ({
          productId: i.productId,
          barcode: i.barcode,
          quantity: i.quantity,
          unitPriceKobo: i.unitPriceKobo,
          lineTotalKobo: i.lineTotalKobo,
        })),
        totalKobo: order.totalKobo,
        method: input.method,
      });
      // ST-06: the visit's stars go back.
      await this.stars?.queueReversalIn(tx, order.id, 'refund_reversal');
      for (const stage of ['24h', '48h'])
        await this.deps.notifications.resolveAlertIn(tx, `PAY-022:${refund.id}:${stage}`, now);
      await this.keepContactAfterResolution(tx, refund, now);
      await this.trackResolved(tx, actor, refund, 'paid', input.method, now);
      const updated = await this.mustLoad(tx, refund.id);
      await this.tellShopperIn(tx, updated, 'paid');
      await this.publishIn(tx, updated, order);
    });
    return this.view(refundId);
  }

  // ---- refunds.record_reminder (PY-07, PAY-022) -------------------------------------------------

  /** Hourly: approved but not recorded after 24 h → managers; after 48 h → head office. Once each. */
  async remindUnrecorded() {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      let sent = 0;
      const stale = await repo.approvedNotRecorded(
        tx,
        new Date(now.getTime() - RECORD_REMINDER_HOURS.manager * HOUR_MS),
      );
      for (const refund of stale) {
        const hours = Math.floor((now.getTime() - (refund.approvedAt?.getTime() ?? 0)) / HOUR_MS);
        const receipt = await this.deps.receipts.receiptOfOrderIn(tx, refund.orderId);
        const receiptNumber = receipt?.receiptNumber ?? '';
        const branch = await this.deps.tenancy.branchIn(tx, refund.branchId);
        const params = {
          amount: naira(refund.amountKobo),
          receiptNumber,
          branchName: branch?.name ?? 'your branch',
          link: this.storeLink(refund.id),
        };
        if (
          await this.deps.notifications.raiseNewAlertIn(
            tx,
            {
              scope: 'branch',
              organisationId: refund.organisationId,
              branchId: refund.branchId,
              severity: 'store',
              code: 'PAY-022',
              title: `Record the refund payment for ${receiptNumber}`,
              body: `${naira(refund.amountKobo)} approved more than ${RECORD_REMINDER_HOURS.manager} hours ago`,
              linkPath: `/refunds/${refund.id}`,
              dedupeKey: `PAY-022:${refund.id}:24h`,
            },
            now,
          )
        ) {
          for (const m of await this.deps.identity.branchManagersIn(tx, refund.branchId))
            await this.emailStaffIn(tx, m, 'refund_record_reminder', refund, {
              ...params,
              hours: String(RECORD_REMINDER_HOURS.manager),
            });
          sent++;
        }
        if (
          hours >= RECORD_REMINDER_HOURS.headOffice &&
          (await this.deps.notifications.raiseNewAlertIn(
            tx,
            {
              scope: 'organisation',
              organisationId: refund.organisationId,
              branchId: refund.branchId,
              severity: 'store',
              code: 'PAY-022',
              title: `Refund for ${receiptNumber} still not recorded`,
              body: `${naira(refund.amountKobo)} approved more than ${RECORD_REMINDER_HOURS.headOffice} hours ago`,
              linkPath: `/refunds/${refund.id}`,
              dedupeKey: `PAY-022:${refund.id}:48h`,
            },
            now,
          ))
        ) {
          for (const h of await this.deps.identity.headOfficeAdminsIn(tx, refund.organisationId))
            await this.emailStaffIn(tx, h, 'refund_record_reminder', refund, {
              ...params,
              hours: String(RECORD_REMINDER_HOURS.headOffice),
            });
          sent++;
        }
      }
      if (sent > 0)
        this.deps.logger.warn(
          { event: 'refunds.not_recorded', code: 'PAY-022', reminders: sent },
          'approved refunds not recorded',
        );
      return sent;
    });
  }

  // ---- helpers ----------------------------------------------------------------------------------

  /** The order, locked, if it can be refunded: paid or exited, no live refund (AD §6.4). */
  private async lockRefundableOrder(tx: Tx, orderId: string, actor?: StaffIdentity) {
    const order = await this.deps.payments.orderForRefundIn(tx, orderId);
    if (!order || (actor && !this.inScope(actor, order.organisationId, order.branchId)))
      throw new AppError('SYS-404', { message: 'no such order' });
    if (await repo.liveRefundOfOrder(tx, order.id))
      throw new AppError('PAY-020', { message: 'this order already has a refund' });
    if (!(REFUNDABLE_ORDER_STATUSES as readonly string[]).includes(order.status))
      throw new AppError('SYS-409', {
        message: `an order that is ${order.status} cannot be refunded`,
        details: { reason: 'not_refundable', status: order.status },
      });
    return order;
  }

  private inScope(actor: StaffIdentity, organisationId: string, branchId: string) {
    return (
      actor.organisationId === organisationId &&
      (actor.role === 'head_office_admin' || actor.branchIds.includes(branchId))
    );
  }

  private async lockScoped(tx: Tx, actor: StaffIdentity, refundId: string) {
    const refund = await repo.lockRefund(tx, refundId);
    if (!refund || !this.inScope(actor, refund.organisationId, refund.branchId)) throw noRefund();
    return refund;
  }

  private async branchesOf(tx: Tx, actor: StaffIdentity, branchId: string | undefined) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005', { message: 'no organisation' });
    if (branchId !== undefined) {
      const branch = await this.deps.tenancy.branchIn(tx, branchId);
      if (!branch || !this.inScope(actor, branch.organisationId, branchId))
        throw new AppError('AUTH-005', { message: 'no access to this branch' });
      return [branchId];
    }
    if (actor.role === 'head_office_admin')
      return this.deps.tenancy.branchIdsOfOrganisationIn(tx, organisationId);
    return [...actor.branchIds];
  }

  private async mustLoad(tx: Tx, id: string) {
    const row = await repo.refundById(tx, id);
    if (!row) throw new Error(`refund ${id} missing`);
    return row;
  }

  private async view(id: string) {
    return this.deps.db.withPlatformTx(async (tx) => this.toView(tx, await this.mustLoad(tx, id)));
  }

  private async toView(tx: Tx, r: repo.RefundRow): Promise<RefundView> {
    const receipt = await this.deps.receipts.receiptOfOrderIn(tx, r.orderId);
    const names =
      r.recordedBy === null
        ? new Map<string, string>()
        : await this.deps.identity.userNamesIn(tx, [r.recordedBy]);
    return {
      id: r.id,
      orderId: r.orderId,
      ...(receipt && { receiptNumber: receipt.receiptNumber }),
      amountKobo: r.amountKobo,
      status: r.status,
      reason: r.reason,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
      needsHeadOffice: r.needsHeadOffice,
      declineReason: r.declineReason,
      paymentMethod: r.paymentMethod as RefundMethod | null,
      paidAt: r.paidAt?.toISOString() ?? null,
      recordedByName: r.recordedBy === null ? null : (names.get(r.recordedBy) ?? null),
      ticketId: r.supportTicketId,
      branchId: r.branchId,
      approvedAt: r.approvedAt?.toISOString() ?? null,
    };
  }

  /** `refund.updated` to the shopper (order, device, shopper) and the store (branch, org). */
  private async publishIn(
    tx: Tx,
    refund: repo.RefundRow,
    order: { id: string; deviceId: string; shopperId: string | null },
  ) {
    const data = { refundId: refund.id, orderId: refund.orderId, status: refund.status };
    const channels = [
      `order:${order.id}`,
      `device:${order.deviceId}`,
      ...(order.shopperId !== null ? [`shopper:${order.shopperId}`] : []),
      `branch:${refund.branchId}`,
      `org:${refund.organisationId}`,
    ];
    for (const channel of channels) await publish(tx.$client, channel, 'refund.updated', data);
  }

  /** A new request: the branch's managers, or head office above the threshold (AD §6.9). */
  private async tellStoreIn(
    tx: Tx,
    refund: repo.RefundRow,
    receiptNumber: string,
    thresholdKobo: number,
  ) {
    const branch = await this.deps.tenancy.branchIn(tx, refund.branchId);
    const params = {
      amount: naira(refund.amountKobo),
      receiptNumber,
      branchName: branch?.name ?? 'your branch',
      reason: (REASON_LABEL as Partial<Record<string, string>>)[refund.reason] ?? refund.reason,
      threshold: naira(thresholdKobo),
      link: this.storeLink(refund.id),
    };
    if (refund.status === 'awaiting_head_office') {
      await this.deps.notifications.raiseAlertIn(tx, {
        scope: 'organisation',
        organisationId: refund.organisationId,
        branchId: refund.branchId,
        severity: 'store',
        code: 'PAY-021',
        title: `Refund of ${naira(refund.amountKobo)} needs head office`,
        body: `${receiptNumber} at ${params.branchName} · ${params.reason}`,
        linkPath: `/refunds/${refund.id}`,
        dedupeKey: `PAY-021:${refund.id}`,
      });
      for (const h of await this.deps.identity.headOfficeAdminsIn(tx, refund.organisationId))
        await this.emailStaffIn(tx, h, 'refund_head_office', refund, params);
      return;
    }
    for (const m of await this.deps.identity.branchManagersIn(tx, refund.branchId))
      await this.emailStaffIn(tx, m, 'refund_requested', refund, params);
  }

  private async emailStaffIn(
    tx: Tx,
    to: { id: string; email: string; name: string },
    templateKey: 'refund_requested' | 'refund_head_office' | 'refund_record_reminder',
    refund: repo.RefundRow,
    params: Record<string, string>,
  ) {
    await this.deps.notifications.sendAlertEmail(tx, {
      to: to.email,
      destinationMasked: maskEmail(to.email),
      templateKey,
      priority: 'normal',
      params: { ...params, name: to.name },
      recipient: { type: 'user', id: to.id },
      organisationId: refund.organisationId,
      related: { type: 'refund', id: refund.id },
    });
  }

  /**
   * The shopper hears of each decision in the app (refund.updated) and by email when we have an
   * address: their account's, else the one a guest gave with the request (AD §6.9, AD-10).
   */
  private async tellShopperIn(tx: Tx, refund: repo.RefundRow, decision: Decision) {
    const now = this.now();
    const order = await this.deps.payments.orderIn(tx, refund.orderId);
    const shopperId = refund.requestedByShopperId ?? order?.shopperId ?? null;
    let email: string | null = null;
    if (shopperId !== null)
      email = (await this.deps.identity.receiptEmailIn(tx, shopperId))?.email ?? null;
    if (email === null && refund.contactDetailId !== null)
      email = await this.deps.identity.contactEmailIn(tx, refund.contactDetailId, now);
    if (email === null) return;
    const receipt = await this.deps.receipts.receiptOfOrderIn(tx, refund.orderId);
    if (!receipt) return;
    const detail = await this.deps.receipts.detailIn(tx, receipt.id);
    const storeName = detail?.store_name ?? 'the store';
    const brand = await this.deps.tenancy.brandFor(tx, refund.organisationId, detail?.store_name);
    const amount = naira(refund.amountKobo);
    const words: Record<Decision, { headline: string; detail: string }> = {
      approved: {
        headline: `${storeName} approved your refund.`,
        detail: `The store will pay you back ${amount} itself. Refunds are paid by the store, not through Skipa.`,
      },
      declined: {
        headline: `${storeName} didn't approve your refund.`,
        detail: `Their reason: ${refund.declineReason ?? ''}`,
      },
      paid: {
        headline: `${storeName} paid your refund.`,
        detail: `They paid you ${amount} by ${METHOD_LABEL[(refund.paymentMethod ?? 'other') as RefundMethod]} on ${
          refund.paidAt
            ? `${watDate(refund.paidAt)} at ${formatWatTime(refund.paidAt)}`
            : 'the day recorded'
        } (WAT).`,
      },
    };
    await this.deps.notifications.sendEmail(tx, {
      to: email,
      destinationMasked: maskEmail(email),
      templateKey: 'refund_update',
      priority: 'normal',
      params: {
        storeName,
        branchName: detail?.branch_name ?? '',
        receiptNumber: receipt.receiptNumber,
        amount,
        status: STATUS_SUBJECT[decision],
        headline: words[decision].headline,
        detail: words[decision].detail,
        link: `${this.deps.shopperAppUrl.replace(/\/$/, '')}/receipts/${receipt.id}`,
      },
      extras: {
        brand: { name: brand.displayName, primary: brand.primary, onPrimary: brand.onPrimary },
        refund: {
          decision,
          reason: (REASON_LABEL as Partial<Record<string, string>>)[refund.reason] ?? refund.reason,
          declineReason: refund.declineReason,
          method:
            refund.paymentMethod === null
              ? null
              : METHOD_LABEL[refund.paymentMethod as RefundMethod],
          paidOn:
            refund.paidAt === null
              ? null
              : `${formatWatDate(refund.paidAt)}, ${formatWatTime(refund.paidAt)}`,
          reference: refund.paymentReference,
        },
      },
      recipient:
        shopperId !== null ? { type: 'shopper', id: shopperId } : { type: 'guest', id: null },
      organisationId: refund.organisationId,
      related: { type: 'refund', id: refund.id },
    });
  }

  private async keepContactAfterResolution(tx: Tx, refund: repo.RefundRow, now: Date) {
    if (refund.contactDetailId !== null)
      await this.deps.identity.setContactExpiryIn(
        tx,
        refund.contactDetailId,
        new Date(now.getTime() + CONTACT_KEEP_DAYS * DAY_MS),
      );
  }

  private async trackResolved(
    tx: Tx,
    actor: StaffIdentity,
    refund: repo.RefundRow,
    outcome: 'declined' | 'paid',
    method: RefundMethod | null,
    now: Date,
  ) {
    await this.deps.analytics.track(
      tx,
      'refund_resolved',
      {
        app: 'store',
        userId: actor.id,
        organisationId: refund.organisationId,
        branchId: refund.branchId,
      },
      {
        outcome,
        amount_kobo: refund.amountKobo,
        needed_head_office: refund.needsHeadOffice,
        method,
        hours_to_record:
          outcome === 'paid' && refund.approvedAt !== null
            ? Math.round(((now.getTime() - refund.approvedAt.getTime()) / HOUR_MS) * 10) / 10
            : null,
      },
    );
  }

  private storeLink(refundId: string) {
    return `${this.deps.storeAppUrl.replace(/\/$/, '')}/refunds/${refundId}`;
  }
}

function trimmed(value: string | undefined): string | null {
  const t = value?.trim();
  return t === undefined || t === '' ? null : t;
}

function encodeCursor(row: { createdAt: Date; id: string }) {
  return Buffer.from(JSON.stringify({ t: row.createdAt.toISOString(), i: row.id })).toString(
    'base64url',
  );
}

function decodeCursor(cursor: string | undefined) {
  if (cursor === undefined) return undefined;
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
