// The browser's device, for every app (contract: Device; AD §5). The API binds every sign-in
// code to the device that asked for it, names exit phones by it and tells super admins about new
// ones, so `requestOtp` and `verifyOtp` refuse a call without `X-Skipa-Device` (AUTH-001 "device
// token required"). The app registers once (POST /v1/devices), keeps the token in this browser and
// sends it with every call after. The shopper app uses the same device for its guest calls
// (session.tsx reads it with `deviceOf`).

export const DEVICE_HEADER = 'X-Skipa-Device';

export interface DeviceOptions {
  /** localStorage key, one per app: each app is its own origin and its own device. */
  storageKey: string;
  /** "exit@1.4.0", as registered. */
  appVersion: string;
}

export interface StoredDevice {
  deviceId: string;
  deviceToken: string;
}

/** Paths that need the device before the first call: the sign-in code is bound to it. */
const NEEDS_DEVICE = /\/v1\/auth\/otp(\/verify)?$/;
const REGISTER = /\/v1\/devices$/;

export const needsDevice = (path: string): boolean => NEEDS_DEVICE.test(path);
export const isRegistration = (path: string): boolean => REGISTER.test(path);

export interface DeviceRegistry {
  /** The kept device, or null before registration. */
  current(): StoredDevice | null;
  /** The kept token, or null before registration. */
  token(): string | null;
  /**
   * The kept token, registering first when there is none. Rejects with the API's own answer (an
   * ApiError: SYS-429 when too many phones register from one address) or a network error, so the
   * caller never goes on without a device and blames the sign-in (AUTH-001).
   */
  ensure(): Promise<string>;
  /** The API no longer knows the token (a reset database): drop it so the next call registers. */
  forget(): void;
}

function read(key: string): StoredDevice | null {
  try {
    const raw = globalThis.localStorage.getItem(key);
    if (raw === null) return null;
    const d = JSON.parse(raw) as Partial<StoredDevice>;
    return typeof d.deviceToken === 'string' && typeof d.deviceId === 'string'
      ? { deviceId: d.deviceId, deviceToken: d.deviceToken }
      : null;
  } catch {
    return null;
  }
}

export function createDeviceRegistry(
  options: DeviceOptions,
  register: (body: { platform: 'web'; appVersion: string }) => Promise<StoredDevice>,
): DeviceRegistry {
  let pending: Promise<string> | null = null;
  return {
    current: () => read(options.storageKey),
    token: () => read(options.storageKey)?.deviceToken ?? null,
    ensure() {
      const kept = read(options.storageKey);
      if (kept !== null) return Promise.resolve(kept.deviceToken);
      // One registration however many calls ask at once.
      pending ??= register({ platform: 'web', appVersion: options.appVersion })
        .then((d) => {
          try {
            globalThis.localStorage.setItem(options.storageKey, JSON.stringify(d));
          } catch {
            // Private mode with storage full: the token still serves this call.
          }
          return d.deviceToken;
        })
        .finally(() => {
          pending = null;
        });
      return pending;
    },
    forget() {
      try {
        globalThis.localStorage.removeItem(options.storageKey);
      } catch {
        // Nothing kept.
      }
    },
  };
}
