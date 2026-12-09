// The admin app's API client (brief §4): the per-surface httpOnly session cookie
// (`credentials: 'include'`, AD §5), X-Skipa-Client, request IDs, and every failure recorded for
// GlitchTip (path, status, request ID only).
import { reportApiError } from '@skipa/analytics/monitoring';
import { ApiError, createApiClient } from '@skipa/api-client';
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

import pkg from '../package.json' with { type: 'json' };

export const APP = 'admin' as const;
export const APP_VERSION = pkg.version;

export const api = createApiClient({
  baseUrl: import.meta.env.VITE_API_URL,
  app: APP,
  version: APP_VERSION,
  // The API binds sign-in to this browser's device (AUTH-001 "device token required" without it).
  device: { storageKey: 'skipa.admin.device', appVersion: `admin@${APP_VERSION}` },
  onError: reportApiError,
});

/** Query key of the staff session (session.ts). Kept here so the cache can clear it. */
export const SESSION_KEY = ['session'] as const;

/**
 * Sign-in state the session alone doesn't tell (session.ts): `secondStep` once any call answers
 * AUTH-009 (the TOTP step is still to come: the session read itself succeeds meanwhile), and
 * `ended` when the server ended a session this tab was using (30 minutes idle, SA-01).
 */
export const SIGN_IN_STATE_KEY = ['sign-in-state'] as const;
export interface SignInState {
  secondStep: boolean;
  ended: boolean;
}

export function createQueryClient(): QueryClient {
  // Session ended on the server (expired, revoked, signed out elsewhere): forget it here too, and
  // the signed-in layout sends the user to sign-in (RB-06). AUTH-009: the second step is pending.
  const onError = (error: unknown) => {
    if (!(error instanceof ApiError)) return;
    if (error.code === 'AUTH-001') {
      const hadSession =
        queryClient.getQueryData(SESSION_KEY) !== null &&
        queryClient.getQueryData(SESSION_KEY) !== undefined;
      queryClient.setQueryData(SESSION_KEY, null);
      if (hadSession)
        queryClient.setQueryData<SignInState>(SIGN_IN_STATE_KEY, {
          secondStep: false,
          ended: true,
        });
    } else if (error.code === 'AUTH-009') {
      queryClient.setQueryData<SignInState>(SIGN_IN_STATE_KEY, { secondStep: true, ended: false });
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
