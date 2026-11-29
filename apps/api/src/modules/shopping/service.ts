// Shopping (PRD 5.3, 5.5, 5.8; SH-01–03, SH-12–16): check-in from an entrance QR opens a session at
// one branch; the phone scans offline from the catalogue snapshot and syncs its cart for a server
// quote; unknown or unsellable barcodes are logged for the store; idle sessions time out.
//
// A session belongs to the device that opened it (X-Skipa-Device). A signed-in shopper is attached
// to it; another device or shopper is told the session does not exist.
import type { ServerAnalytics } from '../analytics/service.ts';
import type { CatalogueService } from '../catalogue/service.ts';
import type { TenancyService } from '../tenancy/service.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { uuidv7 } from '../../platform/ids.ts';
import type { Logger } from '../../platform/logger.ts';
import * as repo from './repo.ts';

export interface ShoppingDeps {
  db: Database;
  tenancy: TenancyService;
  catalogue: CatalogueService;
  analytics: ServerAnalytics;
  logger: Logger;
  now?: () => Date;
}

export interface Caller {
  deviceId?: string | undefined;
  shopperId?: string | undefined;
  appVersion?: string | undefined;
}

export interface CartInput {
  items: { productId: string; quantity: number; expectedUnitPriceKobo?: number | undefined }[];
  clientUpdatedAt: string;
  lastScreen?: string | undefined;
}

export interface UnknownBarcodeInput {
  clientEventId: string;
  barcode: string;
  reason: 'not_found' | 'category_off' | 'till_only' | 'price_stale' | 'missing_weight';
  typed: boolean;
  scannedAt: string;
}

const MAX_CART_LINES = 100;
const MAX_UNKNOWN_BATCH = 200;
/** Barcodes people type or scan: digits only, EAN-8 up to GTIN-14 plus in-store codes. */
const SCANNED_BARCODE = /^\d{4,20}$/;
const SCREEN = /^[a-z0-9_.:/-]{1,64}$/i;

type BlockReason = 'till_only' | 'category_off' | 'price_updating' | 'not_ready';

function invalid(field: string, reason: string, message: string) {
  return new AppError('SYS-400', { message, details: { field, reason } });
}

const noSession = () => new AppError('SYS-404', { message: 'no such shopping session' });

export class ShoppingService {
  private readonly deps: ShoppingDeps;
  private readonly now: () => Date;

  constructor(deps: ShoppingDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
  }

  private deviceOf(caller: Caller): string {
    // Shopping always runs on a device: the PWA sends its device token with or without sign-in.
    if (caller.deviceId === undefined)
      throw new AppError('AUTH-001', { message: 'device token required' });
    return caller.deviceId;
  }

  private owns(session: repo.SessionRow, caller: Caller): boolean {
    return (
      session.deviceId === caller.deviceId ||
      (caller.shopperId !== undefined && session.shopperId === caller.shopperId)
    );
  }

  // ---- check-in (SH-01, SH-02) -------------------------------------------------------------------

  async checkIn(
    caller: Caller,
    input: { qrCode: string; entryPoint?: 'store_qr' | 'skipa_home_scan' | 'resume' | undefined },
  ) {
    const deviceId = this.deviceOf(caller);
    const qr = await this.deps.tenancy.qrForCheckIn(input.qrCode);
    if (!qr?.active) throw invalid('qrCode', 'unknown_code', 'this QR code is not a Skipa store');
    const branch = await this.deps.tenancy.publicPage(qr.branchId);
    const terms = await this.deps.tenancy.sessionTerms(qr.branchId, qr.organisationId);
    // payments_unavailable still opens a session: the store page says "pay at the till" (NF-05).
    const on = branch.skipaStatus !== 'off';
    const now = this.now();

    const sessionId = await this.deps.db.withPlatformTx(async (tx) => {
      const open = await repo.openSessionsOfDevice(tx, deviceId);
      // Scanning the same store's QR again resumes the session (and its cart on the phone).
      const here = open.find((s) => s.branchId === qr.branchId);
      if (here && on) {
        await repo.touchSession(tx, here.id, {
          now,
          ...(caller.shopperId !== undefined && { shopperId: caller.shopperId }),
        });
        return here.id;
      }
      // One store at a time: an unpaid session elsewhere ends when the shopper checks in here.
      for (const s of open)
        if (s.status === 'active') await repo.endSession(tx, s.id, 'ended', 'left', now);

      const newDevice = !(await repo.deviceHasSessions(tx, deviceId));
      const id = uuidv7(now.getTime());
      await repo.insertSession(tx, {
        id,
        organisationId: qr.organisationId,
        branchId: qr.branchId,
        deviceId,
        shopperId: caller.shopperId ?? null,
        qrCodeId: qr.id,
        entryPoint: input.entryPoint ?? 'store_qr',
        // SH-02: switched off → the phone shows "pay at the tills"; the visit is still recorded.
        status: on ? 'active' : 'ended',
        endReason: on ? null : 'switched_off',
        now,
      });
      if (on)
        await this.deps.analytics.track(
          tx,
          'session_started',
          {
            app: 'shopper',
            ...(caller.appVersion !== undefined && { appVersion: caller.appVersion }),
            deviceId,
            shopperId: caller.shopperId ?? null,
            sessionId: id,
            organisationId: qr.organisationId,
            branchId: qr.branchId,
          },
          { new_device: newDevice },
        );
      return id;
    });

    return {
      sessionId,
      branch,
      status: !on
        ? ('switched_off' as const)
        : branch.skipaStatus === 'payments_unavailable'
          ? ('payments_unavailable' as const)
          : ('active' as const),
      catalogueVersion: on ? await this.deps.catalogue.currentVersion(qr.branchId) : 0,
      limits: { maxValueKobo: terms.maxValueKobo, maxItems: terms.maxItems },
      paymentChannels: terms.paymentChannels,
      exitWindowMinutes: terms.exitWindowMinutes,
      sessionTimeoutMinutes: terms.sessionTimeoutMinutes,
    };
  }

