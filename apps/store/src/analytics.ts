// The dashboard's analytics (brief §14, AD §9.1): `dashboard_viewed` on every screen, and the tour
// events. Sent from the staff session (SKP-22) in batches; the dashboard is online, so events wait
// in memory only.
import { createTracker } from '@skipa/analytics/track';
import type { ClientEventName, EventProperties } from '@skipa/analytics/plan';
import type { Schema } from '@skipa/api-client';

import { api } from './api.ts';
import { isViewingAs } from './features/viewas/viewAs.ts';

export const tracker = createTracker({
  async send(events) {
    // The contract types `properties` as an open object; the plan has already checked them.
    const body = { events } as unknown as Schema<'EventBatch'>;
    const { response } = await api.POST('/v1/events', { body });
    if (!response.ok) throw new Error(`events: ${String(response.status)}`);
  },
  strict: import.meta.env.DEV,
});

export function track<N extends ClientEventName>(
  name: N,
  properties: EventProperties<N>,
  context?: { screen?: string; branchId?: string | null },
): void {
  // A Skipa team member viewing the store isn't the store using its dashboard, and the API
  // refuses writes in a store view (AUTH-008).
  if (isViewingAs()) return;
  tracker.track(name, properties, context);
}
