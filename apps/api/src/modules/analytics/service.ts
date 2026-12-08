// Analytics (AD §9, brief §17): the API's own events (ServerAnalytics) and the apps' events, the
// store live view and the admin overview (AnalyticsService).
//
// Server-side analytics events (AD §9.1, brief §17). Standard properties come from the request
// context; never names, phone numbers or emails (AN-06). An analytics failure never breaks the
// business flow: each insert runs in a savepoint and errors are logged, not thrown.
import {
  CLIENT_EVENTS,
  isClientEvent,
  type App,
  type ServerEventName,
  type ServerEventProperty,
} from '@skipa/contracts/events';
import { cleanProperties, occurredAtProblem, userAgentClass } from '@skipa/domain/analytics';
import { watDate, watDayRange } from '@skipa/domain/time';

import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { Logger } from '../../platform/logger.ts';
import * as repo from './repo.ts';

/** Lagos keeps one offset all year, so last week's same time is exactly 7 × 24 h earlier. */
const WEEK_MS = 7 * 24 * 3_600_000;

/** Server events and their properties come from the shared tracking plan (AD §9.1). */
export type ServerEvent = ServerEventName;
type Value = string | number | boolean | null;

export interface EventContext {
  app?: 'shopper' | 'exit' | 'store' | 'admin';
  appVersion?: string;
  deviceId?: string | null;
  shopperId?: string | null;
  userId?: string | null;
  sessionId?: string | null;
  organisationId?: string | null;
  branchId?: string | null;
}

export class ServerAnalytics {
  private readonly logger: Logger;
  private readonly release: string;

  constructor(deps: { logger: Logger; release: string }) {
    this.logger = deps.logger;
    this.release = deps.release;
  }

  async track<N extends ServerEventName>(
    tx: Tx,
    event: N,
    context: EventContext,
    properties: Partial<Record<ServerEventProperty<N>, Value>> = {},
  ): Promise<void> {
    const client = tx.$client;
    try {
      await client.query('SAVEPOINT analytics_event');
      await repo.insertEvent(tx, {
        eventName: event,
        occurredAt: new Date(),
        source: 'server',
        app: context.app ?? 'api',
        appVersion: context.appVersion ?? this.release,
        platform: 'server',
        deviceId: context.deviceId ?? null,
        shopperId: context.shopperId ?? null,
        userId: context.userId ?? null,
        sessionId: context.sessionId ?? null,
        organisationId: context.organisationId ?? null,
        branchId: context.branchId ?? null,
        requestId: currentRequestId() ?? null,
        properties,
      });
      await client.query('RELEASE SAVEPOINT analytics_event');
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT analytics_event').catch(() => undefined);
      this.logger.warn(
        { event: 'analytics.track_failed', name: event, err: error },
        'analytics event not stored',
      );
    }
  }
}

// ---- ingest, live view and overview (AD §9.2, AN-01–03, SD-01, SD-04, SA-02) ----------------------

export interface IngestCaller {
  app: App;
  appVersion: string;
  deviceId: string | null;
  shopperId: string | null;
  user: StaffIdentity | null;
  userAgent: string | undefined;
}

export interface IngestEvent {
  clientEventId: string;
  name: string;
  occurredAt: string;
  sessionId?: string | null | undefined;
  branchId?: string | null | undefined;
  screen?: string | undefined;
  networkType?: string | undefined;
  properties: Record<string, unknown>;
}

/** Errors per 100 check-ins above which the admin overview warns (gap 74, ER alert at 2%). */
export const ERROR_RATE_ALERT_PCT = 2;

/** Errors per 100 check-ins to one decimal; null with no check-ins. */
function errorRate(errors: number, sessions: number): number | null {
  return sessions === 0 ? null : Math.round((errors / sessions) * 1_000) / 10;
}

export class AnalyticsService {
  private readonly deps: {
    db: Database;
    logger: Logger;
    now?: (() => Date) | undefined;
    /** The platform switch, for the admin overview (gap 76). */
    platform?: { platformSwitchStateIn(tx: Tx): Promise<unknown> } | undefined;
    /** How the store sees each shopper (first name and initial, masked number or Guest). */
    identity?:
      | {
          storeShopperLabelsIn(
            tx: Tx,
            organisationId: string,
            shopperIds: readonly (string | null)[],
          ): Promise<(shopperId: string | null) => string>;
        }
      | undefined;
  };

  constructor(deps: AnalyticsService['deps']) {
    this.deps = deps;
  }

  private now() {
    return this.deps.now?.() ?? new Date();
  }

