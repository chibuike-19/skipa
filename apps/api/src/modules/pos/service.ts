// POS connector framework (PRD 12, PO-01–05, PO-09, PO-10; AD §6.7). This module runs
// connectors and records each sync; the catalogue module decides what the products mean. API-mode
// stores are pulled every 5 minutes; file-mode stores upload a product file. Sales, refunds and
// chargebacks queued in pos_postings are sent to API-mode POSes by `pos.post` with backoff, a
// per-organisation circuit breaker and alerts (PO-05); file-mode postings go into the sales file
// generated at 23:30 WAT with the Skipa till's shift-close (PO-03, PO-06), which the store
// downloads, imports and confirms.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import {
  afterPostingFailure,
  isPosRowError,
  POSTING_ALERT_AFTER,
  POSTING_BREAKER_FAILURES,
  POSTING_BREAKER_PAUSE_MS,
  shiftCloseReport,
  type PosPostResult,
  type PosProduct,
  type PosRefund,
  type PosRowError,
  type PosSale,
  type PosSaleLine,
} from '@skipa/domain/pos';
import { parseWatDate, watDate, watDayRange, type WatDate } from '@skipa/domain/time';

import {
  PosConnectorError,
  PosFileHeaderError,
  type ConnectorCtx,
  type PosConnector,
  type PosFile,
} from '../../integrations/pos/connector.ts';
import type { ConnectorRegistry } from '../../integrations/pos/registry.ts';
import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import { maskEmail, type PiiCrypto } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { uuidv7 } from '../../platform/ids.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Enqueuer } from '../../platform/queue.ts';
import type { CatalogueService } from '../catalogue/service.ts';
import type { SyncError, SyncInput } from '../catalogue/sync.ts';
import type { IdentityService } from '../identity/service.ts';
import type { NotificationsService } from '../notifications/service.ts';
import * as repo from './repo.ts';

export const MAX_PRODUCT_FILE_BYTES = 5 * 1024 * 1024;
/** A POS that sends more than this in one pull is misbehaving; the pull fails rather than OOM. */
const MAX_PULL_ITEMS = 200_000;
const DAY_MS = 86_400_000;
/** While one worker calls the POS, no other picks the posting up (AD §6.10: 30 s job expiry). */
const POSTING_LEASE_MS = 60_000;
/** Postings sent per dispatch run (every minute). */
const DISPATCH_LIMIT = 500;

export interface PosDeps {
  db: Database;
  queue: Enqueuer;
  crypto: PiiCrypto;
  logger: Logger;
  catalogue: CatalogueService;
  notifications: NotificationsService;
  identity: IdentityService;
  connectors: ConnectorRegistry;
  filesDir: string;
  storeAppUrl: string;
  now?: () => Date;
}

export interface ActorContext {
  actor: StaffIdentity;
  ip: string;
}

type Connection = NonNullable<Awaited<ReturnType<typeof repo.connection>>>;

function invalid(field: string, reason: string, message: string, extra: object = {}) {
  return new AppError('SYS-400', { message, details: { field, reason, ...extra } });
}

/** Whether the connector says it takes this kind of posting over its API. */
function canPost(connector: PosConnector | undefined, kind: string): boolean {
  if (!connector) return false;
  return kind === 'sale' ? connector.capabilities.postSale : connector.capabilities.postRefund;
}

/** At most 20 problems in the stored detail; people fix the file and upload it again. */
function summarise(applied: number, errors: readonly SyncError[]): string | null {
  if (errors.length === 0) return null;
  const shown = errors
    .slice(0, 20)
    .map((e) =>
      e.row === null ? `${e.posProductId ?? '?'}: ${e.error}` : `line ${String(e.row)}: ${e.error}`,
    );
  return `${String(applied)} applied, ${String(errors.length)} rejected. ${shown.join('; ')}`;
}

export class PosService {
  private readonly deps: PosDeps;
  private readonly now: () => Date;

  constructor(deps: PosDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
  }

  /**
   * Queue the sale for the store's POS (PO-03) in the transaction that marks the order Paid. The
   * postings worker sends it (M5); the key `sale:<orderId>` is also the POS idempotency key.
   */
  async queueSaleIn(
    tx: Tx,
    sale: Omit<PosSale, 'idempotencyKey' | 'tillId' | 'lines'> & {
      orderId: string;
      organisationId: string;
      branchId: string;
      lines: (Omit<PosSaleLine, 'posProductId'> & { productId: string })[];
    },
  ) {
    const posIds = await this.deps.catalogue.posProductIdsIn(
      tx,
      sale.lines.map((l) => l.productId),
    );
    const idempotencyKey = `sale:${sale.orderId}`;
    const payload: PosSale = {
      idempotencyKey,
      receiptNumber: sale.receiptNumber,
      branchCode: sale.branchCode,
      tillId: (await repo.skipaTill(tx, sale.organisationId)) ?? 'SKIPA',
      paidAt: sale.paidAt,
      lines: sale.lines.map(({ productId, ...line }) => ({
        ...line,
        posProductId: posIds.get(productId) ?? productId,
      })),
      totalKobo: sale.totalKobo,
      tenders: sale.tenders,
    };
    const postingId = await repo.insertPosting(tx, {
      organisationId: sale.organisationId,
      branchId: sale.branchId,
      kind: 'sale',
      sourceId: sale.orderId,
      idempotencyKey,
      payload,
      now: this.now(),
    });
    if (postingId !== null) await this.queuePostIn(tx, postingId);
  }

