// Catalogue routes: the shopper snapshot (SH-10–12) and Store · Catalogue (CT-01–09).
import type { CheckLevel } from '@skipa/domain/catalogue';
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requireDevice, requireSession, requireStaff } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { MultipartError, singleFile } from '../../platform/multipart.ts';
import { addRoute } from '../../platform/route.ts';
import { CatalogueService, MAX_UPLOAD_BYTES } from './service.ts';

function context(request: FastifyRequest) {
  const actor = request.auth.user;
  if (!actor) throw new AppError('AUTH-001');
  return { actor, ip: request.ip };
}

export function catalogueRoutes(catalogue: CatalogueService) {
  return (app: FastifyInstance): Promise<void> => {
    // Uploads arrive as multipart/form-data; the body is kept raw and parsed in the route.
    app.addContentTypeParser(
      'multipart/form-data',
      { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES + 64 * 1024 },
      (_request, body, done) => {
        done(null, body);
      },
    );

    // ---- shopper ----------------------------------------------------------------------------
    addRoute(app, 'getCatalogue', { preHandler: requireDevice() }, async (request, reply) => {
      const { branchId } = request.params as { branchId: string };
      const { sinceVersion } = request.query as { sinceVersion?: number };
      const ifNoneMatch = request.headers['if-none-match'];
      const result = await catalogue.catalogue(branchId, {
        sinceVersion,
        ifNoneMatch: typeof ifNoneMatch === 'string' ? ifNoneMatch : undefined,
      });
      reply
        .header('ETag', result.etag)
        .header('Cache-Control', 'private, max-age=0, must-revalidate')
        .header('Vary', 'Accept-Encoding, Origin');
      if (result.notModified) return reply.code(304).send();
      const acceptsGzip = /\bgzip\b/.test(request.headers['accept-encoding'] ?? '');
      reply.header('Content-Type', 'application/json; charset=utf-8');
      // The snapshot is stored gzipped; send it as is (a Buffer skips the JSON serializer).
      if (acceptsGzip) return reply.header('Content-Encoding', 'gzip').send(result.gzip);
      return reply.send(CatalogueService.gunzip(result.gzip));
    });

    // ---- store dashboard ----------------------------------------------------------------------
    const guard = [requireSession({ surfaces: ['store'] }), requireStaff()];

    addRoute(app, 'listCategories', { preHandler: guard }, (request) =>
      catalogue.listCategories(context(request).actor),
    );

    addRoute(app, 'createCustomCategory', { preHandler: guard }, async (request, reply) => {
      const body = request.body as Parameters<CatalogueService['createCategory']>[1];
      const category = await catalogue.createCategory(context(request), body);
      reply.code(201);
      return category;
    });

    addRoute(app, 'updateCategory', { preHandler: guard }, (request) => {
      const { categoryId } = request.params as { categoryId: string };
      const body = request.body as {
        name?: string;
        checkLevel?: CheckLevel;
        addProductIds?: string[];
        removeProductIds?: string[];
      };
      return catalogue.updateCategory(context(request), categoryId, body);
    });

    addRoute(app, 'toggleBranchCategory', { preHandler: guard }, (request) => {
      const { branchId, categoryId } = request.params as { branchId: string; categoryId: string };
      const body = request.body as { active: boolean; reason: string };
      return catalogue.toggleBranchCategory(context(request), branchId, categoryId, body);
    });

    addRoute(app, 'listProducts', { preHandler: guard }, (request) => {
      const query = request.query as {
        categoryId?: string;
        readiness?: string;
        q?: string;
        cursor?: string;
      };
      return catalogue.listProducts(context(request).actor, query);
    });

    addRoute(app, 'updateProduct', { preHandler: guard }, (request) => {
      const { productId } = request.params as { productId: string };
      const body = request.body as Parameters<CatalogueService['updateProduct']>[2];
      return catalogue.updateProduct(context(request), productId, body);
    });

    addRoute(app, 'getPosFile', { preHandler: guard }, (request) => {
      const { posFileId } = request.params as { posFileId: string };
      return catalogue.posFile(context(request).actor, posFileId);
    });

    addRoute(app, 'importWeights', { preHandler: guard }, async (request, reply) => {
      if (!Buffer.isBuffer(request.body))
        throw new AppError('SYS-400', { message: 'send the file as multipart/form-data' });
      let file;
      try {
        file = singleFile(request.headers['content-type'], request.body);
      } catch (error) {
        if (error instanceof MultipartError)
          throw new AppError('SYS-400', {
            message: error.message,
            details: { field: 'file', reason: 'multipart' },
          });
        throw error;
      }
      const posFile = await catalogue.uploadWeights(context(request), file);
      reply.code(202);
      return posFile;
    });
    return Promise.resolve();
  };
}
