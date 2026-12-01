// EX-10 / 6.6 AC: "no connection → paused within 20 s and returns by itself".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ACK_TIMEOUT_MS,
  ConnectionController,
  HEARTBEAT_MS,
  HEARTBEAT_TIMEOUT_MS,
  RETRY_MS,
} from './controller.ts';

/** A heartbeat whose answers the test controls: up, down (network error) or hanging. */
function network() {
  let mode: 'up' | 'down' | 'hang' = 'up';
  const calls: number[] = [];
  const heartbeat = vi.fn(
    (signal: AbortSignal) =>
      new Promise<boolean>((resolve) => {
        calls.push(Date.now());
        if (mode === 'up') resolve(true);
        else if (mode === 'down') resolve(false);
        else
          signal.addEventListener('abort', () => {
            resolve(false);
          });
      }),
  );
  return {
    heartbeat,
    calls,
    set: (m: typeof mode) => {
      mode = m;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-01T13:52:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('connectivity controller', () => {
  it('sends a heartbeat at start and every 15 s while online', async () => {
    const net = network();
    const c = new ConnectionController({ heartbeat: net.heartbeat });
    c.start();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 2);
    expect(net.heartbeat).toHaveBeenCalledTimes(3);
    expect(c.get().state).toBe('online');
    c.stop();
  });

  it('a connection that silently stops answering pauses checks within 20 s', async () => {
    const net = network();
    const c = new ConnectionController({ heartbeat: net.heartbeat });
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    net.set('hang');
    await vi.advanceTimersByTimeAsync(ACK_TIMEOUT_MS - 1_000);
    expect(c.get().state).toBe('online');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(c.get().state).not.toBe('online');
    expect(c.get().offlineSince?.toISOString()).toBe('2026-12-01T13:52:20.000Z');
    c.stop();
  });

  it('two failed requests in a row pause checks at once', async () => {
    const net = network();
    const c = new ConnectionController({ heartbeat: net.heartbeat });
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    c.requestFailed();
    expect(c.get().state).toBe('online');
    c.requestSucceeded();
    c.requestFailed();
    expect(c.get().state).toBe('online');
    c.requestFailed();
    expect(c.get().state).toBe('offline');
    c.stop();
  });

  it('the browser going offline pauses checks at once', async () => {
    const net = network();
    const c = new ConnectionController({ heartbeat: net.heartbeat });
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    c.browserOffline();
    expect(c.get().state).toBe('offline');
    c.stop();
  });

  it('while paused it keeps trying, and one acknowledged heartbeat returns it by itself', async () => {
    const net = network();
    const c = new ConnectionController({ heartbeat: net.heartbeat });
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    net.set('down');
    c.browserOffline();
    // Retries every 5 s while the signal is gone: still paused.
    await vi.advanceTimersByTimeAsync(RETRY_MS * 3);
    expect(c.get().state).toBe('offline');
    const tries = net.heartbeat.mock.calls.length;
    expect(tries).toBeGreaterThanOrEqual(4);
    // Signal back: the next retry is acknowledged and checks resume without a tap.
    net.set('up');
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(c.get()).toEqual({ state: 'online', offlineSince: null });
    c.stop();
  });

  it('shows "Reconnecting…" while the confirming heartbeat is on its way', async () => {
    const net = network();
    const c = new ConnectionController({ heartbeat: net.heartbeat });
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    c.browserOffline();
    net.set('hang');
    c.browserOnline();
    expect(c.get().state).toBe('reconnecting');
    // A heartbeat that never answers fails after 10 s: back to paused, still trying.
    await vi.advanceTimersByTimeAsync(HEARTBEAT_TIMEOUT_MS);
    expect(c.get().state).toBe('offline');
    net.set('up');
    c.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(c.get().state).toBe('online');
    c.stop();
  });

  it('a request that gets an answer while paused confirms with a heartbeat first', async () => {
    const net = network();
    const c = new ConnectionController({ heartbeat: net.heartbeat });
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    c.browserOffline();
    const before = net.heartbeat.mock.calls.length;
    c.requestSucceeded();
    expect(net.heartbeat.mock.calls.length).toBe(before + 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(c.get().state).toBe('online');
    c.stop();
  });

  it('starts paused when the browser is offline at start', () => {
    const c = new ConnectionController({ heartbeat: network().heartbeat, online: false });
    expect(c.get().state).toBe('offline');
  });

  it('stop() ends the heartbeat', async () => {
    const net = network();
    const c = new ConnectionController({ heartbeat: net.heartbeat });
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    c.stop();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 4);
    expect(net.heartbeat).toHaveBeenCalledTimes(1);
  });
});
