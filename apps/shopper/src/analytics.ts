// The shopper's analytics (brief §14, AD §9.2): one tracker for the app. Events wait in the Dexie
// outbox (loaded after first paint, so it is outside the first-load budget) and go to
// POST /v1/events in batches. The shopping session and branch are added from the current visit.
import { createTracker, memoryOutbox, type TrackContext } from '@skipa/analytics/track';
import type { ClientEventName, EventProperties } from '@skipa/analytics/plan';
import type { Schema } from '@skipa/api-client';
import { useEffect } from 'react';

import { api } from './api.ts';

let context: TrackContext = {};

/** The visit in progress (check-in), added to every event until it changes. */
export function setTrackContext(next: TrackContext): void {
  context = { ...context, ...next };
}

const outbox =
  typeof indexedDB === 'undefined'
    ? memoryOutbox()
    : new Promise<void>((resolve) => setTimeout(resolve, 0))
        .then(() => import('@skipa/analytics/outbox-dexie'))
        .then((m) => m.dexieOutbox())
        .catch(() => memoryOutbox());

export const tracker = createTracker({
  async send(events) {
    // The contract types `properties` as an open object; the plan has already checked them.
    const body = { events } as unknown as Schema<'EventBatch'>;
    const { response } = await api.POST('/v1/events', { body });
    if (!response.ok) throw new Error(`events: ${String(response.status)}`);
  },
  outbox,
  context: () => context,
  strict: import.meta.env.DEV,
});

export function track<N extends ClientEventName>(
  name: N,
  properties: EventProperties<N>,
  ctx?: TrackContext,
): void {
  tracker.track(name, properties, ctx);
}

/** skipa_home_viewed when a Skipa home tab opens (AD §9.1). */
export function useTabViewed(tab: 'home' | 'stores' | 'support' | 'profile'): void {
  useEffect(() => {
    track('skipa_home_viewed', { tab }, { screen: tab });
  }, [tab]);
}