  /**
   * Queue a recorded refund (PO-04, PY-10) or a lost chargeback (PY-09) for the store's POS, in the
   * transaction that records it: the whole order's lines, as sold. Keys `refund:<refundId>` and
   * `chargeback:<disputeId>`.
   */
  async queueRefundIn(
    tx: Tx,
    refund: Omit<PosRefund, 'idempotencyKey' | 'tillId' | 'lines'> & {
      /** The refund's id, or the dispute's for a chargeback. */
      sourceId: string;
      organisationId: string;
      branchId: string;
      lines: (Omit<PosSaleLine, 'posProductId'> & { productId: string })[];
    },
  ) {
    const posIds = await this.deps.catalogue.posProductIdsIn(
      tx,
      refund.lines.map((l) => l.productId),
    );
    const idempotencyKey = `${refund.reason}:${refund.sourceId}`;
    const payload: PosRefund = {
      idempotencyKey,
      originalReceiptNumber: refund.originalReceiptNumber,
      branchCode: refund.branchCode,
      tillId: (await repo.skipaTill(tx, refund.organisationId)) ?? 'SKIPA',
      refundedAt: refund.refundedAt,
      reason: refund.reason,
      lines: refund.lines.map(({ productId, ...line }) => ({
        ...line,
        posProductId: posIds.get(productId) ?? productId,
      })),
      totalKobo: refund.totalKobo,
      method: refund.method,
    };
    const postingId = await repo.insertPosting(tx, {
      organisationId: refund.organisationId,
      branchId: refund.branchId,
      kind: refund.reason,
      sourceId: refund.sourceId,
      idempotencyKey,
      payload,
      now: this.now(),
    });
    if (postingId !== null) await this.queuePostIn(tx, postingId);
  }

  /**
   * Retry one posting now (PO-05), for the Retry button on a reconciliation item. `posted` when it
   * is already in the POS, `missing` when nothing was ever queued.
   */
  async retryPostingIn(tx: Tx, idempotencyKey: string): Promise<'queued' | 'posted' | 'missing'> {
    const row = await repo.resetPosting(tx, idempotencyKey, this.now());
    if (!row) return 'missing';
    if (row.status === 'posted' || row.status === 'confirmed') return 'posted';
    await this.queuePostIn(tx, row.id);
    return 'queued';
  }

  /**
   * "A sale did not reach your POS" (pos-dead) stays until every given-up posting is handled:
   * posted after a retry, or its reconciliation item resolved. Called after each of those.
   */
  async closeDeadAlertIfHandledIn(tx: Tx, organisationId: string, now = this.now()) {
    if ((await repo.unhandledDeadPostings(tx, organisationId)) > 0) return;
    await this.deps.notifications.resolveAlertIn(tx, `pos-dead:${organisationId}`, now);
    await this.deps.notifications.resolveAlertIn(tx, `pos-dead:platform:${organisationId}`, now);
  }

  /** Send it straight away (it posts within seconds of Paid); the minute dispatch is the net. */
  private async queuePostIn(tx: Tx, postingId: string) {
    await this.deps.queue.enqueue(
      tx,
      'pos.post',
      { postingId },
      { singletonKey: postingId, singletonSeconds: 60 },
    );
  }

  // ---- postings worker (PO-03–05) ---------------------------------------------------------------

