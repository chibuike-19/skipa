// Receipts (SH-18–24, PY-06). A receipt is issued in the same transaction that marks the order
// Paid, never otherwise: no verified payment, no receipt (PY-02). The exit QR is a signed token
// built on read from the receipt's exit token id while the receipt is still valid (NF-10).
import { randomUUID } from 'node:crypto';

import { formatNaira, kobo } from '@skipa/domain/money';
import { formatWatDate, formatWatTime } from '@skipa/domain/time';

import type { IdentityService } from '../identity/service.ts';
import type { NotificationsService } from '../notifications/service.ts';
import type { TenancyService } from '../tenancy/service.ts';
import { maskEmail } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { branchShort, type ExitTokens } from '../../platform/exit-tokens.ts';
import { uuidv7 } from '../../platform/ids.ts';
import * as repo from './repo.ts';

export interface DisputeEvidence {
  orderNumber: string;
  reference: string;
  amountKobo: number;
  paidAt: string;
  channel: string | null;
  cardBin: string | null;
  cardLast4: string | null;
  items: { name: string; quantity: number; unitPriceKobo: number; lineTotalKobo: number }[];
}

export interface ReceiptsDeps {
  db: Database;
  tenancy: TenancyService;
  identity: IdentityService;
  notifications: NotificationsService;
  exitTokens: ExitTokens;
  shopperAppUrl: string;
  now?: () => Date;
}

/** A refund as the receipt and the shopper's refund screen show it (contract `Refund`). */
export interface RefundView {
  id: string;
  orderId: string;
  receiptNumber?: string;
  amountKobo: number;
  status: 'requested' | 'awaiting_head_office' | 'approved' | 'declined' | 'paid';
  reason: string;
  note: string | null;
  createdAt: string;
  needsHeadOffice: boolean;
  declineReason: string | null;
  paymentMethod: 'cash' | 'bank_transfer' | 'card_reversal' | 'other' | null;
  paidAt: string | null;
  recordedByName: string | null;
  ticketId: string | null;
  branchId: string;
  approvedAt: string | null;
  /** Store lists only (refunds.list). */
  branchName?: string;
  shopperLabel?: string;
  findings?: {
    successfulCharges: number;
    exitResult: 'clear' | 'match' | 'mismatch' | 'invalid' | 'abandoned' | null;
  };
}

export interface Caller {
  deviceId?: string | undefined;
  shopperId?: string | undefined;
}

const METHOD_LABEL: Record<string, string> = {
  card: 'Card',
  bank_transfer: 'Bank transfer',
  ussd: 'USSD',
};
const REFUNDED = new Set(['refunded', 'partially_refunded', 'chargeback_lost']);
const DEFAULT_PAGE = 20;
const MAX_PAGE = 50;

const noReceipt = () => new AppError('RCPT-001', { message: 'no such receipt' });

function encodeCursor(row: { issued_at: Date; id: string }) {
  return Buffer.from(JSON.stringify({ t: row.issued_at.toISOString(), i: row.id })).toString(
    'base64url',
  );
}

function decodeCursor(cursor: string): { issuedAt: Date; id: string } {
  try {
    const { t, i } = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      t: unknown;
      i: unknown;
    };
    if (typeof t !== 'string' || typeof i !== 'string' || !/^[0-9a-f-]{36}$/i.test(i))
      throw new Error('bad cursor');
    const issuedAt = new Date(t);
    if (Number.isNaN(issuedAt.getTime())) throw new Error('bad cursor');
    return { issuedAt, id: i };
  } catch {
    throw new AppError('SYS-400', { message: 'invalid cursor', details: { field: 'cursor' } });
  }
}

export class ReceiptsService {
  /** The refund shown on the receipt (SH-32); attached once the refunds module exists. */
  refunds: { refundForOrderIn(tx: Tx, orderId: string): Promise<RefundView | null> } | undefined;

  private readonly deps: ReceiptsDeps;
  private readonly now: () => Date;

  constructor(deps: ReceiptsDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
  }

  // ---- issue (inside the Paid transaction) -------------------------------------------------------

