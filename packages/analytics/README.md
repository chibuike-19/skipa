# packages/analytics

**Owner:** frontend agent.

| Entry                                   | What it does                                                                                                                                                                                                |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@skipa/analytics/plan`                 | The client side of the tracking plan (AD §9.1): event names and their extra properties. Anything else is dropped; personal data (names, phones, emails, card numbers, locations) is refused (AN-06, NF-29). |
| `@skipa/analytics/track`                | `createTracker()`: batches of up to 20 or every 5 s to `POST /v1/events`, kept in an outbox until accepted, retried with backoff, on `online` and when the page is hidden.                                  |
| `@skipa/analytics/outbox-dexie`         | The outbox in IndexedDB (Dexie), so events survive closing the app offline. Load it after first paint.                                                                                                      |
| `@skipa/analytics/scrub`, `/monitoring` | GlitchTip through the API tunnel, with personal data scrubbed.                                                                                                                                              |

Standard properties (device, app, version, network, organisation…) are added by the API (AN-02).
Money and state events are server-side only (AN-01) and are not in this plan.
