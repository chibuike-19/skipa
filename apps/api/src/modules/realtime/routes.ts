// GET /v1/stream (AD §6.11): server-sent events for the channels the caller may read. Each channel
// is checked when the stream opens; one refused channel refuses the stream (AUTH-005).
//   order:<id>, session:<id>   the device or signed-in shopper that owns it
//   device:<id>, shopper:<id>  that device or shopper
//   branch:<id>                staff with the branch in scope (head office: any branch of theirs)
//   org:<id>                   head office of that organisation
//   platform                   super admins
// Super admins may also read any branch or organisation channel (live counters, view-as).
//
// Guests: EventSource cannot send X-Skipa-Device, so POST /v1/stream/tickets swaps the device
// token for a one-minute ticket, passed as ?ticket=. Short-lived because URLs end up in logs.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import type { PaymentsService } from '../payments/service.ts';
import type { ShoppingService } from '../shopping/service.ts';
import type { TenancyService } from '../tenancy/service.ts';
import type { AuthContext } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import { streamEvents, type RealtimeHub } from '../../platform/realtime.ts';
import type { SignedTokens } from '../../platform/tokens.ts';

const CHANNEL = /^(?:(order|device|shopper|session|branch|org):([0-9a-f-]{36})|platform)$/i;
const MAX_CHANNELS = 20;
export const STREAM_TICKET_MS = 60_000;

export interface StreamTicketClaims {
  d: string;
}

export interface StreamDeps {
  hub: RealtimeHub | undefined;
  payments: PaymentsService;
  shopping: ShoppingService;
  tenancy: TenancyService;
  tickets: SignedTokens<StreamTicketClaims>;
  now?: () => Date;
}

export async function mayRead(deps: StreamDeps, auth: AuthContext, channel: string) {
  const match = CHANNEL.exec(channel);
  if (!match) return false;
  const [, kind, id = ''] = match;
  const caller = { deviceId: auth.deviceId, shopperId: auth.shopperId };
  const user = auth.secondStepPending === true ? undefined : auth.user;
  const superAdmin = user?.role === 'super_admin';
  switch (kind) {
    case undefined:
      return superAdmin;
    case 'order':
      return deps.payments.ownsOrder(caller, id);
    case 'session':
      return deps.shopping.ownsSession(caller, id);
    case 'device':
      return auth.deviceId === id;
    case 'shopper':
      return auth.shopperId === id;
    case 'org':
      return superAdmin || (user?.role === 'head_office_admin' && user.organisationId === id);
    case 'branch': {
      if (superAdmin) return true;
      if (!user) return false;
      const org = await deps.tenancy.organisationOfBranch(id);
      if (org === undefined || org !== user.organisationId) return false;
      return user.role === 'head_office_admin' || user.branchIds.includes(id);
    }
    default:
      return false;
  }
}

/** The device a ?ticket= names: undefined without one, null when it is invalid or expired. */
function ticketDevice(deps: StreamDeps, request: FastifyRequest): string | null | undefined {
  const ticket = (request.query as { ticket?: unknown } | undefined)?.ticket;
  if (ticket === undefined) return undefined;
  if (typeof ticket !== 'string') return null;
  return deps.tickets.verify(ticket, (deps.now ?? (() => new Date()))())?.d ?? null;
}

export function streamRoutes(deps: StreamDeps) {
  const now = deps.now ?? (() => new Date());
  return (app: FastifyInstance): Promise<void> => {
    addRoute(
      app,
      'createStreamTicket',
      {
        config: {
          rateLimit: {
            max: 60,
            timeWindow: 60_000,
            keyGenerator: (r: FastifyRequest) => `stream-ticket:${r.auth.deviceId ?? r.ip}`,
          },
        },
      },
      (request, reply) => {
        const deviceId = request.auth.deviceId;
        if (deviceId === undefined)
          throw new AppError('AUTH-001', { message: 'device token required' });
        const expiresAt = new Date(now().getTime() + STREAM_TICKET_MS);
        reply.code(201);
        return Promise.resolve({
          ticket: deps.tickets.issue({ d: deviceId }, expiresAt),
          expiresAt: expiresAt.toISOString(),
        });
      },
    );

    addRoute(
      app,
      'stream',
      {
        config: {
          rateLimit: {
            max: 60,
            timeWindow: 60_000,
            keyGenerator: (r: FastifyRequest) =>
              `stream:${r.auth.deviceId ?? ticketDevice(deps, r) ?? r.auth.user?.id ?? r.auth.shopperId ?? r.ip}`,
          },
        },
      },
      async (request, reply) => {
        const fromTicket = ticketDevice(deps, request);
        if (fromTicket === null)
          throw new AppError('AUTH-001', {
            message: 'stream ticket expired or invalid: get a new one',
          });
        if (fromTicket !== undefined && request.auth.deviceId === undefined)
          request.auth.deviceId = fromTicket;
        const auth = request.auth;
        if (auth.deviceId === undefined && auth.shopperId === undefined && !auth.user)
          throw new AppError('AUTH-001', { message: 'a device or session is required' });
        const query = request.query as { channels?: string; lastEventId?: string };
        let channels = (query.channels ?? '')
          .split(',')
          .map((c) => c.trim())
          .filter((c) => c !== '');
        // Without a list: the caller's own device and shopper channels.
        if (channels.length === 0)
          channels = [
            ...(auth.deviceId !== undefined ? [`device:${auth.deviceId}`] : []),
            ...(auth.shopperId !== undefined ? [`shopper:${auth.shopperId}`] : []),
          ];
        channels = [...new Set(channels.map((c) => c.toLowerCase()))];
        if (
          channels.length === 0 ||
          channels.length > MAX_CHANNELS ||
          !channels.every((c) => CHANNEL.test(c))
        )
          throw new AppError('SYS-400', {
            message: `channels must be 1–${String(MAX_CHANNELS)} known channels`,
            details: { field: 'channels' },
          });
        for (const channel of channels)
          if (!(await mayRead(deps, auth, channel)))
            throw new AppError('AUTH-005', {
              message: 'no access to this channel',
              details: { channel },
            });
        if (!deps.hub) throw new AppError('SYS-500', { message: 'real-time is not running' });
        const header = request.headers['last-event-id'];
        const lastEventId = query.lastEventId ?? (typeof header === 'string' ? header : undefined);
        streamEvents(reply, deps.hub, channels, lastEventId);
        return reply;
      },
    );
    return Promise.resolve();
  };
}