  async issue(
    tx: Tx,
    order: {
      id: string;
      organisationId: string;
      branchId: string;
      branchCode: string;
      exitValidUntil: Date;
    },
    evidence: DisputeEvidence,
    now: Date,
  ) {
    const number = await repo.nextReceiptNumber(tx, order.branchId);
    const receipt = {
      id: uuidv7(now.getTime()),
      receiptNumber: `${order.branchCode}-${String(number).padStart(5, '0')}`,
      exitTokenId: randomUUID(),
    };
    await repo.insertReceipt(tx, {
      ...receipt,
      orderId: order.id,
      organisationId: order.organisationId,
      branchId: order.branchId,
      issuedAt: now,
      exitValidUntil: order.exitValidUntil,
      disputeEvidence: evidence,
    });
    return receipt;
  }

  /** "Email my receipts" (SH-21): sent when the order is Paid, inside that transaction. */
  async emailOnPaidIn(tx: Tx, receiptId: string, shopperId: string | null) {
    if (shopperId === null) return;
    const to = await this.deps.identity.receiptEmailIn(tx, shopperId);
    if (!to?.emailReceipts || to.email === null) return;
    await this.sendIn(tx, receiptId, to.email, 'auto_opt_in', { type: 'shopper', id: shopperId });
  }

  // ---- exit (EX-01–03): inside the exit check's transaction --------------------------------------

  /** The receipt behind a scanned exit QR (by its token id), locked. */
  async lockForExitByTokenIn(tx: Tx, exitTokenId: string) {
    return repo.lockByExitToken(tx, exitTokenId);
  }

  /** The receipt behind a typed receipt number at a branch, locked. */
  async lockForExitByNumberIn(tx: Tx, branchId: string, receiptNumber: string) {
    return repo.lockByNumber(tx, branchId, receiptNumber);
  }

  /** The receipt of an open exit check (resume after a reload); not locked. */
  async forExitByIdIn(tx: Tx, receiptId: string) {
    return repo.forExitById(tx, receiptId);
  }

  async claimExitIn(tx: Tx, receiptId: string, checkId: string, now: Date) {
    return repo.claimExit(tx, receiptId, checkId, now);
  }

  async receiptIdOf(orderId: string): Promise<string | null> {
    const row = await this.deps.db.withPlatformTx((tx) => repo.receiptOfOrder(tx, orderId));
    return row?.id ?? null;
  }

  // ---- shopper reads (SH-18–21, SH-23, SH-30) ----------------------------------------------------

  private owns(row: repo.ReceiptDetail, caller: Caller) {
    return (
      (caller.deviceId !== undefined && row.device_id === caller.deviceId) ||
      (caller.shopperId !== undefined && row.shopper_id === caller.shopperId)
    );
  }

  /** A receipt the caller owns (paying device or signed-in shopper), else RCPT-001. */
  async ownedIn(tx: Tx, caller: Caller, receiptId: string) {
    return this.owned(tx, caller, receiptId);
  }

  /** The receipt and its stored dispute evidence for a chargeback answer (PY-06, PY-09). */
  async evidenceOfOrderIn(tx: Tx, orderId: string) {
    const row = await repo.evidenceOfOrder(tx, orderId);
    if (!row) return undefined;
    return {
      receiptId: row.id,
      receiptNumber: row.receipt_number,
      issuedAt: new Date(row.issued_at),
      storeName: row.store_name,
      branchName: row.branch_name,
      evidence: row.dispute_evidence as DisputeEvidence,
    };
  }

  /** A receipt's details (store and branch names), not scoped: for messages about it. */
  async detailIn(tx: Tx, receiptId: string) {
    return repo.receiptDetail(tx, receiptId);
  }

  /** The receipt of an order, for refunds (receipt number on the dashboard and the POS). */
  async receiptOfOrderIn(tx: Tx, orderId: string) {
    return repo.receiptOfOrder(tx, orderId);
  }

  private async owned(tx: Tx, caller: Caller, receiptId: string) {
    const row = await repo.receiptDetail(tx, receiptId);
    if (!row || !this.owns(row, caller)) throw noReceipt();
    return row;
  }

  async getReceipt(caller: Caller, receiptId: string) {
    return this.deps.db.withPlatformTx(async (tx) =>
      this.viewIn(tx, await this.owned(tx, caller, receiptId), { qr: true }),
    );
  }

  /**
   * The receipt as staff see it (store and admin traces): never with the exit QR, so nobody but
   * the shopper can walk out with it. Undefined when there is no such receipt.
   */
  async staffViewIn(tx: Tx, receiptId: string) {
    const r = await repo.receiptDetail(tx, receiptId);
    return r ? this.viewIn(tx, r, { qr: false }) : undefined;
  }

