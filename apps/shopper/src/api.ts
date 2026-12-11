// The shopper app's API client (brief §4): cookies, X-Skipa-Client, request IDs, the device token,
// and every failure recorded for GlitchTip (path, status, request ID only).
import { reportApiError } from '@skipa/analytics/monitoring';
import {
  createApiClient,
  deviceOf,
  subscribeRealtime,
  unwrap,
  type ApiError,
  type RealtimeOptions,
  type RealtimeSubscription,
  type StoredDevice,
} from '@skipa/api-client';
import { QueryClient } from '@tanstack/react-query';

import pkg from '../package.json' with { type: 'json' };

export const APP_VERSION = pkg.version;
export type { StoredDevice };

export const api = createApiClient({
  baseUrl: import.meta.env.VITE_API_URL,
  app: 'shopper',
  version: APP_VERSION,
  // contract: Device.deviceToken "send as X-Skipa-Device". Registered once, before the first
  // sign-in code at the latest (the code is bound to it), and sent with every call after.
  device: { storageKey: 'skipa.device', appVersion: `shopper@${APP_VERSION}` },
  onError: reportApiError,
});

const device = deviceOf(api);

/** This phone's device, or null before it is registered. */
export const storedDevice = (): StoredDevice | null => device?.current() ?? null;

/** Register this phone once (the token is kept); throws when Skipa can't be reached. */
export async function ensureDevice(): Promise<StoredDevice> {
  await device?.ensure();
  const kept = storedDevice();
  if (kept === null) throw new Error('the device could not be registered');
  return kept;
}

/** One minute to open the stream with it: EventSource cannot send the device token itself. */
async function streamTicket(): Promise<string | null> {
  if (storedDevice() === null) return null;
  return (await unwrap(api.POST('/v1/stream/tickets'))).ticket;
}

/**
 * Live updates for this phone. Guests and signed-in shoppers both go through a ticket: an order
 * made before signing in still belongs to the device, and the cookie goes along either way.
 */
export function subscribeLive(
  options: Omit<RealtimeOptions, 'baseUrl' | 'ticket' | 'EventSourceImpl'>,
): RealtimeSubscription {
  return subscribeRealtime({
    ...options,
    baseUrl: import.meta.env.VITE_API_URL,
    ticket: streamTicket,
  });
}

function isApiError(e: unknown): e is ApiError {
  return typeof e === 'object' && e !== null && 'kind' in e && 'status' in e;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Retry only what can succeed on retry: dropped connections and server faults.
        retry: (count, error) =>
          isApiError(error) &&
          (error.kind === 'network' || (error.status ?? 0) >= 500) &&
          count < 2,
        staleTime: 30_000,
        refetchOnWindowFocus: false,
      },
      // Mutations never retry on their own; money-moving ones carry an Idempotency-Key and the
      // screen decides when to resend (brief §16).
      mutations: { retry: false },
    },
  });
}
