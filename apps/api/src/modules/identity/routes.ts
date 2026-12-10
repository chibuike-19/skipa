// Identity and auth routes (contract tags Identity, Auth, Account /v1/me). Validate, call the
// service, shape the reply; nothing else.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import {
  clearSessionCookie,
  requireSession,
  requireStaff,
  setSessionCookie,
  type Surface,
} from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { ClientInfo, IdentityService, IssuedSession } from './service.ts';

const MINUTE = 60_000;

function client(request: FastifyRequest): ClientInfo {
  const ua = request.headers['user-agent'];
  return {
    surface: request.auth.client?.surface,
    version: request.auth.client?.version,
    deviceId: request.auth.deviceId,
    ip: request.ip,
    userAgent: typeof ua === 'string' ? ua : null,
  };
}

function sessionBody(reply: FastifyReply, issued: IssuedSession) {
  setSessionCookie(reply, issued.surface, issued.token, issued.cookieExpiresAt);
  return {
    token: issued.token,
    expiresAt: issued.expiresAt.toISOString(),
    surface: issued.surface,
    ...(issued.secondStepRequired !== undefined && {
      secondStepRequired: issued.secondStepRequired,
    }),
  };
}

/**
 * Device registrations per IP address per hour. A device is a random ID and a signed token, so
 * the limit only slows token farming (per-device limits elsewhere). It has to fit everyone behind
 * one address: a branch's Wi-Fi at peak (500 shoppers, AD §13.6) or a mobile carrier's shared
 * address (CGNAT). Turnstile is the real guard against farming.
 */
export const DEVICE_REGISTRATIONS_PER_IP_HOUR = 600;

const byIp = (max: number, timeWindow: number) => ({
  rateLimit: { max, timeWindow, keyGenerator: (r: FastifyRequest) => `ip:${r.ip}` },
});

function staffUser(request: FastifyRequest) {
  const { user, session } = request.auth;
  if (!user || !session) throw new AppError('AUTH-001');
  return { user, session };
}

export function identityRoutes(identity: IdentityService) {
  return (app: FastifyInstance): Promise<void> => {
    addRoute(
      app,
      'registerDevice',
      { config: byIp(DEVICE_REGISTRATIONS_PER_IP_HOUR, 60 * MINUTE) },
      (request, reply) => {
        const body = request.body as {
          platform: 'web' | 'ios' | 'android';
          appVersion: string;
          browser?: string;
        };
        reply.code(201);
        return identity.registerDevice(body);
      },
    );

    addRoute(app, 'requestOtp', {}, async (request, reply) => {
      const body = request.body as Parameters<IdentityService['requestCode']>[0];
      if (request.auth.deviceId === undefined)
        throw new AppError('AUTH-001', { message: 'device token required' });
      const challenge = await identity.requestCode(body, client(request));
      reply.code(201);
      return {
        challengeId: challenge.challengeId,
        destinationMasked: challenge.destinationMasked,
        expiresAt: challenge.expiresAt.toISOString(),
        resendAfter: challenge.resendAfter.toISOString(),
      };
    });

    addRoute(app, 'verifyOtp', { config: byIp(60, MINUTE) }, async (request, reply) => {
      const body = request.body as { challengeId: string; code: string; exitDeviceLabel?: string };
      if (request.auth.deviceId === undefined)
        throw new AppError('AUTH-001', { message: 'device token required' });
      const result = await identity.verifyCode(body, client(request));
      if (result.kind === 'session') return sessionBody(reply, result.session);
      // Shopper registration: the token goes to POST /v1/auth/register; no cookie, no session.
      return {
        token: result.token,
        expiresAt: result.expiresAt.toISOString(),
        surface: 'shopper' as const,
      };
    });

    addRoute(app, 'registerShopper', { config: byIp(20, MINUTE) }, async (request, reply) => {
      const body = request.body as Parameters<IdentityService['register']>[0];
      if (request.auth.deviceId === undefined)
        throw new AppError('AUTH-001', { message: 'device token required' });
      const issued = await identity.register(body, client(request));
      reply.code(201);
      return sessionBody(reply, issued);
    });

    const pendingOk = requireStaff({ allowSecondStepPending: true });
    const adminOnly = requireSession({ surfaces: ['admin'] });

    addRoute(
      app,
      'enrolSecondStep',
      { preHandler: [pendingOk, adminOnly], config: byIp(10, MINUTE) },
      async (request) => {
        const { user, session } = staffUser(request);
        return identity.enrolSecondStep(user, session.secondStepPassed);
      },
    );

    addRoute(
      app,
      'verifySecondStep',
      { preHandler: [pendingOk, adminOnly], config: byIp(20, MINUTE) },
      async (request) => {
        const { user, session } = staffUser(request);
        const { code } = request.body as { code: string };
        const result = await identity.verifySecondStep(user, session, code);
        return { ...result, expiresAt: result.expiresAt.toISOString() };
      },
    );

    addRoute(app, 'getInvite', { config: byIp(30, MINUTE) }, async (request) => {
      const { token } = request.params as { token: string };
      return identity.inviteInfo(token);
    });

    addRoute(app, 'getSession', { preHandler: pendingOk }, async (request) =>
      identity.staffMe(staffUser(request).user, request.auth.secondStepPending === true),
    );

    addRoute(app, 'signOut', {}, async (request, reply) => {
      const session = request.auth.session;
      if (session) {
        await identity.revoke(session.id, 'sign_out');
        clearSessionCookie(reply, session.surface);
      } else if (request.auth.client) {
        clearSessionCookie(reply, request.auth.client.surface);
      }
      return reply.code(204).send();
    });

    addRoute(
      app,
      'handOver',
      { preHandler: requireSession({ surfaces: ['exit'] }) },
      async (request, reply) => {
        const session = request.auth.session;
        if (!session) throw new AppError('AUTH-001');
        await identity.revoke(session.id, 'hand_over');
        clearSessionCookie(reply, 'exit' satisfies Surface);
        return reply.code(204).send();
      },
    );

    addRoute(app, 'listMySessions', { preHandler: requireStaff() }, async (request) => {
      const { user, session } = staffUser(request);
      return identity.listSessions(user.id, session.id);
    });

    addRoute(app, 'revokeMySession', { preHandler: requireStaff() }, async (request, reply) => {
      const { user } = staffUser(request);
      const { sessionId } = request.params as { sessionId: string };
      await identity.revokeOwnSession(user.id, sessionId);
      return reply.code(204).send();
    });

    const shopperOnly = requireSession({ surfaces: ['shopper'] });

    addRoute(app, 'getMe', { preHandler: shopperOnly }, async (request) => {
      const shopperId = request.auth.shopperId;
      if (shopperId === undefined) throw new AppError('AUTH-001');
      return identity.shopperProfile(shopperId);
    });

    addRoute(app, 'updateMe', { preHandler: shopperOnly }, async (request) => {
      const shopperId = request.auth.shopperId;
      if (shopperId === undefined) throw new AppError('AUTH-001');
      const body = request.body as Parameters<IdentityService['updateShopperProfile']>[1];
      return identity.updateShopperProfile(shopperId, body, request.auth.deviceId);
    });
    return Promise.resolve();
  };
}
