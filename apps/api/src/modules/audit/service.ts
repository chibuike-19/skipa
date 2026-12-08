// Audit logs (RB-04, RB-05, RB-07, SA-07, SD-20): the super admin's log of everything, a store's
// own log, and the store's view of when Skipa staff looked at its data.
import { parseWatDate, startOfWatDay, addWatDays, TimeError } from '@skipa/domain/time';

import type { StaffIdentity } from '../../platform/auth.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import * as repo from './repo.ts';

const PAGE = 50;

type Query = {
  organisationId?: string;
  action?: string;
  q?: string;
  from?: string;
  to?: string;
  cursor?: string;
};

/** Store-view shopper labels (identity): name if they consented to this store, else masked. */
interface Labels {
  storeShopperLabelsIn(
    tx: Tx,
    organisationId: string,
    shopperIds: readonly (string | null)[],
  ): Promise<(shopperId: string | null) => string>;
}

export class AuditService {
  private readonly db: Database;
  private readonly labels: Labels | undefined;

  constructor(deps: { db: Database; labels?: Labels }) {
    this.db = deps.db;
    this.labels = deps.labels;
  }

  private cursor(cursor: string | undefined) {
    if (cursor === undefined || cursor === '') return null;
    const id = Buffer.from(cursor, 'base64url').toString('utf8');
    if (!/^[0-9a-f-]{36}$/.test(id))
      throw new AppError('SYS-400', { message: 'bad cursor', details: { field: 'cursor' } });
    return id;
  }

  /** WAT dates: from the start of `from` to the end of `to`. */
  private range(query: Query) {
    const day = (field: string, value: string | undefined, next: boolean) => {
      if (value === undefined || value === '') return null;
      try {
        const d = parseWatDate(value);
        return startOfWatDay(next ? addWatDays(d, 1) : d);
      } catch (error) {
        if (error instanceof TimeError)
          throw new AppError('SYS-400', { message: `${field} must be a date`, details: { field } });
        throw error;
      }
    };
    return { from: day('from', query.from, false), to: day('to', query.to, true) };
  }

  private page<T extends { id: string }>(rows: T[]) {
    const data = rows.slice(0, PAGE);
    const last = data.at(-1);
    return {
      data,
      nextCursor: rows.length > PAGE && last ? Buffer.from(last.id).toString('base64url') : null,
    };
  }

  /** The super admin's log adds the store and the masked IP (gap 100). */
  private platformOut(r: repo.AuditRow) {
    return { ...this.out(r), organisationName: r.organisationName, ip: r.ipMasked };
  }

  private out(r: repo.AuditRow) {
    return {
      id: r.id,
      occurredAt: r.occurredAt.toISOString(),
      actorName: r.actorName,
      actorRole: r.actorRole,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      branchId: r.branchId,
      before: r.before,
      after: r.after,
      reason: r.reason,
    };
  }

  /** GET /v1/admin/audit-log (SA-07): everything, or one store's, by action prefix and date. */
  async platformLog(query: Query) {
    const { from, to } = this.range(query);
    const rows = await this.db.withPlatformTx((tx) =>
      repo.auditLog(tx, {
        organisationId: query.organisationId?.trim() || null,
        action: query.action?.trim() || null,
        q: query.q?.trim().slice(0, 100) || null,
        from,
        to,
        before: this.cursor(query.cursor),
        limit: PAGE + 1,
      }),
    );
    const page = this.page(rows);
    return { data: page.data.map((r) => this.platformOut(r)), nextCursor: page.nextCursor };
  }

  /** GET /v1/store/audit-log (RB-07, SD-20): the store's own changes (head office). */
  async storeLog(actor: StaffIdentity, query: Query) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005');
    const { from, to } = this.range(query);
    const rows = await this.db.withPlatformTx((tx) =>
      repo.auditLog(tx, {
        organisationId,
        action: query.action?.trim() || null,
        from,
        to,
        before: this.cursor(query.cursor),
        limit: PAGE + 1,
      }),
    );
    const page = this.page(rows);
    return { data: page.data.map((r) => this.out(r)), nextCursor: page.nextCursor };
  }

  /** GET /v1/store/admin-access-log (RB-05, RB-07): when Skipa staff looked at this store's data. */
  async adminAccess(actor: StaffIdentity, cursor: string | undefined) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005');
    return this.page(
      await this.db.withPlatformTx(async (tx) => {
        const rows = await repo.adminAccessLog(tx, organisationId, this.cursor(cursor), PAGE + 1);
        // What was opened (lead, 7 Dec 2026): a shopper by the store label rule, an order by
        // its number, every shopper as such; view-as sessions name no one.
        const label = this.labels
          ? await this.labels.storeShopperLabelsIn(
              tx,
              organisationId,
              rows.filter((r) => r.subjectType === 'shopper').map((r) => r.subjectId),
            )
          : undefined;
        return rows.map(({ subjectId, orderNumber, ...r }) => ({
          ...r,
          subjectLabel:
            r.subjectType === 'shopper'
              ? (label?.(subjectId) ?? null)
              : r.subjectType === 'order'
                ? orderNumber
                : r.subjectType === 'organisation_shoppers'
                  ? 'All shoppers'
                  : null,
        }));
      }),
    );
  }
}
