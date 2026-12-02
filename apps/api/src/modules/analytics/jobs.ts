// Worker side of analytics (AD §9.2): monthly partitions kept three months ahead and dropped after
// 24 months (AN-11), and a copy of new events forwarded to PostHog every 5 minutes with the monthly
// cap (AN-07). The forwarder only moves its cursor after PostHog accepted a batch, so a failure
// sends the same events again next time (PostHog de-duplicates on the event uuid).
import { distinctIdOf, forwardDecision } from '@skipa/domain/analytics';
import { watDate } from '@skipa/domain/time';

import type { PosthogClient, PosthogEvent } from '../../integrations/posthog.ts';
import type { Database } from '../../platform/db.ts';
import type { Logger } from '../../platform/logger.ts';
import * as repo from './repo.ts';

const BATCH = 500;
const MAX_BATCHES = 20;

export interface AnalyticsJobDeps {
  db: Database;
  logger: Logger;
  /** Undefined when PostHog is not configured: nothing is forwarded. */
  posthog?: PosthogClient | undefined;
  /** Events a month; 0 means no cap. */
  monthlyCap: number;
  now?: () => Date;
}

export function createAnalyticsJobs(deps: AnalyticsJobDeps) {
  const now = deps.now ?? (() => new Date());

  async function maintainPartitions() {
    const result = await deps.db.withPlatformTx((tx) => repo.maintainPartitions(tx, 3, 24));
    deps.logger.info(
      { event: 'analytics.partitions', ...result },
      'analytics partitions maintained',
    );
    return result;
  }

  async function forwardPosthog() {
    const posthog = deps.posthog;
    if (!posthog) return { forwarded: 0, skipped: 0 };
    let forwarded = 0;
    let skipped = 0;
    for (let i = 0; i < MAX_BATCHES; i += 1) {
      const done = await deps.db.withPlatformTx(async (tx) => {
        const month = `${watDate(now()).slice(0, 7)}-01`;
        const state = await repo.lockForwardState(tx, now(), month);
        const events = await repo.eventsAfter(
          tx,
          { receivedAt: state.lastReceivedAt, id: state.lastId },
          BATCH,
        );
        const last = events.at(-1);
        if (!last) return true;
        let count = state.monthCount;
        const batch: PosthogEvent[] = [];
        for (const e of events) {
          if (
            !forwardDecision({
              source: e.source,
              id: e.id,
              monthCount: count,
              monthlyCap: deps.monthlyCap,
            })
          ) {
            skipped += 1;
            continue;
          }
          count += 1;
          batch.push({
            event: e.event_name,
            distinctId: distinctIdOf({
              shopperId: e.shopper_id,
              deviceId: e.device_id,
              userId: e.user_id,
            }),
            timestamp: new Date(e.occurred_at).toISOString(),
            properties: {
              ...e.properties,
              $insert_id: e.id,
              source: e.source,
              app: e.app,
              app_version: e.app_version,
              platform: e.platform,
              device: e.device,
              browser: e.browser,
              network_type: e.network_type,
              screen: e.screen,
              session_id: e.session_id,
              organisation_id: e.organisation_id,
              branch_id: e.branch_id,
            },
          });
        }
        await posthog.capture(batch);
        forwarded += batch.length;
        await repo.saveForwardState(tx, {
          lastReceivedAt: last.receivedAt,
          lastId: last.id,
          month,
          monthCount: count,
        });
        return events.length < BATCH;
      });
      if (done) break;
    }
    deps.logger.info(
      { event: 'analytics.forwarded', forwarded, skipped },
      'events forwarded to PostHog',
    );
    return { forwarded, skipped };
  }

  return {
    'analytics.partitions_maintain': async () => {
      await maintainPartitions();
    },
    'analytics.forward_posthog': async () => {
      await forwardPosthog();
    },
  } as const;
}
