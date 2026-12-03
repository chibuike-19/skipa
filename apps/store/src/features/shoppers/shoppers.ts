// Shoppers and stars (ST-09, Q12): the store's registered shoppers by visits, with the stars they
// hold here, 50 a page. Head office sees the whole store; a manager the shoppers of their branches.
import { unwrap, type Schema } from '@skipa/api-client';
import { infiniteQueryOptions } from '@tanstack/react-query';

import { api } from '../../api.ts';

export type StoreShopper = Schema<'ShopperForStore'>;

/** The canvas's star ranges, as the API's `starRange` (`min-max` or `min+`). */
export const STAR_RANGES = ['1-4', '5-9', '10-19', '20-49', '50+'] as const;
export type StarRange = (typeof STAR_RANGES)[number];

export const shoppersQuery = (starRange: StarRange | undefined) =>
  infiniteQueryOptions({
    queryKey: ['store', 'shoppers', starRange ?? 'all'],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/store/shoppers', {
          params: {
            query: {
              ...(starRange === undefined ? {} : { starRange }),
              ...(pageParam === null ? {} : { cursor: pageParam }),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 60_000,
  });