  /** pos.post without a posting (every minute): one job per due posting the POS can take. */
  async dispatchPostings() {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      let queued = 0;
      for (const due of await repo.duePostings(tx, now, DISPATCH_LIMIT)) {
        const connector = this.deps.connectors(due.connectorKey);
        if (!canPost(connector, due.kind)) continue;
        await this.queuePostIn(tx, due.id);
        queued += 1;
      }
      return queued;
    });
  }

  /**
   * pos.post for one posting: claim it, call the POS outside any transaction, record the result.
   * The POS is told the posting's idempotency key and receipt number, so a repeat after a lost
   * answer is entered once (AD §6.7). Returns what happened, for logs and tests.
   */
  async post(postingId: string): Promise<'posted' | 'failed' | 'dead' | 'skipped'> {
    const now = this.now();
    const claimed = await this.deps.db.withPlatformTx(async (tx) => {
      const row = await repo.posting(tx, postingId);
      if (!row) return null;
      const conn = await repo.connection(tx, row.organisationId);
      if (!conn || conn.mode !== 'api' || conn.status === 'disabled') return null;
      if (conn.postingsPausedUntil !== null && conn.postingsPausedUntil > now) return null;
      const connector = this.connector(conn);
      if (!connector || !canPost(connector, row.kind)) return null;
      const posting = await repo.claimPosting(
        tx,
        postingId,
        now,
        new Date(now.getTime() + POSTING_LEASE_MS),
      );
      return posting ? { posting, connector, ctx: this.ctx(conn) } : null;
    });
    if (!claimed) return 'skipped';
    const { posting, connector, ctx } = claimed;
    const started = Date.now();
    let result: PosPostResult;
    try {
      const sent =
        posting.kind === 'sale'
          ? connector.postSale?.(ctx, posting.payload as PosSale)
          : connector.postRefund?.(ctx, posting.payload as PosRefund);
      if (!sent) throw new Error('connector cannot post this kind');
      result = await sent;
    } catch (error) {
      result = {
        ok: false,
        retryable: error instanceof PosConnectorError ? error.retryable : true,
        code: error instanceof PosConnectorError ? error.code : 'connector_error',
        detail: error instanceof Error ? error.message : 'connector failed',
      };
    }
    this.deps.logger.info(
      {
        event: 'pos.posting_attempt',
        posting_id: posting.id,
        organisation_id: posting.organisationId,
        kind: posting.kind,
        connector: connector.key,
        ok: result.ok,
        ...(!result.ok && { pos_code: result.code, retryable: result.retryable }),
        duration_ms: Date.now() - started,
      },
      'POS posting attempt',
    );
    return this.deps.db.withPlatformTx((tx) => this.recordAttemptIn(tx, posting, result));
  }

  private async recordAttemptIn(tx: Tx, posting: repo.PostingRow, result: PosPostResult) {
    const now = this.now();
    const org = posting.organisationId;
    if (result.ok) {
      await repo.postingSucceeded(tx, posting.id, result.posReference, now);
      await repo.recordPostingResult(tx, org, { ok: true });
      const backlog = await repo.postingBacklog(tx, org, POSTING_ALERT_AFTER);
      if (backlog.stuck === 0) {
        await this.deps.notifications.resolveAlertIn(tx, `pos-failing:${org}`, now);
        await this.deps.notifications.resolveAlertIn(tx, `pos-failing:platform:${org}`, now);
      }
      await this.closeDeadAlertIfHandledIn(tx, org, now);
      return 'posted' as const;
    }

    const after = afterPostingFailure({
      failures: posting.attempts + 1,
      retryable: result.retryable,
      createdAt: posting.createdAt,
      now,
    });
    // PO-05: a rejection stops at once as POS-010/011; giving up after 24 h is POS-012.
    const rejectedCode = posting.kind === 'sale' ? 'POS-010' : 'POS-011';
    const code = after.status === 'dead' && result.retryable ? 'POS-012' : rejectedCode;
    const detail = `${result.code}: ${result.detail}`.slice(0, 1_000);
    const failures = await repo.postingFailed(tx, posting.id, {
      status: after.status,
      code,
      detail,
      nextAttemptAt: after.nextAttemptAt,
      now,
    });
    let paused: Date | null = null;
    if (result.retryable) {
      paused = await repo.recordPostingResult(tx, org, {
        ok: false,
        threshold: POSTING_BREAKER_FAILURES,
        pauseUntil: new Date(now.getTime() + POSTING_BREAKER_PAUSE_MS),
      });
      if (paused)
        this.deps.logger.warn(
          { event: 'pos.postings_paused', organisation_id: org, until: paused.toISOString() },
          'POS postings paused after repeated failures',
        );
    }
    const log =
      after.status === 'dead' ? 'error' : failures >= POSTING_ALERT_AFTER ? 'warn' : 'info';
    this.deps.logger[log](
      {
        event: after.status === 'dead' ? 'pos.posting_dead' : 'pos.posting_failed',
        code,
        posting_id: posting.id,
        organisation_id: org,
        kind: posting.kind,
        attempts: failures,
        retryable: result.retryable,
        next_attempt_at: after.nextAttemptAt?.toISOString() ?? null,
      },
      after.status === 'dead' ? 'POS posting gave up' : 'POS posting failed',
    );
    // The breaker opening is also "5 failures" (PO-05): with postings paused, no single posting
    // would reach 5 failures until long into an outage.
    if (after.alert || paused)
      await this.alertIn(tx, posting, { code, dead: after.status === 'dead', detail });
    return after.status;
  }

  /**
   * PO-05: after 5 failures (one posting's, or 5 in a row that pause the organisation's postings),
   * or when a posting is given up, head office sees a dashboard alert and
   * an email, and the super admin a platform alert (Telegram from M6). One open alert per
   * organisation: a POS outage is one problem, not one per sale.
   */
  private async alertIn(
    tx: Tx,
    posting: repo.PostingRow,
    failure: { code: string; dead: boolean; detail: string },
  ) {
    const now = this.now();
    const org = posting.organisationId;
    const payload = posting.payload as Partial<PosSale & PosRefund>;
    const receipt =
      payload.receiptNumber ?? payload.originalReceiptNumber ?? posting.idempotencyKey;
    const what = posting.kind;
    const key = failure.dead ? `pos-dead:${org}` : `pos-failing:${org}`;
    const title = failure.dead
      ? `A ${what} did not reach your POS`
      : 'Skipa sales are not reaching your POS';
    const body = failure.dead
      ? `Receipt ${receipt}: Skipa has stopped trying (${failure.detail}). It shows in reconciliation as POS missing; enter it at the till or retry it there.`
      : `Receipt ${receipt} and others could not be posted (${failure.detail}). Skipa keeps trying every few minutes for 24 hours.`;
    const raised = await this.deps.notifications.raiseNewAlertIn(
      tx,
      {
        scope: 'organisation',
        organisationId: org,
        branchId: posting.branchId,
        severity: 'high',
        code: failure.code,
        title,
        body,
        linkPath: '/reconciliation',
        dedupeKey: key,
      },
      now,
    );
    await this.deps.notifications.raiseAlertIn(
      tx,
      {
        scope: 'platform',
        organisationId: org,
        branchId: posting.branchId,
        severity: 'high',
        code: failure.code,
        title,
        body,
        linkPath: `/organisations/${org}`,
        dedupeKey: failure.dead ? `pos-dead:platform:${org}` : `pos-failing:platform:${org}`,
      },
      now,
    );
    if (!raised) return;
    const link = `${this.deps.storeAppUrl.replace(/\/$/, '')}/reconciliation`;
    for (const admin of await this.deps.identity.headOfficeAdminsIn(tx, org))
      await this.deps.notifications.sendAlertEmail(tx, {
        to: admin.email,
        destinationMasked: maskEmail(admin.email),
        templateKey: 'pos_posting_failing',
        priority: 'normal',
        params: { name: admin.name, title, detail: body, link },
        recipient: { type: 'user', id: admin.id },
        organisationId: org,
        related: { type: 'pos_posting', id: posting.id },
      });
  }

  private connector(conn: Connection): PosConnector | undefined {
    const key = conn.connectorKey ?? conn.orgConnector;
    return key === null ? undefined : this.deps.connectors(key);
  }

  private ctx(conn: Connection): ConnectorCtx {
    let config: Record<string, unknown> = {};
    if (conn.configEnc !== null) {
      const parsed: unknown = JSON.parse(
        this.deps.crypto.decrypt(conn.configEnc, `pos_connection:${conn.organisationId}`),
      );
      if (parsed !== null && typeof parsed === 'object') config = parsed as Record<string, unknown>;
    }
    return { organisationId: conn.organisationId, config, now: this.now() };
  }

  // ---- API mode: scheduled pulls (PO-02: a price change shows within 5 minutes) ----------------

  /** pos.pull_catalogue without an organisation: one pull job per API-mode organisation. */
  async schedulePulls() {
    await this.deps.db.withPlatformTx(async (tx) => {
      for (const organisationId of await repo.pullableOrganisations(tx)) {
        await this.deps.queue.enqueue(
          tx,
          'pos.pull_catalogue',
          { organisationId },
          // One pull per organisation at a time; a slow POS never stacks pulls.
          { singletonKey: organisationId, singletonSeconds: 240 },
        );
      }
    });
  }

  /**
   * Pull the catalogue and apply it. The POS is read outside any transaction; a failure is
   * recorded (POS-002) and the next scheduled pull tries again, so the job itself does not retry.
   */
  async pullCatalogue(organisationId: string) {
    const conn = await this.deps.db.withPlatformTx((tx) => repo.connection(tx, organisationId));
    if (conn?.mode !== 'api' || conn.status === 'disabled') return { skipped: true as const };
    const connector = this.connector(conn);
    const runId = uuidv7(this.now().getTime());
    const startedAt = this.now();
    const items: SyncInput[] = [];
    let failure: PosConnectorError | null = null;
    try {
      if (!connector?.pullCatalogue)
        throw new PosConnectorError(
          'POS-002',
          `connector ${conn.connectorKey ?? '?'} cannot pull`,
          {
            retryable: false,
          },
        );
      for await (const product of connector.pullCatalogue(this.ctx(conn), conn.lastSuccessAt)) {
        if (items.length >= MAX_PULL_ITEMS)
          throw new PosConnectorError('POS-002', `more than ${String(MAX_PULL_ITEMS)} products`, {
            retryable: false,
          });
        items.push({ row: null, product });
      }
    } catch (error) {
      failure =
        error instanceof PosConnectorError
          ? error
          : new PosConnectorError(
              'POS-002',
              error instanceof Error ? error.message : 'pull failed',
              {
                retryable: true,
                cause: error,
              },
            );
    }

    return this.deps.db.withPlatformTx(async (tx) => {
      await repo.insertSyncRun(tx, {
        id: runId,
        organisationId,
        branchId: null,
        kind: 'catalogue_pull',
        startedAt,
      });
      if (failure) {
        await repo.finishSyncRun(tx, runId, {
          status: 'failed',
          productsSeen: 0,
          productsChanged: 0,
          errorCode: failure.code,
          errorDetail: failure.message.slice(0, 1_000),
          finishedAt: this.now(),
        });
        await repo.recordConnectionResult(tx, organisationId, false, this.now());
        this.deps.logger.warn(
          {
            event: 'pos.pull_failed',
            code: failure.code,
            organisation_id: organisationId,
            sync_run_id: runId,
            retryable: failure.retryable,
            err: failure,
          },
          'POS catalogue pull failed',
        );
        return { skipped: false as const, ok: false as const, syncRunId: runId };
      }
      const result = await this.deps.catalogue.applyPosProducts(tx, {
        organisationId,
        items,
        source: 'pos_api',
        syncRunId: runId,
        strictBarcode: false,
      });
      await repo.finishSyncRun(tx, runId, {
        status: 'succeeded',
        productsSeen: result.seen,
        productsChanged: result.changed,
        errorCode: result.errors.length > 0 ? 'POS-004' : null,
        errorDetail: summarise(result.seen - result.errors.length, result.errors),
        finishedAt: this.now(),
      });
      await repo.recordConnectionResult(tx, organisationId, true, this.now());
      this.deps.logger.info(
        {
          event: 'pos.pull_succeeded',
          organisation_id: organisationId,
          sync_run_id: runId,
          seen: result.seen,
          changed: result.changed,
          rejected: result.errors.length,
        },
        'POS catalogue pulled',
      );
      return { skipped: false as const, ok: true as const, syncRunId: runId, ...result };
    });
  }

  // ---- API mode: pushes (PO-02, AD §6.7) -------------------------------------------------------

  /**
   * POST /v1/webhooks/pos/{connectorKey}/{organisationId}. The connector checks the signature on
   * the raw bytes with the organisation's own secret; anything we cannot verify (no such connection,
   * connection switched off, wrong connector, bad signature) is the same POS-003, so the endpoint
   * never tells a caller which organisations use which POS. A verified push is applied at once,
   * like a pull that only names the products that changed: products it leaves out are untouched.
   */
  async receivePush(
    connectorKey: string,
    organisationId: string,
    headers: Record<string, string>,
    body: Buffer,
  ): Promise<{ syncRunId: string; seen: number; changed: number; rejected: number }> {
    const connector = this.deps.connectors(connectorKey);
    if (!connector?.verifyPush || !connector.capabilities.pushWebhook)
      throw new AppError('SYS-404', { message: `no POS connector ${connectorKey} takes pushes` });
    const conn = await this.deps.db.withPlatformTx((tx) => repo.connection(tx, organisationId));
    const reject = (detail: string): never => {
      this.deps.logger.warn(
        {
          event: 'webhook.rejected',
          source: `pos:${connectorKey}`,
          code: 'POS-003',
          organisation_id: conn ? organisationId : undefined,
          reason: detail,
        },
        'POS push rejected',
      );
      throw new AppError('POS-003', { message: 'invalid POS push signature' });
    };
    if (
      conn?.connectorKey !== connectorKey ||
      conn.mode !== 'api' ||
      conn.status === 'disabled' ||
      !['onboarding', 'pilot', 'live'].includes(conn.orgStatus)
    )
      return reject('no live API connection for this connector');

    let products: PosProduct[];
    try {
      products = connector.verifyPush(this.ctx(conn), headers, body);
    } catch (error) {
      if (error instanceof PosConnectorError && error.code === 'POS-003')
        return reject(error.message);
      throw new AppError('SYS-400', {
        message: error instanceof Error ? error.message : 'unexpected POS push body',
        details: { field: 'body', reason: 'invalid' },
      });
    }

    const runId = uuidv7(this.now().getTime());
    const startedAt = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      await repo.insertSyncRun(tx, {
        id: runId,
        organisationId,
        branchId: null,
        kind: 'catalogue_push',
        startedAt,
      });
      const result = await this.deps.catalogue.applyPosProducts(tx, {
        organisationId,
        items: products.map((product) => ({ row: null, product })),
        source: 'pos_push',
        syncRunId: runId,
        strictBarcode: false,
      });
      await repo.finishSyncRun(tx, runId, {
        status: 'succeeded',
        productsSeen: result.seen,
        productsChanged: result.changed,
        errorCode: result.errors.length > 0 ? 'POS-004' : null,
        errorDetail: summarise(result.seen - result.errors.length, result.errors),
        finishedAt: this.now(),
      });
      // Not recordConnectionResult: last_success_at is the next pull's `since`, and a push of a
      // few products says nothing about the ones it left out.
      await repo.recordPush(tx, organisationId, this.now());
      this.deps.logger.info(
        {
          event: 'pos.push_applied',
          organisation_id: organisationId,
          sync_run_id: runId,
          seen: result.seen,
          changed: result.changed,
          rejected: result.errors.length,
        },
        'POS push applied',
      );
      return {
        syncRunId: runId,
        seen: result.seen,
        changed: result.changed,
        rejected: result.errors.length,
      };
    });
  }

  // ---- file mode: product files (12.1, PO-02) ----------------------------------------------------

  private requireStoreManagement(actor: StaffIdentity): string {
    if (actor.organisationId === null)
      throw new AppError('AUTH-005', { message: 'store routes need an organisation' });
    if (actor.role !== 'store_manager' && actor.role !== 'head_office_admin')
      throw new AppError('AUTH-005', { message: 'store managers and head office only' });
    return actor.organisationId;
  }

  private async parseFile(connector: PosConnector, conn: Connection, data: Buffer) {
    if (!connector.parseProductFile) throw new Error('connector cannot read product files');
    const rows: (PosProduct | PosRowError)[] = [];
    for await (const row of connector.parseProductFile(this.ctx(conn), data)) rows.push(row);
    return rows;
  }

  async uploadProductFile(context: ActorContext, file: { data: Buffer; filename: string | null }) {
    const { actor } = context;
    const organisationId = this.requireStoreManagement(actor);
    if (file.data.length === 0) throw invalid('file', 'empty', 'the file is empty');
    if (file.data.length > MAX_PRODUCT_FILE_BYTES)
      throw invalid('file', 'too_large', 'the file is larger than 5 MB');
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      const conn = await repo.connection(tx, organisationId);
      const connector = conn ? this.connector(conn) : undefined;
      if (!conn || conn.mode !== 'file' || !connector?.parseProductFile)
        throw invalid(
          'file',
          'not_file_mode',
          "this store's POS sends prices directly; no file is needed",
        );

      let rows;
      try {
        rows = await this.parseFile(connector, conn, file.data);
      } catch (error) {
        if (error instanceof PosFileHeaderError) throw invalid('file', 'bad_header', error.message);
        throw error;
      }
      if (rows.length === 0) throw invalid('file', 'empty', 'the file has no product rows');

      // A manager may only send prices for their own branches.
      const branches = await this.deps.catalogue.branchCodes(tx, organisationId);
      const codes = new Set(rows.flatMap((r) => (isPosRowError(r) ? [] : [r.branchCode])));
      const unknown = [...codes].filter((c) => !branches.some((b) => b.code === c));
      if (unknown.length > 0)
        throw invalid('file', 'unknown_branch', `no branch with code ${unknown.join(', ')}`, {
          branchCodes: unknown,
        });
      if (actor.role !== 'head_office_admin') {
        const notMine = branches
          .filter((b) => codes.has(b.code) && !actor.branchIds.includes(b.id))
          .map((b) => b.code);
        if (notMine.length > 0)
          throw invalid('file', 'branch_not_assigned', `not your branch: ${notMine.join(', ')}`, {
            branchCodes: notMine,
          });
      }
      const fileBranch =
        codes.size === 1 ? (branches.find((b) => codes.has(b.code))?.id ?? null) : null;

      // The same file twice is one import.
      const sha256 = createHash('sha256').update(file.data).digest();
      const existing = await repo.fileBySha(tx, organisationId, sha256);
      if (existing) return this.fileOut(existing);
      const id = uuidv7(this.now().getTime());
      const storageKey = join('pos-files', organisationId, `${id}.csv`);
      const path = join(this.deps.filesDir, storageKey);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.data, { mode: 0o640 });
      const row = await repo.insertProductFile(tx, {
        id,
        organisationId,
        branchId: fileBranch,
        storageKey,
        sha256,
        rowCount: rows.length,
        createdBy: actor.id,
      });
      await this.deps.queue.enqueue(tx, 'pos.import_file', { posFileId: id });
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        organisationId,
        branchId: fileBranch,
        action: 'pos.product_file_upload',
        targetType: 'pos_file',
        targetId: id,
        before: null,
        after: { rowCount: rows.length, branchCodes: [...codes].sort() },
        reason: null,
        requestId: currentRequestId() ?? null,
        ipHash: this.deps.crypto.lookupKey('ip', context.ip),
      });
      return this.fileOut(row);
    });
  }

  /** pos.import_file: weights files belong to the catalogue; product files are applied here. */
  async processFile(posFileId: string) {
    const kind = await this.deps.db.withPlatformTx(
      async (tx) => (await repo.lockFile(tx, posFileId))?.kind,
    );
    if (kind === undefined) return;
    if (kind !== 'products') {
      await this.deps.catalogue.processPosFile(posFileId);
      return;
    }
    await this.deps.db.withPlatformTx(async (tx) => {
      const file = await repo.lockFile(tx, posFileId);
      if (!file || file.status !== 'received') return;
      const conn = await repo.connection(tx, file.organisationId);
      const connector = conn ? this.connector(conn) : undefined;
      const runId = uuidv7(this.now().getTime());
      const startedAt = this.now();
      await repo.insertSyncRun(tx, {
        id: runId,
        organisationId: file.organisationId,
        branchId: file.branchId,
        kind: 'file_import',
        startedAt,
      });
      if (!conn || !connector?.parseProductFile) {
        const detail = 'the organisation has no file-mode POS connector';
        await repo.finishFile(tx, file.id, 'rejected', detail);
        await repo.finishSyncRun(tx, runId, {
          status: 'failed',
          productsSeen: 0,
          productsChanged: 0,
          errorCode: 'POS-004',
          errorDetail: detail,
          finishedAt: this.now(),
        });
        return;
      }
      const data = await readFile(join(this.deps.filesDir, file.storageKey));
      const parsed = await this.parseFile(connector, conn, data);
      const rowErrors: SyncError[] = [];
      const items: SyncInput[] = [];
      for (const [i, r] of parsed.entries()) {
        if (isPosRowError(r)) rowErrors.push({ row: r.row, posProductId: null, error: r.error });
        // Rows are in file order; the header is line 1.
        else items.push({ row: i + 2, product: r });
      }
      const result = await this.deps.catalogue.applyPosProducts(tx, {
        organisationId: file.organisationId,
        items,
        source: 'pos_file',
        syncRunId: runId,
        strictBarcode: true,
      });
      const errors = [...rowErrors, ...result.errors].sort((a, b) => (a.row ?? 0) - (b.row ?? 0));
      const applied = items.length - result.errors.length;
      const detail = summarise(applied, errors);
      await repo.finishFile(tx, file.id, applied === 0 ? 'rejected' : 'processed', detail);
      await repo.finishSyncRun(tx, runId, {
        status: applied === 0 ? 'failed' : 'succeeded',
        productsSeen: parsed.length,
        productsChanged: result.changed,
        errorCode: errors.length > 0 ? 'POS-004' : null,
        errorDetail: detail,
        finishedAt: this.now(),
      });
      if (applied > 0) await repo.recordConnectionResult(tx, file.organisationId, true, this.now());
      this.deps.logger.info(
        {
          event: 'pos.product_file_imported',
          ...(applied === 0 && { code: 'POS-004' }),
          pos_file_id: file.id,
          sync_run_id: runId,
          applied,
          changed: result.changed,
          rejected: errors.length,
        },
        'product file processed',
      );
    });
  }

  fileOut(row: repo.PosFileRow) {
    return {
      id: row.id,
      kind: row.kind as 'products' | 'sales_refunds' | 'shift_close' | 'weights',
      direction: row.direction as 'inbound' | 'outbound',
      businessDate: row.businessDate,
      status: row.status,
      rowCount: row.rowCount,
      createdAt: row.createdAt.toISOString(),
      // Relative to the API; the session cookie or bearer token authorises it.
      downloadUrl: `/v1/store/pos/files/${row.id}/download`,
    };
  }

  // ---- daily files (PO-03 file mode, PO-06 shift-close) -------------------------------------------

  /** pos.build_daily_files at 23:30 WAT: one job per organisation, for today's WAT date. */
  async scheduleDailyFiles() {
    const date = watDate(this.now());
    await this.deps.db.withPlatformTx(async (tx) => {
      for (const conn of await repo.activeConnections(tx))
        await this.deps.queue.enqueue(
          tx,
          'pos.build_daily_files',
          { organisationId: conn.organisationId, date },
          { singletonKey: `${conn.organisationId}:${date}`, singletonSeconds: 3_600 },
        );
    });
  }

  /**
   * One organisation's files for a WAT date, per branch: the sales/refunds file with every posting
   * the POS API does not take (all of them in file mode), and the Skipa till's shift-close. Safe to
   * run again: exported postings are not exported twice and one shift-close is kept per day.
   */
  async buildDailyFiles(organisationId: string, date: string) {
    const day = parseWatDate(date);
    const range = watDayRange(day, day);
    const now = this.now();
    const plan = await this.deps.db.withPlatformTx(async (tx) => {
      const conn = await repo.connection(tx, organisationId);
      if (!conn || conn.status === null || conn.status === 'disabled') return null;
      const connector = this.connector(conn);
      if (!connector) return null;
      const kinds = (['sale', 'refund', 'chargeback'] as const).filter(
        (k) => conn.mode === 'file' || !canPost(connector, k),
      );
      const active = new Set(await repo.branchesWithActivity(tx, organisationId, range));
      const branches = (await this.deps.catalogue.branchCodes(tx, organisationId)).filter((b) =>
        active.has(b.id),
      );
      const tillId = (await repo.skipaTill(tx, organisationId)) ?? 'SKIPA';
      return { connector, ctx: this.ctx(conn), kinds, branches, tillId };
    });
    if (!plan) return { files: 0 };
    const { connector, ctx, kinds, branches, tillId } = plan;
    let files = 0;
    for (const branch of branches) {
      await this.deps.db.withPlatformTx(async (tx) => {
        if (kinds.length > 0 && connector.buildSalesFile) {
          const rows = await repo.exportablePostings(tx, organisationId, branch.id, kinds, now);
          if (rows.length > 0) {
            const file = await connector.buildSalesFile(
              ctx,
              day,
              rows.map((r) => r.payload as PosSale | PosRefund),
            );
            const id = await this.storeGeneratedIn(tx, {
              organisationId,
              branchId: branch.id,
              kind: 'sales_refunds',
              date: day,
              file,
              now,
            });
            await repo.markExported(
              tx,
              rows.map((r) => r.id),
              id,
              now,
            );
            files += 1;
          }
        }
        if (
          connector.capabilities.shiftClose === 'file' &&
          connector.buildShiftClose &&
          !(await repo.generatedFileExists(tx, organisationId, branch.id, 'shift_close', day))
        ) {
          const report = await this.reportIn(tx, { ...branch, tillId }, day);
          if (report.sales.count + report.refunds.count > 0) {
            const file = await connector.buildShiftClose(ctx, day, report);
            await this.storeGeneratedIn(tx, {
              organisationId,
              branchId: branch.id,
              kind: 'shift_close',
              date: day,
              file,
              now,
            });
            files += 1;
          }
        }
      });
    }
    this.deps.logger.info(
      { event: 'pos.daily_files_built', organisation_id: organisationId, date: day, files },
      'POS daily files built',
    );
    return { files };
  }

  private async storeGeneratedIn(
    tx: Tx,
    input: {
      organisationId: string;
      branchId: string;
      kind: 'sales_refunds' | 'shift_close';
      date: WatDate;
      file: PosFile;
      now: Date;
    },
  ) {
    const id = uuidv7(input.now.getTime());
    // The connector's file name is kept as the last path part, for the download.
    const storageKey = join('pos-files', input.organisationId, id, basename(input.file.filename));
    const path = join(this.deps.filesDir, storageKey);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, input.file.body, { mode: 0o640 });
    await repo.insertGeneratedFile(tx, {
      id,
      organisationId: input.organisationId,
      branchId: input.branchId,
      kind: input.kind,
      businessDate: input.date,
      storageKey,
      sha256: createHash('sha256').update(input.file.body).digest(),
      rowCount: input.file.rowCount,
      now: input.now,
    });
    return id;
  }

  private async reportIn(
    tx: Tx,
    branch: { id: string; code: string; tillId: string },
    date: WatDate,
  ) {
    const items = await repo.dayPostings(tx, branch.id, watDayRange(date, date));
    return shiftCloseReport(
      { date, branchCode: branch.code, tillId: branch.tillId },
      items.map((i) => i.payload as PosSale | PosRefund),
    );
  }

  /** A branch the actor may see, or 404 (another organisation's) / 403 (not their branch). */
  private async branchFor(tx: Tx, actor: StaffIdentity, organisationId: string, branchId: string) {
    const branch = (await this.deps.catalogue.branchCodes(tx, organisationId)).find(
      (b) => b.id === branchId,
    );
    if (!branch) throw new AppError('SYS-404', { message: 'no such branch' });
    if (actor.role !== 'head_office_admin' && !actor.branchIds.includes(branchId))
      throw new AppError('AUTH-005', { message: 'not your branch' });
    return branch;
  }

  /** GET /v1/store/shift-close/{date}: the Skipa till's day at one branch (PO-06), live. */
  async shiftClose(actor: StaffIdentity, date: string, branchId: string | undefined) {
    const organisationId = this.requireStoreManagement(actor);
    if (branchId === undefined || branchId === '')
      throw invalid('branchId', 'required', 'choose a branch');
    const day = parseWatDate(date);
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      const branch = await this.branchFor(tx, actor, organisationId, branchId);
      const tillId = (await repo.skipaTill(tx, organisationId)) ?? 'SKIPA';
      const report = await this.reportIn(tx, { ...branch, tillId }, day);
      return {
        date: day,
        branchId: branch.id,
        sales: report.sales,
        byChannel: report.byChannel,
        refunds: report.refunds,
        itemsSold: report.itemsSold,
      };
    });
  }

  private async visibleFileIn(tx: Tx, actor: StaffIdentity, organisationId: string, id: string) {
    const file = await repo.fileIn(tx, organisationId, id);
    // Managers see files for their branches and organisation-wide ones (like the list).
    if (
      !file ||
      (actor.role !== 'head_office_admin' &&
        file.branchId !== null &&
        !actor.branchIds.includes(file.branchId))
    )
      throw new AppError('SYS-404', { message: 'no such file' });
    return file;
  }

  /** GET /v1/store/pos/files/{fileId}/download. The first download of a generated file is noted. */
  async downloadFile(actor: StaffIdentity, fileId: string) {
    const organisationId = this.requireStoreManagement(actor);
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      const file = await this.visibleFileIn(tx, actor, organisationId, fileId);
      const body = await readFile(join(this.deps.filesDir, file.storageKey));
      if (file.direction === 'outbound') await repo.markDownloaded(tx, file.id);
      // The name goes into a header: only plain characters.
      const filename = basename(file.storageKey).replace(/[^A-Za-z0-9._-]/g, '_');
      return { filename, contentType: 'text/csv; charset=utf-8', body };
    });
  }

  /**
   * POST /v1/store/pos/files/{fileId}/confirm (PO-03): the store imported the sales file into its
   * POS, so its sales and refunds count as posted. Confirming again changes nothing.
   */
  async confirmFile(context: ActorContext, fileId: string) {
    const { actor } = context;
    const organisationId = this.requireStoreManagement(actor);
    const now = this.now();
    await this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      const file = await this.visibleFileIn(tx, actor, organisationId, fileId);
      if (file.direction !== 'outbound' || file.kind !== 'sales_refunds')
        throw new AppError('SYS-409', {
          message: 'only sales files are confirmed',
          details: { kind: file.kind },
        });
      if (file.status === 'confirmed') return;
      const postings = await repo.confirmFile(tx, file.id, now);
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        organisationId,
        branchId: file.branchId,
        action: 'pos.sales_file_confirm',
        targetType: 'pos_file',
        targetId: file.id,
        before: { status: file.status },
        after: { status: 'confirmed', postings },
        reason: null,
        requestId: currentRequestId() ?? null,
        ipHash: this.deps.crypto.lookupKey('ip', context.ip),
      });
    });
  }

  async listFiles(actor: StaffIdentity) {
    const organisationId = this.requireStoreManagement(actor);
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      const rows = await repo.listFiles(
        tx,
        organisationId,
        actor.role === 'head_office_admin' ? null : actor.branchIds,
      );
      return rows.map((r) => this.fileOut(r));
    });
  }

  // ---- connection set-up (12.1, 12.6, super admin) --------------------------------------------

  /**
   * Set an organisation's POS connector inside the caller's transaction. The connector must exist
   * and work in that mode; credentials are encrypted (NF-08) and kept when none are sent.
   */
  async configureIn(
    tx: Tx,
    organisationId: string,
    input: {
      connectorKey: string;
      mode: 'api' | 'file';
      config?: Record<string, unknown> | undefined;
      skipaTillId?: string | undefined;
      status?: 'testing' | 'live' | 'disabled' | undefined;
    },
  ) {
    const connector = this.deps.connectors(input.connectorKey);
    if (!connector)
      throw invalid('connectorKey', 'unknown', `no POS connector ${input.connectorKey}`);
    if (connector.mode !== input.mode)
      throw invalid('mode', 'mismatch', `${connector.key} works in ${connector.mode} mode`);
    await repo.upsertConnection(tx, {
      organisationId,
      connectorKey: connector.key,
      mode: input.mode,
      configEnc:
        input.config === undefined
          ? null
          : this.deps.crypto.encrypt(
              JSON.stringify(input.config),
              `pos_connection:${organisationId}`,
            ),
      skipaTillId: input.skipaTillId?.trim() || null,
      status: input.status ?? 'testing',
    });
    return this.healthIn(tx, organisationId);
  }

  // ---- health (PO-09) ---------------------------------------------------------------------------

  async health(actor: StaffIdentity) {
    const organisationId = this.requireStoreManagement(actor);
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) =>
      this.healthIn(tx, organisationId),
    );
  }

  private async healthIn(tx: Tx, organisationId: string) {
    const conn = await repo.connection(tx, organisationId);
    const failures24h = await repo.failedRunsSince(
      tx,
      organisationId,
      new Date(this.now().getTime() - DAY_MS),
    );
    const mode = (conn?.mode ?? conn?.orgMode ?? 'file') as 'api' | 'file';
    const connector = conn?.connectorKey ?? conn?.orgConnector ?? undefined;
    const backlog = await repo.postingBacklog(tx, organisationId, POSTING_ALERT_AFTER);
    const pausedUntil = conn?.postingsPausedUntil ?? null;
    const paused = pausedUntil !== null && pausedUntil > this.now();
    let status = (conn?.status ?? 'disabled') as 'testing' | 'live' | 'failing' | 'disabled';
    // Postings paused by the circuit breaker: the POS is failing even if pulls still work.
    if (paused && status === 'live') status = 'failing';
    return {
      mode,
      ...(connector !== undefined && { connector }),
      status,
      lastSyncAt: conn?.lastSyncAt?.toISOString() ?? null,
      lastSuccessAt: conn?.lastSuccessAt?.toISOString() ?? null,
      failures24h,
      pendingPostings: backlog.pending,
    };
  }
}
