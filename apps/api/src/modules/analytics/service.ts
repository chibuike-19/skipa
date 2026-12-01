// Server-side analytics events (AD §9.1, brief §17). Standard properties come from the request
// context; never names, phone numbers or emails (AN-06). An analytics failure never breaks the
// business flow: each insert runs in a savepoint and errors are logged, not thrown.
import type { ServerEventName, ServerEventProperty } from '@skipa/contracts/events';

import { currentRequestId } from '../../platform/context.ts';
import type { Tx } from '../../platform/db.ts';
import type { Logger } from '../../platform/logger.ts';
import * as repo from './repo.ts';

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
