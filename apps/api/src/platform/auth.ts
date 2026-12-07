// Who is calling (AD §6.3). Every request gets `request.auth`, built from:
//   X-Skipa-Client  "<app>/<version>": which app (surface) is calling. Required on every mutating
//                   /v1 request: it forces a CORS preflight, which blocks cross-site forms (CSRF).
//   X-Skipa-Device  signed device token (guests; also sent by signed-in shoppers).
//   session token   "Authorization: Bearer <token>" (native, exit devices) or the per-surface
//                   httpOnly cookie __Host-skipa_<surface> (web).
// Route guards (requireDevice, requireSession, requireStaff, requirePermission) turn a missing or
// wrong identity into the catalogue's AUTH-* errors.
import { hasPermission, type Permission, type Role } from '@skipa/domain/rbac';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { currentContext } from './context.ts';
import { AppError } from './errors.ts';
import type { DeviceTokens } from './tokens.ts';
import { hashToken } from './tokens.ts';

export const SURFACES = ['shopper', 'exit', 'store', 'admin'] as const;
export type Surface = (typeof SURFACES)[number];

export interface StaffIdentity {
  id: string;
  name: string;
  email: string;
  role: Role;
  organisationId: string | null;
  branchIds: readonly string[];
  permissions: readonly Permission[];
}

export interface SessionIdentity {
  id: string;
  surface: Surface;
  subjectType: 'shopper' | 'user';
  subjectId: string;
  branchId: string | null;
  /** Exit sessions on a registered exit phone (NF-26). */
  exitDeviceId?: string | null;
  /** When the session (an exit checker's shift) began. */
  startedAt?: Date;
  secondStepPassed: boolean;
  /** The presented token (needed to answer the second step with the same session). */
  token: string;
  expiresAt: Date;
}

export interface AuthContext {
  /** From X-Skipa-Client; undefined for webhooks, health checks and malformed headers. */
  client?: { surface: Surface; version: string };
  deviceId?: string;
  session?: SessionIdentity;
  user?: StaffIdentity;
  shopperId?: string;
  /** The super admin still has to pass the TOTP step (flag superadmin_second_step). */
  secondStepPending?: boolean;
  /** "View as store" (SA-03): every write is refused with AUTH-008. */
  viewAs?: boolean;
  /** Why a presented session was refused (expired, revoked, suspended). */
  sessionError?: 'AUTH-001' | 'AUTH-006';
}

export type ResolvedSession =
  | {
      session: Omit<SessionIdentity, 'token'>;
      user?: StaffIdentity;
      shopperId?: string;
      secondStepPending?: boolean;
      /** A super admin viewing a store (SA-03): reads only. */
      viewAs?: boolean;
    }
  | { error: 'AUTH-001' | 'AUTH-006' };

export interface SessionResolver {
  /** Looks up an active session by token hash, applying idle and absolute timeouts. */
  resolve(tokenHash: Buffer, surface: Surface | undefined): Promise<ResolvedSession | undefined>;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext;
  }
}

const CLIENT = /^(shopper|exit|store|admin)\/([0-9A-Za-z.+_-]{1,40})$/;
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function cookieName(surface: Surface): string {
  return `__Host-skipa_${surface}`;
}

export function parseClient(header: unknown): AuthContext['client'] {
  if (typeof header !== 'string') return undefined;
  const match = CLIENT.exec(header);
  if (!match) return undefined;
  return { surface: match[1] as Surface, version: match[2] ?? '' };
}

function readCookie(header: string | undefined, name: string): string | undefined {
  if (header === undefined) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
}

function sessionToken(request: FastifyRequest, surface: Surface | undefined): string | undefined {
  const authorization = request.headers.authorization;
  if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) {
    const token = authorization.slice(7).trim();
    return token === '' ? undefined : token;
  }
  return surface === undefined
    ? undefined
    : readCookie(request.headers.cookie, cookieName(surface));
}

export function setSessionCookie(
  reply: FastifyReply,
  surface: Surface,
  token: string,
  expiresAt: Date,
) {
  reply.header(
    'Set-Cookie',
    `${cookieName(surface)}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}`,
  );
}

export function clearSessionCookie(reply: FastifyReply, surface: Surface) {
  reply.header(
    'Set-Cookie',
    `${cookieName(surface)}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`,
  );
}