  private async viewIn(tx: Tx, r: repo.ReceiptDetail, options: { qr: boolean }) {
    const now = this.now();
    const lines = await repo.receiptLines(tx, r.order_id);
    const store = await this.deps.tenancy.brandFor(tx, r.organisation_id, r.store_name);
    const status = REFUNDED.has(r.order_status)
      ? ('refunded' as const)
      : r.exit_token_used_at !== null
        ? ('used' as const)
        : now > r.exit_valid_until
          ? ('expired' as const)
          : ('valid' as const);
    return {
      id: r.id,
      receiptNumber: r.receipt_number,
      orderId: r.order_id,
      store,
      branchName: r.branch_name,
      issuedAt: r.issued_at.toISOString(),
      items: lines.map((l) => ({
        id: l.id,
        name: l.name,
        ...(l.barcode !== null && { barcode: l.barcode }),
        quantity: l.quantity,
        unitPriceKobo: Number(l.unit_price_kobo),
        lineTotalKobo: Number(l.line_total_kobo),
        categoryName: l.category_name,
      })),
      itemCount: r.item_count,
      totalKobo: Number(r.total_kobo),
      paymentMethod: METHOD_LABEL[r.channel ?? ''] ?? 'Card',
      cardLast4: r.card_last4,
      exit: {
        status,
        validUntil: r.exit_valid_until.toISOString(),
        usedAt: r.exit_token_used_at?.toISOString() ?? null,
        // The QR only exists while it can be used: nothing to screenshot once it is spent.
        qrPayload:
          options.qr && status === 'valid'
            ? this.deps.exitTokens.sign({
                tokenId: r.exit_token_id,
                branchShort: branchShort(r.branch_id),
                expiresAt: r.exit_valid_until,
              })
            : null,
      },
      refund: (await this.refunds?.refundForOrderIn(tx, r.order_id)) ?? null,
      rating: r.rating,
      // SH-24: asked once the shopper has walked out, until they answer.
      ratingPrompt: r.order_status === 'exited' && r.rating === null,
    };
  }

