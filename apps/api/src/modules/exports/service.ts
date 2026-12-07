// Exports (SD-05, SA-07): a store or the super admin asks for a dataset as CSV; `exports.build`
// writes the file; the link works for 24 hours (files are removed after 7 days by the retention
// purge). Every export is in the audit log, so head office sees who took what (RB-07).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { addWatDays, parseWatDate, startOfWatDay, TimeError } from '@skipa/domain/time';

import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import { writeCsv } from '../../platform/csv.ts';
import type { PiiCrypto } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Enqueuer } from '../../platform/queue.ts';
import * as repo from './repo.ts';

const LINK_MS = 24 * 60 * 60 * 1000;
const MAX_ROWS = 100_000;
const PAGE_SIZE = 50;
/** Datasets only the Skipa team exports (every store at once). */
const PLATFORM_ONLY = new Set(['transactions', 'stores']);
/** Datasets a store's head office may export, but not its managers. */
const HEAD_OFFICE_ONLY = new Set(['audit_log', 'shoppers']);
/** Every dataset about one store, handed over when it leaves Skipa (NF-17). */
const STORE_DATASETS = [
  'receipts',
  'exit_checks',
  'refunds',
  'disputes',
  'support_tickets',
  'reconciliation',
  'audit_log',
  'shoppers',
] as const;

export interface ExportsDeps {
  db: Database;
  queue: Enqueuer;
  crypto: PiiCrypto;
  logger: Logger;
  filesDir: string;
  now?: (() => Date) | undefined;
}

type Input = { dataset: string; format: 'csv' | 'xlsx'; filters: Record<string, unknown> };

function bad(field: string, message: string) {
  return new AppError('SYS-400', { message, details: { field } });
}

export class ExportsService {
  private readonly deps: ExportsDeps;

  constructor(deps: ExportsDeps) {
    this.deps = deps;
  }

  private now() {
    return this.deps.now?.() ?? new Date();
  }

  /** Filters every dataset understands: from / to (WAT dates) and, for stores, branchId. */
  private filters(raw: Record<string, unknown>) {
    const known = ['from', 'to', 'branchId', 'organisationId'];
    const unknown = Object.keys(raw).filter((k) => !known.includes(k));
    if (unknown.length > 0) throw bad('filters', `unknown filters: ${unknown.join(', ')}`);
    const text = (k: string) => {
      const v = raw[k];
      if (v === undefined || v === null || v === '') return undefined;
      if (typeof v !== 'string') throw bad(`filters.${k}`, `${k} is text`);
      return v;
    };
    for (const k of ['from', 'to']) {
      const v = text(k);
      if (v !== undefined)
        try {
          parseWatDate(v);
        } catch (error) {
          if (error instanceof TimeError)
            throw bad(`filters.${k}`, `${k} is a date like 2026-12-01`);
          throw error;
        }
    }
    for (const k of ['branchId', 'organisationId']) {
      const v = text(k);
      if (v !== undefined && !/^[0-9a-f-]{36}$/.test(v)) throw bad(`filters.${k}`, `${k} is an id`);
    }
    return {
      from: text('from'),
      to: text('to'),
      branchId: text('branchId'),
      organisationId: text('organisationId'),
    };
  }

  private format(format: string) {
    // xlsx needs a spreadsheet library (a new dependency for the lead to approve); CSV opens in
    // Excel and Google Sheets.
    if (format !== 'csv') throw bad('format', 'only csv exports are available for now');
  }

  private out(row: repo.ExportRow) {
    const expired = row.status === 'ready' && row.expiresAt !== null && row.expiresAt <= this.now();
    return {
      id: row.id,
      status: expired
        ? ('expired' as const)
        : (row.status as 'queued' | 'running' | 'ready' | 'failed'),
      dataset: row.dataset,
      format: row.format,
      rowCount: row.rowCount,
      downloadUrl: row.status === 'ready' && !expired ? `/v1/exports/${row.id}/download` : null,
      createdAt: row.createdAt.toISOString(),
      filters: row.filters as Record<string, unknown>,
      completedAt: row.completedAt?.toISOString() ?? null,
      expiresAt: row.expiresAt?.toISOString() ?? null,
    };
  }

