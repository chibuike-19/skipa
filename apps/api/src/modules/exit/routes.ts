// Exit routes (PRD 6): the exit app's lookup, weight, completion and shift summary, on an exit
// session bound to a branch; and the store dashboard's exit log (EX-06, SD-05).
import type { FastifyInstance, FastifyRequest } from 'fastify';

import {
  requirePermission,
  requireSession,
  type SessionIdentity,
  type StaffIdentity,
} from '../../platform/auth.ts';
import { addRoute } from '../../platform/route.ts';
import type { ExitService } from './service.ts';

const checker = (request: FastifyRequest) => ({
  user: request.auth.user as StaffIdentity,
  session: request.auth.session as SessionIdentity,
});
const checkParam = (request: FastifyRequest) => (request.params as { checkId: string }).checkId;

export function exitRoutes(exit: ExitService) {
  return (app: FastifyInstance): Promise<void> => {
    const atExit = [requireSession({ surfaces: ['exit'] }), requirePermission('exit.check')];
    const idempotent = {
      idempotency: { subject: (r: FastifyRequest) => `user:${r.auth.user?.id ?? 'none'}` },
    };
    const perChecker = (max: number) => ({
      rateLimit: {
        max,
        timeWindow: 60_000,
        keyGenerator: (r: FastifyRequest) => `exit:${r.auth.user?.id ?? r.ip}`,
      },
    });

    addRoute(
      app,
      'exitLookup',
      { preHandler: atExit, config: { ...idempotent, ...perChecker(120) } },
      (request) =>
        exit.lookup(
          checker(request),
          request.body as { qrPayload?: string; receiptNumber?: string },
        ),
    );

    addRoute(app, 'getExitCheck', { preHandler: atExit }, (request) =>
      exit.getCheck(checker(request), checkParam(request)),
    );

    addRoute(app, 'recordWeight', { preHandler: atExit }, (request) =>
      exit.recordWeight(
        checker(request),
        checkParam(request),
        (request.body as { actualWeightGrams: number }).actualWeightGrams,
      ),
    );

    addRoute(app, 'completeCheck', { preHandler: atExit, config: idempotent }, (request) =>
      exit.complete(
        checker(request),
        checkParam(request),
        request.body as Parameters<ExitService['complete']>[2],
      ),
    );

    addRoute(
      app,
      'exitHeartbeat',
      { preHandler: atExit, config: perChecker(20) },
      async (request, reply) => {
        await exit.heartbeat(checker(request), request.auth.deviceId);
        return reply.code(204).send();
      },
    );

    addRoute(
      app,
      'listCheckerSignals',
      { preHandler: [requireSession({ surfaces: ['store'] }), requirePermission('exit_log.read')] },
      (request) =>
        exit.checkerSignals(
          request.auth.user as StaffIdentity,
          (request.query as { branchId?: string }).branchId,
        ),
    );

    addRoute(app, 'shiftSummary', { preHandler: atExit }, (request) =>
      exit.shiftSummary(checker(request)),
    );

    addRoute(
      app,
      'resolveExitMismatch',
      {
        preHandler: [
          requireSession({ surfaces: ['store'] }),
          requirePermission('exit_log.resolve'),
        ],
      },
      (request) =>
        exit.resolveMismatch(
          request.auth.user as StaffIdentity,
          (request.params as { checkId: string }).checkId,
          (request.body as { note: string }).note,
        ),
    );

    addRoute(
      app,
      'getExitLogSummary',
      { preHandler: [requireSession({ surfaces: ['store'] }), requirePermission('exit_log.read')] },
      (request) =>
        exit.logSummary(
          request.auth.user as StaffIdentity,
          request.query as Parameters<ExitService['logSummary']>[1],
        ),
    );

    addRoute(
      app,
      'listExitChecks',
      { preHandler: [requireSession({ surfaces: ['store'] }), requirePermission('exit_log.read')] },
      (request) =>
        exit.checkLog(
          request.auth.user as StaffIdentity,
          request.query as Parameters<ExitService['checkLog']>[1],
        ),
    );
    return Promise.resolve();
  };
}
