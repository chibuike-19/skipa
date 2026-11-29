// Shopper session (brief §4): the device (registered once, token kept on the phone) and the
// shopper, if signed in (GET /v1/me; AUTH-001 means a guest). Registration and sign-in set the
// session cookie; refreshShopper() then reloads the profile.
import { ApiError, unwrap, type Schema } from '@skipa/api-client';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createContext, useContext, type ReactNode } from 'react';

import { api, APP_VERSION, storedDevice, storeDevice, type StoredDevice } from './api.ts';

export type Shopper = Schema<'ShopperProfile'>;

export interface ShopperSession {
  status: 'loading' | 'ready';
  /** The device could not be registered (offline or API down). */
  offline: boolean;
  device: StoredDevice | null;
  /** null for guests. */
  shopper: Shopper | null;
}

export const ME_KEY = ['me'] as const;

const Ctx = createContext<ShopperSession>({
  status: 'loading',
  offline: false,
  device: null,
  shopper: null,
});

export function useSession(): ShopperSession {
  return useContext(Ctx);
}

async function ensureDevice(): Promise<StoredDevice> {
  const existing = storedDevice();
  if (existing !== null) return existing;
  const device = await unwrap(
    api.POST('/v1/devices', { body: { platform: 'web', appVersion: `shopper@${APP_VERSION}` } }),
  );
  storeDevice(device);
  return device;
}

async function loadShopper(): Promise<Shopper | null> {
  try {
    return await unwrap(api.GET('/v1/me'));
  } catch (error) {
    if (error instanceof ApiError && error.code === 'AUTH-001') return null;
    throw error;
  }
}

/** After registration or sign-in: fetch the profile now, so the next screen greets them. */
export async function refreshShopper(queryClient: QueryClient): Promise<Shopper | null> {
  return queryClient.query({ queryKey: ME_KEY, queryFn: loadShopper, staleTime: 0 });
}

/** Sign out on this phone: the session ends; the device and its guest receipts stay. */
export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST('/v1/auth/sign-out')),
    onSettled: () => {
      queryClient.setQueryData(ME_KEY, null);
      // Account lists (receipts, stars, visited stores, tickets) belong to the signed-out shopper.
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] === 'account' });
    },
  });
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const device = useQuery({ queryKey: ['device'], queryFn: ensureDevice, staleTime: Infinity });
  const shopper = useQuery({ queryKey: ME_KEY, queryFn: loadShopper, enabled: device.isSuccess });
  // No connection or API down: carry on as a guest (Skipa opens offline, D-15); the device is
  // registered on the next open. A disabled query stays "pending", so don't wait on it.
  const waiting = device.isPending || (device.isSuccess && shopper.isPending);
  const value: ShopperSession = {
    status: waiting ? 'loading' : 'ready',
    offline: device.isError,
    device: device.data ?? null,
    shopper: shopper.data ?? null,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