  /** GET /v1/store/exports: head office sees every one of the store's, a manager their own. */
  async storeList(actor: StaffIdentity, cursor: string | undefined) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005');
    const before = cursor ? Buffer.from(cursor, 'base64url').toString('utf8') : null;
    if (before !== null && !/^[0-9a-f-]{36}$/.test(before)) throw bad('cursor', 'bad cursor');
    const rows = await this.deps.db.withPlatformTx((tx) =>
      repo.storeExports(tx, {
        organisationId,
        requestedBy: actor.role === 'head_office_admin' ? null : actor.id,
        before,
        limit: PAGE_SIZE + 1,
      }),
    );
    const page = rows.slice(0, PAGE_SIZE);
    const last = page.at(-1);
    return {
      data: page.map((r) => ({ ...this.out(r), requestedByName: r.requestedByName })),
      nextCursor:
        rows.length > PAGE_SIZE && last ? Buffer.from(last.id).toString('base64url') : null,
    };
  }

  private async create(
    context: { actor: StaffIdentity; ip: string },
    organisationId: string | null,
    input: Input,
  ) {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const row = await repo.insertExport(tx, {
        organisationId,
        requestedBy: context.actor.id,
        dataset: input.dataset,
        filters: input.filters,
        format: input.format,
        now,
      });
      await this.deps.queue.enqueue(tx, 'exports.build', { exportId: row.id });
      await repo.insertAudit(tx, {
        actorId: context.actor.id,
        actorRole: context.actor.role,
        organisationId,
        exportId: row.id,
        after: { dataset: input.dataset, filters: input.filters },
        requestId: currentRequestId() ?? null,
        ipHash: this.deps.crypto.lookupKey('ip', context.ip),
      });
      return this.out({ ...row, requesterOrganisationId: context.actor.organisationId });
    });
  }

  /**
   * Store offboarding (NF-17): every store dataset of one organisation, all dates, as platform
   * exports asked for by the super admin who ended the store, so the Skipa team can hand them
   * over. Runs in the caller's transaction; returns the export ids.
   */
  async queueOffboardingIn(tx: Tx, organisationId: string, requestedBy: string) {
    const now = this.now();
    const ids: string[] = [];
    for (const dataset of STORE_DATASETS) {
      const filters = { organisationId };
      const row = await repo.insertExport(tx, {
        organisationId,
        requestedBy,
        dataset,
        filters,
        format: 'csv',
        now,
      });
      await this.deps.queue.enqueue(tx, 'exports.build', { exportId: row.id });
      await repo.insertAudit(tx, {
        actorId: requestedBy,
        actorRole: 'super_admin',
        organisationId,
        exportId: row.id,
        after: { dataset, filters, reason: 'store_offboarding' },
        requestId: currentRequestId() ?? null,
        ipHash: null,
      });
      ids.push(row.id);
    }
    return ids;
  }

  /** POST /v1/store/exports (SD-05): the store's own data, a manager's branches only. */
  async storeCreate(context: { actor: StaffIdentity; ip: string }, input: Input) {
    const { actor } = context;
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005');
    if (PLATFORM_ONLY.has(input.dataset))
      throw bad('dataset', `${input.dataset} is for the Skipa team`);
    if (HEAD_OFFICE_ONLY.has(input.dataset) && actor.role !== 'head_office_admin')
      throw new AppError('AUTH-005', { message: `${input.dataset} exports are for head office` });
    this.format(input.format);
    const f = this.filters(input.filters);
    if (f.organisationId !== undefined)
      throw bad('filters.organisationId', 'stores export their own data');
    if (
      f.branchId !== undefined &&
      actor.role !== 'head_office_admin' &&
      !actor.branchIds.includes(f.branchId)
    )
      throw new AppError('AUTH-005', { message: 'not your branch' });
    return this.create(context, organisationId, input);
  }

  /** POST /v1/admin/exports (SA-07): any dataset, every store or one (filters.organisationId). */
  async adminCreate(context: { actor: StaffIdentity; ip: string }, input: Input) {
    this.format(input.format);
    const f = this.filters(input.filters);
    return this.create(context, f.organisationId ?? null, input);
  }

  async storeGet(actor: StaffIdentity, id: string) {
    const row = await this.deps.db.withPlatformTx((tx) => repo.exportById(tx, id));
    if (!row || !this.storeMay(actor, row))
      throw new AppError('SYS-404', { message: 'no such export' });
    return this.out(row);
  }

  async adminGet(id: string) {
    const row = await this.deps.db.withPlatformTx((tx) => repo.exportById(tx, id));
    if (!row || row.requesterOrganisationId !== null)
      throw new AppError('SYS-404', { message: 'no such export' });
    return this.out(row);
  }

  /** Store staff see their store's exports: head office all of them, a manager their own. */
  private storeMay(actor: StaffIdentity, row: repo.ExportRow) {
    return (
      row.requesterOrganisationId !== null &&
      row.organisationId === actor.organisationId &&
      (actor.role === 'head_office_admin' || row.requestedBy === actor.id)
    );
  }

  /** GET /v1/exports/{id}/download: within 24 hours of it being ready. */
  async download(actor: StaffIdentity, surface: string, id: string) {
    const row = await this.deps.db.withPlatformTx((tx) => repo.exportById(tx, id));
    const allowed =
      row !== undefined &&
      (surface === 'admin' ? row.requesterOrganisationId === null : this.storeMay(actor, row));
    if (!row || !allowed) throw new AppError('SYS-404', { message: 'no such export' });
    const view = this.out(row);
    if (view.downloadUrl === null || row.storageKey === null)
      throw new AppError('SYS-404', {
        message: 'this export is not ready or its link has expired',
      });
    return {
      filename: `skipa-${row.dataset}-${row.createdAt.toISOString().slice(0, 10)}.csv`,
      body: await readFile(join(this.deps.filesDir, row.storageKey)),
    };
  }

  /** exports.build: query, write the CSV, mark ready (or failed). */
  async build(exportId: string) {
    const claimed = await this.deps.db.withPlatformTx((tx) => repo.claimExport(tx, exportId));
    if (!claimed) return;
    const now = this.now();
    try {
      const filters = this.filters(claimed.filters as Record<string, unknown>);
      const builder = repo.DATASETS[claimed.dataset];
      if (!builder) throw new Error(`unknown dataset ${claimed.dataset}`);
      const scope: repo.Scope = {
        organisationId: claimed.organisationId,
        branchIds: filters.branchId === undefined ? null : [filters.branchId],
        from: filters.from === undefined ? null : startOfWatDay(parseWatDate(filters.from)),
        to:
          filters.to === undefined ? null : startOfWatDay(addWatDays(parseWatDate(filters.to), 1)),
      };
      const data = await this.deps.db.withPlatformTx((tx) => builder(tx, scope, MAX_ROWS));
      const storageKey = join('exports', claimed.organisationId ?? 'platform', `${claimed.id}.csv`);
      const path = join(this.deps.filesDir, storageKey);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, writeCsv([[...data.columns], ...data.rows]), { mode: 0o640 });
      await this.deps.db.withPlatformTx((tx) =>
        repo.finishExport(tx, claimed.id, {
          status: 'ready',
          storageKey,
          rowCount: data.rows.length,
          now,
          expiresAt: new Date(now.getTime() + LINK_MS),
        }),
      );
      this.deps.logger.info(
        {
          event: 'export.ready',
          export_id: claimed.id,
          dataset: claimed.dataset,
          rows: data.rows.length,
        },
        'export ready',
      );
    } catch (error) {
      await this.deps.db.withPlatformTx((tx) =>
        repo.finishExport(tx, claimed.id, { status: 'failed', now }),
      );
      this.deps.logger.error(
        { event: 'export.failed', export_id: claimed.id, err: error },
        'export failed',
      );
    }
  }
}
