// GET /v1/stream (AD §6.11): server-sent events for the channels the caller may read. Each channel
// is checked when the stream opens; one refused channel refuses the stream (AUTH-005).
//   order:<id>, session:<id>   the device or signed-in shopper that owns it
//   device:<id>, shopper:<id>  that device or shopper
//   branch:<id>                staff with the branch in scope (head office: any branch of theirs)
//   org:<id>                   head office of that organisation
//   platform                   super admins
// Super admins may also read any branch or organisation channel (live counters, view-as).
import type { FastifyInstance, FastifyRequest } from 'fastify';

import type { PaymentsService } from '../payments/service.ts';
import type { ShoppingService } from '../shopping/service.ts';
import type { TenancyService } from '../tenancy/service.ts';
import type { AuthContext } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import { streamEvents, type RealtimeHub } from '../../platform/realtime.ts';

const CHANNEL = /^(?:(order|device|shopper|session|branch|org):([0-9a-f-]{36})|platform)$/i;
const MAX_CHANNELS = 20;

export interface StreamDeps {
  hub: RealtimeHub | undefined;
  payments: PaymentsService;
  shopping: ShoppingService;
  tenancy: TenancyService;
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

export function streamRoutes(deps: StreamDeps) {
  return (app: FastifyInstance): Promise<void> => {
    addRoute(
      app,
      'stream',
      {
        config: {
          rateLimit: {
            max: 60,
            timeWindow: 60_000,
            keyGenerator: (r: FastifyRequest) =>
              `stream:${r.auth.deviceId ?? r.auth.user?.id ?? r.auth.shopperId ?? r.ip}`,
          },
        },
      },
      async (request, reply) => {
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
