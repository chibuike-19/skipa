// The app's one connectivity controller (EX-10) and its React hook. The heartbeat starts with the
// signed-in layout (it needs the checker's session) and stops on sign-out.
import { useEffect, useSyncExternalStore } from 'react';

import { ConnectionController, type ConnectionSnapshot } from './controller.ts';

/** Filled in by heartbeat.ts once the API client exists (it imports this module). */
let send: (signal: AbortSignal) => Promise<boolean> = () => Promise.resolve(true);

export function setHeartbeat(fn: typeof send): void {
  send = fn;
}

export const connection = new ConnectionController({
  heartbeat: (signal) => send(signal),
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
});

export function useConnection(): ConnectionSnapshot {
  return useSyncExternalStore(connection.subscribe, connection.get, connection.get);
}

/** Runs the heartbeat and listens to the browser while mounted (the signed-in layout). */
export function useConnectionMonitor(): void {
  useEffect(() => {
    const offline = () => {
      connection.browserOffline();
    };
    const online = () => {
      connection.browserOnline();
    };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    connection.start();
    return () => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      connection.stop();
    };
  }, []);
}
