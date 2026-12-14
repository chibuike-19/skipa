// TEMPORARY: POST /v1/staging/products, the staging-only route that adds a real product to the test
// stores by hand. It is not in the contract on purpose, so it isn't a `mock()`. Delete this file, its
// line in index.ts and `saveTestProduct` in catalogue.ts with the API's staging-products.ts.
import { http } from 'msw';

import { storeCatalogue } from '../catalogue.ts';
import { apiError, json, readJson } from '../http.ts';
import { actor } from './catalogue.ts';

type Input = Parameters<typeof storeCatalogue.saveTestProduct>[1];

export const stagingProductsHandler = http.post('*/v1/staging/products', async ({ request }) => {
  const user = actor();
  if (user instanceof Response) return user;
  const body = await readJson<Input>(request);
  if (body === undefined) return apiError('SYS-400');
  const saved = storeCatalogue.saveTestProduct(user, body);
  if (!('code' in saved)) return json(saved as never);
  if (saved.code !== 'SYS-400') return apiError(saved.code);
  const { field, reason, productName } = saved;
  return apiError(
    'SYS-400',
    `${field}: ${reason}`,
    {},
    { field, reason, ...(productName === undefined ? {} : { productName }) },
  );
});
