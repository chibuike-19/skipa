// The Paystack availability breaker (NF-05, AD §6.6). Every initialise and verify call's outcome is
// recorded. Every 30 seconds the worker's tick opens the breaker when more than half of the calls
// in the last 2 minutes failed (with at least 4 calls) or the last 5 calls all timed out. While
// open, Skipa shows "pay at the till" (store page, search, check-in) and new orders and payments
// are refused with PAY-001; verifies keep running so payments already made are still confirmed.
// Once a minute a probe asks Paystack something harmless; when it answers, the breaker closes.
// A super admin can force either state; forced states stay until set back to automatic.
import type { NotificationsService } from '../notifications/service.ts';
import { TenancyService } from '../tenancy/service.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { Logger } from '../../platform/logger.ts';
import { ProviderError } from '../../integrations/http.ts';
import type {
  DisputeEvidence,
  InitializeRequest,
  InitializeResult,
  PaystackApi,
  VerifiedTransaction,
} from '../../integrations/paystack/types.ts';
import * as repo from './repo.ts';

export type BreakerMode = 'auto' | 'forced_available' | 'forced_unavailable';

export interface BreakerState {
  mode: BreakerMode;
  open: boolean;
  /** What shoppers see: false while open (auto) or forced unavailable. */
  available: boolean;
  openedAt: string | null;
  closedAt: string | null;
  nextProbeAt: string | null;
  reason: string | null;
}

const WINDOW_MS = 2 * 60_000;
const MIN_CALLS = 4;
const TIMEOUT_RUN = 5;
const PROBE_EVERY_MS = 60_000;
const KEEP_CALLS_MS = 24 * 3_600_000;
const ALERT_KEY = 'PAY-001:paystack';

const CLOSED: BreakerState = {
  mode: 'auto',
  open: false,
  available: true,
  openedAt: null,
  closedAt: null,
  nextProbeAt: null,
  reason: null,
};

function parseState(value: unknown): BreakerState {
  if (value === null || typeof value !== 'object') return { ...CLOSED };
  return { ...CLOSED, ...(value as Partial<BreakerState>) };
}

const availableIn = (s: Pick<BreakerState, 'mode' | 'open'>) =>
  s.mode === 'forced_available' ? true : s.mode === 'forced_unavailable' ? false : !s.open;

export interface AvailabilityDeps {
  db: Database;
  tenancy: TenancyService;
  notifications: NotificationsService;
  logger: Logger;
  now: () => Date;
}

export class PaymentsAvailability {
  private readonly deps: AvailabilityDeps;
  /** The raw client, for probes (set by MonitoredPaystack). */
  probeClient: PaystackApi | undefined;

  constructor(deps: AvailabilityDeps) {
    this.deps = deps;
  }

  /** Never lets bookkeeping break a payment: a failed write is logged and ignored. */
  async record(operation: repo.PaystackOperation, outcome: { ok: boolean; timeout: boolean }) {
    try {
      await this.deps.db.withPlatformTx((tx) =>
        repo.recordCall(tx, { operation, ...outcome, at: this.deps.now() }),
      );
    } catch (error) {
      this.deps.logger.warn(
        { event: 'payments.call_record_failed', err: error },
        'could not record Paystack call outcome',
      );
    }
  }

  async state(): Promise<BreakerState> {
    return this.deps.db.withPlatformTx(async (tx) =>
      parseState(await this.deps.tenancy.platformSettingIn(tx, TenancyService.PAYMENTS_BREAKER)),
    );
  }

  /** PAY-001 before anything that would start a new charge. */
  async assertAvailable() {
    if (!(await this.deps.tenancy.paymentsAvailable()))
      throw new AppError('PAY-001', {
        message: 'payments are unavailable; pay at the till',
      });
  }