  // ---- cart quote (SH-14, SH-15, SH-16, CART-004) -------------------------------------------------

  async syncCart(caller: Caller, sessionId: string, cart: CartInput) {
    this.deviceOf(caller);
    if (cart.items.length > MAX_CART_LINES)
      throw invalid('items', 'too_many', `a cart has at most ${String(MAX_CART_LINES)} lines`);
    if (cart.lastScreen !== undefined && !SCREEN.test(cart.lastScreen))
      throw invalid('lastScreen', 'invalid', 'lastScreen is a short screen name');

    const session = await this.deps.db.withPlatformTx((tx) => repo.lockSession(tx, sessionId));
    if (!session || !this.owns(session, caller)) throw noSession();
    this.assertOpen(session);
    if (!(await this.deps.tenancy.skipaOn(session.branchId))) {
      await this.deps.db.withPlatformTx((tx) =>
        repo.endSession(tx, session.id, 'ended', 'switched_off', this.now()),
      );
      throw new AppError('CART-002', { message: 'Skipa was switched off at this branch' });
    }

    // The same product on several lines counts once, with the quantities added.
    const wanted = new Map<string, { quantity: number; expected: number | undefined }>();
    for (const item of cart.items) {
      const line = wanted.get(item.productId);
      wanted.set(item.productId, {
        quantity: (line?.quantity ?? 0) + item.quantity,
        expected: item.expectedUnitPriceKobo ?? line?.expected,
      });
    }
    const quoted = new Map(
      (await this.deps.catalogue.quote(session.branchId, [...wanted.keys()])).map((q) => [
        q.productId,
        q,
      ]),
    );
    const terms = await this.deps.tenancy.sessionTerms(session.branchId, session.organisationId);

    const lines: {
      productId: string;
      name: string;
      quantity: number;
      unitPriceKobo: number;
      lineTotalKobo: number;
    }[] = [];
    const blocked: { productId: string; reason: BlockReason }[] = [];
    const priceChanges: { productId: string; oldPriceKobo: number; newPriceKobo: number }[] = [];
    for (const [productId, { quantity, expected }] of wanted) {
      const q = quoted.get(productId);
      if (!q) {
        blocked.push({ productId, reason: 'not_ready' });
        continue;
      }
      if (q.status !== 'available') {
        blocked.push({
          productId,
          reason: q.status === 'price_updating' ? 'price_updating' : q.status,
        });
        continue;
      }
      lines.push({
        productId,
        name: q.name,
        quantity,
        unitPriceKobo: q.priceKobo,
        lineTotalKobo: q.priceKobo * quantity,
      });
      // SH-16: the phone priced this from its snapshot; tell it when the price moved.
      if (expected !== undefined && expected !== q.priceKobo)
        priceChanges.push({ productId, oldPriceKobo: expected, newPriceKobo: q.priceKobo });
    }
    const itemCount = lines.reduce((n, l) => n + l.quantity, 0);
    const totalKobo = lines.reduce((n, l) => n + l.lineTotalKobo, 0);
    // CART-004: the cart is still quoted; the phone shows "pay for the rest at a till".
    const limitExceeded =
      totalKobo > terms.maxValueKobo ? 'value' : itemCount > terms.maxItems ? 'items' : null;

    await this.deps.db.withPlatformTx((tx) =>
      repo.saveCart(tx, session.id, {
        itemCount,
        valueKobo: totalKobo,
        lastScreen: cart.lastScreen ?? null,
        now: this.now(),
      }),
    );
    return { lines, itemCount, totalKobo, priceChanges, blocked, limitExceeded };
  }

