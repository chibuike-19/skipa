// track(): client analytics for the four apps (AD §9.2, brief §14). Events are checked against the
// plan, written to an outbox, and sent to POST /v1/events in batches of up to 20 or every 5 s.
// A batch that fails stays in the outbox and is retried with backoff, when the phone comes back
// online, or the next time the app opens (iOS has no Background Sync). Nothing is lost offline.
import { assertSafeProperties, type ClientEventName, type EventProperties } from './plan.ts';

/** The contract's ClientEvent. */
export interface ClientEvent {
  clientEventId: string;
  name: ClientEventName;
  occurredAt: string;
  sessionId: string | null;
  branchId: string | null;
  screen?: string;
  networkType?: string;
  properties: Record<string, string | number | boolean | null>;
}

/** Where events wait until the API has them. The Dexie outbox keeps them across app restarts. */
export interface Outbox {
  add(event: ClientEvent): Promise<void>;
  /** Oldest first. */
  peek(limit: number): Promise<ClientEvent[]>;
  remove(ids: readonly string[]): Promise<void>;
  count(): Promise<number>;
}

export function memoryOutbox(): Outbox {
  const events: ClientEvent[] = [];
  return {
    add: (e) => {
      events.push(e);
      return Promise.resolve();
    },
    peek: (limit) => Promise.resolve(events.slice(0, limit)),
    remove: (ids) => {
      const gone = new Set(ids);
      for (let i = events.length - 1; i >= 0; i--) {
        const e = events[i];
        if (e !== undefined && gone.has(e.clientEventId)) events.splice(i, 1);
      }
      return Promise.resolve();
    },
    count: () => Promise.resolve(events.length),
  };
}

export interface TrackContext {
  sessionId?: string | null;
  branchId?: string | null;
  screen?: string;
}

export interface TrackerOptions {
  /** POST /v1/events with { events }. Must throw when the batch was not accepted. */
  send: (events: ClientEvent[]) => Promise<void>;
  /** Defaults to memory; apps pass the Dexie outbox (loaded after first paint). */
  outbox?: Outbox | Promise<Outbox>;
  /** Shopping session, branch and screen at the time of the event. */
  context?: () => TrackContext;
  batchSize?: number;
  intervalMs?: number;
  /** Longest wait between retries after failures. */
  maxBackoffMs?: number;
  now?: () => Date;
  uuid?: () => string;
  /** Development and tests: throw on personal data instead of dropping the event. */
  strict?: boolean;
  onDropped?: (name: string, reason: string) => void;
}

export interface Tracker {
  track<N extends ClientEventName>(
    name: N,
    properties: EventProperties<N>,
    context?: TrackContext,
  ): void;
  /** Send everything waiting now (also called on `online` and when the page is hidden). */
  flush(): Promise<void>;
  /** Stop timers and listeners (tests, hot reload). */
  stop(): void;
}

/** The contract allows 100 per batch; the plan sends up to 20 (AD §9.2). */
const MAX_PER_REQUEST = 100;

function networkType(): string | undefined {
  const nav = globalThis.navigator as
    (Navigator & { connection?: { effectiveType?: string } }) | undefined;
  if (nav === undefined) return undefined;
  if (!nav.onLine) return 'offline';
  return nav.connection?.effectiveType;
}

export function createTracker(options: TrackerOptions): Tracker {
  const batchSize = options.batchSize ?? 20;
  const intervalMs = options.intervalMs ?? 5_000;
  const maxBackoffMs = options.maxBackoffMs ?? 60_000;
  const now = options.now ?? (() => new Date());
  const uuid = options.uuid ?? (() => crypto.randomUUID());
  const outbox = Promise.resolve(options.outbox ?? memoryOutbox());

  let timer: ReturnType<typeof setTimeout> | undefined;
  let backoff = intervalMs;
  let sending: Promise<void> | undefined;
  let waiting = 0;

  function schedule(delay: number): void {
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      void flush();
    }, delay);
  }

  async function sendAll(): Promise<void> {
    const box = await outbox;
    for (;;) {
      const batch = await box.peek(MAX_PER_REQUEST);
      if (batch.length === 0) {
        backoff = intervalMs;
        return;
      }
      try {
        await options.send(batch);
      } catch {
        // Keep the events; try again later, waiting longer each time.
        backoff = Math.min(backoff * 2, maxBackoffMs);
        schedule(backoff);
        return;
      }
      await box.remove(batch.map((e) => e.clientEventId));
      waiting = Math.max(0, waiting - batch.length);
    }
  }

  function flush(): Promise<void> {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    sending ??= sendAll().finally(() => {
      sending = undefined;
    });
    return sending;
  }

  function track<N extends ClientEventName>(
    name: N,
    properties: EventProperties<N>,
    context?: TrackContext,
  ): void {
    let clean: ClientEvent['properties'];
    try {
      clean = assertSafeProperties(name, properties);
    } catch (error) {
      if (options.strict === true) throw error;
      options.onDropped?.(name, error instanceof Error ? error.message : 'unsafe');
      return;
    }
    const ctx = { ...options.context?.(), ...context };
    const event: ClientEvent = {
      clientEventId: uuid(),
      name,
      occurredAt: now().toISOString(),
      sessionId: ctx.sessionId ?? null,
      branchId: ctx.branchId ?? null,
      ...(ctx.screen === undefined ? {} : { screen: ctx.screen }),
      ...(networkType() === undefined ? {} : { networkType: networkType() }),
      properties: clean,
    };
    waiting += 1;
    void outbox
      .then((box) => box.add(event))
      .then(() => {
        if (waiting >= batchSize) void flush();
        else schedule(intervalMs);
      });
  }

  const onOnline = (): void => void flush();
  const onHidden = (): void => {
    if (document.visibilityState === 'hidden') void flush();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onHidden);
  }
  // Events left from an earlier visit go out shortly after start-up.
  schedule(intervalMs);

  return {
    track,
    flush,
    stop() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onOnline);
        document.removeEventListener('visibilitychange', onHidden);
      }
    },
  };
}
