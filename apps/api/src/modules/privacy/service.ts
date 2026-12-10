// Privacy (NF-16, NF-17, AD §7.6, §11.5). Shoppers ask for their data or for deletion; the hourly
// privacy.process_requests carries both out (30-day legal deadline, PRIV-001 alert 5 days before).
// Exports are a JSON file the shopper downloads for 7 days. Deletion anonymises the profile and
// keeps a tombstone id, so financial records stay intact. The nightly retention purge removes what
// AD §7.6 says to stop keeping. A store that ends gets its data exported for hand-over and, 30 days
// later, its staff and shopper-link personal data removed.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { currentRequestId } from '../../platform/context.ts';
import type { PiiCrypto } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { Logger } from '../../platform/logger.ts';
import * as repo from './repo.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
/** NF-16, NF-17: requests and offboardings are done within 30 days. */
const DEADLINE_DAYS = 30;
/** A shopper's export can be downloaded for 7 days, then the file is removed. */
const LINK_DAYS = 7;
/** PRIV-001: a request still open this close to its deadline alerts the Skipa team. */
const WARN_DAYS = 5;
/** Requests handled per hourly run; the rest wait for the next. */
const BATCH = 50;

export interface PrivacyDeps {
  db: Database;
  crypto: PiiCrypto;
  logger: Logger;
  filesDir: string;
  /** Store-view shopper labels (identity): name if they consented to this store, else masked. */
  labels?: {
    storeShopperLabelsIn(
      tx: Tx,
      organisationId: string,
      shopperIds: readonly (string | null)[],
    ): Promise<(shopperId: string | null) => string>;
  };
  alerts: {
    raiseAlertIn(
      tx: Tx,
      alert: {
        scope: 'platform';
        organisationId: string | null;
        branchId: null;
        severity: 'high' | 'medium';
        code: string;
        title: string;
        body: string;
        linkPath: string | null;
        dedupeKey: string;
      },
      now?: Date,
    ): Promise<void>;
    resolveAlertIn(tx: Tx, dedupeKey: string, now?: Date): Promise<void>;
  };
  exports: {
    queueOffboardingIn(tx: Tx, organisationId: string, requestedBy: string): Promise<string[]>;
  };
  now?: (() => Date) | undefined;
}

export class PrivacyService {
  private readonly deps: PrivacyDeps;

  constructor(deps: PrivacyDeps) {
    this.deps = deps;
  }

  private now() {
    return this.deps.now?.() ?? new Date();
  }

  private linkOpen(row: repo.DataRequestRow) {
    return (
      row.type === 'export' &&
      row.status === 'completed' &&
      row.fileKey !== null &&
      row.completedAt !== null &&
      row.completedAt.getTime() + LINK_DAYS * DAY_MS > this.now().getTime()
    );
  }

  private out(row: repo.DataRequestRow, forShopper: boolean) {
    return {
      id: row.id,
      type: row.type as 'export' | 'delete',
      status: row.status as 'received' | 'in_progress' | 'completed' | 'rejected',
      dueAt: row.dueAt.toISOString(),
      downloadUrl:
        forShopper && this.linkOpen(row) ? `/v1/me/data-requests/${row.id}/download` : null,
    };
  }

  // ---- shopper API -----------------------------------------------------------------------------

