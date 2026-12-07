// Branding routes (BR-01–09): head office's editor on the store dashboard, the Skipa team's list
// and reset, and (local development only) the uploaded images themselves.
import { readFile } from 'node:fs/promises';

import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requirePermission, requireSession, requireStaff } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { boundaryOf, MultipartError, parseMultipart } from '../../platform/multipart.ts';
import { addRoute } from '../../platform/route.ts';
import type { LocalAssetStore } from '../../integrations/storage/local.ts';
import { MAX_UPLOAD_BYTES } from './images.ts';
import type { BrandingService, DraftInput } from './service.ts';

function context(request: FastifyRequest) {
  const actor = request.auth.user;
  if (!actor) throw new AppError('AUTH-001');
  return { actor, ip: request.ip };
}

/** Managers see their store's branding; only head office (branding.publish) changes it. */
function storeReader(request: FastifyRequest) {
  const role = request.auth.user?.role;
  if (role !== 'store_manager' && role !== 'head_office_admin')
    throw new AppError('AUTH-005', { message: 'branding is for store managers and head office' });
  return Promise.resolve();
}

export function brandingRoutes(branding: BrandingService, devAssets?: LocalAssetStore) {
  return (app: FastifyInstance): Promise<void> => {
    app.addContentTypeParser(
      'multipart/form-data',
      { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES + 64 * 1024 },
      (_request, body, done) => {
        done(null, body);
      },
    );
    const store = [requireSession({ surfaces: ['store'] }), requireStaff()];
    const editor = [...store, requirePermission('branding.publish')];
    const subject = (r: FastifyRequest) => `user:${r.auth.user?.id ?? 'none'}`;

    addRoute(app, 'getBranding', { preHandler: [...store, storeReader] }, (request) =>
      branding.list(context(request).actor),
    );
    addRoute(app, 'saveBrandingDraft', { preHandler: editor }, (request) =>
      branding.saveDraft(context(request), request.body as DraftInput),
    );
    addRoute(app, 'uploadBrandAsset', { preHandler: editor }, async (request, reply) => {
      if (!Buffer.isBuffer(request.body))
        throw new AppError('SYS-400', { message: 'send the image as multipart/form-data' });
      let file: Buffer;
      let fileName: string | null;
      let kind: string | undefined;
      try {
        const parts = parseMultipart(request.body, boundaryOf(request.headers['content-type']));
        const files = parts.filter((p) => p.field === 'file');
        const [only] = files;
        if (!only || files.length > 1) throw new MultipartError('expected exactly one "file" part');
        file = only.data;
        fileName = only.filename;
        kind = parts
          .find((p) => p.field === 'kind')
          ?.data.toString('utf8')
          .trim();
      } catch (error) {
        if (error instanceof MultipartError)
          throw new AppError('SYS-400', {
            message: error.message,
            details: { field: 'file', reason: 'multipart' },
          });
        throw error;
      }
      const asset = await branding.uploadAsset(context(request), kind, file, fileName);
      reply.code(201);
      return asset;
    });
    addRoute(
      app,
      'publishBranding',
      { preHandler: editor, config: { idempotency: { subject } } },
      (request) => branding.publish(context(request)),
    );
    addRoute(app, 'restoreBranding', { preHandler: editor }, (request) =>
      branding.restore(context(request), (request.params as { versionId: string }).versionId),
    );

    const admin = (p: Parameters<typeof requirePermission>[0]) => [
      requireSession({ surfaces: ['admin'] }),
      requirePermission(p),
    ];
    addRoute(app, 'listAllBranding', { preHandler: admin('admin.read') }, () => branding.listAll());
    addRoute(app, 'resetBranding', { preHandler: admin('admin.stores') }, (request) =>
      branding.reset(
        context(request),
        (request.params as { organisationId: string }).organisationId,
        (request.body as { reason: string }).reason,
      ),
    );

    // Local development only: images saved by LocalAssetStore. Production serves them from R2.
    if (devAssets)
      app.get('/dev-assets/*', async (request, reply) => {
        const key = (request.params as { '*': string })['*'];
        const path = /^[A-Za-z0-9/_.-]+\.webp$/.test(key) ? devAssets.pathOf(key) : undefined;
        if (path === undefined) throw new AppError('SYS-404', { message: 'no such image' });
        try {
          const body = await readFile(path);
          return await reply
            .type('image/webp')
            .header('cache-control', 'public, max-age=31536000, immutable')
            .send(body);
        } catch {
          throw new AppError('SYS-404', { message: 'no such image' });
        }
      });
    return Promise.resolve();
  };
}
