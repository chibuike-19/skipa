// PostHog Cloud EU (AD §9.2): a forwarded copy of our own analytics events for funnels and
// retention. Person profiles off (anonymous events), no session replay (AN-07).
import { callProvider, type Fetch } from './http.ts';

export interface PosthogEvent {
  event: string;
  distinctId: string;
  timestamp: string;
  properties: Record<string, unknown>;
}

export interface PosthogClient {
  capture(batch: PosthogEvent[]): Promise<void>;
}

export class PosthogHttp implements PosthogClient {
  private readonly apiKey: string;
  private readonly host: string;
  private readonly fetchImpl: Fetch;

  constructor(options: { apiKey: string; host: string; fetch?: Fetch }) {
    this.apiKey = options.apiKey;
    this.host = options.host.replace(/\/$/, '');
    this.fetchImpl = options.fetch ?? fetch;
  }

  async capture(batch: PosthogEvent[]): Promise<void> {
    if (batch.length === 0) return;
    await callProvider(
      'posthog',
      this.fetchImpl,
      `${this.host}/batch/`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: this.apiKey,
          batch: batch.map((e) => ({
            event: e.event,
            distinct_id: e.distinctId,
            timestamp: e.timestamp,
            properties: { ...e.properties, $process_person_profile: false },
          })),
        }),
      },
      15_000,
    );
  }
}