  /** payments.availability: every 30 s in the worker. Returns the state after the tick. */
  async tick(): Promise<BreakerState | undefined> {
    const now = this.deps.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      if (!(await repo.tryBreakerLock(tx))) return undefined;
      await repo.purgeCalls(tx, new Date(now.getTime() - KEEP_CALLS_MS));
      const before = parseState(
        await this.deps.tenancy.platformSettingIn(tx, TenancyService.PAYMENTS_BREAKER, true),
      );
      let next = before;

      if (!before.open) {
        // Calls from before the last close do not count again.
        const since = new Date(
          Math.max(now.getTime() - WINDOW_MS, before.closedAt ? Date.parse(before.closedAt) : 0),
        );
        const calls = await repo.callsSince(tx, since);
        const recent = await repo.lastCalls(tx, since, TIMEOUT_RUN);
        const failing = calls.total >= MIN_CALLS && calls.failed * 2 > calls.total;
        const timingOut = recent.length === TIMEOUT_RUN && recent.every((c) => c.timeout);
        if (failing || timingOut)
          next = {
            ...before,
            open: true,
            openedAt: now.toISOString(),
            nextProbeAt: new Date(now.getTime() + PROBE_EVERY_MS).toISOString(),
            reason: timingOut
              ? `${String(TIMEOUT_RUN)} Paystack timeouts in a row`
              : `${String(calls.failed)} of ${String(calls.total)} Paystack calls failed in 2 minutes`,
          };
      } else if (before.nextProbeAt === null || Date.parse(before.nextProbeAt) <= now.getTime()) {
        // Half-open: one harmless call. "Reference not found" means Paystack is answering.
        const healthy = await this.probe();
        next = healthy
          ? { ...before, open: false, closedAt: now.toISOString(), nextProbeAt: null, reason: null }
          : { ...before, nextProbeAt: new Date(now.getTime() + PROBE_EVERY_MS).toISOString() };
      }

      next = { ...next, available: availableIn(next) };
      if (JSON.stringify(next) !== JSON.stringify(before))
        await this.deps.tenancy.savePlatformSettingIn(
          tx,
          TenancyService.PAYMENTS_BREAKER,
          next,
          null,
        );
      if (next.open && !before.open) await this.opened(tx, next, now);
      if (!next.open && before.open) await this.closed(tx, now);
      return next;
    });
  }

  private async probe(): Promise<boolean> {
    const client = this.probeClient;
    if (!client) return true;
    try {
      await client.verify(`SKIPA-PROBE-${String(this.deps.now().getTime())}`);
      await this.record('probe', { ok: true, timeout: false });
      return true;
    } catch (error) {
      const outcome = classify(error);
      await this.record('probe', outcome);
      return outcome.ok;
    }
  }

  private async opened(tx: Tx, state: BreakerState, now: Date) {
    this.deps.logger.error(
      { event: 'payments.unavailable', code: 'PAY-001', reason: state.reason, mode: state.mode },
      'Paystack breaker opened: shoppers pay at the till',
    );
    await this.deps.notifications.raiseAlertIn(
      tx,
      {
        scope: 'platform',
        organisationId: null,
        branchId: null,
        severity: 'critical',
        code: 'PAY-001',
        title: 'Payments unavailable: shoppers sent to the tills',
        body: state.reason ?? 'Paystack is not answering',
        linkPath: '/errors/PAY-001',
        dedupeKey: ALERT_KEY,
      },
      now,
    );
  }

  private async closed(tx: Tx, now: Date) {
    this.deps.logger.info({ event: 'payments.available' }, 'Paystack breaker closed');
    await this.deps.notifications.resolveAlertIn(tx, ALERT_KEY, now);
  }

  /**
   * Super admin override (AD §6.6). The HTTP route arrives with the admin APIs (M6); the change is
   * logged here and audited there.
   */
  async force(mode: BreakerMode, actorUserId: string | null) {
    const now = this.deps.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const before = parseState(
        await this.deps.tenancy.platformSettingIn(tx, TenancyService.PAYMENTS_BREAKER, true),
      );
      // Back to automatic starts from a clean, closed breaker.
      const next: BreakerState =
        mode === 'auto'
          ? { ...CLOSED, closedAt: now.toISOString() }
          : { ...before, mode, available: availableIn({ mode, open: before.open }) };
      await this.deps.tenancy.savePlatformSettingIn(
        tx,
        TenancyService.PAYMENTS_BREAKER,
        next,
        actorUserId,
      );
      this.deps.logger.warn(
        { event: 'payments.availability_forced', mode, actorUserId },
        'payments availability changed by a super admin',
      );
      if (!next.available && before.available)
        await this.opened(tx, { ...next, reason: 'forced' }, now);
      if (next.available && !before.available) await this.closed(tx, now);
      return next;
    });
  }
}

/** Paystack unreachable, slow or failing (5xx, 429, network) counts; a 4xx answer does not. */
export function classify(error: unknown): { ok: boolean; timeout: boolean } {
  if (error instanceof ProviderError)
    return { ok: !error.retryable, timeout: error.message.endsWith('timeout') };
  return { ok: false, timeout: false };
}

/** Wraps the Paystack client and records every call's outcome for the breaker. */
export class MonitoredPaystack implements PaystackApi {
  private readonly inner: PaystackApi;
  private readonly availability: PaymentsAvailability;

  constructor(inner: PaystackApi, availability: PaymentsAvailability) {
    this.inner = inner;
    this.availability = availability;
    availability.probeClient = inner;
  }

  get publicKey() {
    return this.inner.publicKey;
  }

  get webhookSecret() {
    return this.inner.webhookSecret;
  }

  async initialize(request: InitializeRequest): Promise<InitializeResult> {
    return this.watch('initialize', () => this.inner.initialize(request));
  }

  async verify(reference: string): Promise<VerifiedTransaction | undefined> {
    return this.watch('verify', () => this.inner.verify(reference));
  }

  // Settlement and dispute calls are not part of the payments breaker (they never block a shopper).
  createSubaccount(request: Parameters<PaystackApi['createSubaccount']>[0]) {
    return this.inner.createSubaccount(request);
  }

  listBanks() {
    return this.inner.listBanks();
  }

  listSettlements(request: Parameters<PaystackApi['listSettlements']>[0]) {
    return this.inner.listSettlements(request);
  }

  settlementTransactions(settlementId: number, page: number) {
    return this.inner.settlementTransactions(settlementId, page);
  }

  fetchDispute(id: number) {
    return this.inner.fetchDispute(id);
  }

  disputeUploadUrl(id: number, filename: string) {
    return this.inner.disputeUploadUrl(id, filename);
  }

  uploadDisputeFile(signedUrl: string, body: Buffer, contentType: string) {
    return this.inner.uploadDisputeFile(signedUrl, body, contentType);
  }

  addDisputeEvidence(id: number, evidence: DisputeEvidence) {
    return this.inner.addDisputeEvidence(id, evidence);
  }

  resolveDispute(id: number, request: Parameters<PaystackApi['resolveDispute']>[1]) {
    return this.inner.resolveDispute(id, request);
  }

  private async watch<T>(operation: 'initialize' | 'verify', call: () => Promise<T>): Promise<T> {
    try {
      const result = await call();
      await this.availability.record(operation, { ok: true, timeout: false });
      return result;
    } catch (error) {
      await this.availability.record(operation, classify(error));
      throw error;
    }
  }
}
