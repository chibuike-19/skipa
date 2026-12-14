// Store · Catalogue (SD-Catalogue, CT-01–09): categories, branch switches, products, weights and
// pilot loss baselines, scoped to the signed-in manager's or head office's branches as the API is.
import { storeCatalogue, type CatalogueActor, type CatalogueFailure } from '../catalogue.ts';
import { apiError, empty, json, mock, readJson, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import { BRANCHES, HEAD_OFFICE, STAFF } from '../seed.ts';
import { auth, storePlan } from '../state.ts';

const AS_STORE = { 'X-Skipa-Client': 'store/0.0.0' };
const MANAGER = { surface: 'store', email: STAFF.store.email } as const;
const HEAD = { surface: 'store', email: HEAD_OFFICE.email } as const;
const LEKKI = BRANCHES[0]?.branch.branchId ?? '';
const IKEJA = BRANCHES[1]?.branch.branchId ?? '';
/** Seeded Adunni Mart rows (catalogue.ts). */
const ALCOHOL = '0193a1f2-2222-7000-8000-000000000002';
const PARTY = '0193a1f2-2222-7000-8000-000000000008';
const RED_WINE = '0193a1f2-3333-7000-8000-000000000018';
const PARTY_CUPS = '0193a1f2-3333-7000-8000-000000000047';
const MISSING = '0193a1f2-3333-7000-8000-0000000000ff';

/** The signed-in dashboard user (catalogue.update: managers and head office). */
export function actor(): (CatalogueActor & { plan: string }) | Response {
  if (!auth.isSignedIn('store')) return apiError('AUTH-001');
  const user = auth.storeUser();
  return {
    id: user.id,
    role: user.role,
    organisationId: user.organisationId,
    branchIds: user.branchIds,
    plan: storePlan(user),
  };
}

function failed(f: CatalogueFailure): Response {
  if (f.code !== 'SYS-400') return apiError(f.code);
  return apiError(
    'SYS-400',
    `${f.field}: ${f.reason}`,
    {},
    { field: f.field, reason: f.reason, ...(f.floor === undefined ? {} : { floor: f.floor }) },
  );
}

/** Results never carry `code`; failures always do. */
const isFailure = (r: object): r is CatalogueFailure => 'code' in r;

const result = (r: object, status = 200): Response =>
  isFailure(r) ? failed(r) : json(r as never, status);

export const catalogueMocks: MockDefinition[] = [
  mock(
    'listCategories',
    () => {
      const user = actor();
      if (user instanceof Response) return user;
      return json(getScenario() === 'empty-states' ? [] : storeCatalogue.categories(user));
    },
    [{ headers: AS_STORE, signIn: MANAGER }, { headers: AS_STORE, signIn: HEAD }, {}],
  ),
  mock(
    'createCustomCategory',
    async ({ request }) => {
      const user = actor();
      if (user instanceof Response) return user;
      const body = await readJson<Parameters<typeof storeCatalogue.createCategory>[1]>(request);
      if (typeof body?.name !== 'string')
        return failed({ code: 'SYS-400', field: 'name', reason: 'required' });
      return result(storeCatalogue.createCategory(user, body), 201);
    },
    [
      {
        headers: AS_STORE,
        signIn: HEAD,
        body: { name: 'Party drinks', productIds: [RED_WINE], posDepartments: ['Party (44)'] },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        body: { name: 'Party drinks', checkLevel: 'standard', productIds: [RED_WINE] },
      },
      { headers: AS_STORE, signIn: MANAGER, body: { name: 'Drinks' } },
    ],
  ),
  mock(
    'updateCategory',
    async ({ request, params }) => {
      const user = actor();
      if (user instanceof Response) return user;
      const body = await readJson<Parameters<typeof storeCatalogue.updateCategory>[2]>(request);
      return result(storeCatalogue.updateCategory(user, params.categoryId ?? '', body ?? {}));
    },
    [
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { categoryId: PARTY },
        body: { name: 'Party pack', addProductIds: [RED_WINE], removeProductIds: [PARTY_CUPS] },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { categoryId: ALCOHOL },
        body: { checkLevel: 'standard' },
      },
      { headers: AS_STORE, signIn: MANAGER, params: { categoryId: MISSING }, body: {} },
    ],
  ),
  mock(
    'toggleBranchCategory',
    async ({ request, params }) => {
      const user = actor();
      if (user instanceof Response) return user;
      const body = await readJson<{ active?: boolean; reason?: string }>(request);
      if (typeof body?.active !== 'boolean')
        return failed({ code: 'SYS-400', field: 'active', reason: 'required' });
      return result(
        storeCatalogue.toggle(user, params.branchId ?? '', params.categoryId ?? '', {
          active: body.active,
          reason: body.reason ?? '',
        }),
      );
    },
    [
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { branchId: LEKKI, categoryId: ALCOHOL },
        body: { active: true, reason: 'Licence renewed for the Lekki store' },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { branchId: IKEJA, categoryId: ALCOHOL },
        body: { active: false, reason: 'Not my branch' },
      },
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { branchId: IKEJA, categoryId: ALCOHOL },
        body: { active: false, reason: '' },
      },
    ],
  ),
  mock(
    'listProducts',
    ({ url }) => {
      const user = actor();
      if (user instanceof Response) return user;
      if (getScenario() === 'empty-states') return json({ data: [], nextCursor: null });
      const q = (k: string) => url.searchParams.get(k) ?? undefined;
      const query = {
        ...(q('categoryId') === undefined ? {} : { categoryId: q('categoryId') }),
        ...(q('readiness') === undefined ? {} : { readiness: q('readiness') }),
        ...(q('q') === undefined ? {} : { q: q('q') }),
        ...(q('cursor') === undefined ? {} : { cursor: q('cursor') }),
      };
      return result(storeCatalogue.products(user, query));
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD, query: { readiness: 'missing_weight', q: 'rice' } },
      { headers: AS_STORE, signIn: HEAD, query: { cursor: 'not-a-cursor' } },
    ],
  ),
  mock(
    'updateProduct',
    async ({ request, params }) => {
      const user = actor();
      if (user instanceof Response) return user;
      const body = await readJson<Parameters<typeof storeCatalogue.updateProduct>[2]>(request);
      if (typeof body?.reason !== 'string')
        return failed({ code: 'SYS-400', field: 'reason', reason: 'required' });
      return result(storeCatalogue.updateProduct(user, params.productId ?? '', body));
    },
    [
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { productId: PARTY_CUPS },
        body: { weightGrams: 410, reason: 'Weighed a sample at the till' },
      },
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { productId: PARTY_CUPS },
        body: { extraChecks: true, soldThroughSkipa: false, reason: 'Goes missing often' },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { productId: MISSING },
        body: { weightGrams: 410, reason: 'Weighed a sample' },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { productId: PARTY_CUPS },
        body: { weightGrams: 410, reason: '' },
      },
    ],
  ),
  mock(
    'importWeights',
    async ({ request }) => {
      const user = actor();
      if (user instanceof Response) return user;
      let text = '';
      try {
        const file = (await request.formData()).get('file');
        text = file instanceof Blob ? await file.text() : (file ?? '');
      } catch {
        // No multipart body: the API answers that the file is empty.
      }
      const r = storeCatalogue.importWeights(user, text);
      if ('code' in r) return failed(r);
      return json(
        {
          id: r.id,
          kind: 'weights',
          direction: 'inbound',
          businessDate: null,
          status: 'received',
          rowCount: r.rowCount,
          createdAt: r.createdAt,
          downloadUrl: null,
        },
        202,
      );
    },
    [{ headers: AS_STORE, signIn: MANAGER }],
  ),
  mock(
    'recordBaseline',
    async ({ request }) => {
      const user = actor();
      if (user instanceof Response) return user;
      const body = await readJson<Parameters<typeof storeCatalogue.recordBaseline>[1]>(request);
      if (body === undefined) return failed({ code: 'SYS-400', field: 'body', reason: 'required' });
      const r = storeCatalogue.recordBaseline(user, body);
      return r === true ? empty(201) : failed(r);
    },
    [
      {
        headers: AS_STORE,
        signIn: MANAGER,
        body: {
          branchId: LEKKI,
          categoryId: ALCOHOL,
          periodStart: '2026-08-01',
          periodEnd: '2026-10-31',
          salesKobo: 1_250_000_00,
          lossKobo: 1_800_000,
        },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        body: {
          branchId: IKEJA,
          categoryId: ALCOHOL,
          periodStart: '2026-08-01',
          periodEnd: '2026-10-31',
          salesKobo: 100,
          lossKobo: 1,
        },
      },
    ],
  ),
];