export interface AuthDeps {
  devices: DeviceTokens;
  sessions: SessionResolver;
}

export function registerAuth(app: FastifyInstance, deps: AuthDeps) {
  app.decorateRequest('auth', null as unknown as AuthContext);

  app.addHook('onRequest', async (request) => {
    const client = parseClient(request.headers['x-skipa-client']);
    request.auth = client ? { client } : {};

    const path = request.url.split('?')[0] ?? '';
    if (
      MUTATING.has(request.method) &&
      path.startsWith('/v1/') &&
      !path.startsWith('/v1/webhooks/') &&
      // The Sentry SDK posts envelopes as a simple request without our header (no session, so
      // nothing to forge).
      path !== '/v1/monitoring/tunnel' &&
      !client
    ) {
      throw new AppError('SYS-400', {
        message: 'X-Skipa-Client header (<app>/<version>) is required',
      });
    }

    const device = request.headers['x-skipa-device'];
    const deviceId = deps.devices.verify(typeof device === 'string' ? device : undefined);
    if (deviceId !== undefined) request.auth.deviceId = deviceId;

    const token = sessionToken(request, client?.surface);
    if (token === undefined || token.length > 100) return;
    const resolved = await deps.sessions.resolve(hashToken(token), client?.surface);
    if (resolved === undefined) {
      request.auth.sessionError = 'AUTH-001';
      return;
    }
    if ('error' in resolved) {
      request.auth.sessionError = resolved.error;
      return;
    }
    request.auth.session = { ...resolved.session, token };
    if (resolved.user) {
      request.auth.user = resolved.user;
      // Logs and the error index carry who and where (AD §10.2): the staff member's role and
      // store; a branch only when the session is bound to one (exit phones).
      const ctx = currentContext();
      if (ctx) {
        ctx.role = resolved.user.role;
        if (resolved.user.organisationId !== null)
          ctx.organisationId = resolved.user.organisationId;
        if (resolved.session.branchId) ctx.branchId = resolved.session.branchId;
      }
    }
    if (resolved.shopperId !== undefined) request.auth.shopperId = resolved.shopperId;
    if (resolved.secondStepPending === true) request.auth.secondStepPending = true;
    if (resolved.viewAs === true) {
      request.auth.viewAs = true;
      if (MUTATING.has(request.method))
        throw new AppError('AUTH-008', { message: 'view as store is read-only' });
    }
  });
}

// ---- guards -----------------------------------------------------------------------------------

type Guard = (request: FastifyRequest) => Promise<void>;

/** A preHandler from a synchronous check; a thrown AppError becomes a rejected promise. */
function guard(check: (request: FastifyRequest) => void): Guard {
  return (request) =>
    new Promise<void>((resolve) => {
      check(request);
      resolve();
    });
}

/** A valid device token (guests) or a shopper session. */
export function requireDevice(): Guard {
  return guard((request) => {
    if (request.auth.deviceId === undefined && request.auth.shopperId === undefined) {
      throw new AppError('AUTH-001', { message: 'device token required' });
    }
  });
}

export function requireSession(options: { surfaces?: readonly Surface[] } = {}): Guard {
  return guard((request) => {
    const { session, sessionError } = request.auth;
    if (!session) throw new AppError(sessionError ?? 'AUTH-001', { message: 'session required' });
    if (options.surfaces && !options.surfaces.includes(session.surface)) {
      throw new AppError('AUTH-005', { message: `not available to ${session.surface} sessions` });
    }
  });
}

/** A staff session. A super admin with the second step pending may only finish it. */
export function requireStaff(options: { allowSecondStepPending?: boolean } = {}) {
  const session = requireSession({ surfaces: ['exit', 'store', 'admin'] });
  return async (request: FastifyRequest) => {
    await session(request);
    if (!request.auth.user) throw new AppError('AUTH-001', { message: 'staff session required' });
    if (request.auth.secondStepPending === true && options.allowSecondStepPending !== true) {
      throw new AppError('AUTH-009', {
        message: 'second step required',
        details: { reason: 'required' },
      });
    }
  };
}

export function requirePermission(permission: Permission) {
  const staff = requireStaff();
  return async (request: FastifyRequest) => {
    await staff(request);
    const user = request.auth.user;
    if (!user || !hasPermission(user.role, permission)) {
      throw new AppError('AUTH-005', { message: `missing permission ${permission}` });
    }
  };
}
