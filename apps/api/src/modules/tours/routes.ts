// PUT /v1/tours/{tourKey} (SH-31, SD-21, EX-12): a device, a shopper (on their device) or staff.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { TourSubject, ToursService } from './service.ts';

function subjectOf(request: FastifyRequest): TourSubject {
  const { user, deviceId, sessionError } = request.auth;
  if (user) {
    if (request.auth.secondStepPending === true)
      throw new AppError('AUTH-009', {
        message: 'second step required',
        details: { reason: 'required' },
      });
    return { type: 'user', id: user.id };
  }
  if (deviceId !== undefined) return { type: 'device', id: deviceId };
  throw new AppError(sessionError ?? 'AUTH-001', {
    message: 'device token or staff session required',
  });
}

export function tourRoutes(tours: ToursService) {
  return (app: FastifyInstance): Promise<void> => {
    addRoute(app, 'saveTourProgress', {}, async (request, reply) => {
      const { tourKey } = request.params as { tourKey: string };
      const body = request.body as {
        status: 'seen' | 'skipped' | 'completed';
        stepReached: number;
      };
      await tours.save(subjectOf(request), tourKey, body);
      return reply.code(204).send();
    });
    return Promise.resolve();
  };
}
