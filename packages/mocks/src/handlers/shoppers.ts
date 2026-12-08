// Store · Shoppers and stars (ST-09, Q12), as apps/api transactions/service.ts storeShoppers: a
// manager sees shoppers who paid at their branches, head office the whole store; `starRange` is
// `min-max` or `min+`; `branchId` narrows to one branch in scope (AUTH-005 otherwise); 50 a page
// with an opaque cursor, and the first page carries the summary figures.
import { apiError, json, mock, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import { BRANCHES, HEAD_OFFICE, STAFF } from '../seed.ts';
import { listStoreShoppers, PAGE, storeShopperSummary } from '../shoppers.ts';
import { auth } from '../state.ts';

const MANAGER = { surface: 'store', email: STAFF.store.email } as const;
const HEAD = { surface: 'store', email: HEAD_OFFICE.email } as const;

const encode = (n: number) => btoa(String(n)).replace(/=+$/, '');
const decode = (cursor: string) => {
  try {
    return Number(atob(cursor));
  } catch {
    return Number.NaN;
  }
};

export const shopperMocks: MockDefinition[] = [
  mock(
    'listStoreShoppers',
    ({ url }) => {
      if (!auth.isSignedIn('store')) return apiError('AUTH-001');
      const u = auth.storeUser();
      let min: number | null = null;
      let max: number | null = null;
      const range = url.searchParams.get('starRange');
      if (range !== null && range !== '') {
        const m = /^(\d{1,4})(?:-(\d{1,4})|\+)?$/.exec(range.trim());
        if (m === null)
          return apiError('SYS-400', 'starRange is like 5-9 or 10+', {}, { field: 'starRange' });
        min = Number(m[1]);
        max = m[2] === undefined ? null : Number(m[2]);
      }
      const cursor = url.searchParams.get('cursor');
      const offset = cursor === null || cursor === '' ? 0 : decode(cursor);
      if (!Number.isSafeInteger(offset) || offset < 0)
        return apiError('SYS-400', 'bad cursor', {}, { field: 'cursor' });
      const all = BRANCHES.filter((b) => b.branch.organisationId === u.organisationId).map(
        (b) => b.branch.branchId,
      );
      const mine =
        u.role === 'head_office_admin' ? all : all.filter((b) => u.branchIds.includes(b));
      const branchId = url.searchParams.get('branchId');
      if (branchId !== null && !mine.includes(branchId)) return apiError('AUTH-005');
      const branchIds = branchId === null ? mine : [branchId];
      const empty = getScenario() === 'empty-states';
      const rows = empty ? [] : listStoreShoppers(branchIds, { min, max });
      const page = rows.slice(offset, offset + PAGE);
      return json({
        ...(offset === 0 && { summary: storeShopperSummary(empty ? [] : branchIds) }),
        data: page.map(({ shopper, visits }) => ({
          shopperRef: `S-${shopper.id.replace(/-/g, '').slice(-8).toUpperCase()}`,
          name: shopper.name,
          visits,
          stars: shopper.stars,
          lastVisitAt: shopper.lastVisitAt,
        })),
        nextCursor: rows.length > offset + PAGE ? encode(offset + PAGE) : null,
      });
    },
    [
      { signIn: MANAGER },
      { signIn: HEAD },
      { signIn: HEAD, query: { cursor: encode(PAGE) } },
      { signIn: MANAGER, query: { starRange: '10-19' } },
      { signIn: HEAD, query: { starRange: '50+' } },
      { signIn: HEAD, query: { starRange: 'lots' } },
      { signIn: HEAD, query: { branchId: BRANCHES[1]?.branch.branchId ?? '' } },
      { signIn: MANAGER, query: { branchId: BRANCHES[1]?.branch.branchId ?? '' } },
      { signIn: HEAD, query: { starRange: '0-4' } },
      { signIn: HEAD, query: { cursor: '!!' } },
    ],
  ),
];