  /**
   * POST /v1/events: the apps' events, checked against the tracking plan (unknown names, the
   * wrong app, bad times and unlisted properties are dropped and logged, never stored), with the
   * standard properties added from the caller (AN-02). Organisation and branch come from the
   * shopping session (shoppers) or the staff member's own branches, never taken on trust.
   */
  async ingest(caller: IngestCaller, batch: IngestEvent[]) {
    const receivedAt = this.now();
    const { device, browser } = userAgentClass(caller.userAgent);
    const requestId = currentRequestId() ?? null;
    let rejected = 0;
    const reasons = new Map<string, number>();
    const reject = (reason: string) => {
      rejected += 1;
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    };
    return this.deps.db.withPlatformTx(async (tx) => {
      const scopes = new Map<string, { organisationId: string; branchId: string } | undefined>();
      const rows: repo.NewEvent[] = [];
      for (const e of batch) {
        if (!isClientEvent(e.name)) {
          reject('unknown_event');
          continue;
        }
        const spec = CLIENT_EVENTS[e.name];
        if (!(spec.apps as readonly string[]).includes(caller.app)) {
          reject('wrong_app');
          continue;
        }
        const occurredAt = new Date(e.occurredAt);
        if (occurredAtProblem(occurredAt, receivedAt) !== null) {
          reject('bad_time');
          continue;
        }
        const { kept, dropped } = cleanProperties(e.properties, spec.properties);
        if (dropped.length > 0)
          reasons.set('property_dropped', (reasons.get('property_dropped') ?? 0) + 1);

        let organisationId: string | null = null;
        let branchId: string | null = null;
        let sessionId: string | null = null;
        if (caller.app === 'shopper') {
          if (e.sessionId) {
            if (!scopes.has(e.sessionId))
              scopes.set(
                e.sessionId,
                await repo.shoppingScope(tx, e.sessionId, {
                  deviceId: caller.deviceId,
                  shopperId: caller.shopperId,
                }),
              );
            const scope = scopes.get(e.sessionId);
            if (scope) {
              sessionId = e.sessionId;
              organisationId = scope.organisationId;
              branchId = scope.branchId;
            }
          }
        } else if (caller.user) {
          organisationId = caller.user.organisationId;
          const wanted = e.branchId ?? null;
          branchId =
            wanted !== null &&
            (caller.user.role === 'head_office_admin' || caller.user.branchIds.includes(wanted))
              ? wanted
              : null;
        }
        rows.push({
          eventName: e.name,
          occurredAt,
          receivedAt,
          source: 'client',
          app: caller.app,
          appVersion: caller.appVersion,
          platform: 'web',
          device,
          browser,
          networkType: e.networkType?.slice(0, 20) ?? null,
          screen: e.screen?.slice(0, 80) ?? null,
          deviceId: caller.app === 'shopper' ? caller.deviceId : null,
          shopperId: caller.shopperId,
          userId: caller.user?.id ?? null,
          sessionId,
          organisationId,
          branchId,
          requestId,
          properties: kept,
          clientEventId: e.clientEventId,
        });
      }
      const stored = await repo.insertClientEvents(tx, rows);
      if (reasons.size > 0)
        this.deps.logger.info(
          {
            event: 'analytics.ingest_filtered',
            app: caller.app,
            rejected,
            reasons: Object.fromEntries(reasons),
          },
          'analytics events dropped or trimmed',
        );
      return { stored, duplicates: rows.length - stored, rejected };
    });
  }

