// Staff session (brief §4, RB-01): GET /v1/auth/session answers who is signed in on this surface;
// AUTH-001 means nobody is. Routes under `_app` require a session and send everyone else to
// /sign-in, coming back to where they were afterwards.
import { ApiError, unwrap, type Schema } from '@skipa/api-client';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, SESSION_KEY, SIGN_IN_STATE_KEY, type SignInState } from './api.ts';

export type StaffMe = Schema<'StaffMe'>;

export const sessionQuery = queryOptions({
  queryKey: SESSION_KEY,
  queryFn: async (): Promise<StaffMe | null> => {
    try {
      return await unwrap(api.GET('/v1/auth/session'));
    } catch (error) {
      if (error instanceof ApiError && error.code === 'AUTH-001') return null;
      throw error;
    }
  },
  staleTime: 5 * 60_000,
});

const NO_STATE: SignInState = { secondStep: false, ended: false };

/** What sign-in needs to know besides the session (api.ts); read without fetching. */
export const signInStateQuery = queryOptions({
  queryKey: SIGN_IN_STATE_KEY,
  queryFn: () => NO_STATE,
  initialData: NO_STATE,
  staleTime: Infinity,
});

export function useSignInState(): SignInState {
  return useQuery(signInStateQuery).data;
}

/** The signed-in staff member; null once the session has ended (the layout then redirects). */
export function useStaff(): StaffMe | null {
  return useQuery(sessionQuery).data ?? null;
}

export function useSignOut(): () => Promise<void> {
  const queryClient = useQueryClient();
  return async () => {
    try {
      await unwrap(api.POST('/v1/auth/sign-out'));
    } finally {
      // Signed out locally even if the request failed: the cookie expires on its own.
      queryClient.setQueryData(sessionQuery.queryKey, null);
      queryClient.setQueryData(SIGN_IN_STATE_KEY, NO_STATE);
      queryClient.removeQueries({
        predicate: (q) => q.queryKey[0] !== 'session' && q.queryKey[0] !== SIGN_IN_STATE_KEY[0],
      });
    }
  };
}

/** Signed in all the way (after the second step, if any): forget the sign-in notices. */
export function clearSignInState(queryClient: ReturnType<typeof useQueryClient>): void {
  queryClient.setQueryData(SIGN_IN_STATE_KEY, NO_STATE);
}
