// Server-side analytics events (AD §9.1, brief §17). Standard properties come from the request
// context; never names, phone numbers or emails (AN-06). An analytics failure never breaks the
// business flow: each insert runs in a savepoint and errors are logged, not thrown.
import { currentRequestId } from '../../platform/context.ts';
import type { Tx } from '../../platform/db.ts';
import type { Logger } from '../../platform/logger.ts';
import * as repo from './repo.ts';

/** Server events emitted so far; the full plan arrives with packages/analytics (M6). */
export type ServerEvent =
  | 'registration_completed'
  | 'returning_sign_in_completed'
  | 'staff_invite_accepted'
  | 'staff_invited'
  | 'random_check_rate_changed'
  | 'branch_switched_off'
  | 'branch_switched_on'
  | 'session_started'
  | 'payment_started'
  | 'payment_succeeded'
  | 'payment_failed'
  | 'receipt_issued'
  | 'exit_check_completed'
  | 'exit_device_offline'
  | 'exit_device_online';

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

  async track(
    tx: Tx,
    event: ServerEvent,
    context: EventContext,
    properties: Record<string, string | number | boolean | null> = {},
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