  /** GET /v1/store/live (SD-01, SD-04): one branch, or all the person may see. */
  /** The actor's organisation, and their branches or the one asked for (head office: all). */
  private liveScope(actor: StaffIdentity, branchId: string | undefined) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005');
    let branchIds: readonly string[] | null =
      actor.role === 'head_office_admin' ? null : actor.branchIds;
    if (branchId !== undefined && branchId !== '') {
      if (actor.role !== 'head_office_admin' && !actor.branchIds.includes(branchId))
        throw new AppError('AUTH-005', { message: 'not your branch' });
      branchIds = [branchId];
    }
    return { organisationId, branchIds };
  }

  /** Labels for the shoppers named in some rows of one organisation. */
  private async labelsFor(organisationId: string, shopperIds: readonly (string | null)[]) {
    const identity = this.deps.identity;
    if (!identity) return () => 'Guest';
    return this.deps.db.withPlatformTx((tx) =>
      identity.storeShopperLabelsIn(tx, organisationId, shopperIds),
    );
  }

  /**
   * GET /v1/store/live/shoppers (SD-Live, gap 5): open sessions active in the last 30 minutes (as
   * the live count), longest in store first, at most 100, with the total.
   */
  async shoppersNow(actor: StaffIdentity, branchId: string | undefined) {
    const scope = this.liveScope(actor, branchId);
    const now = this.now();
    const rows = await this.deps.db.withScopedTx(
      { organisationIds: [scope.organisationId] },
      (tx) => repo.shoppersNow(tx, scope, new Date(now.getTime() - 30 * 60_000), 100),
    );
    const label = await this.labelsFor(
      scope.organisationId,
      rows.map((r) => r.shopper_id),
    );
    return {
      total: rows[0]?.total ?? 0,
      data: rows.map((r) => ({
        sessionId: r.id,
        branchId: r.branch_id,
        branchName: r.branch_name,
        shopperLabel: label(r.shopper_id),
        state: r.status === 'checkout' ? ('paying' as const) : ('shopping' as const),
        itemCount: r.cart_item_count,
        cartValueKobo: Number(r.cart_value_kobo),
        startedAt: new Date(r.started_at).toISOString(),
        lastActivityAt: new Date(r.last_activity_at).toISOString(),
      })),
    };
  }

  /**
   * GET /v1/store/live/activity (SD-Live, gap 6): the newest 50 events since `since` (default the
   * start of today in Lagos, at most 7 days back), newest first.
   */
  async activity(actor: StaffIdentity, branchId: string | undefined, since: string | undefined) {
    const scope = this.liveScope(actor, branchId);
    const now = this.now();
    let from = watDayRange(watDate(now), watDate(now)).start;
    if (since !== undefined && since !== '') {
      const t = Date.parse(since);
      if (Number.isNaN(t) || t < now.getTime() - 7 * 86_400_000 || t > now.getTime())
        throw new AppError('SYS-400', {
          message: 'since must be a time in the last 7 days',
          details: { field: 'since' },
        });
      from = new Date(t);
    }
    const rows = await this.deps.db.withScopedTx(
      { organisationIds: [scope.organisationId] },
      (tx) => repo.activity(tx, scope, from, 50),
    );
    const label = await this.labelsFor(
      scope.organisationId,
      rows.map((r) => r.shopper_id),
    );
    return {
      from: from.toISOString(),
      data: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        at: new Date(r.at).toISOString(),
        branchId: r.branch_id,
        branchName: r.branch_name,
        shopperLabel: label(r.shopper_id),
        amountKobo: r.amount_kobo === null ? null : Number(r.amount_kobo),
        reference: r.reference,
        detail: r.detail,
      })),
    };
  }

  async live(actor: StaffIdentity, branchId: string | undefined) {
    const { organisationId, branchIds } = this.liveScope(actor, branchId);
    const now = this.now();
    const day = watDate(now);
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) =>
      this.snapshotIn(tx, { organisationId, branchIds }, watDayRange(day, day), now),
    );
  }

  /** GET /v1/admin/overview (SA-02, SA-06): today across every store, offline exit phones, alerts. */
  async overview() {
    const now = this.now();
    const day = watDayRange(watDate(now), watDate(now));
    return this.deps.db.withPlatformTx(async (tx) => {
      const snapshot = await this.snapshotIn(
        tx,
        { organisationId: null, branchIds: null },
        day,
        now,
      );
      const p = await repo.platformToday(tx, day, now);
      return {
        ...snapshot,
        errorRatePct: errorRate(p.errors, p.sessions),
        errorRateAlertPct: ERROR_RATE_ALERT_PCT,
        organisations: p.stores.map(({ errors, sessions, ...o }) => ({
          ...o,
          errorRatePct: errorRate(errors, sessions),
        })),
        ...(this.deps.platform && {
          platform: await this.deps.platform.platformSwitchStateIn(tx),
        }),
      };
    });
  }

  private async snapshotIn(
    tx: Tx,
    scope: { organisationId: string | null; branchIds: readonly string[] | null },
    day: { start: Date; endExclusive: Date },
    now: Date,
  ) {
    const t = await repo.today(tx, scope, day, now);
    const organisationId = scope.organisationId;
    // Store pages compare with the same weekday last week up to this time of day, and list the
    // branches in view; the platform overview has neither.
    const store =
      organisationId === null
        ? undefined
        : {
            lastWeek: await repo.today(
              tx,
              scope,
              {
                start: new Date(day.start.getTime() - WEEK_MS),
                endExclusive: new Date(
                  Math.min(now.getTime(), day.endExclusive.getTime()) - WEEK_MS,
                ),
              },
              now,
            ),
            branches: await repo.branchRows(
              tx,
              { organisationId, branchIds: scope.branchIds },
              day,
              now,
            ),
          };
    return {
      needsAction: await repo.needsAction(tx, scope),
      today: {
        salesKobo: t.salesKobo,
        receipts: t.receipts,
        shoppers: t.shoppers,
        exitChecks: t.exitChecks,
        mismatches: t.mismatches,
      },
      shoppersInStore: t.shoppersInStore,
      paymentsConfirming: t.paymentsConfirming,
      exitDevices: await repo.exitDevices(tx, scope, now),
      ...(store && {
        sameDayLastWeek: {
          salesKobo: store.lastWeek.salesKobo,
          receipts: store.lastWeek.receipts,
          shoppers: store.lastWeek.shoppers,
        },
        branches: store.branches,
      }),
    };
  }
}
