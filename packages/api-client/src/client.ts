// The one way the apps call the API (brief §4, AD §8.2): typed by the generated contract, cookies
// included, every request labelled with the app and given a request ID that flows to the API's
// logs, GlitchTip and the user's short reference (AD §10.2).
import createClient, { type Client } from 'openapi-fetch';

import {
  createDeviceRegistry,
  DEVICE_HEADER,
  isRegistration,
  needsDevice,
  type DeviceOptions,
  type DeviceRegistry,
} from './device.ts';
import { ApiError, errorFromResponse, networkError } from './errors.ts';
import type { paths } from './generated/schema.ts';

export type SkipaApp = 'shopper' | 'exit' | 'store' | 'admin';

export interface ApiClientOptions {
  /** VITE_API_URL, e.g. http://localhost:4000 or https://api.staging.skipa.ng */
  baseUrl: string;
  app: SkipaApp;
  /** App version for X-Skipa-Client, e.g. 1.0.0 */
  version: string;
  /** Called for every failed call, before it is thrown: Sentry breadcrumbs, session expiry. */
  onError?: (error: ApiError, request: { method: string; path: string; requestId: string }) => void;
  /** Extra headers per request, e.g. the shopper's `X-Skipa-Device` token (contract: Device). */
  headers?: () => Record<string, string>;
  /**
   * This browser's device (device.ts): registered before the first sign-in call (or up front with
   * `deviceOf(client).ensure()`), then sent as `X-Skipa-Device` with every call.
   */
  device?: DeviceOptions;
  /** For tests. Defaults to the global fetch at call time (so MSW can intercept it). */
  fetch?: (request: Request) => Promise<Response>;
}

export type ApiClient = Client<paths>;

const lastRequestIds = new WeakMap<Request, string>();
const devices = new WeakMap<ApiClient, DeviceRegistry>();

/** The client's device (the `device` option), to register it up front or read it. */
export const deviceOf = (client: ApiClient): DeviceRegistry | undefined => devices.get(client);

/** The API's answer when a call needs a device and the token is missing or no longer known. */
async function deviceRefused(response: Response): Promise<boolean> {
  if (response.status !== 401) return false;
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => undefined);
  const error = (body as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
  return error?.code === 'AUTH-001' && error.message === 'device token required';
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const base = options.fetch ?? ((request: Request) => globalThis.fetch(request));
  const label = `${options.app}/${options.version}`;
  const device: DeviceRegistry | null =
    options.device === undefined
      ? null
      : createDeviceRegistry(options.device, async (body) => {
          const requestId = crypto.randomUUID();
          const failed = (error: ApiError): ApiError => {
            options.onError?.(error, { method: 'POST', path: '/v1/devices', requestId });
            return error;
          };
          let response: Response;
          try {
            response = await base(
              new Request(`${options.baseUrl}/v1/devices`, {
                method: 'POST',
                credentials: 'include',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Skipa-Client': label,
                  'X-Request-Id': requestId,
                },
                body: JSON.stringify(body),
              }),
            );
          } catch (cause) {
            throw failed(networkError(cause));
          }
          const answer: unknown = await response.json().catch(() => undefined);
          const d = answer as { deviceId?: unknown; deviceToken?: unknown } | undefined;
          if (!response.ok || typeof d?.deviceId !== 'string' || typeof d.deviceToken !== 'string')
            throw failed(errorFromResponse(response, answer));
          return { deviceId: d.deviceId, deviceToken: d.deviceToken };
        });
  const client = createClient<paths>({
    baseUrl: options.baseUrl,
    credentials: 'include',
    fetch:
      device === null
        ? base
        : async (request: Request) => {
            const path = new URL(request.url).pathname;
            const again = needsDevice(path) ? request.clone() : null;
            const response = await base(request);
            // A token the API no longer knows (a reset database): register again, once.
            if (again === null || !(await deviceRefused(response))) return response;
            device.forget();
            const token = await device.ensure();
            again.headers.set(DEVICE_HEADER, token);
            return base(again);
          },
  });
  client.use({
    async onRequest({ request }) {
      request.headers.set('X-Skipa-Client', label);
      if (!request.headers.has('X-Request-Id'))
        request.headers.set('X-Request-Id', crypto.randomUUID());
      if (device !== null) {
        const path = new URL(request.url).pathname;
        if (!isRegistration(path)) {
          const token = needsDevice(path) ? await device.ensure() : device.token();
          if (token !== null) request.headers.set(DEVICE_HEADER, token);
        }
      }
      for (const [name, value] of Object.entries(options.headers?.() ?? {}))
        request.headers.set(name, value);
      lastRequestIds.set(request, request.headers.get('X-Request-Id') ?? '');
      return request;
    },
    async onResponse({ request, response }) {
      // 304 Not Modified is an answer, not a failure (catalogue `sinceVersion`, ETag).
      if (response.ok || response.status === 304 || options.onError === undefined) return undefined;
      const body: unknown = await response
        .clone()
        .json()
        .catch(() => undefined);
      options.onError(errorFromResponse(response, body), {
        method: request.method,
        path: new URL(request.url).pathname,
        requestId: lastRequestIds.get(request) ?? '',
      });
      return undefined;
    },
    onError({ request, error }) {
      options.onError?.(networkError(error), {
        method: request.method,
        path: new URL(request.url).pathname,
        requestId: lastRequestIds.get(request) ?? '',
      });
      return undefined;
    },
  });
  if (device !== null) devices.set(client, device);
  return client;
}

interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/**
 * Await an openapi-fetch call and return its data, or throw an ApiError. TanStack Query functions
 * use this so failures arrive as ApiError with code, user message and reference.
 */
export async function unwrap<T>(call: Promise<FetchResult<T>>): Promise<T> {
  let result: FetchResult<T>;
  try {
    result = await call;
  } catch (cause) {
    throw cause instanceof ApiError ? cause : networkError(cause);
  }
  if (!result.response.ok) throw errorFromResponse(result.response, result.error);
  // 202/204 responses have no body; the operation's type says so (data: never/undefined).
  return result.data as T;
}