  /** GET /v1/me/receipts: a signed-in shopper's receipts from every store, else this device's. */
  async listMine(
    caller: Caller,
    query: {
      organisationId?: string | undefined;
      cursor?: string | undefined;
      limit?: number | undefined;
    },
  ) {
    const owner =
      caller.shopperId !== undefined
        ? { shopperId: caller.shopperId }
        : caller.deviceId !== undefined
          ? { deviceId: caller.deviceId }
          : undefined;
    if (!owner) throw new AppError('AUTH-001', { message: 'device token required' });
    if (query.organisationId !== undefined && !/^[0-9a-f-]{36}$/i.test(query.organisationId))
      throw new AppError('SYS-400', {
        message: 'organisationId must be a UUID',
        details: { field: 'organisationId' },
      });
    const limit = Math.min(Math.max(query.limit ?? DEFAULT_PAGE, 1), MAX_PAGE);
    const rows = await this.deps.db.withPlatformTx((tx) =>
      repo.receiptsOf(tx, owner, {
        ...(query.organisationId !== undefined && { organisationId: query.organisationId }),
        ...(query.cursor !== undefined && { before: decodeCursor(query.cursor) }),
        limit: limit + 1,
      }),
    );
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      data: page.map((r) => ({
        id: r.id,
        receiptNumber: r.receipt_number,
        storeName: r.store_name,
        branchName: r.branch_name,
        issuedAt: r.issued_at.toISOString(),
        totalKobo: Number(r.total_kobo),
        status: r.status as 'paid',
        itemCount: r.item_count,
        ...(r.channel !== null && { channel: r.channel }),
      })),
      nextCursor: rows.length > limit && last ? encodeCursor(last) : null,
    };
  }

  // ---- email (SH-21) and rating (SH-24) ----------------------------------------------------------

  /** Send the receipt by email: to the address given, else the signed-in shopper's own. */
  async emailReceipt(caller: Caller, receiptId: string, email: string | undefined) {
    await this.deps.db.withPlatformTx(async (tx) => {
      const r = await this.owned(tx, caller, receiptId);
      let to = email;
      if (to === undefined && caller.shopperId !== undefined)
        to = (await this.deps.identity.receiptEmailIn(tx, caller.shopperId))?.email ?? undefined;
      if (to === undefined)
        throw new AppError('SYS-400', {
          message: 'an email address is needed',
          details: { field: 'email', reason: 'required' },
        });
      await this.sendIn(tx, r.id, to, 'shopper_request', {
        type: caller.shopperId !== undefined ? 'shopper' : 'guest',
        id: caller.shopperId ?? null,
      });
    });
  }

  async rate(
    caller: Caller,
    receiptId: string,
    rating: { score: number; comment?: string | undefined },
  ) {
    const comment = rating.comment?.trim();
    await this.deps.db.withPlatformTx(async (tx) => {
      const r = await this.owned(tx, caller, receiptId);
      await repo.saveRating(tx, r.id, {
        score: rating.score,
        comment: comment === undefined || comment === '' ? null : comment,
        now: this.now(),
      });
    });
  }

  private async sendIn(
    tx: Tx,
    receiptId: string,
    to: string,
    trigger: 'auto_opt_in' | 'shopper_request',
    recipient: { type: 'shopper' | 'guest'; id: string | null },
  ) {
    const r = await repo.receiptDetail(tx, receiptId);
    if (!r) throw noReceipt();
    const lines = await repo.receiptLines(tx, r.order_id);
    const naira = (k: string | number) => formatNaira(kobo(Number(k)));
    const brand = await this.deps.tenancy.brandFor(tx, r.organisation_id, r.store_name);
    const firstName =
      recipient.type === 'shopper' && recipient.id !== null
        ? ((await this.deps.identity.receiptEmailIn(tx, recipient.id))?.firstName ?? null)
        : null;
    const method = METHOD_LABEL[r.channel ?? ''] ?? 'Card';
    const issuedAt = `${formatWatDate(r.issued_at)}, ${formatWatTime(r.issued_at)}`;
    // The exit window only while it is still open and unused; the button shows the live state.
    const exitOpen = r.exit_token_used_at === null && this.now() < r.exit_valid_until;
    const footer = typeof brand.receiptFooter === 'string' ? brand.receiptFooter : null;
    const notificationId = await this.deps.notifications.sendEmail(tx, {
      to,
      destinationMasked: maskEmail(to),
      templateKey: 'receipt',
      // Receipts are bulk: held when the daily email budget runs low (AD §6.9).
      priority: 'bulk',
      params: {
        storeName: r.store_name,
        branchName: r.branch_name,
        receiptNumber: r.receipt_number,
        issuedAt,
        lines: lines
          .map((l) => `${String(l.quantity)} × ${l.name}  ${naira(l.line_total_kobo)}`)
          .join('\n'),
        total: naira(r.total_kobo),
        paymentMethod: method,
        link: `${this.deps.shopperAppUrl.replace(/\/$/, '')}/receipts/${r.id}`,
      },
      extras: {
        brand: { name: brand.displayName, primary: brand.primary, onPrimary: brand.onPrimary },
        shopperFirstName: firstName,
        items: lines.map((l) => ({
          name: l.name,
          detail: `${String(l.quantity)} × ${naira(l.unit_price_kobo)}`,
          amount: naira(l.line_total_kobo),
        })),
        rows: [
          { label: 'Receipt number', value: r.receipt_number, ref: true },
          { label: 'Date', value: issuedAt },
          {
            label: 'Paid with',
            // Card last four only (EM-F00 "Minimum personal data").
            value: r.card_last4 === null ? method : `${method} ending ${r.card_last4}`,
          },
          ...(r.paystack_reference === null
            ? []
            : [{ label: 'Paystack reference', value: r.paystack_reference, ref: true }]),
          { label: 'Till', value: 'Skipa' },
        ],
        ...(exitOpen && { exitValidUntil: formatWatTime(r.exit_valid_until) }),
        storeNote: footer,
        receiptTrigger: trigger,
      },
      recipient,
      organisationId: r.organisation_id,
      related: { type: 'receipt', id: r.id },
    });
    await repo.insertDelivery(tx, {
      receiptId: r.id,
      organisationId: r.organisation_id,
      destinationMasked: maskEmail(to),
      trigger,
      notificationId,
      now: this.now(),
    });
  }
}
