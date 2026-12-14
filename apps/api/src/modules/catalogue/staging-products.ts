// TEMPORARY, never in production: adds real products to the test stores by hand, so people can try
// Skipa with things they have at home (lead, 14 Dec 2026). Not in the API contract on purpose.
// To remove: delete this file, its test, its lines in compose.ts and the service's
// `saveTestProduct`, and VITE_STAGING_TOOLS in deploy-staging.yml.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireSession, requireStaff } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import type { CatalogueService } from './service.ts';

const TestProductSchema = z.object({
  barcode: z.string().trim(),
  name: z.string().trim().min(2).max(200),
  priceKobo: z.number().int().positive(),
  categoryId: z.uuid(),
  weightGrams: z.number().int().positive().optional(),
});
export type TestProduct = z.infer<typeof TestProductSchema>;

export function stagingProductRoutes(catalogue: CatalogueService) {
  return (app: FastifyInstance): Promise<void> => {
    app.post(
      '/v1/staging/products',
      {
        schema: { body: TestProductSchema },
        preHandler: [requireSession({ surfaces: ['store'] }), requireStaff()],
      },
      (request) => {
        const actor = request.auth.user;
        if (!actor) throw new AppError('AUTH-001');
        return catalogue.saveTestProduct({ actor, ip: request.ip }, request.body as TestProduct);
      },
    );
    return Promise.resolve();
  };
}
