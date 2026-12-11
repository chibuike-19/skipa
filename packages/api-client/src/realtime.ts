// Live updates (AD §6.11, §8.2): server-sent events from GET /v1/stream, with polling as the
// fallback. Polling runs from the start and whenever the stream is not open (no EventSource, a
// proxy that buffers, a dropped connection) and stops while the stream is open. Events carry IDs;
// callers refetch the resource (e.g. invalidate ['order', id]) rather than trust event payloads.
//
// Guests: EventSource cannot send X-Skipa-Device, so each connection first swaps the device token
// for a one-minute ticket (`ticket` below). EventSource's own reconnect would reuse the expired
// URL, so with tickets this module reconnects itself, resuming from the last event.
import type { components } from './generated/schema.ts';

export type RealtimeEvent = components['schemas']['RealtimeEvent'];
export type RealtimeEventType = RealtimeEvent['type'];

export const REALTIME_EVENT_TYPES = [
  'order.updated',
  'receipt.issued',
  'exit.check_recorded',
  'exit.device_status',
  'refund.updated',
  'ticket.message',
  'ticket.updated',
  'alert.raised',
  'live.counters',
  'branch.status',
  'catalogue.updated',
  'platform.switched',
] as const satisfies readonly RealtimeEventType[];

// Fails to compile if the contract adds an event type this list does not have.
type AssertNone<T extends never> = T;
export type AllRealtimeTypesListed = AssertNone<
  Exclude<RealtimeEventType, (typeof REALTIME_EVENT_TYPES)[number]>
>;

export const POLL_INTERVAL_MS = 3_000;

/** Waits between connections that use tickets: doubling, and back to the first once one opens. */
export const RECONNECT_MIN_MS = 3_000;
export const RECONNECT_MAX_MS = 60_000;

export interface RealtimeOptions {
  /**
   * The API's origin. Empty or missing (local mocks with no .env) means the page's own origin, as
   * the API client does for every other request.
   */
  baseUrl: string | undefined;
  /** e.g. ['order:<id>'] or ['branch:<id>']; empty for the caller's own device and shopper. */
  channels: readonly string[];
  onEvent: (event: RealtimeEvent) => void;
  /**
   * Every time the stream opens: refetch once. What happened between loading the screen (or losing
   * the connection) and now may have been missed.
   */
  onOpen?: () => unknown;
  /** Fallback: refetch what the events would have told you about. */
  poll?: () => unknown;
  pollIntervalMs?: number;
  /** Poll while the stream is open too, for a screen that needs events the API does not send yet. */
  alwaysPoll?: boolean;
  /**
   * A fresh stream ticket (POST /v1/stream/tickets), asked for before every connection. Null when
   * this browser has no device: the stream then opens on the cookie alone.
   */
  ticket?: () => Promise<string | null>;
  /** For tests; defaults to the global EventSource when there is one. */
  EventSourceImpl?: typeof EventSource | undefined;
}

export interface RealtimeSubscription {
  close(): void;
  /** 'open' while events stream; 'polling' while the fallback runs. */
  readonly mode: 'open' | 'polling';
}

const isEvent = (value: unknown): value is RealtimeEvent =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as RealtimeEvent).id === 'string' &&
  typeof (value as RealtimeEvent).type === 'string' &&
  typeof (value as RealtimeEvent).at === 'string' &&
  typeof (value as RealtimeEvent).data === 'object';

export function subscribeRealtime(options: RealtimeOptions): RealtimeSubscription {
  const interval = options.pollIntervalMs ?? POLL_INTERVAL_MS;
  const Impl = 'EventSourceImpl' in options ? options.EventSourceImpl : globalThis.EventSource;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryMs = RECONNECT_MIN_MS;
  let source: EventSource | undefined;
  let lastEventId: string | undefined;
  let connecting = false;
  let closed = false;
  let mode: 'open' | 'polling' = 'polling';

  const startPolling = () => {
    mode = 'polling';
    if (pollTimer !== undefined || options.poll === undefined) return;
    pollTimer = setInterval(() => void options.poll?.(), interval);
  };
  const opened = () => {
    mode = 'open';
    retryMs = RECONNECT_MIN_MS;
    void options.onOpen?.();
    if (options.alwaysPoll === true) return;
    clearInterval(pollTimer);
    pollTimer = undefined;
  };

  const open = (Source: typeof EventSource, ticket: string | null) => {
    const base =
      options.baseUrl === undefined || options.baseUrl === ''
        ? globalThis.location.origin
        : options.baseUrl;
    const url = new URL('/v1/stream', base);
    if (options.channels.length > 0) url.searchParams.set('channels', options.channels.join(','));
    if (ticket !== null) url.searchParams.set('ticket', ticket);
    if (lastEventId !== undefined) url.searchParams.set('lastEventId', lastEventId);
    const current = new Source(url.href, { withCredentials: true });
    source = current;
    current.addEventListener('open', opened);
    current.addEventListener('error', () => {
      startPolling();
      if (options.ticket === undefined || source !== current) return;
      current.close();
      source = undefined;
      retryLater(Source);
    });
    for (const type of REALTIME_EVENT_TYPES) {
      current.addEventListener(type, (message) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse((message as MessageEvent<string>).data);
        } catch {
          return;
        }
        if (!isEvent(parsed)) return;
        lastEventId = parsed.id;
        options.onEvent(parsed);
      });
    }
  };

  const connect = async (Source: typeof EventSource) => {
    if (closed || connecting || source !== undefined) return;
    clearTimeout(retryTimer);
    retryTimer = undefined;
    connecting = true;
    let ticket: string | null;
    try {
      ticket = (await options.ticket?.()) ?? null;
    } catch {
      // No signal, or too many tickets: polling covers it until the next try.
      retryLater(Source);
      return;
    } finally {
      connecting = false;
    }
    if (!isClosed()) open(Source, ticket);
  };
  // Read through a function: it can close while a ticket is on its way.
  const isClosed = () => closed;

  function retryLater(Source: typeof EventSource) {
    if (closed || retryTimer !== undefined) return;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      void connect(Source);
    }, retryMs);
    retryMs = Math.min(retryMs * 2, RECONNECT_MAX_MS);
  }

  // No window in Node.
  const page = (globalThis as { window?: Window }).window;
  // Back online: reconnect now rather than wait out the pause.
  const online = () => {
    retryMs = RECONNECT_MIN_MS;
    if (Impl !== undefined) void connect(Impl);
  };

  startPolling();
  if (Impl !== undefined) {
    if (options.ticket === undefined) open(Impl, null);
    else {
      void connect(Impl);
      page?.addEventListener('online', online);
    }
  }

  return {
    close() {
      closed = true;
      source?.close();
      source = undefined;
      clearInterval(pollTimer);
      pollTimer = undefined;
      clearTimeout(retryTimer);
      if (options.ticket !== undefined) page?.removeEventListener('online', online);
    },
    get mode() {
      return mode;
    },
  };
}
