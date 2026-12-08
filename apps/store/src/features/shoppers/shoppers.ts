// Shoppers and stars (ST-09, Q12): the store's registered shoppers by visits, with the stars they
// hold here, 50 a page. Head office sees the whole store or one branch; a manager the shoppers of
// their branches. The first page carries the figures and the count per star range.
import { unwrap, type Schema } from '@skipa/api-client';
import { infiniteQueryOptions } from '@tanstack/react-query';

import { api } from '../../api.ts';

export type StoreShopper = Schema<'ShopperForStore'>;
export type ShopperSummary = NonNullable<Schema<'PageShopperForStore'>['summary']>;

/** The API's star ranges (`summary.byStars`), shown until the first page arrives. */
export const STAR_RANGES = ['0-4', '5-9', '10-19', '20+'] as const;

/** A range the API takes as `starRange`: `min-max` or `min+`. */
export const isStarRange = (x: unknown): x is string =>
  typeof x === 'string' && /^\d{1,4}(?:-\d{1,4}|\+)$/.test(x);

export const shoppersQuery = (starRange: string | undefined, branchId: string | null) =>
  infiniteQueryOptions({
    queryKey: ['store', 'shoppers', branchId ?? 'all', starRange ?? 'all'],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/store/shoppers', {
          params: {
            query: {
              ...(starRange === undefined ? {} : { starRange }),
              ...(branchId === null ? {} : { branchId }),
              ...(pageParam === null ? {} : { cursor: pageParam }),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 60_000,
  });
