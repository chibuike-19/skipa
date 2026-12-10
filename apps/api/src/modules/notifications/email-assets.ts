// Images in emails (EM-F00 build notes: "Store logo and wordmark as hosted PNG at 2x"). Gmail's
// apps invert colours in dark mode but never images, so the wordmark keeps its colours there.
// Served by the API at /email-assets/<name>: public, no cookies, from files built by
// scripts/build-email-assets.ts. The name carries no version, so caches keep it a day only.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FastifyInstance } from 'fastify';

import { AppError } from '../../platform/errors.ts';
import { EMAIL_ASSETS } from './email-layout.ts';

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'assets');
const FILES = new Map<string, Buffer>(
  Object.values(EMAIL_ASSETS).map((name) => [name, readFileSync(join(DIR, name))] as const),
);

/** Where emails load the images from: the API's own public address. */
export function emailAssetsUrl(publicApiUrl: string): string {
  return `${publicApiUrl.replace(/\/+$/, '')}/email-assets`;
}

export function emailAssetRoutes(app: FastifyInstance) {
  app.get('/email-assets/:name', async (request, reply) => {
    const body = FILES.get((request.params as { name: string }).name);
    if (body === undefined) throw new AppError('SYS-404', { message: 'no such email image' });
    return reply
      .type('image/png')
      .header('cache-control', 'public, max-age=86400')
      .header('cross-origin-resource-policy', 'cross-origin')
      .send(body);
  });
  return Promise.resolve();
}