  /** Whether the caller may follow this session's events (SSE `session:<id>`). */
  async ownsSession(caller: Caller, sessionId: string): Promise<boolean> {
    const session = await this.deps.db.withPlatformTx((tx) => repo.sessionById(tx, sessionId));
    return session !== undefined && this.owns(session, caller);
  }

  // ---- checkout (PY-01) -----------------------------------------------------------------------

  /**
   * The session an order is created from: the caller's, still open, at a branch that still has
   * Skipa on (otherwise the session ends, CART-002).
   */
  async sessionForOrder(caller: Caller, sessionId: string) {
    this.deviceOf(caller);
    const session = await this.deps.db.withPlatformTx((tx) => repo.lockSession(tx, sessionId));
    if (!session || !this.owns(session, caller)) throw noSession();
    this.assertOpen(session);
    if (!(await this.deps.tenancy.skipaOn(session.branchId))) {
      await this.deps.db.withPlatformTx((tx) =>
        repo.endSession(tx, session.id, 'ended', 'switched_off', this.now()),
      );
      throw new AppError('CART-002', { message: 'Skipa was switched off at this branch' });
    }
    return {
      id: session.id,
      organisationId: session.organisationId,
      branchId: session.branchId,
      deviceId: session.deviceId,
      shopperId: session.shopperId,
    };
  }

  /** A payment started on an order from this session. */
  async beginCheckout(sessionId: string) {
    await this.deps.db.withPlatformTx((tx) => repo.beginCheckout(tx, sessionId, this.now()));
  }

  /** Inside the transaction that marks the order Paid. */
  async sessionPaidIn(tx: Tx, sessionId: string, now: Date) {
    await repo.sessionPaid(tx, sessionId, now);
  }

  async checkoutFailedIn(tx: Tx, sessionId: string, now: Date) {
    await repo.checkoutFailed(tx, sessionId, now);
  }

  private assertOpen(session: repo.SessionRow) {
    if (session.status === 'active' || session.status === 'checkout') return;
    if (session.endReason === 'switched_off')
      throw new AppError('CART-002', { message: 'Skipa is off at this branch' });
    throw new AppError('CART-001', { message: `the session is ${session.status}` });
  }

  // ---- unknown and unsellable barcodes (SH-12, SH-13) ---------------------------------------------

  /** Queued on the phone while offline; accepted even after the session ended. */
  async reportUnknownBarcodes(caller: Caller, sessionId: string, items: UnknownBarcodeInput[]) {
    this.deviceOf(caller);
    if (items.length > MAX_UNKNOWN_BATCH)
      throw invalid('items', 'too_many', `send at most ${String(MAX_UNKNOWN_BATCH)} at a time`);
    for (const item of items)
      if (!SCANNED_BARCODE.test(item.barcode))
        throw invalid('barcode', 'invalid', 'a barcode is 4 to 20 digits');
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const session = await repo.lockSession(tx, sessionId);
      if (!session || !this.owns(session, caller)) throw noSession();
      const stored = await repo.insertUnknownBarcodes(
        tx,
        items.map((i) => {
          const scannedAt = new Date(i.scannedAt);
          return {
            organisationId: session.organisationId,
            branchId: session.branchId,
            sessionId: session.id,
            barcode: i.barcode,
            reason: i.reason,
            typed: i.typed,
            // A phone clock ahead of ours is not trusted into the future.
            scannedAt: scannedAt > now ? now : scannedAt,
            clientEventId: i.clientEventId,
          };
        }),
      );
      return { stored, duplicates: items.length - stored };
    });
  }

  // ---- end and time-out (SH-03) ------------------------------------------------------------------

  async endSession(caller: Caller, sessionId: string) {
    this.deviceOf(caller);
    await this.deps.db.withPlatformTx(async (tx) => {
      const session = await repo.lockSession(tx, sessionId);
      if (!session || !this.owns(session, caller)) throw noSession();
      // A session at checkout has a payment in flight; the payment decides how it ends (M2).
      if (session.status === 'active')
        await repo.endSession(tx, session.id, 'ended', 'left', this.now());
    });
  }

  /** sessions.timeout, every minute. */
  async timeOutIdleSessions() {
    const ended = await this.deps.db.withPlatformTx((tx) =>
      repo.timeOutIdleSessions(tx, this.now()),
    );
    if (ended.length > 0)
      this.deps.logger.info(
        {
          event: 'sessions.timed_out',
          count: ended.length,
          abandoned: ended.filter((s) => s.status === 'abandoned').length,
        },
        'idle shopping sessions ended',
      );
    return ended.length;
  }
}
