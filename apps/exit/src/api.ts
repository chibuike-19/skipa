// The exit app's API client (brief §4): the per-surface httpOnly session cookie
// (`credentials: 'include'`, AD §5), X-Skipa-Client, request IDs, and every failure recorded for
// GlitchTip (path, status, request ID only).
import { reportApiError } from '@skipa/analytics/monitoring';
import { ApiError, createApiClient } from '@skipa/api-client';
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

import pkg from '../package.json' with { type: 'json' };
import { connection } from './features/connection/connection.ts';

export const APP = 'exit' as const;
export const APP_VERSION = pkg.version;

/** The heartbeat reports its own outcome to the connectivity controller. */
const HEARTBEAT_PATH = '/v1/exit/heartbeat';

export const api = createApiClient({
  baseUrl: import.meta.env.VITE_API_URL,
  app: APP,
  version: APP_VERSION,
  // The API binds sign-in to this browser's device (AUTH-001 "device token required" without it).
  device: { storageKey: 'skipa.exit.device', appVersion: `exit@${APP_VERSION}` },
  onError: reportApiError,
  // Every request tells the connectivity controller whether Skipa answered (EX-10): any HTTP
  // response means reachable; a network failure counts towards pausing checks.
  fetch: async (request) => {
    const counted = !new URL(request.url).pathname.endsWith(HEARTBEAT_PATH);
    try {
      const response = await globalThis.fetch(request);
      if (counted) connection.requestSucceeded();
      return response;
    } catch (error) {
      if (counted && !request.signal.aborted) connection.requestFailed();
      throw error;
    }
  },
});

// Why the checker is going back to sign-in, so it can say so (Exit-F01): the server ended the
// session (12 hours or revoked elsewhere: "Your shift session ended"), or they handed over.
export type SignInNotice = 'ended' | 'handedOver';
let notice: SignInNotice | null = null;
export function markSessionEnded(): void {
  notice ??= 'ended';
}
export function markHandedOver(): void {
  notice = 'handedOver';
}
/** The notice, once. */
export function takeSignInNotice(): SignInNotice | null {
  const n = notice;
  notice = null;
  return n;
}

/** Query key of the staff session (session.ts). Kept here so the cache can clear it. */
export const SESSION_KEY = ['session'] as const;

export function createQueryClient(): QueryClient {
  // Session ended on the server (expired, revoked, signed out elsewhere): forget it here too, and
  // the signed-in layout sends the user to sign-in (RB-06).
  const onError = (error: unknown) => {
    if (error instanceof ApiError && error.code === 'AUTH-001') {
      // Only a session that existed can have ended (not the signed-out start-up probe).
      if (queryClient.getQueryData(SESSION_KEY)) markSessionEnded();
      queryClient.setQueryData(SESSION_KEY, null);
    }
  };
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        // Retry only what can succeed on retry: dropped connections and server faults.
        retry: (count, error) =>
          error instanceof ApiError &&
          (error.kind === 'network' || (error.status ?? 0) >= 500) &&
          count < 2,
        staleTime: 30_000,
        refetchOnWindowFocus: false,
      },
      mutations: { retry: false },
    },
  });
  return queryClient;
}
