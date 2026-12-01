// Connectivity controller (D-16, EX-10, brief §10, AD §8): exit checks need the internet, so the
// app pauses checks when it can't reach Skipa and comes back by itself. Three signals:
//   - the browser's online/offline events (navigator.onLine),
//   - a heartbeat to POST /v1/exit/heartbeat every 15 s,
//   - the outcome of every other API request.
// It pauses after two failed requests in a row, or 20 s without a heartbeat acknowledgement, or
// when the browser says it is offline. While paused it sends a heartbeat every 5 s (and at once
// when the browser comes back online), showing "Reconnecting…" while it waits; one acknowledged
// heartbeat returns it to the scanner. There is no queue: nothing is checked while paused.

export type ConnectionState = 'online' | 'offline' | 'reconnecting';

export interface ConnectionSnapshot {
  state: ConnectionState;
  /** When checks paused (for "went offline at 14:52"), null while online. */
  offlineSince: Date | null;
}

export const HEARTBEAT_MS = 15_000;
/** Paused when the last acknowledgement is older than this (brief §10). */
export const ACK_TIMEOUT_MS = 20_000;
/** Heartbeats while paused, so checks come back soon after the signal does. */
export const RETRY_MS = 5_000;
/** A heartbeat that hasn't answered by now has failed. */
export const HEARTBEAT_TIMEOUT_MS = 10_000;
export const FAILURES_TO_PAUSE = 2;
const WATCH_MS = 1_000;

export interface ControllerOptions {
  /** Sends one heartbeat; resolves true when the API answered (any HTTP status). */
  heartbeat: (signal: AbortSignal) => Promise<boolean>;
  /** navigator.onLine at start. */
  online?: boolean;
  now?: () => number;
}

export class ConnectionController {
  private snapshot: ConnectionSnapshot = { state: 'online', offlineSince: null };
  private readonly listeners = new Set<() => void>();
  private readonly heartbeatFn: ControllerOptions['heartbeat'];
  private readonly now: () => number;
  private lastAck: number;
  private failures = 0;
  private inFlight: AbortController | null = null;
  private nextBeat: ReturnType<typeof setTimeout> | null = null;
  private watch: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(options: ControllerOptions) {
    this.heartbeatFn = options.heartbeat;
    this.now = options.now ?? Date.now;
    this.lastAck = this.now();
    if (options.online === false) this.pause();
  }

  // ---- store (useSyncExternalStore) ----

  get = (): ConnectionSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(state: ConnectionState): void {
    if (state === this.snapshot.state) return;
    const offlineSince =
      state === 'online' ? null : (this.snapshot.offlineSince ?? new Date(this.now()));
    this.snapshot = { state, offlineSince };
    for (const l of this.listeners) l();
  }

  // ---- lifecycle ----

  /** Starts the heartbeat (once signed in: it needs the checker's session). */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastAck = this.now();
    this.watch = setInterval(() => {
      if (this.snapshot.state === 'online' && this.now() - this.lastAck >= ACK_TIMEOUT_MS)
        this.pause();
    }, WATCH_MS);
    void this.beat();
  }

  stop(): void {
    this.running = false;
    if (this.watch !== null) clearInterval(this.watch);
    if (this.nextBeat !== null) clearTimeout(this.nextBeat);
    this.watch = null;
    this.nextBeat = null;
    this.inFlight?.abort();
    this.inFlight = null;
  }

  // ---- signals ----

  /** An API request got an answer (any status): Skipa is reachable. */
  requestSucceeded(): void {
    this.failures = 0;
    // Paused: confirm with a heartbeat before scanning again (AD §8: "confirms one heartbeat").
    if (this.snapshot.state === 'offline') void this.beat();
  }

  /** An API request failed at the network level. */
  requestFailed(): void {
    this.failures += 1;
    if (this.failures >= FAILURES_TO_PAUSE) this.pause();
  }

  browserOffline(): void {
    this.pause();
  }

  browserOnline(): void {
    if (this.snapshot.state !== 'online') void this.beat();
  }

  /** "Try again" on the no-connection screen. */
  retry(): void {
    if (this.snapshot.state === 'offline') void this.beat();
  }

  // ---- internals ----

  private isRunning(): boolean {
    return this.running;
  }

  private pause(): void {
    this.set('offline');
    // While paused, keep trying (unless a heartbeat is already on its way).
    if (this.running && this.inFlight === null) this.schedule(RETRY_MS);
  }

  private schedule(ms: number): void {
    if (this.nextBeat !== null) clearTimeout(this.nextBeat);
    this.nextBeat = setTimeout(() => {
      this.nextBeat = null;
      void this.beat();
    }, ms);
  }

  private async beat(): Promise<void> {
    if (!this.running || this.inFlight !== null) return;
    if (this.nextBeat !== null) clearTimeout(this.nextBeat);
    this.nextBeat = null;
    if (this.snapshot.state === 'offline') this.set('reconnecting');
    const abort = new AbortController();
    this.inFlight = abort;
    const timeout = setTimeout(() => {
      abort.abort();
    }, HEARTBEAT_TIMEOUT_MS);
    const ok = await this.heartbeatFn(abort.signal)
      .catch(() => false)
      .finally(() => {
        clearTimeout(timeout);
        this.inFlight = null;
      });
    // stop() may have run while the heartbeat was on its way.
    if (!this.isRunning()) return;
    if (ok) {
      this.lastAck = this.now();
      this.failures = 0;
      this.set('online');
      this.schedule(HEARTBEAT_MS);
    } else {
      this.failures += 1;
      if (this.snapshot.state !== 'online' || this.failures >= FAILURES_TO_PAUSE) this.pause();
      else this.schedule(HEARTBEAT_MS);
    }
  }
}
