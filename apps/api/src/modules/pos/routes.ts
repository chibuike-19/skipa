// POS routes: product file upload, list and download (12.1, PO-02), sales file confirmation
// (PO-03), the Skipa till's shift-close (PO-06) and integration health (PO-09).
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requireSession, requireStaff } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { MultipartError, parseMultipart, boundaryOf } from '../../platform/multipart.ts';
import { addRoute } from '../../platform/route.ts';
import { MAX_PRODUCT_FILE_BYTES, type PosService } from './service.ts';

function context(request: FastifyRequest) {
  const actor = request.auth.user;
  if (!actor) throw new AppError('AUTH-001');
  return { actor, ip: request.ip };
}

const fileParam = (request: FastifyRequest) => (request.params as { fileId: string }).fileId;

function bad(message: string, field = 'file') {
  return new AppError('SYS-400', { message, details: { field, reason: 'multipart' } });
}

export function posRoutes(pos: PosService) {
  return (app: FastifyInstance): Promise<void> => {
    // Uploads arrive as multipart/form-data; the body is kept raw and parsed in the route.
    app.addContentTypeParser(
      'multipart/form-data',
      { parseAs: 'buffer', bodyLimit: MAX_PRODUCT_FILE_BYTES + 64 * 1024 },
      (_request, body, done) => {
        done(null, body);
      },
    );
    const guard = [requireSession({ surfaces: ['store'] }), requireStaff()];

    addRoute(app, 'getPosHealth', { preHandler: guard }, (request) =>
      pos.health(context(request).actor),
    );

    addRoute(app, 'listPosFiles', { preHandler: guard }, (request) =>
      pos.listFiles(context(request).actor),
    );

    addRoute(app, 'downloadPosFile', { preHandler: guard }, async (request, reply) => {
      const file = await pos.downloadFile(context(request).actor, fileParam(request));
      return reply
        .type(file.contentType)
        .header('content-disposition', `attachment; filename="${file.filename}"`)
        .header('cache-control', 'private, no-store')
        .send(file.body);
    });

    addRoute(app, 'confirmPosFile', { preHandler: guard }, async (request, reply) => {
      await pos.confirmFile(context(request), fileParam(request));
      return reply.code(204).send();
    });

    addRoute(app, 'getShiftClose', { preHandler: guard }, (request) =>
      pos.shiftClose(
        context(request).actor,
        (request.params as { date: string }).date,
        (request.query as { branchId?: string }).branchId,
      ),
    );

    addRoute(app, 'uploadPosFile', { preHandler: guard }, async (request, reply) => {
      if (!Buffer.isBuffer(request.body)) throw bad('send the file as multipart/form-data');
      let parts;
      try {
        parts = parseMultipart(request.body, boundaryOf(request.headers['content-type']));
      } catch (error) {
        if (error instanceof MultipartError) throw bad(error.message);
        throw error;
      }
      const files = parts.filter((p) => p.field === 'file');
      const [file] = files;
      if (!file || files.length > 1) throw bad('expected exactly one "file" part');
      const kind =
        parts
          .find((p) => p.field === 'kind')
          ?.data.toString('utf8')
          .trim() || 'products';
      // Weights files have their own route (importWeights); this one takes product files.
      if (kind !== 'products')
        throw new AppError('SYS-400', {
          message: 'only product files are uploaded here',
          details: { field: 'kind', reason: 'unsupported' },
        });
      const posFile = await pos.uploadProductFile(context(request), file);
      reply.code(202);
      return posFile;
    });
    return Promise.resolve();
  };
}

/** The most a push may carry: 5,000 products in the shared format is about 1.5 MB of JSON. */
const MAX_PUSH_BYTES = 2 * 1024 * 1024;

/** POST /v1/webhooks/pos/{connectorKey}/{organisationId}, in its own scope for the raw body. */
export function posPushRoutes(pos: PosService) {
  return (app: FastifyInstance): Promise<void> => {
    app.removeAllContentTypeParsers();
    app.addContentTypeParser(
      '*',
      { parseAs: 'buffer', bodyLimit: MAX_PUSH_BYTES },
      (_req, body, done) => {
        done(null, body);
      },
    );
    const target = (r: FastifyRequest) =>
      r.params as { connectorKey: string; organisationId: string };
    addRoute(
      app,
      'posPush',
      {
        config: {
          // Per organisation: a POS pushes in bursts after a price change, never thousands a minute.
          rateLimit: {
            max: 120,
            timeWindow: 60_000,
            keyGenerator: (r: FastifyRequest) =>
              `pos-push:${target(r).connectorKey}:${target(r).organisationId}`,
          },
        },
      },
      async (request, reply) => {
        const { connectorKey, organisationId } = target(request);
        const headers: Record<string, string> = {};
        for (const [name, value] of Object.entries(request.headers))
          if (typeof value === 'string') headers[name] = value;
        await pos.receivePush(
          connectorKey,
          organisationId,
          headers,
          Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0),
        );
        return reply.code(202).send();
      },
    );
    return Promise.resolve();
  };
}
