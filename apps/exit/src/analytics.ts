// Exit mode's analytics (brief §14, AD §9.2): only the first-shift tour events, which the API takes
// from a staff session since SKP-22. Exit mode is online only and keeps no queue (D-16), so events
// wait in memory and go to POST /v1/events in batches; a tab closed before a batch goes loses it.
import { createTracker } from '@skipa/analytics/track';
import type { ClientEventName, EventProperties } from '@skipa/analytics/plan';
import type { Schema } from '@skipa/api-client';

import { api } from './api.ts';

export const tracker = createTracker({
  async send(events) {
    // The contract types `properties` as an open object; the plan has already checked them.
    const body = { events } as unknown as Schema<'EventBatch'>;
    const { response } = await api.POST('/v1/events', { body });
    if (!response.ok) throw new Error(`events: ${String(response.status)}`);
  },
  context: () => ({ screen: 'scan' }),
  strict: import.meta.env.DEV,
});

export function track<N extends ClientEventName>(name: N, properties: EventProperties<N>): void {
  tracker.track(name, properties);
}