  /** POST /v1/me/data-requests?type=export|delete (NF-16). One open request of each kind. */
  async create(shopperId: string, rawType: string | undefined) {
    const type = rawType === undefined || rawType === '' ? 'export' : rawType;
    if (type !== 'export' && type !== 'delete')
      throw new AppError('SYS-400', {
        message: 'type is export or delete',
        details: { field: 'type' },
      });
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      await repo.lockShopper(tx, shopperId);
      const shopper = await repo.shopperForRequest(tx, shopperId);
      if (!shopper || shopper.status === 'deleted') throw new AppError('AUTH-001');
      if (await repo.openRequest(tx, shopperId, type))
        throw new AppError('SYS-409', {
          message: `a ${type} request is already being handled`,
        });
      const row = await repo.insertShopperRequest(tx, {
        shopperId,
        type,
        organisationIds: shopper.organisationIds,
        dueAt: new Date(now.getTime() + DEADLINE_DAYS * DAY_MS),
        now,
      });
      await repo.insertAudit(tx, {
        actorType: 'shopper',
        actorId: shopperId,
        actorRole: null,
        organisationId: null,
        action: `data_request.${type}`,
        targetType: 'data_request',
        targetId: row.id,
        after: { type, stores: shopper.organisationIds.length },
        requestId: currentRequestId() ?? null,
      });
      return this.out(row, true);
    });
  }

  /** GET /v1/me/data-requests: newest first. */
  async listMine(shopperId: string) {
    const rows = await this.deps.db.withPlatformTx((tx) => repo.shopperRequests(tx, shopperId));
    return rows.map((r) => this.out(r, true));
  }

  /** GET /v1/me/data-requests/{id}/download: the shopper's own finished export, for 7 days. */
  async download(shopperId: string, id: string) {
    const row = await this.deps.db.withPlatformTx((tx) => repo.requestById(tx, id));
    if (!row || row.shopperId !== shopperId || !this.linkOpen(row) || row.fileKey === null)
      throw new AppError('SYS-404', { message: 'no export to download' });
    return {
      filename: `skipa-my-data-${(row.completedAt ?? row.createdAt).toISOString().slice(0, 10)}.json`,
      body: await readFile(join(this.deps.filesDir, row.fileKey)),
    };
  }

  /** GET /v1/store/data-requests (head office): requests from shoppers who had visited the store. */
  async listForStore(organisationId: string) {
    return this.deps.db.withPlatformTx(async (tx) => {
      const rows = await repo.storeRequests(tx, organisationId);
      // Lead, 7 Dec 2026: the store label rule; a deleted account reads "Former shopper".
      const label = this.deps.labels
        ? await this.deps.labels.storeShopperLabelsIn(
            tx,
            organisationId,
            rows.map((r) => r.shopperId),
          )
        : undefined;
      return rows.map((r) => ({
        ...this.out(r, false),
        createdAt: r.createdAt.toISOString(),
        completedAt: r.completedAt?.toISOString() ?? null,
        ...(label && {
          shopperLabel: r.shopperId === null ? 'Former shopper' : label(r.shopperId),
        }),
      }));
    });
  }

  // ---- privacy.process_requests (hourly) -------------------------------------------------------

  async processRequests() {
    const now = this.now();
    const ids = await this.deps.db.withPlatformTx((tx) =>
      repo.pendingShopperRequestIds(tx, now, BATCH),
    );
    let done = 0;
    for (const id of ids) {
      try {
        if (await this.processOne(id)) done += 1;
      } catch (error) {
        // Left in progress; the next run picks it up again after 30 minutes.
        this.deps.logger.error(
          { event: 'privacy.request_failed', data_request_id: id, err: error },
          'data request failed',
        );
      }
    }
    await this.alertDueSoon();
    if (ids.length > 0)
      this.deps.logger.info(
        { event: 'privacy.requests_processed', found: ids.length, done },
        'data requests processed',
      );
  }

  /** A request is done (or refused): its "close to the deadline" alert is over too. */
  private async completeIn(
    tx: Tx,
    id: string,
    outcome: Parameters<typeof repo.completeRequest>[2],
  ) {
    await repo.completeRequest(tx, id, outcome);
    await this.deps.alerts.resolveAlertIn(tx, `PRIV-001:${id}`, outcome.now);
  }

  private async processOne(id: string) {
    const now = this.now();
    const claimed = await this.deps.db.withPlatformTx((tx) => repo.claimRequest(tx, id, now));
    if (!claimed?.shopperId) return false;
    const shopperId = claimed.shopperId;
    if (claimed.type === 'export') return this.exportFor(claimed.id, shopperId);
    const files = await this.deps.db.withPlatformTx(async (tx) => {
      const { files: removed } = await repo.deleteShopper(tx, shopperId, now);
      await this.completeIn(tx, claimed.id, { status: 'completed', now });
      await repo.insertAudit(tx, {
        actorType: 'job',
        actorId: null,
        actorRole: null,
        organisationId: null,
        action: 'shopper.delete',
        targetType: 'shopper',
        targetId: shopperId,
        after: { dataRequestId: claimed.id },
        requestId: currentRequestId() ?? null,
      });
      return removed;
    });
    await this.removeFiles(files);
    this.deps.logger.info(
      { event: 'privacy.shopper_deleted', data_request_id: claimed.id },
      'shopper data deleted',
    );
    return true;
  }

  /** Builds the shopper's JSON file; a shopper deleted in the meantime gets nothing. */
  private async exportFor(requestId: string, shopperId: string) {
    const now = this.now();
    const data = await this.deps.db.withPlatformTx(async (tx) => {
      const profile = await repo.shopperProfile(tx, shopperId);
      if (!profile || profile.status === 'deleted') return undefined;
      return { profile, records: await repo.shopperRecords(tx, shopperId) };
    });
    if (!data) {
      await this.deps.db.withPlatformTx((tx) =>
        this.completeIn(tx, requestId, { status: 'rejected', now }),
      );
      return false;
    }
    const { profile, records } = data;
    const { crypto } = this.deps;
    const document = {
      format: 'skipa-shopper-data/1',
      generatedAt: now.toISOString(),
      note: 'Everything Skipa holds about you. Money is in kobo (100 kobo = 1 naira); times are UTC.',
      profile: {
        id: profile.id,
        name: profile.name,
        phone: crypto.decrypt(profile.phoneEnc, 'pii.shoppers.phone'),
        email: profile.emailEnc ? crypto.decrypt(profile.emailEnc, 'pii.shoppers.email') : null,
        emailMyReceipts: profile.emailReceipts,
        avatar: profile.avatar,
        status: profile.status,
        createdAt: profile.createdAt.toISOString(),
      },
      ...records,
    };
    const fileKey = join('data-requests', `${requestId}.json`);
    const path = join(this.deps.filesDir, fileKey);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(document, null, 2)}\n`, { mode: 0o640 });
    await this.deps.db.withPlatformTx((tx) =>
      this.completeIn(tx, requestId, { status: 'completed', now, fileKey }),
    );
    this.deps.logger.info(
      { event: 'privacy.export_ready', data_request_id: requestId },
      'shopper data export ready',
    );
    return true;
  }

  private async alertDueSoon() {
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      for (const r of await repo.requestsDueSoon(tx, now, WARN_DAYS)) {
        const offboarding = r.type === 'store_offboarding';
        await this.deps.alerts.raiseAlertIn(
          tx,
          {
            scope: 'platform',
            organisationId: r.organisationId,
            branchId: null,
            severity: 'high',
            code: 'PRIV-001',
            title: offboarding
              ? 'Store offboarding is close to its 30-day deadline'
              : 'A shopper data request is close to its 30-day deadline',
            body: `Data request ${r.id} (${r.type}) is due ${r.dueAt.toISOString()} and is not done.`,
            linkPath: offboarding && r.organisationId ? `/organisations/${r.organisationId}` : null,
            dedupeKey: `PRIV-001:${r.id}`,
          },
          now,
        );
      }
    });
  }

  // ---- privacy.retention_purge (03:30 WAT) -----------------------------------------------------

  async retentionPurge() {
    const now = this.now();
    const counts = await this.deps.db.withPlatformTx(async (tx) => ({
      contactDetails: await repo.purgeContactDetails(tx, now),
      ...(await repo.purgeAuthRecords(tx, now)),
      errorEvents: await repo.purgeErrorEvents(tx, now),
      helpQuestions: await repo.purgeHelpQuestions(tx, now),
    }));
    const exportFiles = await this.deps.db.withPlatformTx((tx) => repo.oldExportFiles(tx, now));
    for (const f of exportFiles) {
      await this.removeFiles([f.key]);
      await this.deps.db.withPlatformTx((tx) => repo.forgetExportFile(tx, f.id));
    }
    const requestFiles = await this.deps.db.withPlatformTx((tx) => repo.oldRequestFiles(tx, now));
    for (const f of requestFiles) {
      await this.removeFiles([f.key]);
      await this.deps.db.withPlatformTx((tx) => repo.forgetRequestFile(tx, f.id));
    }
    const result = {
      ...counts,
      exportFiles: exportFiles.length,
      dataRequestFiles: requestFiles.length,
    };
    this.deps.logger.info({ event: 'privacy.retention_purged', ...result }, 'retention purge done');
    return result;
  }

  // ---- privacy.store_offboarding (NF-17) -------------------------------------------------------

  /**
   * A super admin ended the store: open its offboarding (due 30 days after it ended) and queue its
   * exports as that admin. Does nothing if the store is not ended or offboarding already began.
   */
  async startOffboarding(organisationId: string, requestedBy: string | undefined) {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const org = await repo.organisationStatus(tx, organisationId);
      if (org?.status !== 'ended') return undefined;
      const endedAt = org.endedAt ?? now;
      const id = await repo.insertOffboarding(tx, {
        organisationId,
        dueAt: new Date(endedAt.getTime() + DEADLINE_DAYS * DAY_MS),
        now,
      });
      if (id === undefined) return undefined;
      const exportIds =
        requestedBy === undefined
          ? []
          : await this.deps.exports.queueOffboardingIn(tx, organisationId, requestedBy);
      await repo.insertAudit(tx, {
        actorType: 'job',
        actorId: null,
        actorRole: null,
        organisationId,
        action: 'organisation.offboarding_start',
        targetType: 'organisation',
        targetId: organisationId,
        after: { dataRequestId: id, exportIds },
        requestId: currentRequestId() ?? null,
      });
      if (requestedBy === undefined)
        // A store ended without the job (e.g. before this release): nobody to hand exports to
        // automatically, so the Skipa team makes them from the admin exports screen.
        await this.deps.alerts.raiseAlertIn(
          tx,
          {
            scope: 'platform',
            organisationId,
            branchId: null,
            severity: 'medium',
            code: 'PRIV-001',
            title: 'Store offboarding started: make its exports for hand-over',
            body: `Personal data of this store is removed on ${new Date(
              endedAt.getTime() + DEADLINE_DAYS * DAY_MS,
            ).toISOString()}. Export its data for the store before then.`,
            linkPath: `/organisations/${organisationId}`,
            dedupeKey: `PRIV-001:offboarding-exports:${organisationId}`,
          },
          now,
        );
      return { dataRequestId: id, exportIds };
    });
  }

  /** Daily: start any missed offboarding, then finish those whose 30 days are up. */
  async runOffboardings() {
    const missed = await this.deps.db.withPlatformTx((tx) => repo.endedWithoutOffboarding(tx));
    for (const org of missed) await this.startOffboarding(org.id, undefined);
    const now = this.now();
    const finished = await this.deps.db.withPlatformTx(async (tx) => {
      const due = await repo.dueOffboardings(tx, now);
      for (const d of due) {
        const removed = await repo.purgeOrganisation(tx, d.organisationId, now);
        await this.completeIn(tx, d.id, { status: 'completed', now });
        await this.deps.alerts.resolveAlertIn(
          tx,
          `PRIV-001:offboarding-exports:${d.organisationId}`,
          now,
        );
        await repo.insertAudit(tx, {
          actorType: 'job',
          actorId: null,
          actorRole: null,
          organisationId: d.organisationId,
          action: 'organisation.offboarding_complete',
          targetType: 'organisation',
          targetId: d.organisationId,
          after: { dataRequestId: d.id, ...removed },
          requestId: currentRequestId() ?? null,
        });
      }
      return due.length;
    });
    if (missed.length > 0 || finished > 0)
      this.deps.logger.info(
        { event: 'privacy.offboarding_run', started: missed.length, finished },
        'store offboarding run',
      );
  }

  private async removeFiles(keys: readonly string[]) {
    for (const key of keys) await rm(join(this.deps.filesDir, key), { force: true });
  }
}
